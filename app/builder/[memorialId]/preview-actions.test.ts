import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { MemorialContent, StoredMemorialConfig } from "@/types/memorial";
import type { MediaResolver } from "@/lib/memorial/assembly/media-resolver";
import { computePublicationPreview } from "@/lib/memorial/publication-preview";
import {
  FIXTURE_HERO_MEDIA_ID,
  FIXTURE_READ_URL,
  fullAnnouncement,
  fullAnnouncementWithTraditions,
  throughA02,
} from "@/lib/memorial/assembly/test-fixtures";

/**
 * Étape 3 — the Preview's one read. Everything around the database is
 * mocked; the Guided Flow rules, the composition and the assembler are
 * the REAL ones, run on real fixture content.
 */

const { getHeritageActor, authorizeMemorialForRequest } = vi.hoisted(() => ({
  getHeritageActor: vi.fn(),
  authorizeMemorialForRequest: vi.fn(),
}));
vi.mock("@/lib/auth/heritage-session", () => ({ getHeritageActor, authorizeMemorialForRequest }));

const { createServerSupabaseClient } = vi.hoisted(() => ({
  createServerSupabaseClient: vi.fn(() => Promise.resolve({ fake: "supabase" })),
}));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient }));

const { createServiceRoleSupabaseClient } = vi.hoisted(() => ({
  createServiceRoleSupabaseClient: vi.fn(() => ({ fake: "service-role" })),
}));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));
// T2-UX (UX-10) — the public slug shape comes from the server-only public reader.
vi.mock("server-only", () => ({}));

const { SupabaseMemorialConfigRepository } = vi.hoisted(() => ({
  SupabaseMemorialConfigRepository: vi.fn(function (this: Record<string, unknown>) {
    this.kind = "config";
  }),
}));
vi.mock("@/lib/adapters/supabase/memorial-config-repository", () => ({ SupabaseMemorialConfigRepository }));

const { SupabaseDraftRepository, saveDraftContent } = vi.hoisted(() => {
  const saveDraftContent = vi.fn();
  return {
    saveDraftContent,
    SupabaseDraftRepository: vi.fn(function (this: Record<string, unknown>) {
      this.kind = "draft";
      this.saveDraftContent = saveDraftContent;
    }),
  };
});
vi.mock("@/lib/adapters/supabase/draft-repository", () => ({ SupabaseDraftRepository }));

// QG 008 Lot 3 — the Preview reads through the publication repository (the
// same read « Publier » uses), so both compute the same fingerprint.
const { loadPublicationSnapshot, createSupabaseMemorialPublicationRepository } = vi.hoisted(() => {
  const loadPublicationSnapshot = vi.fn();
  return {
    loadPublicationSnapshot,
    createSupabaseMemorialPublicationRepository: vi.fn(() => ({ load: loadPublicationSnapshot })),
  };
});
vi.mock("@/lib/adapters/supabase/memorial-publication-repository", () => ({ createSupabaseMemorialPublicationRepository }));

const { readFreePublicationStatus, SupabaseOwnerFreePublicationStatusRepository } = vi.hoisted(() => {
  const readFreePublicationStatus = vi.fn();
  return {
    readFreePublicationStatus,
    SupabaseOwnerFreePublicationStatusRepository: vi.fn(function (this: Record<string, unknown>) {
      this.read = readFreePublicationStatus;
    }),
  };
});
vi.mock("@/lib/adapters/supabase/owner-free-publication-status-repository", () => ({
  SupabaseOwnerFreePublicationStatusRepository,
}));

const { createServerMediaEngineDeps } = vi.hoisted(() => ({
  createServerMediaEngineDeps: vi.fn(() => ({ fake: "media-engine-deps" })),
}));
vi.mock("@/lib/media/server-media-engine", () => ({ createServerMediaEngineDeps }));

const { createOwnerDraftMediaResolver, resolverCalls } = vi.hoisted(() => {
  const resolverCalls: unknown[] = [];
  return {
    resolverCalls,
    createOwnerDraftMediaResolver: vi.fn(),
  };
});
// 10-B3-B — the Preview resolves through the GROUPED owner resolver; the
// mock keeps its historical name so every assertion below still applies.
vi.mock("@/lib/memorial/assembly/owner-draft-batch-resolver", () => ({ createOwnerDraftBatchResolver: createOwnerDraftMediaResolver }));

