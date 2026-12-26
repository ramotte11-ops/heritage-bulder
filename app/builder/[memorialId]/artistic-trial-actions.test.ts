import { beforeEach, describe, expect, it, vi } from "vitest";

/** UX-H — the trial's reading and its one confirmation, on the server. */
const m = vi.hoisted(() => ({
  authorizeMemorialForRequest: vi.fn(), load: vi.fn(), commitDraft: vi.fn(), commitArtisticIdentity: vi.fn(), resolvePhoto: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/heritage-session", () => ({
  authorizeMemorialForRequest: m.authorizeMemorialForRequest,
  getHeritageActor: vi.fn().mockResolvedValue({ ownerId: "owner-a" }),
}));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/media/server-media-engine", () => ({ createServerMediaEngineDeps: () => ({}) }));
vi.mock("@/lib/builder/guided-flow/resolve-hero-crop-step", () => ({ resolveHeroCropStepData: m.resolvePhoto }));
vi.mock("@/lib/adapters/supabase/memorial-edit-repository", () => ({
  createSupabaseMemorialEditRepository: () => ({ load: m.load, commitDraft: m.commitDraft, commitArtisticIdentity: m.commitArtisticIdentity }),
}));

const { confirmArtisticTrialAction, loadArtisticTrialAction } = await import("./artistic-trial-actions");
const { MemorialEditConflictError } = await import("@/lib/adapters/memorial-edit-repository");
const { EPURE_DEFAULT_HERO_CROP } = await import("@/lib/memorial/hero-crop-geometry");

const MEDIA_ID = "cccccccc-cccc-4ccc-8ccc-000000000001";
const NEUTRAL = { focalX: 0.5, focalY: 0.5, zoom: 1 };
const CROP = { focalX: 0.4, focalY: 0.4, zoom: 1.5 };
const STORED = { skin: "intemporel", artisticUniverse: null, skinVariant: "dark" } as const;
const EPURE = { ...STORED, skin: "epure" } as const;
const CONTENT = {
  hero: {
    displayName: "Jeanne Morel", birth: { precision: "year", year: 1938 }, death: { precision: "year", year: 2026 },
    shortPhrase: null, photo: { mediaId: MEDIA_ID, crop: NEUTRAL },
  },
  guidedFlow: { T04: { status: "skipped" }, T05: { status: "completed" }, T06: { status: "completed" }, T07: { status: "completed" } },
};
let stored: Record<string, unknown>;
const request = (over = {}) => ({ expected: STORED, choice: EPURE, crops: {}, completesReveal: false, ...over }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  stored = { ...STORED };
  m.authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: "memorial-a" });
  m.load.mockImplementation(async () => ({ status: "draft", firstPublishedAt: null, language: "fr", ...stored, draft: { content: CONTENT, updatedAt: "t", revision: 4 } }));
  m.commitArtisticIdentity.mockImplementation(async ({ value }) => { stored = { ...value }; });
  m.commitDraft.mockResolvedValue({ updatedAt: "t2", revision: 5 });
  m.resolvePhoto.mockResolvedValue({ media: { id: MEDIA_ID, purpose: "hero", status: "ready" }, readUrl: "https://storage.test/signed" });
});

describe("loadArtisticTrialAction", () => {
  it("reads the stored identity, the Hero, its photo and both framings, and writes nothing", async () => {
    await expect(loadArtisticTrialAction("claimed")).resolves.toMatchObject({
      stored: STORED, photoUrl: "https://storage.test/signed", crops: { intemporel: NEUTRAL, epure: null }, hero: { displayName: "Jeanne Morel" },
    });
    expect(m.load).toHaveBeenCalledWith("memorial-a");
    expect(m.commitDraft).not.toHaveBeenCalled();
    expect(m.commitArtisticIdentity).not.toHaveBeenCalled();
  });

  it("refuses another family, and shows nothing without a photo or for a style outside the catalogue", async () => {
    m.resolvePhoto.mockResolvedValue(null);
    await expect(loadArtisticTrialAction("m")).resolves.toBeNull();
    stored = { ...STORED, skin: "hindou" };
    await expect(loadArtisticTrialAction("m")).resolves.toBeNull();
    m.authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });
    await expect(loadArtisticTrialAction("m")).rejects.toThrow("refused");
  });
});

