import {
  commitPersonSheet,
  writeLegacyFieldText,
  writeLovedThingsFieldText,
  writePersonWordsFieldText,
} from "@/lib/builder/guided-flow/person-sheet-step";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MemorialContent } from "@/types/memorial";
import { FIXTURE_HERO_MEDIA_ID, FIXTURE_PERSON_WORDS, fullAnnouncementWithTraditions } from "./assembly/test-fixtures";
import { commitA03 } from "@/lib/builder/guided-flow/death-notice-step";
import { commitA09 } from "@/lib/builder/guided-flow/traditions-step";
import { commitA16 } from "@/lib/builder/guided-flow/video-step";
import { setSectionVisibility } from "./section-visibility";
import { computePublicationPreview } from "./publication-preview";
import { planRepublication, type RepublicationBasis } from "./republication";
import { republishForOwner } from "./server-republication";

const photo = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const version = { version: "mux-row-a", durationMs: 12_000 };
const replacement = { ...version, version: "mux-row-b" };
const video = { items: [{ id: "v-one", title: "Un souvenir", durationSeconds: 12 }] };
const contributions = { features: { condolences: true, stories: false, photos: true } };
const ready = (row = version) => ({ ...row, status: "ready", playable: true });

function fixture(
  overrides: Partial<RepublicationBasis> = {},
  raw: MemorialContent = fullAnnouncementWithTraditions(),
): RepublicationBasis {
  const initial = { ...raw, contributions } as MemorialContent;
  const first = computePublicationPreview({
    draft: initial, accessLevel: overrides.accessLevel ?? "complet", skin: "intemporel",
  });
  if (!first.ok) throw new Error(first.error.code);
  return {
    open: true, accessLevel: "complet", language: "fr", skin: "intemporel", skinVariant: "light",
    slug: "hommage-test", firstPublishedAt: "2026-11-01", publishedAt: "2026-11-01", revision: 8,
    draft: initial, published: first.projection.content,
    photos: { [FIXTURE_HERO_MEDIA_ID]: "hero" }, latestVideos: {}, publicVideos: {},
    ...overrides,
  };
}

const change = (content: MemorialContent, key: string, value: unknown): MemorialContent =>
  ({ ...content, [key]: value }) as MemorialContent;

/** UX-F — no limit of its own on a chapter: line breaks, a very long word, emoji included. */
const LONG_STORY = `  ${"Elle aimait la mer, le vent et les longues tablées. ".repeat(400)}\n\n${"x".repeat(3000)} 🌊 Fin.`;