// 13-L6 R11 — la lecture publique des contributions (serveur) est simulée.
const { loadPublicContributionsInitial } = vi.hoisted(() => ({ loadPublicContributionsInitial: vi.fn() }));
vi.mock("@/lib/memorial/contributions/visitor-contributions", () => ({ loadPublicContributionsInitial }));
vi.mock("@/lib/memorial/contributions/server-contributions", () => ({ createPublicContributionReadDeps: vi.fn(() => ({})) }));
vi.mock("@/config/contributions-deposit-readiness", () => ({ CONTRIBUTIONS_DEPOSIT_PUBLIC_READY: true }));
const { loadMemorialPreviewAction } = await import("./preview-actions");

const OWNER_ACTOR = { audience: "owner", identity: { id: "auth-a" }, owner: { id: "owner-a" }, isHeritageAdmin: false };

const MEMORIAL: StoredMemorialConfig = {
  id: "authorized-id",
  ownerId: "owner-a",
  entitlementId: "entitlement-a",
  memorialType: "person",
  editorialContext: "announcement",
  skin: "intemporel",
  skinVariant: "light",
  language: "fr",
  enabledSections: [],
  status: "draft",
  slug: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function resumable(
  content: MemorialContent,
  memorial: Partial<StoredMemorialConfig> = {},
  publication: { status?: string; firstPublishedAt?: string | null; accessLevel?: string; revision?: number; slug?: string | null } = {},
) {
  const config = { ...MEMORIAL, ...memorial };
  loadPublicationSnapshot.mockResolvedValue({
    status: publication.status ?? "draft",
    firstPublishedAt: publication.firstPublishedAt ?? null,
    language: config.language,
    skin: config.skin,
    skinVariant: config.skinVariant,
    slug: publication.slug === undefined ? "jeanne-martin" : publication.slug,
    accessLevel: publication.accessLevel ?? "complet",
    draft: { content, updatedAt: "2026-01-01T00:00:00.000Z", revision: publication.revision ?? 3 },
  });
}

function resolverAnswering(answer: (mediaId: string) => { mediaId: string; readUrl: string; width?: number; height?: number } | null) {
  createOwnerDraftMediaResolver.mockImplementation(() => {
    const resolve: MediaResolver = async (request) => {
      resolverCalls.push(request);
      return answer(request.mediaId);
    };
    return resolve;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resolverCalls.length = 0;
  getHeritageActor.mockResolvedValue(OWNER_ACTOR);
  authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: "authorized-id" });
  readFreePublicationStatus.mockResolvedValue({
    status: "window_open",
    windowUntil: "2026-11-25T10:00:00Z",
    activeFreeDrafts: 1,
    maxFreeDrafts: 3,
  });
  resolverAnswering((mediaId) => ({ mediaId, readUrl: FIXTURE_READ_URL }));
});

describe("loadMemorialPreviewAction — access", () => {
  it("takes the memorial id and an untrusted gallery choice only — never any content from the client", () => {
    expect(loadMemorialPreviewAction.length).toBe(2);
  });

  it("refuses opaquely when access is not granted, reading nothing", async () => {
    authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });
    await expect(loadMemorialPreviewAction("claimed-id")).rejects.toThrow("Preview refused.");
    expect(loadPublicationSnapshot).not.toHaveBeenCalled();
    expect(createOwnerDraftMediaResolver).not.toHaveBeenCalled();
  });
});

