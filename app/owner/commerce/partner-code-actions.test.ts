import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), confirm: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/auth/heritage-session", () => ({ authorizeMemorialForRequest: mocks.authorize }));
vi.mock("@/lib/partners/family-offer", () => ({ confirmPartnerCode: mocks.confirm, removePartnerCode: mocks.remove }));
vi.mock("@/lib/commerce/family/runtime", () => ({ familyCommerceRuntime: () => null }));
const { applyPartnerCodeAction, removePartnerCodeAction } = await import("./actions");

const MEMORIAL = "22222222-2222-4222-8222-222222222222";

describe("INFLUENCE-01 — code partenaire d'un hommage, côté serveur", () => {
  beforeEach(() => { vi.resetAllMocks(); mocks.authorize.mockResolvedValue({ status: "granted", ownerId: "owner", memorialId: MEMORIAL }); });

  it("n'agit que sur l'hommage autorisé de la famille connectée", async () => {
    mocks.authorize.mockResolvedValue({ status: "refused" });
    expect(await applyPartnerCodeAction(MEMORIAL, "CAMILLE10")).toEqual({ kind: "failed" });
    expect(await removePartnerCodeAction(MEMORIAL)).toEqual({ kind: "failed" });
    expect(mocks.confirm.mock.calls.length + mocks.remove.mock.calls.length).toBe(0);
  });
  it("refuse une saisie mal formée sans rien lire", async () => {
    for (const forged of [null, 12, {}, "a b", "<script>", "X".repeat(99)]) expect(await applyPartnerCodeAction(MEMORIAL, forged)).toEqual({ kind: "unavailable" });
    expect(mocks.authorize).not.toHaveBeenCalled();
  });
  it("rend seulement ce que l'écran montre", async () => {
    mocks.confirm.mockResolvedValue({ outcome: "offer", code: "CAMILLE10", display_name: "Camille", discount_basis_points: 1000, source: "code" });
    expect(await applyPartnerCodeAction(MEMORIAL, " camille10 ")).toEqual({ kind: "applied", partner: { code: "CAMILLE10", displayName: "Camille", discountBasisPoints: 1000 } });
    expect(mocks.confirm).toHaveBeenCalledExactlyOnceWith("owner", MEMORIAL, "CAMILLE10");
    mocks.remove.mockResolvedValue(true);
    expect(await removePartnerCodeAction(MEMORIAL)).toEqual({ kind: "removed" });
  });
});
