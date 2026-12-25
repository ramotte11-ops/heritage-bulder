import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashActivationKey, parseActivationKey } from "@/lib/entitlement/activation-key";

const mocks = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(), verifyAdminCapability: vi.fn(), rpc: vi.fn(),
  listFactors: vi.fn(), challengeAndVerify: vi.fn(),
  giftJournal: vi.fn(), issueGift: vi.fn(), changeGift: vi.fn(),
}));
vi.mock("@/lib/premium-journal/runtime", () => ({ premiumJournalGate: () => null }));
vi.mock("@/lib/premium-journal/wiring", () => ({ giftJournal: mocks.giftJournal, issueGift: mocks.issueGift, changeGift: mocks.changeGift }));
vi.mock("./admin-session", () => ({ requireAdminForRequest: mocks.requireAdminForRequest }));
vi.mock("./commerce-access", () => ({ verifyAdminCapability: mocks.verifyAdminCapability }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/server-client", () => ({
  createServerSupabaseClient: async () => ({ auth: { mfa: { listFactors: mocks.listFactors, challengeAndVerify: mocks.challengeAndVerify } } }),
}));

const { changePremiumGift, createPremiumGift, loadPremiumGifts } = await import("./premium-gifts-session");

const OPERATION = "c5000000-0000-4000-8000-000000000001";
const ADMIN = "a0000000-0000-4000-8000-000000000001";
const now = () => Math.floor(Date.now() / 1000);
const granted = (age: number, over = {}) =>
  ({ status: "granted", admin: { userId: ADMIN, sessionId: "s1", amr: [{ method: "totp", timestamp: now() - age }], ...over } });
const DEPS = { journal: true };
/** The journal proves the very hash it was given. */
const proves = () => mocks.issueGift.mockImplementation(async (_deps, { keyHash }) => ({ status: "issued", giftId: OPERATION, keyHash, expiresAt: "2027-12-25T10:00:00.000000Z" }));
const hashOf = (rawKey: string) => {
  const parsed = parseActivationKey(rawKey);
  if (!parsed.ok) throw new Error("key");
  return hashActivationKey(parsed.key);
};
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
  mocks.giftJournal.mockResolvedValue(DEPS);
  mocks.listFactors.mockResolvedValue({ data: { totp: [{ id: "f1", status: "verified" }, { id: "f2", status: "verified" }] }, error: null });
  logged = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("création d’un cadeau Premium", () => {
  it("rend une seule fois une clé HH1 dont seule l’empreinte part au journal", async () => {
    proves();
    const outcome = await createPremiumGift({ operationId: OPERATION, code: null });
    if (outcome.status !== "created") throw new Error(outcome.status);
    expect(mocks.issueGift).toHaveBeenCalledExactlyOnceWith(DEPS, {
      operationId: OPERATION, adminUserId: ADMIN, offerId: "intemporel", keyHash: hashOf(outcome.rawKey),
    });
    expect(mocks.verifyAdminCapability).toHaveBeenCalledWith("commerce.price.manage");
    expect(logged).not.toHaveBeenCalled();
  });

  it.each([["denied", "denied"], ["recovery_locked", "locked"], ["unavailable", "failed"]])("n’écrit rien si l’accès répond %s", async (status, expected) => {
    mocks.verifyAdminCapability.mockResolvedValue({ status });
    expect(await createPremiumGift({ operationId: OPERATION, code: "123456" })).toEqual({ status: expected });
    expect(mocks.challengeAndVerify).not.toHaveBeenCalled();
    expect(mocks.giftJournal).not.toHaveBeenCalled();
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
    expect(mocks.issueGift).not.toHaveBeenCalled();

    mocks.challengeAndVerify.mockResolvedValueOnce({ error: { status: 422 } }).mockResolvedValueOnce({ error: null });
    mocks.verifyAdminCapability.mockResolvedValueOnce(granted(601)).mockResolvedValueOnce(granted(0));
    proves();
    expect((await createPremiumGift({ operationId: OPERATION, code: "123456" })).status).toBe("created");
  });

  it.each([[{ userId: "other" }, "denied"], [{ sessionId: "s2" }, "denied"], [{ amr: [] }, "code_required"]])(
    "refuse si le compte, la session ou le code a changé entre-temps (%o)", async (over, expected) => {
      mocks.challengeAndVerify.mockResolvedValue({ error: null });
      mocks.verifyAdminCapability.mockResolvedValueOnce(granted(601)).mockResolvedValueOnce(granted(0, over));
      expect(await createPremiumGift({ operationId: OPERATION, code: "123456" })).toEqual({ status: expected });
      expect(mocks.issueGift).not.toHaveBeenCalled();
    });

  it("ne tente rien sans journal en service", async () => {
    mocks.giftJournal.mockResolvedValue(null);
    expect(await createPremiumGift({ operationId: OPERATION, code: null })).toEqual({ status: "unavailable" });
    expect(await changePremiumGift({ giftId: OPERATION, change: "revoke", code: null })).toEqual({ status: "unavailable" });
    expect(mocks.issueGift).not.toHaveBeenCalled();
    expect(mocks.changeGift).not.toHaveBeenCalled();
  });

  it("ne remet aucune clé dont l’empreinte n’est pas celle du cadeau, ni sans preuve", async () => {
    const answers = [[{ status: "issued", keyHash: "0".repeat(64) }, "already_created"], [{ status: "verifying" }, "unconfirmed"], [{ status: "anomaly" }, "failed"]] as const;
    for (const [answer, status] of answers) {
      mocks.issueGift.mockResolvedValue(answer);
      expect(await createPremiumGift({ operationId: OPERATION, code: null })).toEqual({ status });
    }
    mocks.issueGift.mockRejectedValue(new Error("HH1-SECRET"));
    expect(await createPremiumGift({ operationId: OPERATION, code: null })).toEqual({ status: "unconfirmed" });
    expect(JSON.stringify(logged.mock.calls)).not.toContain("HH1-");
  });
});