describe("loadMemorialPreviewAction — the saved draft, assembled for real", () => {
  it.each(["light", "dark"] as const)("previews a published Intemporel %s memorial switched to Épure", async (skinVariant) => {
    const draft = fullAnnouncementWithTraditions();
    const firstPublishedAt = "2026-11-01T00:00:00Z";
    resumable(draft, { skin: "epure", skinVariant }, { status: "published", firstPublishedAt });
    const first = computePublicationPreview({ draft, accessLevel: "complet", skin: "intemporel" });
    if (!first.ok) throw new Error(first.error.code);
    const rpc = vi.fn().mockResolvedValue({ error: null, data: {
      revision: 3, accessLevel: "complet", skin: "epure", skinVariant, language: "fr", draft,
      published: first.projection.content, publishedSkin: "intemporel", publishedSkinVariant: skinVariant,
      open: true, slug: "jeanne-martin", firstPublishedAt, publishedAt: firstPublishedAt,
      photos: { [FIXTURE_HERO_MEDIA_ID]: "hero" }, latestVideos: {}, publicVideos: {},
    } });
    createServiceRoleSupabaseClient.mockReturnValueOnce({ rpc } as never);

    const result = await loadMemorialPreviewAction("claimed-id");
    expect(rpc).toHaveBeenCalledWith("read_memorial_republication_v1", expect.any(Object));
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.assembled.sections.map(({ rendererKey }) => rendererKey))
      .toEqual(["HeroEpure", "DeathNoticeEpure", "CeremonyEpure", "RecitDeVieEpure", "TraditionsEpure", "SymbolicOfferingsV1Section"]);
    expect(result.assembled.sections[0]?.props).toMatchObject({ photo: { readUrl: FIXTURE_READ_URL } });
    expect(result.publication?.republication).toBe("ready");
  });

  it("re-reads the draft for the AUTHORIZED id and returns the real assembled Memorial", async () => {
    const content = fullAnnouncement();
    resumable(content);

    const result = await loadMemorialPreviewAction("claimed-id");

    expect(authorizeMemorialForRequest).toHaveBeenCalledWith("claimed-id");
    expect(loadPublicationSnapshot).toHaveBeenCalledWith("authorized-id");
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    expect(result.assembled.status).toBe("assembled");
    expect(result.assembled.sections.map((s) => s.sectionId)).toEqual(["hero", "deathNotice", "ceremony", "story", "symbolicOfferings"]);
    const hero = result.assembled.sections.find((s) => s.rendererKey === "HeroIntemporel");
    expect(hero?.props).toMatchObject({ photo: { readUrl: FIXTURE_READ_URL }, language: "fr", skinVariant: "light" });
  });

  it("resolves the Hero photo through the Owner/draft resolver built for this actor and the authorized id", async () => {
    resumable(fullAnnouncement());
    await loadMemorialPreviewAction("claimed-id");
    expect(createOwnerDraftMediaResolver).toHaveBeenCalledWith({ fake: "media-engine-deps" }, OWNER_ACTOR, "authorized-id", { deferGalleryAfter: 60 });
    expect(resolverCalls).toEqual([{ mediaId: FIXTURE_HERO_MEDIA_ID, purpose: "hero" }]);
  });

  it("each call reads and resolves afresh — nothing is cached", async () => {
    resumable(fullAnnouncement());
    await loadMemorialPreviewAction("claimed-id");
    await loadMemorialPreviewAction("claimed-id");
    expect(loadPublicationSnapshot).toHaveBeenCalledTimes(2);
    expect(createOwnerDraftMediaResolver).toHaveBeenCalledTimes(2);
    expect(resolverCalls).toHaveLength(2);
  });

  it("progression: after T08 only the Hero", async () => {
    resumable(throughA02());
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.assembled.sections.map((s) => s.sectionId)).toEqual(["hero", "symbolicOfferings"]);
  });

  it("B02-L2 — a memorial with no editorial context (every new draft) gets its Preview too", async () => {
    resumable(fullAnnouncement(), { editorialContext: null }, { accessLevel: "avis" });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.assembled.sections.map((s) => s.sectionId)).toEqual([
      "hero",
      "deathNotice",
      "ceremony",
      "story",
      "symbolicOfferings",
    ]);
  });

  it("B02-L2 — A00 = no: the Preview never shows the Avis, the written notice stays in the draft", async () => {
    const content = fullAnnouncement();
    const noNotice = {
      ...content,
      guidedFlow: { ...(content as { guidedFlow: object }).guidedFlow, A00: { status: "completed", answer: "no" } },
    } as MemorialContent;
    resumable(noNotice);
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.assembled.sections.map((s) => s.sectionId)).toEqual([
      "hero",
      "ceremony",
      "story",
      "symbolicOfferings",
    ]);
    expect(saveDraftContent).not.toHaveBeenCalled();
  });

  it("never writes: no draft save", async () => {
    resumable(fullAnnouncement());
    await loadMemorialPreviewAction("claimed-id");
    expect(saveDraftContent).not.toHaveBeenCalled();
  });
});