describe("republication plan", () => {
  it("UX-F — a very long récit is published again whole, never shortened", () => {
    const basis = fixture();
    let draft = basis.draft;
    for (const write of [writePersonWordsFieldText, writeLovedThingsFieldText, writeLegacyFieldText]) {
      const written = write(draft, LONG_STORY.trim());
      if (!written.ok) throw new Error(written.reason);
      draft = written.content;
    }
    const committed = commitPersonSheet(draft);
    if (!committed.ok) throw new Error(committed.reason);
    for (const accessLevel of ["avis", "complet"] as const) {
      const plan = planRepublication({ ...basis, accessLevel, draft: committed.content });
      expect(plan?.state).toBe("ready");
      for (const key of ["personWords", "lovedThings", "legacy"]) {
        expect((plan!.content as Record<string, unknown>)[key]).toEqual({ text: LONG_STORY.trim() });
      }
    }
  });

  it("detects changes to the récit, a confirmed avis, and confirmed traditions", () => {
    const basis = fixture();
    const raw = basis.draft as Record<string, Record<string, unknown>>;
    const story = change(basis.draft, "personWords", { text: "Un nouveau récit." });
    expect(planRepublication({ ...basis, draft: story })?.state).toBe("ready");
    const notice = commitA03(change(basis.draft, "deathNotice", { ...raw.deathNotice, announcementText: "Avis corrigé." }));
    if (!notice.ok) throw new Error(notice.reason);
    expect(planRepublication({ ...basis, draft: notice.content })?.state).toBe("ready");
    const entries = raw.traditions.entries as Array<Record<string, unknown>>;
    const traditions = commitA09(change(basis.draft, "traditions", {
      entries: [{ ...entries[0], text: "Une tradition enrichie." }, ...entries.slice(1)],
    }));
    if (!traditions.ok) throw new Error(traditions.reason);
    expect(planRepublication({ ...basis, draft: traditions.content })?.state).toBe("ready");
  });

  it("keeps locked fields and A15 even in an unrelated republication, and ignores progress-only edits", () => {
    const basis = fixture();
    let draft = change(basis.draft, "contributions", { features: { condolences: false, stories: true, photos: false } });
    draft = change(draft, "hero", { ...draft.hero, displayName: "Locked" });
    expect(planRepublication({ ...basis, draft, revision: 29 })?.state).toBe("unchanged");
    const updated = planRepublication({ ...basis, draft: change(draft, "personWords", { text: "Récit enrichi." }) });
    expect(updated?.state).toBe("ready");
    expect(updated?.content).toMatchObject({
      hero: basis.published.hero, ceremony: basis.published.ceremony, contributions,
    });
    const hidden = setSectionVisibility(draft, "ceremony", false, "intemporel");
    if (!hidden.ok) throw new Error(hidden.reason);
    expect(planRepublication({ ...basis, draft: hidden.content })?.state).toBe("ready");
  });

  it("binds a private ambiance, Hero and existing ceremony to the publication confirmation", () => {
    const basis = fixture();
    const replacementPhoto = photo(99);
    const hero = { ...basis.draft.hero, shortPhrase: "Toujours avec nous",
      photo: { mediaId: replacementPhoto, crop: { focalX: 0.3, focalY: 0.6, zoom: 1.2 } } };
    const raw = basis.draft as Record<string, Record<string, unknown>>;
    const flows = { ...raw.guidedFlow, A04: { status: "completed", answer: "yes" } };
    const previous = { ...basis.published, guidedFlow: flows, ceremony: { date: "2026-10-02", venueName: "Chapelle" } } as MemorialContent;
    const draft = { ...basis.draft, guidedFlow: flows, hero, ceremony: { date: "2026-10-03", venueName: "Salle" } } as MemorialContent;
    const current = { ...basis, draft, published: previous, skinVariant: "dark", publishedSkinVariant: "light",
      photos: { ...basis.photos, [replacementPhoto]: "hero" } } as RepublicationBasis;
    expect(planRepublication(current)).toMatchObject({
      state: "ready", content: { hero, ceremony: { date: "2026-10-03", venueName: "Salle" } },
    });
    expect(planRepublication({ ...current, skinVariant: "light" })?.digest).not.toBe(planRepublication(current)?.digest);
    expect(previous.hero).not.toEqual(hero);
  });

  it("preserves the public free selection and publishes only changes to selected photos", () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ mediaId: photo(i + 1), caption: null as string | null }));
    const basis = fixture({ accessLevel: "avis" }, { ...fullAnnouncementWithTraditions(), gallery: { items } });
    items.forEach(({ mediaId }) => { basis.photos[mediaId] = "gallery"; });
    const published = change(basis.published, "gallery", { items: items.slice(1) });
    const draft = change(basis.draft, "gallery", { items: [{ ...items[0], caption: "Privée" }, ...items.slice(1)] });
    const current = { ...basis, published, draft };
    expect(planRepublication(current)).toMatchObject({ state: "unchanged", preview: { gallery: { selection: items.slice(1).map((item) => item.mediaId) } } });
    expect(planRepublication(current, items.slice(0, 6).map((item) => item.mediaId))?.state).toBe("ready");
    expect(planRepublication(current, items.map((item) => item.mediaId))).toBeNull();
    const caption = change(draft, "gallery", { items: items.map((item, i) => i === 1 ? { ...item, caption: "Modifiée" } : item) });
    expect(planRepublication({ ...current, draft: caption })?.state).toBe("ready");
    expect(planRepublication({ ...current, open: false })?.state).toBe("closed");
  });

  it("requires owned, ready gallery media when adding a photo", () => {
    const basis = fixture();
    const draft = change(basis.draft, "gallery", { items: [1, 2].map((id) => ({ mediaId: photo(id), caption: "Souvenir" })) });
    const photos = { ...basis.photos, [photo(1)]: "gallery" as const };
    expect(planRepublication({ ...basis, draft, photos })?.state).toBe("mediaUnavailable");
    expect(planRepublication({ ...basis, draft, photos: { ...photos, [photo(2)]: "gallery" } })?.state).toBe("ready");
  });

  it("sees a ready video and a replacement of the same slot as changes, but excludes free and local video", () => {
    const basis = fixture();
    const committed = commitA16(basis.draft, video.items);
    if (!committed.ok) throw new Error(committed.reason);
    const draft = committed.content;
    expect(planRepublication({ ...basis, draft })?.state).toBe("videoUnavailable");
    expect(planRepublication({ ...basis, draft, latestVideos: { "v-one": ready() } })?.state).toBe("ready");
    const old = { ...basis, draft, published: draft, publicVideos: { "v-one": version } };
    expect(planRepublication({ ...old, latestVideos: { "v-one": ready() } })?.state).toBe("unchanged");
    const pending = { ...replacement, status: "processing", playable: false };
    expect(planRepublication({ ...old, latestVideos: { "v-one": pending } })?.state).toBe("waitingForVideo");
    expect(planRepublication({ ...old, latestVideos: { "v-one": { ...pending, status: "rejected" } } })?.state).toBe("videoUnavailable");
    const plan = planRepublication({ ...old, latestVideos: { "v-one": ready(replacement) } });
    expect(plan).toMatchObject({ state: "ready", videoVersions: { "v-one": replacement.version } });
    const otherVersion = planRepublication({ ...old, latestVideos: { "v-one": ready({ ...replacement, version: "mux-row-c" }) } });
    expect(otherVersion?.digest).not.toBe(plan?.digest);
    expect(planRepublication({ ...basis, accessLevel: "avis", draft })?.state).toBe("unchanged");
  });
});

