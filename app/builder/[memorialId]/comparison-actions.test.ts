import { beforeEach, describe, expect, it, vi } from "vitest";
import { throughA02 } from "@/lib/memorial/assembly/test-fixtures";

/**
 * 13-L2-E — the private Preview's comparison: read-only, server-decided,
 * never carrying a `publication`.
 */

const { getHeritageActor, authorizeMemorialForRequest } = vi.hoisted(() => ({
  getHeritageActor: vi.fn(),
  authorizeMemorialForRequest: vi.fn(),
}));
vi.mock("@/lib/auth/heritage-session", () => ({ getHeritageActor, authorizeMemorialForRequest }));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: vi.fn(async () => ({})) }));
const { load } = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/lib/adapters/supabase/memorial-publication-repository", () => ({
  createSupabaseMemorialPublicationRepository: () => ({ load }),
}));
vi.mock("@/lib/media/server-media-engine", () => ({ createServerMediaEngineDeps: vi.fn(() => ({})) }));
vi.mock("@/lib/memorial/assembly/owner-draft-batch-resolver", () => ({ createOwnerDraftBatchResolver: vi.fn(() => vi.fn()) }));
const { assembleMemorial } = vi.hoisted(() => ({ assembleMemorial: vi.fn() }));
vi.mock("@/lib/memorial/assembly/assemble-memorial", () => ({ assembleMemorial }));
const { computePublicationPreview } = vi.hoisted(() => ({ computePublicationPreview: vi.fn() }));
vi.mock("@/lib/memorial/publication-preview", () => ({ computePublicationPreview }));
const { builderCollectionChoices } = vi.hoisted(() => ({ builderCollectionChoices: vi.fn() }));
vi.mock("@/lib/memorial/collection-access", () => ({ builderCollectionChoices }));

// 13-L6 R11 — la lecture publique des contributions (serveur) est simulée.
const { loadPublicContributionsInitial } = vi.hoisted(() => ({ loadPublicContributionsInitial: vi.fn() }));
vi.mock("@/lib/memorial/contributions/visitor-contributions", () => ({ loadPublicContributionsInitial }));
vi.mock("@/lib/memorial/contributions/server-contributions", () => ({ createPublicContributionReadDeps: vi.fn(() => ({})) }));
vi.mock("@/config/contributions-deposit-readiness", () => ({ CONTRIBUTIONS_DEPOSIT_PUBLIC_READY: true }));

const { loadMemorialComparisonAction } = await import("./comparison-actions");

const CONTENT = throughA02();
const ASSEMBLED = { status: "assembled", sections: [], archivedSections: [] };

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    skin: "intemporel",
    skinVariant: "dark",
    language: "fr",
    accessLevel: "complet",
    status: "draft",
    firstPublishedAt: null,
    draft: { content: CONTENT, revision: 3 },
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  getHeritageActor.mockResolvedValue({ kind: "owner" });
  authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: "authorized-id" });
  load.mockResolvedValue(snapshot());
  builderCollectionChoices.mockReturnValue(["intemporel", "epure"]);
  computePublicationPreview.mockReturnValue({ ok: true, projection: { content: CONTENT } });
  assembleMemorial.mockResolvedValue(ASSEMBLED);
});

describe("loadMemorialComparisonAction", () => {
  it("13-L6 R11 — a published memorial compares with its REAL contributions, never the demonstration", async () => {
    const real = { categories: { condolences: true, stories: true, photos: true }, total: 1, items: [{ id: "c1" }], sceneExtras: [], complete: true, nextCursor: null };
    load.mockResolvedValue(snapshot({ status: "published", firstPublishedAt: "2026-12-01T10:00:00Z", slug: "test-recette-a15" }));
    const withSection = { ...ASSEMBLED, sections: [{ rendererKey: "ContributionsV1Section" }] };
    assembleMemorial.mockResolvedValue(withSection);
    loadPublicContributionsInitial.mockResolvedValue(real);

    const result = await loadMemorialComparisonAction("claimed-id", "epure");

    expect(result).toEqual({ status: "ready", assembled: withSection, contributions: { slug: "test-recette-a15", initial: real } });
    expect(loadPublicContributionsInitial).toHaveBeenCalledWith(expect.anything(), "test-recette-a15");
  });

  it("13-L6 R11 — a never-published draft reads no contribution (M7 demonstration)", async () => {
    assembleMemorial.mockResolvedValue({ ...ASSEMBLED, sections: [{ rendererKey: "ContributionsV1Section" }] });
    const result = await loadMemorialComparisonAction("claimed-id", "epure");
    expect(result).not.toHaveProperty("contributions");
    expect(loadPublicContributionsInitial).not.toHaveBeenCalled();
  });

  it("assembles the saved draft with the other collection — Épure in Light — and no publication", async () => {
    const result = await loadMemorialComparisonAction("claimed-id", "epure");

    expect(result).toEqual({ status: "ready", assembled: ASSEMBLED });
    expect(load).toHaveBeenCalledWith("authorized-id");
    expect(builderCollectionChoices).toHaveBeenCalledWith("intemporel", { ownerId: "owner-a" });
    expect(computePublicationPreview).toHaveBeenCalledWith({ draft: CONTENT, accessLevel: "complet", skin: "epure", publishableSongId: null });
    expect(assembleMemorial).toHaveBeenCalledWith(
      { skin: "epure", skinVariant: "light", language: "fr", content: CONTENT },
      expect.anything(),
    );
  });

  it("Intemporel keeps the family's stored ambiance", async () => {
    load.mockResolvedValue(snapshot({ skin: "epure", skinVariant: "dark" }));
    await loadMemorialComparisonAction("claimed-id", "intemporel");
    expect(assembleMemorial.mock.calls[0][0]).toMatchObject({ skin: "intemporel", skinVariant: "dark" });
  });

  it("refuses a collection the server does not offer (Épure closed)", async () => {
    builderCollectionChoices.mockReturnValue(["intemporel"]);
    expect(await loadMemorialComparisonAction("claimed-id", "epure")).toEqual({ status: "unavailable" });
    expect(assembleMemorial).not.toHaveBeenCalled();
  });

  it("refuses the stored collection itself, and any unknown value", async () => {
    expect(await loadMemorialComparisonAction("claimed-id", "intemporel")).toEqual({ status: "unavailable" });
    await expect(loadMemorialComparisonAction("claimed-id", "musulman")).rejects.toThrow("Comparison refused.");
    expect(assembleMemorial).not.toHaveBeenCalled();
  });

  it("refuses a denied access, before reading anything", async () => {
    authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });
    await expect(loadMemorialComparisonAction("claimed-id", "epure")).rejects.toThrow("Comparison refused.");
    expect(load).not.toHaveBeenCalled();
  });

  it("answers unavailable when the other collection cannot be assembled yet", async () => {
    assembleMemorial.mockResolvedValue({ status: "failed", failures: [] });
    expect(await loadMemorialComparisonAction("claimed-id", "epure")).toEqual({ status: "unavailable" });
  });
});