describe("loadMemorialPreviewAction — fail closed", () => {
  it("before T08 → locked, nothing assembled, no media resolved", async () => {
    resumable({});
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "locked" });
    expect(createOwnerDraftMediaResolver).not.toHaveBeenCalled();
  });

  it("no language → locked", async () => {
    resumable(fullAnnouncement(), { language: null });
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "locked" });
  });

  it("an invalid stored skin variant → unavailable", async () => {
    resumable(fullAnnouncement(), { skinVariant: "sepia" as StoredMemorialConfig["skinVariant"] });
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "unavailable" });
  });

  it.each(["musulman", "juif", "hindou"] as const)("a %s memorial → unavailable, never an Intemporel fallback", async (skin) => {
    resumable(fullAnnouncement(), { skin });
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "unavailable" });
  });

  it("QG 008 Lot 3 (E1): the Hero photo cannot be resolved (missing, not ready, not this owner's) → hero_photo_required, no Memorial payload at all", async () => {
    resolverAnswering(() => null);
    resumable(fullAnnouncement());
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "hero_photo_required" });
  });

  it("a failing read → unavailable", async () => {
    loadPublicationSnapshot.mockRejectedValue(new Error("db down"));
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "unavailable" });
  });

  it("no memorial (or not readable under RLS) → unavailable", async () => {
    loadPublicationSnapshot.mockResolvedValue(null);
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "unavailable" });
  });
});