describe("confirmArtisticTrialAction", () => {
  it("a style alone writes the identity only: the draft and its revision do not move", async () => {
    await expect(confirmArtisticTrialAction("claimed", request(), 4)).resolves.toMatchObject({ status: "saved", revision: 4 });
    expect(stored).toEqual(EPURE);
    expect(m.commitDraft).not.toHaveBeenCalled();
  });

  it("refuses every closed identity, from the reveal as from the menu, and writes nothing", async () => {
    for (const artisticUniverse of ["musulman", "juif", "chretien", "indien", "africain"]) {
      for (const over of [{}, { completesReveal: true }, { crops: { epure: CROP } }]) {
        await expect(confirmArtisticTrialAction("m", request({ choice: { ...EPURE, artisticUniverse }, ...over }), 4)).rejects.toThrow();
      }
    }
    expect(m.commitArtisticIdentity).not.toHaveBeenCalled();
    expect(m.commitDraft).not.toHaveBeenCalled();
  });

  it("from the reveal: identity, T08 and Épure's prepositioning, the other framing and the photo kept", async () => {
    await expect(confirmArtisticTrialAction("m", request({ completesReveal: true }), 4)).resolves.toEqual({ status: "saved", updatedAt: "t2", revision: 5 });
    const [write] = m.commitDraft.mock.calls[0];
    expect(write).toMatchObject({ expectedRevision: 4 });
    expect(write.content).toMatchObject({
      hero: { photo: { mediaId: MEDIA_ID, crop: NEUTRAL, cropsBySkin: { epure: EPURE_DEFAULT_HERO_CROP } } },
      guidedFlow: { T08: { status: "completed" } },
    });
  });

  it("does not complete the reveal when the photo is no longer usable", async () => {
    m.resolvePhoto.mockResolvedValue(null);
    await expect(confirmArtisticTrialAction("m", request({ completesReveal: true }), 4)).rejects.toThrow("reveal");
    expect(m.commitArtisticIdentity).not.toHaveBeenCalled();
  });

  it("records an adjusted framing alone, and refuses an invalid one", async () => {
    await expect(confirmArtisticTrialAction("m", request({ choice: STORED, crops: { intemporel: CROP } }), 4)).resolves.toMatchObject({ revision: 5 });
    expect(m.commitDraft.mock.calls[0][0].content).toMatchObject({ hero: { photo: { crop: CROP } } });
    m.commitDraft.mockClear();
    await expect(confirmArtisticTrialAction("m", request({ crops: { intemporel: { focalX: 9, focalY: 0, zoom: -1 } } }), 4)).rejects.toThrow();
    expect(m.commitDraft).not.toHaveBeenCalled();
    expect(stored).toEqual(STORED);
  });

  it("tells a stale draft before writing, and a style changed elsewhere, apart", async () => {
    await expect(confirmArtisticTrialAction("m", request({ completesReveal: true }), 3)).resolves.toEqual({ status: "conflict", on: "draft" });
    expect(m.commitArtisticIdentity).not.toHaveBeenCalled();
    stored = { ...STORED, skinVariant: "light" };
    for (const over of [{}, { completesReveal: true }]) {
      await expect(confirmArtisticTrialAction("m", request(over), 4)).resolves.toEqual({ status: "conflict", on: "identity" });
    }
    expect(m.commitDraft).not.toHaveBeenCalled();
  });

  it("puts the identity back when the content does not go through; the same request can then be repeated", async () => {
    m.commitDraft.mockRejectedValueOnce(new Error("network"));
    await expect(confirmArtisticTrialAction("m", request({ completesReveal: true }), 4)).rejects.toThrow("network");
    expect(stored).toEqual(STORED);
    m.commitDraft.mockRejectedValueOnce(new MemorialEditConflictError());
    await expect(confirmArtisticTrialAction("m", request({ completesReveal: true }), 4)).resolves.toEqual({ status: "conflict", on: "draft" });
    expect(stored).toEqual(STORED);
    await expect(confirmArtisticTrialAction("m", request({ completesReveal: true }), 4)).resolves.toMatchObject({ status: "saved" });
    expect(stored).toEqual(EPURE);
  });

  it("double failure: neither « saved » nor a plain conflict, so the screen reads what is stored", async () => {
    for (const refusal of [new Error("network"), new MemorialEditConflictError()]) {
      stored = { ...STORED };
      m.commitDraft.mockRejectedValueOnce(refusal);
      m.commitArtisticIdentity
        .mockImplementationOnce(async ({ value }) => { stored = { ...value }; })
        .mockRejectedValueOnce(new Error("network"));
      await expect(confirmArtisticTrialAction("m", request({ completesReveal: true }), 4)).rejects.toThrow("unverified");
      await expect(loadArtisticTrialAction("m")).resolves.toMatchObject({ stored: EPURE, revision: 4 });
    }
  });

  it("refuses another family and a malformed revision", async () => {
    await expect(confirmArtisticTrialAction("m", request(), -1)).rejects.toThrow("revision");
    m.authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });
    for (const over of [{}, { completesReveal: true }]) await expect(confirmArtisticTrialAction("m", request(over), 4)).rejects.toThrow("refused");
    expect(m.commitArtisticIdentity).not.toHaveBeenCalled();
  });
});