describe("republication service", () => {
  it("commits an Intemporel to Épure switch with the projected Hero and editorial sections", async () => {
    const basis = fixture({ skin: "epure", publishedSkin: "intemporel", skinVariant: "dark" });
    const plan = planRepublication(basis);
    expect(plan?.state).toBe("ready");
    if (!plan) throw new Error("Missing republication plan");
    const rpc = vi.fn().mockResolvedValueOnce({ data: basis, error: null }).mockResolvedValueOnce({ error: null });
    const client = { rpc } as unknown as Pick<SupabaseClient, "rpc">;
    await expect(republishForOwner(client, {
      memorialId: "memorial", ownerId: "owner", revision: basis.revision, digest: plan.digest,
    })).resolves.toBe("republished");
    expect(rpc).toHaveBeenLastCalledWith("commit_memorial_republication_v1", expect.objectContaining({
      p_content: expect.objectContaining({
        hero: basis.draft.hero, deathNotice: basis.draft.deathNotice, ceremony: basis.draft.ceremony,
        personWords: { text: FIXTURE_PERSON_WORDS }, traditions: basis.draft.traditions,
      }),
    }));
  });

  it("uses the server basis, rejects obsolete confirmations and retries on a fresh read", async () => {
    const base = fixture();
    const basis = { ...base, draft: change(base.draft, "personWords", { text: "Nouveau récit." }) };
    const plan = planRepublication(basis)!;
    const input = { memorialId: "memorial", ownerId: "owner", revision: basis.revision, digest: plan.digest };
    const rpc = vi.fn()
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: { ...basis, open: false }, error: null })
      .mockResolvedValueOnce({ data: { ...basis, revision: basis.revision + 1 }, error: null })
      .mockResolvedValueOnce({ data: basis, error: null })
      .mockResolvedValueOnce({ data: null, error: { code: "40001" } })
      .mockResolvedValueOnce({ data: basis, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    const client = { rpc } as unknown as Pick<SupabaseClient, "rpc">;
    await expect(republishForOwner(client, input)).resolves.toBe("access_refused");
    await expect(republishForOwner(client, input)).resolves.toBe("republication_closed");
    await expect(republishForOwner(client, input)).resolves.toBe("preview_outdated");
    await expect(republishForOwner(client, input)).resolves.toBe("preview_outdated");
    await expect(republishForOwner(client, input)).resolves.toBe("republished");
    expect(rpc).toHaveBeenLastCalledWith("commit_memorial_republication_v1", {
      p_memorial_id: "memorial", p_owner_id: "owner", p_basis: basis, p_content: plan.content, p_video_versions: {},
    });
  });
});