describe("loadMemorialPreviewAction — read-only by construction", () => {
  const CODE = readFileSync(path.resolve(import.meta.dirname, "preview-actions.ts"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

  it("never reconciles, saves, revalidates, refreshes or navigates", () => {
    expect(CODE).not.toMatch(/reconcileHeroMedia|saveDraft|revalidate|refresh\(|redirect\(|next\/cache|next\/navigation/);
  });

  it("never builds the Preview from anything but assembleMemorial + the Owner/draft resolver", () => {
    expect(CODE).toMatch(/assembleMemorial\(/);
    expect(CODE).toMatch(/createOwnerDraftBatchResolver\(/);
    expect(CODE).not.toMatch(/\bMemorialPreview\b|demo-memorials|qg-runtime-demo|composeMemorial/);
  });
});

describe("loadMemorialPreviewAction — QG 008 Lot 3: exactly what « Publier » would publish", () => {
  const galleryId = (n: number) => `5e0c2a4b-1f3d-4e6a-8b7c-${String(n).padStart(12, "0")}`;
  const withGallery = (count: number) =>
    ({
      ...fullAnnouncement(),
      gallery: { items: Array.from({ length: count }, (_, i) => ({ mediaId: galleryId(i + 1), caption: null })) },
    }) as MemorialContent;
  /** The photographs the Preview hands the A13 Gallery (and so its Full Album), in order. */
  const previewGalleryIds = (result: Awaited<ReturnType<typeof loadMemorialPreviewAction>>) => {
    if (result.status !== "ready") return null;
    const gallery = result.assembled.sections.find((s) => s.rendererKey === "GalleryIntemporel");
    return gallery?.rendererKey === "GalleryIntemporel" ? gallery.props.media.map((m) => m.mediaId) : null;
  };
  const sized = () => resolverAnswering((mediaId) => ({ mediaId, readUrl: `https://storage.test/signed/${mediaId}`, width: 1200, height: 1600 }));

  it("counts only the other active free drafts for the account warning", async () => {
    resumable(fullAnnouncement(), {}, { accessLevel: "avis" });
    readFreePublicationStatus.mockResolvedValue({
      status: "window_open",
      windowUntil: "2026-11-25T10:00:00Z",
      activeFreeDrafts: 2,
      maxFreeDrafts: 3,
    });

    const result = await loadMemorialPreviewAction("claimed-id");

    expect(result.status === "ready" && result.publication?.otherActiveFreeDrafts).toBe(1);
    expect(createServiceRoleSupabaseClient).toHaveBeenCalledTimes(1);
    expect(SupabaseOwnerFreePublicationStatusRepository).toHaveBeenCalledWith({ fake: "service-role" });
    expect(readFreePublicationStatus).toHaveBeenCalledWith("owner-a");
  });

  it("fails closed when the official account status is unavailable", async () => {
    resumable(fullAnnouncement(), {}, { accessLevel: "avis" });
    readFreePublicationStatus.mockResolvedValue({ status: "unknown" });

    await expect(loadMemorialPreviewAction("claimed-id")).resolves.toEqual({ status: "unavailable" });
  });

  it("describes a publishable first publication: revision, stored level, fingerprint", async () => {
    resumable(fullAnnouncement(), {}, { accessLevel: "avis", revision: 9 });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.publication).toMatchObject({
      revision: 9,
      accessLevel: "avis",
      readiness: "publishable",
      gallery: { total: 0, limit: 6, selection: undefined, choices: [] },
      premiumSections: [],
    });
    expect(result.status === "ready" && result.publication?.digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("avis with 7 photos (10-A): the Preview SHOWS all seven prepared; the six first are PROPOSED for publication, all seven to choose from", async () => {
    resolverAnswering((mediaId) => ({ mediaId, readUrl: `https://storage.test/signed/${mediaId}`, width: 1200, height: 1600 }));
    resumable(withGallery(7), {}, { accessLevel: "avis" });
    const result = await loadMemorialPreviewAction("claimed-id");
    if (result.status !== "ready") throw new Error("not ready");
    expect(result.publication?.gallery).toMatchObject({ total: 7, limit: 6, proposed: true, selection: [1, 2, 3, 4, 5, 6].map(galleryId) });
    expect(result.publication?.gallery.choices.map((c) => c.mediaId)).toEqual([1, 2, 3, 4, 5, 6, 7].map(galleryId));
    expect(result.publication?.gallery.choices.map((c) => c.readUrl)).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `https://storage.test/signed/${galleryId(n)}`));
    expect(previewGalleryIds(result)).toEqual([1, 2, 3, 4, 5, 6, 7].map(galleryId));
  });

  it("10-A — the Preview's extra photographs never reach the fingerprint: it is the one « Publier » recomputes from the six proposed", async () => {
    sized();
    resumable(withGallery(8), {}, { accessLevel: "avis" });
    const result = await loadMemorialPreviewAction("claimed-id");
    if (result.status !== "ready") throw new Error("not ready");
    const publishedSix = computePublicationPreview({ draft: withGallery(8), accessLevel: "avis", skin: "intemporel", requestedSelection: [1, 2, 3, 4, 5, 6].map(galleryId) });
    expect(publishedSix.ok && publishedSix.digest).toBe(result.publication?.digest);
    expect(previewGalleryIds(result)).toHaveLength(8);
  });

  it("10-A — private media: every gallery photograph of the Preview comes from the Owner/draft resolver of THIS owner and memorial", async () => {
    resolverAnswering((mediaId) => ({ mediaId, readUrl: `https://storage.test/signed/${mediaId}`, width: 1200, height: 1600 }));
    resumable(withGallery(8), {}, { accessLevel: "avis" });
    const result = await loadMemorialPreviewAction("claimed-id");
    if (result.status !== "ready") throw new Error("not ready");
    expect(createOwnerDraftMediaResolver).toHaveBeenCalledWith({ fake: "media-engine-deps" }, OWNER_ACTOR, "authorized-id", { deferGalleryAfter: 60 });
    const gallery = result.assembled.sections.find((s) => s.rendererKey === "GalleryIntemporel");
    const media = gallery?.rendererKey === "GalleryIntemporel" ? gallery.props.media : [];
    expect(media.map((m) => m.src)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `https://storage.test/signed/${galleryId(n)}`));
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) expect(resolverCalls).toContainEqual({ mediaId: galleryId(n), purpose: "gallery" });
  });

  it("a family's choice is shown in the Builder's order; an unacceptable one falls back to the proposal", async () => {
    sized();
    resumable(withGallery(8), {}, { accessLevel: "avis" });
    const chosen = await loadMemorialPreviewAction("claimed-id", [galleryId(8), galleryId(3)]);
    expect(chosen.status === "ready" && chosen.publication?.gallery).toMatchObject({ proposed: false, selection: [galleryId(3), galleryId(8)] });
    // 10-A — the choice decides what is published, never what is previewed: the Builder's order, all eight.
    expect(previewGalleryIds(chosen)).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map(galleryId));
    const refused = await loadMemorialPreviewAction("claimed-id", [galleryId(1), galleryId(1)]);
    expect(refused.status === "ready" && refused.publication?.gallery).toMatchObject({ proposed: true, selection: [1, 2, 3, 4, 5, 6].map(galleryId) });
  });

  it("complet: the whole gallery, nothing to choose", async () => {
    resumable(withGallery(9), {}, { accessLevel: "complet" });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.publication?.gallery).toMatchObject({ total: 9, limit: null, selection: undefined, choices: [] });
  });

  it("an already published memorial shows its Preview without « Publier »", async () => {
    resumable(fullAnnouncement(), {}, { status: "published", firstPublishedAt: "2026-11-01T00:00:00Z" });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.publication?.readiness).toBe("published");
  });

  it("T2-UX UX-10: a published memorial gives its public slug for the success screen — display only", async () => {
    resumable(fullAnnouncement(), {}, { status: "published", firstPublishedAt: "2026-11-01T00:00:00Z", slug: "0123456789abcdef" });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.publication?.publicSlug).toBe("0123456789abcdef");
  });

  it("T2-UX UX-10: no public slug for a draft, nor for a stored slug publication never produces", async () => {
    resumable(fullAnnouncement(), {}, { slug: "0123456789abcdef" });
    const draft = await loadMemorialPreviewAction("claimed-id");
    expect(draft.status === "ready" && draft.publication).not.toHaveProperty("publicSlug");
    resumable(fullAnnouncement(), {}, { status: "published", firstPublishedAt: "2026-11-01T00:00:00Z", slug: "jeanne-martin" });
    const odd = await loadMemorialPreviewAction("claimed-id");
    expect(odd.status === "ready" && odd.publication).not.toHaveProperty("publicSlug");
  });

  it.each(["ready", "editing", "archived"])("a %s memorial is never offered « Publier » from the Preview", async (status) => {
    resumable(fullAnnouncement(), {}, { status, firstPublishedAt: status === "editing" ? "2026-11-01T00:00:00Z" : null });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.publication?.readiness).toBe("unavailable");
  });

  it("05-R2-B — the account's own address is described for a first publication (display only)", async () => {
    getHeritageActor.mockResolvedValue({ ...OWNER_ACTOR, identity: { id: "auth-a", email: "famille@exemple.fr" } });
    resumable(withGallery(3), {}, { accessLevel: "complet" });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.publication?.accountEmail).toBe("famille@exemple.fr");
  });

  it("05-R2-B — complet: the 06-F term is active only when memorials.complete_until can be read", async () => {
    const limit = vi.fn(async () => ({ data: [], error: null }));
    const eq = vi.fn(() => ({ limit }));
    const from = vi.fn(() => ({ select: vi.fn(() => ({ eq })) }));
    createServerSupabaseClient.mockResolvedValueOnce({ from } as never);
    resumable(withGallery(3), {}, { accessLevel: "complet" });
    const active = await loadMemorialPreviewAction("claimed-id");
    expect(active.status === "ready" && active.publication?.premiumTerm).toBe("active");
    expect(from).toHaveBeenCalledWith("memorials");
    expect(eq).toHaveBeenCalledWith("id", "authorized-id");

    limit.mockResolvedValueOnce({ data: [], error: { code: "42703", message: "column memorials.complete_until does not exist" } } as never);
    createServerSupabaseClient.mockResolvedValueOnce({ from } as never);
    resumable(withGallery(3), {}, { accessLevel: "complet" });
    const inactive = await loadMemorialPreviewAction("claimed-id");
    expect(inactive.status === "ready" && inactive.publication?.premiumTerm).toBe("inactive");
  });

  it("05-R2-B — avis: no premium term at all, and the fingerprint does not depend on these display fields", async () => {
    resumable(withGallery(3), {}, { accessLevel: "avis" });
    readFreePublicationStatus.mockResolvedValue({ status: "window_open", windowUntil: "2026-12-01T00:00:00Z", activeFreeDrafts: 1, maxFreeDrafts: 1 });
    const first = await loadMemorialPreviewAction("claimed-id");
    getHeritageActor.mockResolvedValue({ ...OWNER_ACTOR, identity: { id: "auth-a", email: "autre@exemple.fr" } });
    resumable(withGallery(3), {}, { accessLevel: "avis" });
    const second = await loadMemorialPreviewAction("claimed-id");
    expect(first.status === "ready" && first.publication?.premiumTerm).toBeUndefined();
    expect(first.status === "ready" && second.status === "ready" && first.publication?.digest).toBe(
      second.status === "ready" ? second.publication?.digest : "",
    );
  });

  it("an unknown stored access level → unavailable (fail closed)", async () => {
    resumable(fullAnnouncement(), {}, { accessLevel: "premium" });
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "unavailable" });
  });
});

