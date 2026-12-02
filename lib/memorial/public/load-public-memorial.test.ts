import { describe, expect, it, vi } from "vitest";
import type { MemorialContent } from "@/types/memorial";

vi.mock("server-only", () => ({}));
const { loadPublicMemorial, publicContentFor } = await import("./load-public-memorial");
const { fullAnnouncementWithTraditions, fullAnnouncementEmptyRecit, FIXTURE_PERSON_WORDS } = await import("@/lib/memorial/assembly/test-fixtures");
const { updateGallery } = await import("@/lib/memorial/gallery-content");
const { projectMemorialPublication } = await import("@/lib/memorial/publication-policy");
const { commitA00 } = await import("@/lib/builder/guided-flow/announcement-choice-step");
const { addTraditionsEntry, commitA09, skipA09, traditionsConfirmationAnswer, updateTraditionsEntry } = await import(
  "@/lib/builder/guided-flow/traditions-step"
);

/**
 * QG 016 / M2 — the public page's single server step: M1 read → public
 * MediaResolver → the existing assembler. Exercised end to end through a
 * fake `rpc` (the database answer) and a fake signer; no real Supabase.
 */

const SLUG = "95bd2601eac8";
const MEMORIAL = "d64ad8ab-0c21-4e16-a0cb-e2e48b28d129";
const HERO = "cc775d61-4412-4e24-a9c3-726fec0995c6";
const G = ["b09b82fc-2b94-400f-b8ba-252682e048b2", "0664b553-f7b8-45ee-9dba-45d8ca882cfe", "a5bd46c5-dd16-4805-8dd3-47f1dd953707"];
const NOT_RETURNED = "e0000000-0000-4000-8000-000000000009";

/** A snapshot built through the real Guided Flow writers, with real-shaped (uuid) media ids. */
function snapshot(galleryIds: readonly string[] = G): MemorialContent {
  const base = fullAnnouncementWithTraditions() as Record<string, unknown>;
  const hero = base.hero as Record<string, unknown>;
  const withHero = { ...base, hero: { ...hero, photo: { ...(hero.photo as Record<string, unknown>), mediaId: HERO } } } as MemorialContent;
  const gallery = updateGallery(withHero, { items: galleryIds.map((mediaId) => ({ mediaId, caption: null })) });
  if (!gallery.ok) throw new Error(`fixture gallery refused: ${gallery.reason}`);
  return gallery.content;
}

function media(ids: readonly string[] = G) {
  return [
    { media_id: HERO, purpose: "hero", storage_path: `${MEMORIAL}/${HERO}/original.webp`, width: 1600, height: 2000 },
    ...ids.map((id) => ({ media_id: id, purpose: "gallery", storage_path: `${MEMORIAL}/${id}/original.jpg`, width: 1600, height: 1200 })),
  ];
}

function row(overrides: Record<string, unknown> = {}) {
  return {
    memorial_id: MEMORIAL,
    slug: SLUG,
    skin: "intemporel",
    skin_variant: "light",
    language: "fr",
    access_level: "avis",
    first_published_at: "2026-11-04T16:55:22.809753+00:00",
    published_at: "2026-11-04T16:55:22.809753+00:00",
    content: snapshot(),
    media: media(),
    ...overrides,
  };
}

function deps(data: unknown, term: unknown = [{ complete_until: null }]) {
  const rpc = vi.fn(async (name: string) => ({
    data: name === "read_public_media_term_v1" ? term : data,
    error: null,
  }));
  const from = vi.fn(() => {
    throw new Error("the public loader must not read any table");
  });
  const sign = vi.fn(async (path: string) => `https://storage.test/object/sign/memorial-media/${path}?token=signed`);
  return { rpc, from, sign, deps: { client: { rpc, from, storage: {} } as never, sign } };
}

