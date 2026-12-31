import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** INFLUENCE-01 — le code, côté famille : lien, confirmation, retrait. */
const mocks = vi.hoisted(() => ({
  cookie: { value: undefined as string | undefined }, remove: vi.fn(), runtime: vi.fn(),
  repository: { keepCode: vi.fn(), offer: vi.fn(), forgetCode: vi.fn() },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => (mocks.cookie.value === undefined ? undefined : { value: mocks.cookie.value }), delete: mocks.remove }) }));
vi.mock("next/navigation", () => ({ unstable_rethrow: () => {} }));
vi.mock("@/lib/partners/runtime", () => ({ partnerRepositoryRuntime: mocks.runtime }));
const { confirmPartnerCode, familyPartnerOffer, partnerPriceOf, removePartnerCode } = await import("./family-offer");

const OWNER = "11111111-1111-4111-8111-111111111111", MEMORIAL = "22222222-2222-4222-8222-222222222222";
const OFFER = { outcome: "offer", code: "CAMILLE10", display_name: "Camille", discount_basis_points: 1000, source: "link" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("HERITAGE_PARTNERS", "enabled");
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.cookie.value = undefined;
  mocks.runtime.mockReturnValue(mocks.repository);
  mocks.repository.offer.mockResolvedValue(OFFER);
  mocks.repository.keepCode.mockResolvedValue({ outcome: "kept" });
});
afterEach(() => vi.unstubAllEnvs());

describe("code partenaire d'un hommage", () => {
  it("INF-T01 — programme fermé : ni cookie lu, ni base", async () => {
    vi.stubEnv("HERITAGE_PARTNERS", "");
    mocks.cookie.value = "CAMILLE10";
    expect(await familyPartnerOffer(OWNER, MEMORIAL)).toBeNull();
    expect(mocks.runtime).not.toHaveBeenCalled();
  });
  it("INF-T03/T05 — le lien rejoint l'hommage ; un cookie falsifié est ignoré", async () => {
    mocks.cookie.value = "CAMILLE10.2027-03-31";
    expect(await familyPartnerOffer(OWNER, MEMORIAL)).toEqual(OFFER);
    // INF-A06 — le délai d'origine accompagne le code : rattacher ne prolonge pas.
    expect(mocks.repository.keepCode).toHaveBeenCalledExactlyOnceWith(OWNER, MEMORIAL, "CAMILLE10", "link", "2027-03-31");
    mocks.cookie.value = "'; drop table";
    await familyPartnerOffer(OWNER, MEMORIAL);
    expect(mocks.repository.keepCode).toHaveBeenCalledOnce();
  });
  it("une panne du programme laisse l'offre au plein tarif", async () => {
    mocks.repository.offer.mockRejectedValue(new Error("db"));
    expect(await familyPartnerOffer(OWNER, MEMORIAL)).toBeNull();
    expect(partnerPriceOf(null, 11_900)).toBeNull();
  });
  it("INF-T04/T06 — code confirmé, refusé, ou panne : trois réponses distinctes", async () => {
    expect(await confirmPartnerCode(OWNER, MEMORIAL, "CAMILLE10")).toEqual(OFFER);
    expect(mocks.repository.keepCode).toHaveBeenLastCalledWith(OWNER, MEMORIAL, "CAMILLE10", "code");
    mocks.repository.keepCode.mockResolvedValue({ outcome: "unavailable" });
    expect(await confirmPartnerCode(OWNER, MEMORIAL, "VIEUX")).toBe("unavailable");
    mocks.repository.keepCode.mockRejectedValue(new Error("db"));
    expect(await confirmPartnerCode(OWNER, MEMORIAL, "CAMILLE10")).toBeNull();
  });
  it("INF-T06 — retirer efface aussi le code du lien", async () => {
    expect(await removePartnerCode(OWNER, MEMORIAL)).toBe(true);
    expect([mocks.repository.forgetCode.mock.calls, mocks.remove.mock.calls]).toEqual([[[OWNER, MEMORIAL]], [["heritage_partner_code"]]]);
  });
});
