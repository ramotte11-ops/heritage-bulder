import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashActivationKey, parseActivationKey } from "@/lib/entitlement/activation-key";

const mocks = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(), verifyAdminCapability: vi.fn(), rpc: vi.fn(),
  listFactors: vi.fn(), challengeAndVerify: vi.fn(),
}));
vi.mock("./admin-session", () => ({ requireAdminForRequest: mocks.requireAdminForRequest }));
vi.mock("./commerce-access", () => ({ verifyAdminCapability: mocks.verifyAdminCapability }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/server-client", () => ({
  createServerSupabaseClient: async () => ({ auth: { mfa: { listFactors: mocks.listFactors, challengeAndVerify: mocks.challengeAndVerify } } }),
}));

const { createPremiumGift, loadPremiumGifts } = await import("./premium-gifts-session");

const OPERATION = "c5000000-0000-4000-8000-000000000001";
const ADMIN = "a0000000-0000-4000-8000-000000000001";
const now = () => Math.floor(Date.now() / 1000);
const granted = (age: number, over = {}) =>
  ({ status: "granted", admin: { userId: ADMIN, sessionId: "s1", amr: [{ method: "totp", timestamp: now() - age }], ...over } });
const issued = { data: { outcome: "created", giftId: OPERATION, expiresAt: "2027-12-25T10:00:00+00:00" }, error: null };
const gift = {
  id: OPERATION, offerId: "intemporel", status: "redeemed", createdAt: "2026-12-25T10:00:00+00:00", expiresAt: "2027-12-25T10:00:00+00:00",
  usedAt: "2026-12-26T10:00:00+00:00", memorial: { id: ADMIN, deleted: false },
};
const read = { open: true, months: 12, created: 21, used: 1, available: 20, expired: 0, revoked: 0, items: [gift] };
let logged: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireAdminForRequest.mockResolvedValue({ status: "granted" });
  mocks.verifyAdminCapability.mockResolvedValue(granted(30));
  mocks.listFactors.mockResolvedValue({ data: { totp: [{ id: "f1", status: "verified" }, { id: "f2", status: "verified" }] }, error: null });
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("création d’un cadeau Premium", () => {
  it("rend une seule fois une clé HH1 dont seule l’empreinte part en base", async () => {
    mocks.rpc.mockResolvedValue(issued);
    const outcome = await createPremiumGift({ operationId: OPERATION, code: null });

    if (outcome.status !== "created") throw new Error(outcome.status);
    const parsed = parseActivationKey(outcome.rawKey);
    if (!parsed.ok) throw new Error("key");
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("admin_gift_issue_v1", {
      p_admin_auth_user_id: ADMIN, p_operation_id: OPERATION, p_offer_id: "intemporel", p_key_hash: hashActivationKey(parsed.key),
    });
    expect(JSON.stringify(mocks.rpc.mock.calls)).not.toContain(outcome.rawKey);
    expect(mocks.verifyAdminCapability).toHaveBeenCalledWith("commerce.price.manage");
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([["denied", "denied"], ["recovery_locked", "locked"], ["unavailable", "failed"]])("n’écrit rien si l’accès répond %s", async (status, expected) => {
    mocks.verifyAdminCapability.mockResolvedValue({ status });
    expect(await createPremiumGift({ operationId: OPERATION, code: "123456" })).toEqual({ status: expected });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("exige un code de moins de dix minutes, accepté sur l’un des appareils", async () => {
    mocks.verifyAdminCapability.mockResolvedValue(granted(601));
    expect(await createPremiumGift({ operationId: OPERATION, code: null })).toEqual({ status: "code_required" });
    expect(await createPremiumGift({ operationId: OPERATION, code: "12a456" })).toEqual({ status: "code_refused" });
    mocks.challengeAndVerify.mockResolvedValue({ error: { status: 422 } });
    expect(await createPremiumGift({ operationId: OPERATION, code: "123456" })).toEqual({ status: "code_refused" });
    expect(mocks.challengeAndVerify).toHaveBeenCalledTimes(2);
    mocks.challengeAndVerify.mockResolvedValue({ error: { status: 429 } });
    expect(await createPremiumGift({ operationId: OPERATION, code: "123456" })).toEqual({ status: "too_many_codes" });
    expect(mocks.rpc).not.toHaveBeenCalled();

    mocks.challengeAndVerify.mockResolvedValueOnce({ error: { status: 422 } }).mockResolvedValueOnce({ error: null });
    mocks.verifyAdminCapability.mockResolvedValueOnce(granted(601)).mockResolvedValueOnce(granted(0));
    mocks.rpc.mockResolvedValue(issued);
    expect((await createPremiumGift({ operationId: OPERATION, code: "123456" })).status).toBe("created");
  });

  it.each([[{ userId: "other" }, "denied"], [{ sessionId: "s2" }, "denied"], [{ amr: [] }, "code_required"]])(
    "refuse si le compte, la session ou le code a changé entre-temps (%o)", async (over, expected) => {
      mocks.challengeAndVerify.mockResolvedValue({ error: null });
      mocks.verifyAdminCapability.mockResolvedValueOnce(granted(601)).mockResolvedValueOnce(granted(0, over));
      expect(await createPremiumGift({ operationId: OPERATION, code: "123456" })).toEqual({ status: expected });
      expect(mocks.rpc).not.toHaveBeenCalled();
    });

  it.each([["already_created", "already_created"], ["closed", "closed"], ["conflict", "failed"]])("ne rend aucune clé quand la base répond %s", async (outcome, status) => {
    mocks.rpc.mockResolvedValue({ data: { outcome }, error: null });
    expect(await createPremiumGift({ operationId: OPERATION, code: null })).toEqual({ status });
  });

  it("distingue un refus certain d’une réponse perdue, sans clé ni détail dans le journal", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "HH1 writes closed" } });
    expect(await createPremiumGift({ operationId: OPERATION, code: null })).toEqual({ status: "failed" });
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "", message: "fetch failed" } });
    expect(await createPremiumGift({ operationId: OPERATION, code: null })).toEqual({ status: "unconfirmed" });
    mocks.rpc.mockRejectedValue(new Error("socket"));
    expect(await createPremiumGift({ operationId: OPERATION, code: null })).toEqual({ status: "unconfirmed" });
    expect(logged.mock.calls).toEqual([
      ["Admin gift creation failed:", "42501"], ["Admin gift creation failed:", "no answer"], ["Admin gift creation failed:", "no answer"],
    ]);
  });
});

describe("lecture des cadeaux", () => {
  it("ne lit rien sans accès administrateur", async () => {
    mocks.requireAdminForRequest.mockResolvedValue({ status: "denied" });
    expect(await loadPremiumGifts(1)).toEqual({ status: "denied" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rend la page demandée, ou la dernière si elle n’existe pas", async () => {
    mocks.rpc.mockResolvedValue({ data: read, error: null });
    const outcome = await loadPremiumGifts(9);
    expect(outcome).toMatchObject({ status: "ready", value: { page: 2, pageCount: 2, created: 21, used: 1 } });
    expect(mocks.rpc.mock.calls.map(([, args]) => args)).toEqual([{ p_limit: 20, p_offset: 160 }, { p_limit: 20, p_offset: 20 }]);
  });

  it("ne confond jamais un échec avec un zéro", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await loadPremiumGifts(1)).toEqual({ status: "unavailable" });
    for (const data of [null, {}, { ...read, used: null }, { ...read, items: [{ ...gift, status: "x" }] }, { ...read, items: [{ ...gift, memorial: {} }] }]) {
      mocks.rpc.mockResolvedValue({ data, error: null });
      expect(await loadPremiumGifts(1)).toEqual({ status: "error" });
    }
  });
});