describe("loadPublicMemorial", () => {
  it("a published, visible memorial assembles from its snapshot with the real renderers", async () => {
    const fake = deps([row()]);
    const view = await loadPublicMemorial(SLUG, fake.deps);
    expect(view.status).toBe("ready");
    if (view.status !== "ready") return;
    const ids = view.assembled.sections.map((section) => section.sectionId);
    expect(ids[0]).toBe("hero");
    expect(ids).toContain("gallery");
    expect(view.assembled.skinVariant).toBe("light");
    expect(view.assembled.language).toBe("fr");
    expect(view.memorialId).toBe(MEMORIAL);
    expect(fake.rpc).toHaveBeenCalledWith("read_public_memorial_v1", { p_slug: SLUG });
    expect(fake.from).not.toHaveBeenCalled();
  });

  it("unknown / unpublished / withdrawn / expired (zero rows) is unavailable, without signing anything", async () => {
    const fake = deps([]);
    expect(await loadPublicMemorial(SLUG, fake.deps)).toEqual({ status: "unavailable" });
    expect(fake.sign).not.toHaveBeenCalled();
  });

  it.each(["avis", "complet"])("withholds %s snapshot photos when authorization closes between the read and signing", async (accessLevel) => {
    const fake = deps([row({ access_level: accessLevel })], []);
    expect(await loadPublicMemorial(SLUG, fake.deps)).toEqual({ status: "unavailable" });
    expect(fake.rpc).toHaveBeenCalledWith("read_public_media_term_v1", { p_slug: SLUG });
    expect(fake.sign).not.toHaveBeenCalled();
  });

  it("a malformed slug is unavailable without any database call", async () => {
    const fake = deps([row()]);
    expect(await loadPublicMemorial("jeanne-test-s1", fake.deps)).toEqual({ status: "unavailable" });
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("renders the SNAPSHOT given by the database, never anything else (no draft is ever read)", async () => {
    const content = snapshot();
    const hero = content.hero as Record<string, unknown>;
    const published = { ...content, hero: { ...hero, displayName: "Nom publié" } } as MemorialContent;
    const fake = deps([row({ content: published })]);
    const view = await loadPublicMemorial(SLUG, fake.deps);
    expect(view.status).toBe("ready");
    if (view.status !== "ready") return;
    expect(JSON.stringify(view.assembled.sections[0].props)).toContain("Nom publié");
    expect(fake.from).not.toHaveBeenCalled();
  });

  it("only the photographs the database returned are signed; a gallery id it did not return is never resolved", async () => {
    const fake = deps([row({ content: snapshot([...G, NOT_RETURNED]), media: media(G) })]);
    const view = await loadPublicMemorial(SLUG, fake.deps);
    expect(view.status).toBe("ready");
    const signedPaths = fake.sign.mock.calls.map(([path]) => path);
    expect(signedPaths.some((path) => path.includes(NOT_RETURNED))).toBe(false);
    expect(signedPaths).toContain(`${MEMORIAL}/${HERO}/original.webp`);
    if (view.status !== "ready") return;
    expect(JSON.stringify(view.assembled)).not.toContain(NOT_RETURNED + "/original");
  });

  it("no storage path leaves the server: the assembled memorial carries only signed URLs", async () => {
    const fake = deps([row()]);
    const view = await loadPublicMemorial(SLUG, fake.deps);
    expect(view.status).toBe("ready");
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain("storagePath");
    expect(serialized).not.toContain("storage_path");
    for (const entry of media()) {
      // The path may only appear inside a signed URL (…/object/sign/memorial-media/<path>?token=…), never bare.
      const bare = serialized.split(entry.storage_path).length - 1;
      const signed = serialized.split(`memorial-media/${entry.storage_path}?token=signed`).length - 1;
      expect(bare).toBe(signed);
    }
  });

  it("the Hero photo missing from what the database returned makes the whole memorial unavailable (QG D1)", async () => {
    const fake = deps([row({ media: media(G).filter((entry) => entry.purpose !== "hero") })]);
    expect(await loadPublicMemorial(SLUG, fake.deps)).toEqual({ status: "unavailable" });
  });

  it.each([
    ["Light", "light"],
    ["Dark", "dark"],
  ])("keeps the memorial's own %s variant", async (_label, variant) => {
    const fake = deps([row({ skin_variant: variant })]);
    const view = await loadPublicMemorial(SLUG, fake.deps);
    expect(view.status === "ready" && view.assembled.skinVariant).toBe(variant);
  });

  it.each([
    ["a missing variant", { skin_variant: null }],
    ["an unknown variant", { skin_variant: "sepia" }],
    ["a missing language", { language: null }],
    ["an unknown language", { language: "de" }],
    ["an unknown access level", { access_level: "premium" }],
    ["an unknown skin", { skin: "occidental" }],
  ])("fails closed on %s", async (_label, overrides) => {
    const fake = deps([row(overrides)]);
    expect(await loadPublicMemorial(SLUG, fake.deps)).toEqual({ status: "unavailable" });
  });

  it("a database error propagates (an infrastructure failure, not a 404)", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: "down" } });
    await expect(loadPublicMemorial(SLUG, { client: { rpc, storage: {} } as never, sign: vi.fn() })).rejects.toThrow();
  });
});

