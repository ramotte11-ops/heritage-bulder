import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateActivationKey } from "@/lib/entitlement/activation-key";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth/heritage-session", () => ({ getHeritageActor: mocks.actor }));
vi.mock("@/lib/supabase/service-role-client", () => ({
  createServiceRoleSupabaseClient: () => ({ rpc: mocks.rpc }),
}));
vi.mock("@/lib/owner/deletion-recovery-gate", () => ({ heritageTrafficAllowed: () => true }));

import { keyConversionAction } from "./actions";
import { INITIAL_KEY_CONVERSION_VIEW } from "@/lib/entitlement/key-conversion-view";

const memorial = "9dc4284c-262b-4980-a56e-6634af22b31c";
const attempt = "1f0e2d3c-4b5a-4678-9abc-def012345678";
const owner = {
  audience: "owner",
  identity: { id: "0c7e5a3b-1f2d-4e6a-8b9c-5d4e3f2a1b0c" },
  owner: { id: "4b8f2c1e-7d0a-4c55-9e1b-3f6a2d9c8e71" },
};
const freeExpired = { accessLevel: "avis", status: "published", everPublished: true, publiclyVisible: false, withdrawn: false, pendingPublication: false, completeUntil: null };
const convertedPrivate = { ...freeExpired, accessLevel: "complet", withdrawn: true, completeUntil: "2036-12-16T10:00:00+00:00" };

function form(fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

function rpcAnswer(name: string, answer: unknown) {
  mocks.rpc.mockImplementation(async (rpc: string) => {
    if (rpc === "record_heritage_activation_attempt") return { data: [{ allowed: true, retry_after_seconds: 0 }], error: null };
    if (rpc === name) return { data: answer, error: null };
    return { data: null, error: { message: `unexpected ${rpc}` } };
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue(owner);
});

describe("key conversion action (14-T2)", () => {
  it("check: previews without consuming and describes the exact consequence (expired -> stays private)", async () => {
    const { rawKey } = generateActivationKey();
    rpcAnswer("preview_memorial_key_conversion_v1", { outcome: "eligible", keyExpiresAt: null, state: freeExpired });
    const view = await keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW, form({ intent: "check", activationKey: rawKey }));
    expect(view).toEqual({ step: "confirm", stage: "private_after_expiry", keyExpiresAt: null, notice: null });
    expect(mocks.rpc).not.toHaveBeenCalledWith("convert_memorial_with_activation_key_v1", expect.anything());
  });

  it("confirm without the explicit confirmation of THIS tribute consumes nothing", async () => {
    const { rawKey } = generateActivationKey();
    rpcAnswer("preview_memorial_key_conversion_v1", { outcome: "eligible", keyExpiresAt: null, state: freeExpired });
    const view = await keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW,
      form({ intent: "confirm", activationKey: rawKey, confirmTarget: "another-tribute" }));
    expect(view).toMatchObject({ step: "confirm", notice: "confirmation_required" });
    expect(mocks.rpc).not.toHaveBeenCalledWith("convert_memorial_with_activation_key_v1", expect.anything());
  });

  it("confirm sends the session identities, the key hash and the page's attempt id; shows the re-read result", async () => {
    const { rawKey, hash } = generateActivationKey();
    rpcAnswer("convert_memorial_with_activation_key_v1", { outcome: "converted", state: convertedPrivate });
    const view = await keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW,
      form({ intent: "confirm", activationKey: rawKey, confirmTarget: memorial }));
    expect(view).toEqual({ step: "done", stage: "withdrawn", completeUntil: "2036-12-16T10:00:00.000Z" });
    expect(mocks.rpc).toHaveBeenCalledWith("convert_memorial_with_activation_key_v1", {
      p_owner_id: owner.owner.id, p_auth_user_id: owner.identity.id, p_memorial_id: memorial, p_key_hash: hash, p_attempt_id: attempt,
    });
  });

  it("Premium already active: stops, says the key was not used", async () => {
    const { rawKey } = generateActivationKey();
    rpcAnswer("convert_memorial_with_activation_key_v1", { outcome: "already_premium", state: { ...freeExpired, accessLevel: "complet" } });
    await expect(keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW,
      form({ intent: "confirm", activationKey: rawKey, confirmTarget: memorial }))).resolves.toEqual({ step: "stopped", notice: "already_premium" });
  });

  it("a refused key lets the family correct the input", async () => {
    const { rawKey } = generateActivationKey();
    rpcAnswer("preview_memorial_key_conversion_v1", { outcome: "key_invalid" });
    await expect(keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW,
      form({ intent: "check", activationKey: rawKey }))).resolves.toEqual({ step: "enter", notice: "key_refused" });
  });

  it("refuses visitors and forged parameters before any database call", async () => {
    mocks.actor.mockResolvedValueOnce({ audience: "visitor", identity: null, owner: null });
    const { rawKey } = generateActivationKey();
    await expect(keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW, form({ intent: "check", activationKey: rawKey })))
      .resolves.toEqual({ step: "stopped", notice: "refused" });
    await expect(keyConversionAction("fake", attempt, INITIAL_KEY_CONVERSION_VIEW, form({ intent: "check", activationKey: rawKey })))
      .resolves.toEqual({ step: "stopped", notice: "refused" });
    await expect(keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW, form({ intent: "publish", activationKey: rawKey })))
      .resolves.toEqual({ step: "stopped", notice: "refused" });
    await expect(keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW, form({ intent: "check" })))
      .resolves.toEqual({ step: "enter", notice: "missing_key" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("a lost answer on confirmation is never shown as a success", async () => {
    const { rawKey } = generateActivationKey();
    mocks.rpc.mockImplementation(async (rpc: string) =>
      rpc === "record_heritage_activation_attempt"
        ? { data: [{ allowed: true, retry_after_seconds: 0 }], error: null }
        : { data: null, error: { message: "timeout" } });
    await expect(keyConversionAction(memorial, attempt, INITIAL_KEY_CONVERSION_VIEW,
      form({ intent: "confirm", activationKey: rawKey, confirmTarget: memorial }))).resolves.toEqual({ step: "enter", notice: "unavailable" });
  });
});
