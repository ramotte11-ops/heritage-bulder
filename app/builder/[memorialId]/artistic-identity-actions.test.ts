import { beforeEach, describe, expect, it, vi } from "vitest";

/** 13-B.02 — `saveArtisticIdentityAction`, the confirmation UX-H will call. */
const { authorizeMemorialForRequest, load, commitArtisticIdentity } = vi.hoisted(() => ({
  authorizeMemorialForRequest: vi.fn(), load: vi.fn(), commitArtisticIdentity: vi.fn(),
}));
// The refusals are proven on closed universes, whichever ones the PO has opened
// since (`config/artistic-catalogue.test.ts` holds that decision).
vi.mock("@/config/artistic-catalogue", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/config/artistic-catalogue")>();
  return {
    ...real,
    isOpenToFamilies: (identity: import("@/config/artistic-catalogue").ArtisticIdentity) =>
      identity.universe === "universel" && real.isOpenToFamilies(identity),
  };
});
vi.mock("@/lib/auth/heritage-session", () => ({ authorizeMemorialForRequest }));
vi.mock("@/lib/supabase/server-client", () => ({ createServerSupabaseClient: vi.fn().mockResolvedValue({}) }));
vi.mock("@/lib/adapters/supabase/memorial-edit-repository", () => ({
  createSupabaseMemorialEditRepository: () => ({ load, commitArtisticIdentity }),
}));

const { saveArtisticIdentityAction } = await import("./artistic-identity-actions");
const { MemorialEditConflictError } = await import("@/lib/adapters/memorial-edit-repository");

const STORED = { skin: "intemporel", artisticUniverse: null, skinVariant: "dark" };
const EPURE = { ...STORED, skin: "epure" };

beforeEach(() => {
  vi.clearAllMocks();
  authorizeMemorialForRequest.mockResolvedValue({ status: "granted", ownerId: "owner-a", memorialId: "memorial-a" });
  load.mockResolvedValue({ status: "draft", firstPublishedAt: null, language: "fr", ...STORED, draft: { content: {}, updatedAt: "t", revision: 1 } });
  commitArtisticIdentity.mockResolvedValue(undefined);
});

describe("saveArtisticIdentityAction", () => {
  it("writes an open identity with the verified ids, keeping the stored ambiance", async () => {
    await expect(saveArtisticIdentityAction("claimed", { ...STORED, ownerId: "x" }, EPURE)).resolves.toEqual({ status: "saved" });
    expect(load).toHaveBeenCalledWith("memorial-a");
    expect(commitArtisticIdentity).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ memorialId: "memorial-a", ownerId: "owner-a", expected: STORED, value: EPURE }));
  });

  it("refuses every closed identity, and writes nothing", async () => {
    for (const artisticUniverse of ["musulman", "juif", "chretien", "indien", "africain"]) {
      for (const skin of ["intemporel", "epure"]) await expect(saveArtisticIdentityAction("m", STORED, { ...STORED, skin, artisticUniverse })).rejects.toThrow();
    }
    expect(commitArtisticIdentity).not.toHaveBeenCalled();
  });

  it.each([null, {}, "epure", { ...EPURE, artisticUniverse: "universel" }, { ...EPURE, artisticUniverse: undefined }, { ...EPURE, skin: "musulman" }, { ...EPURE, skinVariant: "sepia" }])(
    "refuses %j before any authorization", async (choice) => {
      await expect(saveArtisticIdentityAction("m", STORED, choice)).rejects.toThrow("Unsupported artistic identity.");
      expect(authorizeMemorialForRequest).not.toHaveBeenCalled();
    },
  );

  it("answers conflict for a stale screen or a concurrent write, and refuses another owner", async () => {
    await expect(saveArtisticIdentityAction("m", { ...STORED, skinVariant: "light" }, EPURE)).resolves.toEqual({ status: "conflict" });
    commitArtisticIdentity.mockRejectedValue(new MemorialEditConflictError());
    await expect(saveArtisticIdentityAction("m", STORED, EPURE)).resolves.toEqual({ status: "conflict" });
    commitArtisticIdentity.mockRejectedValue(new Error("network"));
    await expect(saveArtisticIdentityAction("m", STORED, EPURE)).rejects.toThrow("network");
    authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });
    await expect(saveArtisticIdentityAction("m", STORED, EPURE)).rejects.toThrow("refused");
  });
});