describe("publicContentFor (offer defence in depth)", () => {
  const premium = {
    hero: { displayName: "X" },
    gallery: { items: [] },
    video: { url: "https://video.test/secret" },
    testimonials: { items: ["t"] },
    memoryMessage: { text: "m" },
    condolences: { items: ["c"] },
    story: { text: "s" },
    symbolicOfferings: { enabled: true },
    personWords: { text: "p" },
  } as unknown as MemorialContent;

  it("an avis keeps only the keys an avis snapshot may hold: no video, no premium section", () => {
    const kept = publicContentFor(premium, "avis") as Record<string, unknown>;
    expect(Object.keys(kept).sort()).toEqual(["gallery", "hero", "personWords"]);
    expect(JSON.stringify(kept)).not.toContain("video.test");
  });

  it("a complet keeps its snapshot as published", () => {
    expect(publicContentFor(premium, "complet")).toBe(premium);
  });

  it("an unknown access level renders nothing", () => {
    expect(publicContentFor(premium, "gratuit")).toBeNull();
    expect(publicContentFor(premium, null)).toBeNull();
  });

  it("an avis with a video key in its snapshot never reaches the assembler with it", async () => {
    const withVideo = { ...snapshot(), video: { url: "https://video.test/secret" } } as MemorialContent;
    const fake = deps([row({ content: withVideo })]);
    const view = await loadPublicMemorial(SLUG, fake.deps);
    expect(view.status).toBe("ready");
    expect(JSON.stringify(view)).not.toContain("video.test");
  });
});

// ---------------------------------------------------------------------
// QG 016 — Récit de vie on the public page, per offer
// ---------------------------------------------------------------------

/** Same snapshot shape, but the family PASSED the A10–A12 sheet (all three matters empty). */
function passedSheetSnapshot(): MemorialContent {
  const base = fullAnnouncementEmptyRecit() as Record<string, unknown>;
  const hero = base.hero as Record<string, unknown>;
  const withHero = { ...base, hero: { ...hero, photo: { ...(hero.photo as Record<string, unknown>), mediaId: HERO } } } as MemorialContent;
  const gallery = updateGallery(withHero, { items: G.map((mediaId) => ({ mediaId, caption: null })) });
  if (!gallery.ok) throw new Error(`fixture gallery refused: ${gallery.reason}`);
  return gallery.content;
}

async function publicSections(overrides: Record<string, unknown>) {
  const view = await loadPublicMemorial(SLUG, deps([row(overrides)]).deps);
  if (view.status !== "ready") throw new Error(`unexpected ${view.status}`);
  return view.assembled.sections;
}

describe("QG 016 — Récit de vie on the public page", () => {
  it("complet: a Récit the family wrote is published and rendered (V2), with the family's own text", async () => {
    const sections = await publicSections({ access_level: "complet" });
    const story = sections.find((section) => section.sectionId === "story");
    expect(story?.rendererKey).toBe("RecitDeVieV2");
    expect(JSON.stringify(story?.props)).toContain(FIXTURE_PERSON_WORDS);
  });

  it("complet: a PASSED sheet shows no Récit at all (no artificial section)", async () => {
    const sections = await publicSections({ access_level: "complet", content: passedSheetSnapshot() });
    expect(sections.map((section) => section.sectionId)).not.toContain("story");
    expect(sections[0]?.sectionId).toBe("hero");
  });

  it("avis: a PASSED sheet shows no Récit at all (the S2 case)", async () => {
    const sections = await publicSections({ access_level: "avis", content: passedSheetSnapshot() });
    expect(sections.map((section) => section.sectionId)).not.toContain("story");
    expect(sections.map((section) => section.sectionId)).toContain("gallery");
  });

  it("avis: a WRITTEN Récit is still published — the free offer's editorial scope is avis_snapshot_keys (litige L09), unchanged here", async () => {
    const sections = await publicSections({ access_level: "avis" });
    expect(sections.map((section) => section.sectionId)).toContain("story");
  });
});

