import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminPriceChangeView } from "@/lib/admin/price-access";

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  active: vi.fn(),
  read: vi.fn(),
  prepare: vi.fn(),
  confirm: vi.fn(),
  verify: vi.fn(),
  resume: vi.fn(),
  cancel: vi.fn(),
  reuse: vi.fn(),
  adopt: vi.fn(),
  abandon: vi.fn(),
  inspect: vi.fn(),
  fresh: vi.fn(),
  factors: vi.fn(),
  challenge: vi.fn(),
  revalidate: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/admin/commerce-access", () => ({ verifyAdminCapability: mocks.authorize }));
vi.mock("@/lib/admin/price-access", () => ({
  COMMERCE_PRICE_MANAGE_CAPABILITY: "commerce.price.manage",
  priceErrorMessage: (code: string) => code,
  recentSecondFactor: mocks.fresh,
  readActivePrice: mocks.active,
  readPriceChange: mocks.read,
  preparePriceChange: mocks.prepare,
  confirmPriceActivation: mocks.confirm,
  verifyPriceChange: mocks.verify,
  resumePriceActivation: mocks.resume,
  cancelPriceActivation: mocks.cancel,
  prepareReturnToVersion: mocks.reuse,
  prepareAdoptCurrent: mocks.adopt,
  abandonPriceChange: mocks.abandon,
  inspectPricePointer: mocks.inspect,
}));
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseServiceRoleEnv: () => ({ serviceRoleKey: "secret-fictif-12b3" }),
}));
vi.mock("@/lib/supabase/server-client", () => ({
  createServerSupabaseClient: () => ({
    auth: { mfa: { listFactors: mocks.factors, challengeAndVerify: mocks.challenge } },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidate }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error("REDIRECT " + url); },
}));

import { submitTariff } from "./actions";
import { allowedChangeOperations, openIntent, parseTariffAmount, sealIntent, type Operation } from "./intent";

const admin = { userId: "test-admin", sessionId: "test-session", amr: [] };
const versionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const requestId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const fingerprint = "b".repeat(64);
const versionPath = "/admin/ventes/tarification?version=" + versionId;
const granted = { status: "granted", admin };

function view(
  nextStep: AdminPriceChangeView["nextStep"],
  state: AdminPriceChangeView["change"]["state"] = "verified",
): { status: "ok"; data: AdminPriceChangeView } {
  const date = "2026-12-09T12:00:00Z";
  return {
    status: "ok", data: {
      change: {
        versionId, amountMinor: 12900, confirmation: state === "verified" ? fingerprint : null, state,
        version: "pv:" + versionId, currency: "EUR", taxIncluded: true, payment: "one_time",
        source: "create", reusesVersionId: null, previousVersionId: null, previousAmountMinor: 11900,
        createdAt: date, createdBy: admin.userId, verifiedAt: date,
        activatedAt: null, activatedBy: null, retiredAt: null, closedAt: null, failureCode: null,
      },
      nextStep, history: [], historyTotal: 0,
    },
  };
}

function submit(token: string, fields: Record<string, string> = {}) {
  const data = new FormData();
  data.set("intent", token);
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return submitTariff({ mode: "idle" }, data);
}

function issue(operation: Operation) {
  return sealIntent(admin, { type: "operation", operation });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.authorize.mockResolvedValue(granted);
  mocks.fresh.mockReturnValue(true);
  mocks.read.mockResolvedValue(view("confirm_activation"));
  mocks.factors.mockResolvedValue({ data: { totp: [{ status: "verified", id: "fixture-totp" }] }, error: null });
  mocks.challenge.mockResolvedValue({ error: null });
});