describe("clé perdue et révocation", () => {
  it("rend la clé remplaçante seulement une fois appliquée, avec un identifiant neuf à chaque essai", async () => {
    mocks.changeGift.mockResolvedValue({ status: "applied" });
    const first = await changePremiumGift({ giftId: OPERATION, change: "replace", code: null });
    if (first.status !== "replaced") throw new Error(first.status);
    await changePremiumGift({ giftId: OPERATION, change: "replace", code: null });
    const [one, two] = mocks.changeGift.mock.calls.map(([, request]) => request);
    expect(one).toMatchObject({ giftId: OPERATION, adminUserId: ADMIN, nextKeyHash: hashOf(first.rawKey) });
    expect(two.adminOp).not.toBe(one.adminOp);
    expect(await changePremiumGift({ giftId: OPERATION, change: "revoke", code: null })).toEqual({ status: "revoked" });
    expect(mocks.changeGift.mock.lastCall![1].nextKeyHash).toBeNull();
  });

  it("exige la même autorisation que la création et traduit les refus", async () => {
    mocks.verifyAdminCapability.mockResolvedValueOnce({ status: "denied" }).mockResolvedValueOnce(granted(601));
    expect(await changePremiumGift({ giftId: OPERATION, change: "revoke", code: null })).toEqual({ status: "denied" });
    expect(await changePremiumGift({ giftId: OPERATION, change: "revoke", code: null })).toEqual({ status: "code_required" });
    expect(mocks.changeGift).not.toHaveBeenCalled();
    for (const [answer, status] of [[{ status: "refused", reason: "key_consumed" }, "not_available"], [{ status: "refused", reason: "key_mismatch" }, "failed"],
      [{ status: "verifying" }, "unconfirmed"], [{ status: "anomaly", reason: "x" }, "failed"]] as const) {
      mocks.changeGift.mockResolvedValue(answer);
      expect(await changePremiumGift({ giftId: OPERATION, change: "replace", code: null })).toEqual({ status });
    }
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

  it("annonce la création indisponible sans journal, sans perdre l’historique", async () => {
    mocks.rpc.mockResolvedValue({ data: read, error: null });
    mocks.giftJournal.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("blobs")).mockResolvedValueOnce(DEPS);
    for (const open of [false, false, true]) expect(await loadPremiumGifts(1)).toMatchObject({ status: "ready", value: { open, created: 21 } });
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