// ---------------------------------------------------------------------
// QG 016 — Offrandes symboliques on the public page
// ---------------------------------------------------------------------

describe("QG 016 — Offrandes symboliques on the public page", () => {
  it.each(["avis", "complet"] as const)("%s: included by default, after the Galerie (Galerie → Offrandes → Contributions)", async (access_level) => {
    const ids = (await publicSections({ access_level })).map((section) => section.sectionId);
    expect(ids).toContain("symbolicOfferings");
    expect(ids.indexOf("symbolicOfferings")).toBe(ids.indexOf("gallery") + 1);
    expect(ids.at(-1)).toBe("symbolicOfferings");
  });

  it.each(["avis", "complet"] as const)("%s: a family that disabled them (published copy) gets no Offrandes on the page", async (access_level) => {
    const content = { ...snapshot(), presentation: { hiddenSections: ["symbolicOfferings"] } } as MemorialContent;
    const ids = (await publicSections({ access_level, content })).map((section) => section.sectionId);
    expect(ids).not.toContain("symbolicOfferings");
    expect(ids).toContain("gallery");
  });
});

/**
 * Chef 03 / O03 — « Traditions & repères » became independent of A00 in
 * the Builder. The public page recomposes its snapshot with the CURRENT
 * rules, so a memorial published BEFORE O03 with A00 ≠ "yes" — whose
 * snapshot may well carry repères that were never shown — must look
 * exactly as it did: no Traditions appear by themselves.
 */
describe("Chef 03 / O03 — no retroactive Traditions on an already published memorial", () => {
  function publishedSnapshot(a00: object, a09: object): MemorialContent {
    const content = snapshot() as Record<string, unknown>;
    return { ...content, guidedFlow: { ...(content.guidedFlow as object), A00: a00, A09: a09 } } as MemorialContent;
  }
  async function sectionIds(content: MemorialContent, access = "complet") {
    const view = await loadPublicMemorial(SLUG, deps([row({ content, access_level: access })]).deps);
    expect(view.status).toBe("ready");
    if (view.status !== "ready") return [];
    return view.assembled.sections.map((section) => section.sectionId);
  }

  it.each([
    ["no", { status: "completed", answer: "no" }],
    ["later", { status: "skipped", answer: "later" }],
  ] as const)("a pre-O03 snapshot (A00 = %s, repères present, A09 unmarked) still shows no Traditions", async (_label, a00) => {
    for (const a09 of [{ status: "completed" }, { status: "skipped" }]) {
      for (const access of ["avis", "complet"]) {
        const content = publishedSnapshot(a00, a09);
        expect((content as { traditions: { entries: unknown[] } }).traditions.entries.length).toBeGreaterThan(0);
        const ids = await sectionIds(content, access);
        expect(ids).toContain("hero");
        expect(ids).not.toContain("traditions");
      }
    }
  });

  it("a pre-O03 snapshot with A00 = yes is unchanged: its Traditions stay shown", async () => {
    const ids = await sectionIds(publishedSnapshot({ status: "completed", answer: "yes" }, { status: "completed" }));
    expect(ids).toContain("traditions");
  });

  it("a snapshot published after an explicit O03 confirmation shows Traditions, whatever A00", async () => {
    const answer = traditionsConfirmationAnswer(snapshot());
    const ids = await sectionIds(publishedSnapshot({ status: "completed", answer: "no" }, { status: "completed", answer }));
    expect(ids).toContain("traditions");
  });

  it("a snapshot whose confirmation does not match its repères (forged or stale) shows no Traditions", async () => {
    for (const answer of ["independent", "independent:00000000"]) {
      const ids = await sectionIds(publishedSnapshot({ status: "completed", answer: "no" }, { status: "completed", answer }));
      expect(ids).not.toContain("traditions");
    }
  });
});