describe("formulaires de tarification", () => {
  it.each([
    ["119", 11900], ["129,1", 12910], ["129.01", 12901], ["1,00", 100], ["10000", 1000000],
    ["0,99", null], ["10000,01", null], ["1.001", null], ["1e3", null], ["12 000", null], ["-12", null], ["", null],
  ])("convertit %s en centimes entiers (%s)", (input, expected) => {
    expect(parseTariffAmount(input)).toBe(expected);
  });

  it("scelle les données et refuse autre identité, autre session, falsification et expiration", () => {
    vi.useFakeTimers();
    try {
      const token = issue({ kind: "confirm", versionId, confirmation: fingerprint });
      expect(token).not.toContain(fingerprint);
      expect(openIntent(admin, token)).toMatchObject({ type: "operation", operation: { confirmation: fingerprint } });
      expect(openIntent({ ...admin, sessionId: "other" }, token)).toBeNull();
      expect(openIntent({ ...admin, userId: "other" }, token)).toBeNull();
      expect(openIntent(admin, (token[0] === "a" ? "b" : "a") + token.slice(1))).toBeNull();
      vi.advanceTimersByTime(30 * 60 * 1000 + 1);
      expect(openIntent(admin, token)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["denied", "recovery_locked", "unavailable"])("refuse directement une action en état %s", async (status) => {
    mocks.authorize.mockResolvedValue({ status });
    expect(await submit(issue({ kind: "prepare", requestId }), { amount: "129" })).toEqual({ mode: "blocked", message: status });
    expect(mocks.authorize).toHaveBeenCalledWith("commerce.price.manage");
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("préserve le requestId et le montant après MFA, sans relancer avant un POST explicite", async () => {
    mocks.fresh.mockReturnValue(false);
    const first = await submit(issue({ kind: "prepare", requestId }), { amount: "129,01" });
    expect(first.mode).toBe("mfa");
    if (first.mode !== "mfa") throw new Error("défi absent");
    expect(await submit(first.token, { code: "bad" })).toMatchObject({ mode: "mfa" });
    expect(mocks.challenge).not.toHaveBeenCalled();
    mocks.fresh.mockReturnValue(true);
    const after = await submit(first.token, { code: "123456" });
    expect(mocks.challenge).toHaveBeenCalledWith({ factorId: "fixture-totp", code: "123456" });
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(after.mode).toBe("continue");
    if (after.mode !== "continue") throw new Error("poursuite absente");
    mocks.prepare.mockResolvedValue({ status: "ok", data: { change: { versionId } } });
    await expect(submit(after.token, { amount: "999" })).rejects.toThrow("REDIRECT " + versionPath);
    expect(mocks.prepare).toHaveBeenCalledExactlyOnceWith({ requestId, amountMinor: 12901 });
    expect(mocks.read).toHaveBeenCalledExactlyOnceWith(versionId);
  });

  it("refuse dès que le compte change pendant la vérification", async () => {
    mocks.authorize.mockResolvedValueOnce(granted)
      .mockResolvedValueOnce({ status: "granted", admin: { ...admin, sessionId: "other" } });
    const result = await submit(issue({ kind: "prepare", requestId }), { amount: "129" });
    expect(result.mode).toBe("blocked");
    expect(mocks.prepare).not.toHaveBeenCalled();
  });

  it("demande une confirmation explicite, fidèle au dernier état du moteur", async () => {
    const token = issue({ kind: "confirm", versionId, confirmation: fingerprint });
    expect(await submit(token)).toMatchObject({ mode: "message" });
    expect(mocks.confirm).not.toHaveBeenCalled();
    mocks.read.mockResolvedValueOnce(view("verify_again"));
    expect(await submit(token, { ack: "yes" })).toMatchObject({ mode: "review", href: versionPath });
    mocks.read.mockResolvedValueOnce(view("resume_activation", "activating"));
    expect(await submit(token, { ack: "yes" })).toMatchObject({ mode: "review", href: versionPath });
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("reprend un état durable après un MFA expiré par relecture et action distincte", async () => {
    mocks.confirm.mockResolvedValue({
      status: "pending", reason: "reauthorization_required", authorization: "reauthentication_required",
      data: { versionId }, message: "Interruption",
    });
    const interrupted = await submit(issue({ kind: "confirm", versionId, confirmation: fingerprint }), { ack: "yes" });
    expect(interrupted).toMatchObject({ mode: "mfa", message: expect.stringContaining("expiré pendant") });
    expect(mocks.confirm).toHaveBeenCalledExactlyOnceWith({ versionId, confirmation: fingerprint });
    if (interrupted.mode !== "mfa") throw new Error("défi absent");
    mocks.read.mockResolvedValue(view("resume_activation", "activating"));
    expect(await submit(interrupted.token, { code: "123456" })).toMatchObject({ mode: "review", href: versionPath });
    expect(mocks.read).toHaveBeenCalledTimes(2);
    expect(mocks.confirm).toHaveBeenCalledOnce();
    expect(mocks.resume).not.toHaveBeenCalled();
  });

  it.each(["denied", "recovery_locked", "unavailable"])("ne propose aucune reprise après révocation (%s)", async (authorization) => {
    mocks.prepare.mockResolvedValue({
      status: "pending", reason: "reauthorization_required", authorization, data: { versionId }, message: "Interruption",
    });
    expect(await submit(issue({ kind: "prepare", requestId }), { amount: "129" })).toEqual({ mode: "blocked", message: "Interruption" });
    expect(mocks.read).not.toHaveBeenCalled();
    expect(mocks.challenge).not.toHaveBeenCalled();
  });

  it("ne confirme pas l’activation si une relecture autorisée échoue", async () => {
    mocks.read.mockResolvedValueOnce(view("confirm_activation")).mockResolvedValueOnce({ status: "denied", message: "Accès retiré" });
    mocks.confirm.mockResolvedValue({ status: "ok", data: { change: { versionId } } });
    expect(await submit(issue({ kind: "confirm", versionId, confirmation: fingerprint }), { ack: "yes" }))
      .toEqual({ mode: "blocked", message: "Accès retiré" });
  });

  it.each([
    ["resume", "resume_activation"], ["cancel", "resume_activation"],
    ["abandon", "confirm_activation"], ["verify", "confirm_provider_result"], ["reuse", "none"],
  ] as const)("n’appelle que le contrat %s autorisé par %s", async (kind, nextStep) => {
    const state = kind === "reuse" ? "retired" : nextStep === "resume_activation" ? "activating" : "verified";
    mocks.read.mockResolvedValue(view(nextStep, state));
    mocks[kind].mockResolvedValue({ status: "ok", data: { change: { versionId } } });
    const op: Operation = kind === "reuse" ? { kind, versionId, requestId, amountMinor: 12900 } : { kind, versionId };
    await expect(submit(issue(op), { ack: "yes" })).rejects.toThrow("REDIRECT " + versionPath);
    expect(mocks[kind]).toHaveBeenCalledOnce();
  });

  it("n’adopte un prix désigné que si le registre ne contient aucun tarif actif", async () => {
    const token = issue({ kind: "adopt", requestId });
    mocks.active.mockResolvedValueOnce({ status: "ok", data: { amountMinor: 11900 } })
      .mockResolvedValueOnce({ status: "ok", data: null });
    expect(await submit(token)).toMatchObject({ mode: "blocked" });
    expect(mocks.adopt).not.toHaveBeenCalled();
    mocks.adopt.mockResolvedValue({ status: "ok", data: { change: { versionId } } });
    await expect(submit(token)).rejects.toThrow("REDIRECT " + versionPath);
    expect(mocks.adopt).toHaveBeenCalledExactlyOnceWith({ requestId });
  });

  it("rend exactement les commandes de reprise définies par l’étape autoritative", () => {
    expect(allowedChangeOperations(view("create_at_provider", "prepared").data)).toEqual(["verify", "abandon"]);
    expect(allowedChangeOperations(view("resume_activation", "activating").data)).toEqual(["resume", "cancel"]);
    expect(allowedChangeOperations(view("none", "active").data)).toEqual([]);
  });
});