describe("loadMemorialPreviewAction — QG 008 Lot 3 (E1): the main photo is needed to publish", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolverCalls.length = 0;
    getHeritageActor.mockResolvedValue(OWNER_ACTOR);
    authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: "authorized-id" });
  });

  function withoutHeroPhoto(content: MemorialContent): MemorialContent {
    const hero = (content as { hero?: Record<string, unknown> }).hero ?? {};
    return { ...content, hero: { ...hero, photo: null } } as MemorialContent;
  }

  it("a draft whose main photo was removed (T08 no longer complete) → hero_photo_required, not a bare « locked »", async () => {
    resolverAnswering(() => null);
    resumable(withoutHeroPhoto(fullAnnouncement()));
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "hero_photo_required" });
    expect(resolverCalls).toHaveLength(0);
  });

  it("no photo yet and T08 never completed (the family is still before the Preview) → locked, unchanged", async () => {
    resolverAnswering(() => null);
    const content = withoutHeroPhoto(fullAnnouncement()) as { guidedFlow?: Record<string, unknown> };
    const { T08: _t08, ...flow } = content.guidedFlow ?? {};
    void _t08;
    resumable({ ...content, guidedFlow: flow } as MemorialContent);
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "locked" });
  });

  it("a main photo that resolves for the Hero but the skin has no renderer → unavailable, never hero_photo_required", async () => {
    resolverAnswering((mediaId) => ({ mediaId, readUrl: FIXTURE_READ_URL, width: 1200, height: 1600 }));
    resumable(fullAnnouncement(), { skin: "musulman" });
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "unavailable" });
  });

  it("an already published memorial whose Hero photo no longer resolves → unavailable (nothing to publish from here)", async () => {
    resolverAnswering(() => null);
    resumable(fullAnnouncement(), {}, { status: "published", firstPublishedAt: "2026-01-02T00:00:00.000Z" });
    expect(await loadMemorialPreviewAction("claimed-id")).toEqual({ status: "unavailable" });
  });

  it("a resolver that throws on the Hero photo → hero_photo_required, still fail-closed", async () => {
    createOwnerDraftMediaResolver.mockImplementation(() => async () => {
      throw new Error("storage down");
    });
    resumable(fullAnnouncement());
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(["hero_photo_required", "unavailable"]).toContain(result.status);
    expect(result).not.toHaveProperty("assembled");
  });

  it("nothing is written: the draft that may be saved without a photo stays as it is", async () => {
    resolverAnswering(() => null);
    resumable(withoutHeroPhoto(fullAnnouncement()));
    await loadMemorialPreviewAction("claimed-id");
    expect(saveDraftContent).not.toHaveBeenCalled();
  });
});