describe("Chef 03 / O03 — draft → publication → public page, end to end", () => {
  const ENTRY = { id: "t-e2e", origin: "custom", suggestionId: null, title: null, text: "Un repère fictif." } as const;
  const okc = (result: { ok: true; content: MemorialContent } | { ok: false; reason: unknown }) => {
    if (!result.ok) throw new Error(`fixture refused: ${String(result.reason)}`);
    return result.content;
  };
  async function publishedSections(draft: MemorialContent) {
    const projection = projectMemorialPublication({ draft, accessLevel: "complet", skin: "intemporel" });
    if (!projection.ok) throw new Error(`projection refused: ${projection.error.code}`);
    const view = await loadPublicMemorial(SLUG, deps([row({ content: projection.projection.content, access_level: "complet" })]).deps);
    expect(view.status).toBe("ready");
    return view.status === "ready" ? view.assembled.sections.map((section) => section.sectionId) : [];
  }

  /** A draft whose A09 was never treated under O03 (its repères kept,
   * its A09 record removed): what an unconfirmed family has. */
  function unconfirmed(a00: "no" | "later"): MemorialContent {
    const content = okc(commitA00(snapshot(), a00)) as Record<string, unknown>;
    const { A09: _ignored, ...guidedFlow } = content.guidedFlow as Record<string, unknown>;
    void _ignored;
    return { ...content, guidedFlow } as MemorialContent;
  }

  it.each(["no", "later"] as const)("A00 = %s, repères added then « Passer cette étape »: published without Traditions", async (a00) => {
    const draft = okc(skipA09(okc(addTraditionsEntry(unconfirmed(a00), { ...ENTRY }))));
    expect((draft as { guidedFlow: { A09: unknown } }).guidedFlow.A09).toEqual({ status: "skipped" });
    expect(await publishedSections(draft)).not.toContain("traditions");
  });

  it.each(["no", "later"] as const)("A00 = %s, repères present, A09 never treated: published without Traditions", async (a00) => {
    expect(await publishedSections(okc(addTraditionsEntry(unconfirmed(a00), { ...ENTRY })))).not.toContain("traditions");
  });

  it("A00 = no, the repères confirmed with « Continuer »: published with Traditions", async () => {
    const draft = okc(commitA09(okc(addTraditionsEntry(unconfirmed("no"), { ...ENTRY }))));
    expect(await publishedSections(draft)).toContain("traditions");
  });

  it("A00 = later, confirmed, then passed during a later revision without changes: the confirmation is kept", async () => {
    const confirmed = okc(commitA09(okc(addTraditionsEntry(unconfirmed("later"), { ...ENTRY }))));
    expect(await publishedSections(okc(skipA09(confirmed)))).toContain("traditions");
  });

  it.each(["added", "edited"] as const)(
    "A00 = no, confirmed, then a repère %s and « Passer »: a NEW publication excludes Traditions; « Continuer » brings it back",
    async (change) => {
      const confirmed = okc(commitA09(okc(addTraditionsEntry(unconfirmed("no"), { ...ENTRY }))));
      const changed =
        change === "added"
          ? okc(addTraditionsEntry(confirmed, { ...ENTRY, id: "t-e2e-2", text: "Un repère ajouté sans confirmer." }))
          : okc(updateTraditionsEntry(confirmed, ENTRY.id, { text: "Modifié sans confirmer." }));
      const passed = okc(skipA09(changed));
      expect(await publishedSections(passed)).not.toContain("traditions");
      expect(await publishedSections(okc(commitA09(passed)))).toContain("traditions");
    },
  );

  it("an already published page keeps its confirmed Traditions while the draft changes unconfirmed — until an explicit republication", async () => {
    const confirmed = okc(commitA09(okc(addTraditionsEntry(unconfirmed("no"), { ...ENTRY }))));
    const projection = projectMemorialPublication({ draft: confirmed, accessLevel: "complet", skin: "intemporel" });
    if (!projection.ok) throw new Error("projection refused");
    const publishedContent = projection.projection.content;

    // The family then changes a repère and passes, without confirming.
    const draftAfter = okc(skipA09(okc(updateTraditionsEntry(confirmed, ENTRY.id, { text: "Modifié sans confirmer." }))));
    expect(draftAfter).not.toEqual(confirmed);

    // The public page reads only its snapshot: Traditions is still there, unchanged.
    const view = await loadPublicMemorial(SLUG, deps([row({ content: publishedContent, access_level: "complet" })]).deps);
    expect(view.status).toBe("ready");
    if (view.status !== "ready") return;
    const traditionsSection = view.assembled.sections.find((section) => section.sectionId === "traditions");
    expect(traditionsSection).toBeDefined();
    expect(JSON.stringify(traditionsSection)).toContain(ENTRY.text);
    expect(JSON.stringify(traditionsSection)).not.toContain("Modifié sans confirmer.");
  });
});

