import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HERO_COMPOSITIONS } from "@/config/hero-compositions";
import { CEREMONY_COMPOSITIONS } from "@/config/ceremony-compositions";
import { LIFE_STORY_COMPOSITIONS } from "@/config/life-story-compositions";
import { TRADITIONS_COMPOSITIONS } from "@/config/traditions-compositions";
import { GALLERY_COMPOSITIONS } from "@/config/gallery-compositions";
import { DEATH_NOTICE_COMPOSITIONS } from "@/config/death-notice-compositions";
import type { SupabaseClient } from "@supabase/supabase-js";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemorialEditSnapshot } from "@/lib/adapters/memorial-edit-repository";
import type { MemorialContent } from "@/types/memorial";

/**
 * 13-B.02 — a stored artistic identity, from its confirmation to the public
 * page. `opened` stands for the QG opening, in this test only: every cultural
 * identity is closed otherwise, whatever `config/artistic-catalogue.ts` opens.
 */
const opened = vi.hoisted(() => ({ ids: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/config/artistic-catalogue", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/config/artistic-catalogue")>();
  return {
    ...real,
    isOpenToFamilies: (identity: import("@/config/artistic-catalogue").ArtisticIdentity) =>
      opened.ids.includes(identity.id) || (identity.universe === "universel" && real.isOpenToFamilies(identity)),
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font-mock", className: "" });
  return { Allura: font, Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font };
});

const { commitAuthorizedArtisticConfirmation, commitAuthorizedArtisticIdentity, commitAuthorizedConfigurationEdit } = await import("./persist-edit");
const { collectionChoicesKeepingUniverse, canPublishArtisticUniverse } = await import("./artistic-choices");
const { assembleMemorial } = await import("./assembly/assemble-memorial");
const { fullAnnouncement, recordingResolver, FIXTURE_HERO_MEDIA_ID } = await import("./assembly/test-fixtures");
const { computePublicationPreview } = await import("./publication-preview");
const { planRepublication } = await import("./republication");
const { republishForOwner } = await import("./server-republication");
const { publishFromPreview } = await import("./publish-from-preview");
const { loadPublicMemorial } = await import("./public/load-public-memorial");
const { MemorialAssembly } = await import("@/components/memorial/assembly/MemorialAssembly");
const { HeroRevealStep } = await import("@/components/builder/HeroRevealStep");

const PILOTS = ["epure-musulman", "intemporel-musulman"];
const OWNER = "22222222-2222-4222-8222-222222222222";
const access = { memorialId: "11111111-1111-4111-8111-111111111111", ownerId: OWNER };
const UNIVERSAL = { skin: "intemporel", artisticUniverse: null, skinVariant: "light" } as const;
const MUSLIM = { skin: "epure", artisticUniverse: "musulman", skinVariant: "light" } as const;

beforeEach(() => { opened.ids = []; });

function edit(over: Partial<MemorialEditSnapshot> = {}): MemorialEditSnapshot {
  return {
    status: "draft", firstPublishedAt: null, language: "fr", ...UNIVERSAL,
    draft: { content: {} as MemorialContent, updatedAt: "t", revision: 1 }, ...over,
  };
}
function repository() {
  return { load: vi.fn(), commitDraft: vi.fn(), commitConfiguration: vi.fn(), commitArtisticIdentity: vi.fn(), commitArtisticConfirmation: vi.fn() };
}

describe("confirmation: the server decides", () => {
  it("refuses every identity that is not open, pilots included, and writes nothing", async () => {
    for (const artisticUniverse of ["musulman", "juif", "chretien", "indien", "africain", "universel", "inconnu"]) {
      const repo = repository();
      await expect(commitAuthorizedArtisticIdentity({
        repository: repo, access, snapshot: edit(), expected: UNIVERSAL, value: { ...MUSLIM, artisticUniverse },
      }), artisticUniverse).rejects.toThrow("artistic_identity_unavailable");
      expect(repo.commitArtisticIdentity).not.toHaveBeenCalled();
    }
  });

  it("writes the three values together, before and after publication, and no content", async () => {
    opened.ids = PILOTS;
    for (const snapshot of [edit(), edit({ status: "published", firstPublishedAt: "2026-11-01" })]) {
      const repo = repository();
      await commitAuthorizedArtisticIdentity({ repository: repo, access, snapshot, expected: UNIVERSAL, value: MUSLIM });
      expect(repo.commitArtisticIdentity).toHaveBeenCalledExactlyOnceWith({
        ...access, expectedStatus: snapshot.status, expectedFirstPublishedAt: snapshot.firstPublishedAt, expected: UNIVERSAL, value: MUSLIM,
      });
      expect(repo.commitDraft).not.toHaveBeenCalled();
      expect(repo.commitConfiguration).not.toHaveBeenCalled();
    }
  });

  it("a stale screen is a conflict; the same choice again succeeds without writing", async () => {
    opened.ids = PILOTS;
    const repo = repository();
    await expect(commitAuthorizedArtisticIdentity({ repository: repo, access, snapshot: edit({ skinVariant: "dark" }), expected: UNIVERSAL, value: MUSLIM }))
      .rejects.toMatchObject({ code: "MEMORIAL_EDIT_CONFLICT" });
    await commitAuthorizedArtisticIdentity({ repository: repo, access, snapshot: edit(MUSLIM), expected: UNIVERSAL, value: MUSLIM });
    expect(repo.commitArtisticIdentity).not.toHaveBeenCalled();
  });

  it("keeps the stored ambiance, but refuses a new one the identity does not ship", async () => {
    opened.ids = PILOTS;
    const repo = repository();
    const dark = { ...UNIVERSAL, skinVariant: "dark" } as const;
    await commitAuthorizedArtisticIdentity({ repository: repo, access, snapshot: edit(dark), expected: dark, value: { ...MUSLIM, skinVariant: "dark" } });
    expect(repo.commitArtisticIdentity).toHaveBeenCalledOnce();
    await expect(commitAuthorizedArtisticIdentity({ repository: repo, access, snapshot: edit(), expected: UNIVERSAL, value: { ...MUSLIM, skinVariant: "dark" } }))
      .rejects.toThrow("ambiance_unavailable");
  });

  it("UX-H: identity and content in one commit, after the controls of both", async () => {
    opened.ids = PILOTS;
    const content = { hero: { photo: { mediaId: "x", crop: { focalX: 0.5, focalY: 0.5, zoom: 1.2 } } } } as MemorialContent;
    const crop = [{ kind: "content" as const, target: "hero.photo.crop" }];
    const run = (repo: ReturnType<typeof repository>, over: Partial<Parameters<typeof commitAuthorizedArtisticConfirmation>[0]> = {}) =>
      commitAuthorizedArtisticConfirmation({
        repository: repo, access, snapshot: edit(), expected: UNIVERSAL, value: MUSLIM, expectedRevision: 1, content, mutations: crop, ...over,
      } as Parameters<typeof commitAuthorizedArtisticConfirmation>[0]);

    const repo = repository();
    repo.commitArtisticConfirmation.mockResolvedValue({ updatedAt: "t2", revision: 2 });
    await expect(run(repo)).resolves.toEqual({ updatedAt: "t2", revision: 2 });
    expect(repo.commitArtisticConfirmation).toHaveBeenCalledExactlyOnceWith({
      ...access, expectedStatus: "draft", expectedFirstPublishedAt: null, expected: UNIVERSAL, value: MUSLIM,
      expectedRevision: 1, content, mutationTargets: ["content.hero.photo.crop"],
    });
    expect(repo.commitArtisticIdentity).not.toHaveBeenCalled();
    expect(repo.commitDraft).not.toHaveBeenCalled();

    // Already this identity (kept even once closed): only the content is new.
    opened.ids = [];
    await run(repo, { snapshot: edit(MUSLIM) });
    expect(repo.commitArtisticConfirmation).toHaveBeenLastCalledWith(expect.objectContaining({ expected: MUSLIM, value: MUSLIM }));

    // Any refusal of either control: nothing at all is sent.
    const refused = repository();
    await expect(run(refused)).rejects.toThrow("artistic_identity_unavailable");
    opened.ids = PILOTS;
    await expect(run(refused, { snapshot: edit({ skinVariant: "dark" }) })).rejects.toMatchObject({ code: "MEMORIAL_EDIT_CONFLICT" });
    await expect(run(refused, { value: { ...MUSLIM, skinVariant: "dark" } })).rejects.toThrow("ambiance_unavailable");
    const published = edit({ status: "published", firstPublishedAt: "2026-11-01" });
    await expect(run(refused, { snapshot: published, mutations: [{ kind: "content", target: "hero.displayName" }] })).rejects.toThrow("Memorial edit refused");
    const tooClose = { hero: { photo: { mediaId: "x", crop: { focalX: 0.5, focalY: 0.5, zoom: 0.01 } } } } as MemorialContent;
    await expect(run(refused, { content: tooClose })).rejects.toThrow();
    expect(refused.commitArtisticConfirmation).not.toHaveBeenCalled();
  });

  it("a historical cultural tribute never enters the catalogue", async () => {
    const repo = repository();
    const historical = { skin: "musulman", artisticUniverse: null, skinVariant: "light" } as const;
    await expect(commitAuthorizedArtisticIdentity({ repository: repo, access, snapshot: edit(historical), expected: historical, value: UNIVERSAL }))
      .rejects.toThrow("artistic_identity_unavailable");
  });

  it("the existing collection change keeps the universe, so it needs the resulting identity to be open", async () => {
    const change = (repo: ReturnType<typeof repository>) => commitAuthorizedConfigurationEdit({
      repository: repo, access, snapshot: edit(MUSLIM), target: "skin", value: "intemporel", mutations: [{ kind: "configuration", target: "skin" }],
    });
    const closed = repository();
    await expect(change(closed)).rejects.toThrow("collection_unavailable");
    expect(closed.commitConfiguration).not.toHaveBeenCalled();
    expect(collectionChoicesKeepingUniverse("epure", "musulman", access)).toEqual(["epure"]);
    expect(collectionChoicesKeepingUniverse("epure", null, access)).toEqual(["intemporel", "epure"]);
    opened.ids = PILOTS;
    const open = repository();
    await change(open);
    expect(open.commitConfiguration).toHaveBeenCalledOnce();
    expect(collectionChoicesKeepingUniverse("epure", "musulman", access)).toEqual(["intemporel", "epure"]);
  });
});

describe("rendering: preview = public, and never another Hero", () => {
  const input = (over: object) => ({ skin: "epure", skinVariant: "dark" as const, language: "fr" as const, content: fullAnnouncement(), ...over });
  const assemble = (over: object) => assembleMemorial(input(over), { resolveMedia: recordingResolver().resolve });

  it.each([
    ["epure", "light", "epure-musulman"],
    ["intemporel", "dark", "intemporel-musulman"],
  ])("%s: the pilot's composition and its own ambiance (%s)", async (skin, ambiance, id) => {
    const assembled = await assemble({ skin, artisticUniverse: "musulman", skinVariant: ambiance === "dark" ? "light" : "dark" });
    expect(assembled).toMatchObject({ status: "assembled", skin, skinVariant: ambiance, artisticIdentity: id });
    expect(assembled.sections[0].props).toMatchObject({ composition: { collection: skin } });
    const universal = await assemble({ skin });
    expect(assembled.sections.map((s) => s.sectionId)).toEqual(universal.sections.map((s) => s.sectionId));
  });

  it("a universal memorial is assembled exactly as before, with or without the new value", async () => {
    for (const skin of ["epure", "intemporel"]) {
      const before = await assemble({ skin });
      expect(await assemble({ skin, artisticUniverse: null })).toEqual(before);
      expect(before).not.toHaveProperty("artisticIdentity");
      for (const section of before.sections) expect(section.props).not.toHaveProperty("composition");
    }
  });

  it("an identity that cannot be drawn is unavailable, never replaced", async () => {
    for (const artisticUniverse of ["hindou", "inconnu", 3]) {
      expect(await assemble({ artisticUniverse })).toMatchObject({ status: "unavailable", sections: [] });
    }
    expect(await assemble({ skin: "musulman", artisticUniverse: "musulman" })).toMatchObject({ status: "unavailable" });
  });

  it("the public page draws, element for element, what the private preview showed", async () => {
    const content = fullAnnouncement();
    const HERO = "cc775d61-4412-4e24-a9c3-726fec0995c6";
    const traditions = { entries: [{ id: "t1", origin: "custom", suggestionId: null, title: null, text: "Fleurs blanches, si possible." }] };
    const SOUVENIRS = [3, 1, 2].map((n) => `cc775d61-4412-4e24-a9c3-726fec0995d${n}`);
    const gallery = { items: SOUVENIRS.map((mediaId, i) => ({ mediaId, caption: i ? null : "Été 1982" })) };
    const asPublished = JSON.parse(JSON.stringify({ ...content, traditions, gallery }).replaceAll(FIXTURE_HERO_MEDIA_ID, HERO));
    const url = "https://storage.test/hero";
    for (const universe of ["chretien", "musulman", "juif", "indien", "africain"] as const) for (const skin of ["epure", "intemporel"]) {
      const row = {
        memorial_id: access.memorialId, slug: "95bd2601eac8", skin, artistic_universe: universe, skin_variant: "light", language: "fr",
        access_level: "avis", first_published_at: "2026-11-04T16:55:22+00:00", published_at: "2026-11-04T16:55:22+00:00", content: asPublished,
        media: [{ media_id: HERO, purpose: "hero", storage_path: `${access.memorialId}/${HERO}/original.webp`, width: 1600, height: 2000 },
          ...SOUVENIRS.map((id) => ({ media_id: id, purpose: "gallery", storage_path: `${access.memorialId}/${id}/original.webp`, width: 1600, height: 2000 }))],
      };
      const rpc = vi.fn(async (name: string) => ({ data: name === "read_public_media_term_v1" ? [{ complete_until: null }] : [row], error: null }));
      const view = await loadPublicMemorial(row.slug, { client: { rpc } as never, sign: async () => url });
      if (view.status !== "ready") throw new Error("public page unavailable");
      const preview = await assembleMemorial(
        { skin, artisticUniverse: universe, skinVariant: "light", language: "fr", content: asPublished },
        { resolveMedia: async ({ mediaId }) => ({ mediaId, readUrl: url, width: 1600, height: 2000 }) },
      );
      const html = (memorial: typeof preview) => renderToStaticMarkup(<MemorialAssembly assembled={memorial} />);
      expect(view.assembled.sections).toEqual(preview.sections);
      expect(html(view.assembled)).toBe(html(preview));
      expect(html(preview)).toContain(HERO_COMPOSITIONS[`${skin as "epure" | "intemporel"}-${universe}`].inscription!.src);
      // 13-B.04 — the Avis de décès of the same identity, in both.
      expect(html(preview)).toContain(`data-composition="${DEATH_NOTICE_COMPOSITIONS[`${skin as "epure" | "intemporel"}-${universe}`].id}"`);
      // 13-B.05 — and its Cérémonie, with its own ornaments.
      expect(html(preview)).toContain(CEREMONY_COMPOSITIONS[`${skin as "epure" | "intemporel"}-${universe}`].sprites.mobile);
      // 13-B.06 — and its Récit de vie, on both formats.
      const story = LIFE_STORY_COMPOSITIONS[`${skin as "epure" | "intemporel"}-${universe}`];
      expect(html(preview)).toContain(story.sprites.mobile);
      expect(html(preview)).toContain(story.sprites.desktop);
      // 13-B.07 — and its Traditions & repères, on both formats.
      const practices = TRADITIONS_COMPOSITIONS[`${skin as "epure" | "intemporel"}-${universe}`];
      expect(html(preview)).toContain(practices.sprites.mobile);
      expect(html(preview)).toContain(practices.sprites.desktop);
      // 13-B.08 — and its Galerie, with the family's photographs in their order.
      const album = preview.sections.find((section) => section.rendererKey === "GalleryIntemporel")!.props as unknown as { composition: unknown; media: { mediaId: string; caption: string | null }[] };
      expect(album.composition).toBe(GALLERY_COMPOSITIONS[`${skin as "epure" | "intemporel"}-${universe}`]);
      expect(album.media.map((m) => m.mediaId)).toEqual(SOUVENIRS);
    }
  });

  it("the Builder resumes on the stored identity, reads the crops and writes nothing", () => {
    const persist = vi.fn(), saveSkin = vi.fn(), saveSkinVariant = vi.fn();
    const photo = { media: { id: FIXTURE_HERO_MEDIA_ID, purpose: "hero", status: "ready" }, readUrl: "https://storage.test/hero" };
    const step = (over: object) => (
      <HeroRevealStep
        language="fr" content={fullAnnouncement()} photo={photo as never} initialSkinVariant="light" initialSkin="intemporel"
        collections={["intemporel"]} persist={persist} saveSkin={saveSkin} saveSkinVariant={saveSkinVariant} {...over}
      />
    );
    const html = (initialUniverse: string | null) => renderToStaticMarkup(step({ initialUniverse }));
    expect(html("musulman")).toContain('data-hero-skin-variant="dark"');
    expect(html("musulman")).toContain("musulman");
    expect(html("musulman")).not.toContain("<fieldset"); // one ambiance: nothing to choose
    expect(html(null)).toContain('data-hero-skin-variant="light"');
    expect(html(null)).not.toContain("musulman");
    expect(html(null)).toContain("<fieldset");
    expect(html("juif")).toContain("intemporel-juif-dark"); // resumes on it, though no family may choose it yet
    expect(html("inconnu")).toContain('role="alert"');
    expect(html("inconnu")).not.toContain("data-hero-skin-variant");
    for (const write of [persist, saveSkin, saveSkinVariant]) expect(write).not.toHaveBeenCalled();
  });
});

describe("publication", () => {
  const snapshot = (over: object = {}) => ({
    status: "draft" as const, firstPublishedAt: null, language: "fr" as const, skin: "epure" as const, artisticUniverse: "musulman",
    skinVariant: "light" as const, slug: null, accessLevel: "avis", draft: { content: fullAnnouncement(), updatedAt: "t", revision: 7 }, ...over,
  });
  const digest = (artisticUniverse?: string | null) => {
    const preview = computePublicationPreview({ draft: fullAnnouncement(), accessLevel: "avis", skin: "epure", artisticUniverse });
    if (!preview.ok) throw new Error("refused");
    return preview.digest;
  };
  const publish = async (current: ReturnType<typeof snapshot>, expectedDigest: string) => {
    const commitFirstPublication = vi.fn(async () => ({ outcome: "published", publishedAt: "p", firstPublishedAt: "p", revision: 7, slug: "10d63bbb38ba" }));
    const result = await publishFromPreview(
      { repository: { load: async () => current, commitFirstPublication } as never, resolveMedia: recordingResolver().resolve },
      { ...access, expectedRevision: 7, expectedDigest },
    );
    return { result, commitFirstPublication };
  };

  it("another identity is another confirmation; a universal fingerprint is unchanged", () => {
    expect(digest("musulman")).not.toBe(digest(null));
    expect(digest(undefined)).toBe(digest(null));
  });

  it("publishes exactly the previewed identity, at the same commercial level", async () => {
    opened.ids = PILOTS;
    const { result, commitFirstPublication } = await publish(snapshot(), digest("musulman"));
    expect(result).toMatchObject({ ok: true, outcome: "published" });
    expect(commitFirstPublication).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedArtisticUniverse: "musulman", expectedAccessLevel: "avis" }));
    const universal = await publish(snapshot({ artisticUniverse: null }), digest(null));
    const [a, b] = [commitFirstPublication, universal.commitFirstPublication].map((m) => (m.mock.calls as unknown as [Record<string, unknown>][])[0][0]);
    expect({ ...a, expectedArtisticUniverse: null }).toEqual(b); // the content does not know the identity
  });

  it("refuses an identity changed since the preview, or not open to families", async () => {
    const closed = await publish(snapshot(), digest("musulman"));
    expect(closed.result.ok).toBe(false);
    expect(closed.commitFirstPublication).not.toHaveBeenCalled();
    opened.ids = PILOTS;
    const stale = await publish(snapshot(), digest(null));
    expect(stale.result.ok).toBe(false);
    expect(stale.commitFirstPublication).not.toHaveBeenCalled();
  });

  const basis = (over: object = {}) => {
    const draft = fullAnnouncement();
    const first = computePublicationPreview({ draft, accessLevel: "complet", skin: "epure" });
    if (!first.ok) throw new Error("refused");
    return {
      open: true, accessLevel: "complet" as const, language: "fr" as const, skin: "epure" as const, publishedSkin: "epure" as const,
      skinVariant: "light" as const, publishedSkinVariant: "light" as const, slug: "s", firstPublishedAt: "f", publishedAt: "p", revision: 8,
      draft, published: first.projection.content, photos: { [FIXTURE_HERO_MEDIA_ID]: "hero" as const }, latestVideos: {}, publicVideos: {}, ...over,
    };
  };
  const republish = async (current: ReturnType<typeof basis>) => {
    const plan = planRepublication(current as never, undefined, true);
    const rpc = vi.fn(async (name: string) => ({ data: name === "read_memorial_republication_v1" ? current : null, error: null }));
    const outcome = await republishForOwner({ rpc } as unknown as SupabaseClient, { ...access, revision: 8, digest: plan?.state === "ready" ? plan.digest : "x" });
    return { outcome, committed: rpc.mock.calls.some(([name]) => name === "commit_memorial_republication_v1") };
  };

  it("a changed identity alone is something to republish, with the same content", () => {
    expect(planRepublication(basis() as never, undefined, true)?.state).toBe("unchanged");
    expect(planRepublication(basis({ artisticUniverse: null, publishedArtisticUniverse: null }) as never, undefined, true)?.state).toBe("unchanged");
    const current = basis({ artisticUniverse: "musulman", publishedArtisticUniverse: null });
    const plan = planRepublication(current as never, undefined, true);
    expect(plan).toMatchObject({ state: "ready", content: current.published });
  });

  it("re-checks a NEW identity only: a published one stays maintainable even if it closes", async () => {
    expect(await republish(basis({ artisticUniverse: "musulman" }))).toEqual({ outcome: "access_refused", committed: false });
    opened.ids = PILOTS;
    expect(await republish(basis({ artisticUniverse: "musulman" }))).toEqual({ outcome: "republished", committed: true });
    opened.ids = [];
    const kept = basis({ artisticUniverse: "musulman", publishedArtisticUniverse: "musulman" });
    expect(await republish({ ...kept, skinVariant: "dark" as never })).toEqual({ outcome: "republished", committed: true });
    expect(await republish(basis({ artisticUniverse: null, publishedArtisticUniverse: "musulman" }))).toEqual({ outcome: "republished", committed: true });
    expect(canPublishArtisticUniverse({ skin: "intemporel", artisticUniverse: "musulman" }, { skin: "epure", artisticUniverse: "musulman" }, access)).toBe(false);
  });
});

describe("the artistic catalogue is never a rights engine", () => {
  it("no commercial, entitlement or journal module reads the universe or the catalogue", async () => {
    const { execFileSync } = await import("node:child_process");
    const roots = ["lib/commerce", "lib/entitlement", "lib/premium-journal", "lib/billing", "config/offers.ts", "lib/integration", "lib/admin"];
    const files = execFileSync("git", ["ls-files", ...roots], { encoding: "utf8" }).trim().split("\n");
    expect(files.length).toBeGreaterThan(50);
    // The one reader is a test, never a module: it proves on a real engine that
    // giving the rights back leaves the restored universe alone (REST-ART-01).
    const proof = "lib/premium-journal/sql-integration.test.ts";
    expect(files).toContain(proof);
    for (const file of files.filter((f) => f !== proof)) expect(readFileSync(join(process.cwd(), file), "utf8"), file).not.toMatch(/artistic[_-]?universe|artistic-catalogue|artistic-choices/i);
  });
});