/**
 * Chef 10, 10-B1 — « E · Le choix de l'offre » : décrite par le serveur
 * seulement quand elle est ACTIVÉE (désactivée par défaut), pour la première
 * publication d'un hommage gratuit, avec l'éligibilité lue du statut officiel
 * du compte et le tarif configuré — jamais un droit.
 */
describe("loadMemorialPreviewAction — 10-B1 : le choix de l'offre", () => {
  afterEach(() => vi.unstubAllEnvs());
  const openWindow = { status: "window_open", windowUntil: "2999-01-01T00:00:00Z", activeFreeDrafts: 1, maxFreeDrafts: 3 };

  it("DISABLED by default: no offer choice, the publication description is unchanged", async () => {
    vi.stubEnv("HERITAGE_OFFER_CHOICE", "");
    readFreePublicationStatus.mockResolvedValue(openWindow);
    resumable(fullAnnouncement(), {}, { accessLevel: "avis" });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.publication).toBeTruthy();
    expect(result.status === "ready" && result.publication && "offerChoice" in result.publication).toBe(false);
  });

  it("enabled: a first free publication receives both offers; without commerce, no price is shown (10-C.2: no provisional source)", async () => {
    vi.stubEnv("HERITAGE_OFFER_CHOICE", "enabled");
    vi.stubEnv("HERITAGE_COMPLETE_OFFER_PRICE_CENTS", "9900");
    readFreePublicationStatus.mockResolvedValue(openWindow);
    resumable(fullAnnouncement(), {}, { accessLevel: "avis" });
    const result = await loadMemorialPreviewAction("claimed-id");
    if (result.status !== "ready") throw new Error("not ready");
    expect(result.publication?.offerChoice).toEqual({
      free: { eligibility: "eligible", galleryLimit: 6 },
      complete: { price: null, galleryTarget: 500, maxVideos: 6, maxVideoMinutes: 20, acquisition: "unavailable" },
    });
    // Nothing else moves: same level, same fingerprint, same publication readiness.
    expect(result.publication).toMatchObject({ accessLevel: "avis", readiness: "publishable" });
  });

  it("10-C.2: Checkout open — the price shown is the active registry version for THIS family and tribute, and the purchase is offered", async () => {
    vi.stubEnv("HERITAGE_OFFER_CHOICE", "enabled");
    vi.stubEnv("HERITAGE_COMMERCE_ENVIRONMENT", "test");
    vi.stubEnv("STRIPE_RESTRICTED_KEY", "rk_test_PreviewUnitOnly0000");
    vi.stubEnv("HERITAGE_CHECKOUT", "enabled");
    vi.stubEnv("HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY", "sim_preview_pointer");
    vi.stubEnv("HERITAGE_CHECKOUT_PRODUCT_ID", "prod_PreviewUnit");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://heritage.test");
    const rpc = vi.fn(async (name: string) => ({
      data: name === "read_commerce_family_quote_v1"
        ? { outcome: "quote", applicable: { source: "registry", version: "pv:fictive-119", amount_cents: 11_900, currency: "eur", tax_behavior: "inclusive", stripe_price_ref: "price_Hidden", stripe_product_ref: "prod_PreviewUnit" }, last_attempt: null }
        : null,
      error: null,
    }));
    createServiceRoleSupabaseClient.mockReturnValue({ fake: "service-role", rpc } as never);
    // The quote is read only for well-formed, server-authorized identifiers.
    authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "11111111-1111-4111-8111-111111111111", memorialId: "22222222-2222-4222-8222-222222222222" });
    readFreePublicationStatus.mockResolvedValue(openWindow);
    resumable(fullAnnouncement(), {}, { accessLevel: "avis" });
    const result = await loadMemorialPreviewAction("claimed-id");
    if (result.status !== "ready") throw new Error("not ready");
    expect(result.publication?.offerChoice?.complete).toEqual({
      price: { version: "pv:fictive-119", amountMinor: 11_900, currency: "EUR", taxIncluded: true, payment: "one_time" },
      galleryTarget: 500,
      maxVideos: 6,
      maxVideoMinutes: 20,
      acquisition: "checkout",
    });
    expect(rpc).toHaveBeenCalledWith("read_commerce_family_quote_v1", { p_environment: "test", p_owner_id: "11111111-1111-4111-8111-111111111111", p_memorial_id: "22222222-2222-4222-8222-222222222222" });
    expect(JSON.stringify(result.publication?.offerChoice)).not.toMatch(/price_Hidden|prod_/);
  });

  it("enabled: free publication already used, or its period over → said, from the official status", async () => {
    vi.stubEnv("HERITAGE_OFFER_CHOICE", "enabled");
    for (const [status, eligibility] of [
      [{ status: "used", renewsAt: null, activeFreeDrafts: 1, maxFreeDrafts: 3 }, "used"],
      [{ status: "expired", renewsAt: null, activeFreeDrafts: 1, maxFreeDrafts: 3 }, "expired"],
      [{ ...openWindow, windowUntil: "2000-01-01T00:00:00Z" }, "expired"],
    ] as const) {
      readFreePublicationStatus.mockResolvedValue(status);
      resumable(fullAnnouncement(), {}, { accessLevel: "avis" });
      const result = await loadMemorialPreviewAction("claimed-id");
      expect(result.status === "ready" && result.publication?.offerChoice?.free.eligibility).toBe(eligibility);
    }
  });

  it("enabled: no price configured → no price is invented", async () => {
    vi.stubEnv("HERITAGE_OFFER_CHOICE", "enabled");
    readFreePublicationStatus.mockResolvedValue(openWindow);
    resumable(fullAnnouncement(), {}, { accessLevel: "avis" });
    const result = await loadMemorialPreviewAction("claimed-id");
    expect(result.status === "ready" && result.publication?.offerChoice?.complete.price).toBeNull();
  });

  it("enabled: a family already Premium, or a tribute already published, never chooses again", async () => {
    vi.stubEnv("HERITAGE_OFFER_CHOICE", "enabled");
    readFreePublicationStatus.mockResolvedValue(openWindow);
    resumable(fullAnnouncement(), {}, { accessLevel: "complet" });
    const premium = await loadMemorialPreviewAction("claimed-id");
    expect(premium.status === "ready" && premium.publication?.offerChoice).toBeUndefined();
    resumable(fullAnnouncement(), {}, { accessLevel: "avis", status: "published", firstPublishedAt: "2026-11-01T00:00:00Z" });
    const published = await loadMemorialPreviewAction("claimed-id");
    expect(published.status === "ready" && published.publication?.offerChoice).toBeUndefined();
  });
});
