import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn(), send: vi.fn(), verify: vi.fn(), resume: vi.fn() }));
vi.mock("@/lib/auth/heritage-session", () => ({ getHeritageActor: mocks.actor }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/supabase/env", () => ({ getSupabasePublicEnv: () => ({ url: "http://localhost", anonKey: "fixture" }) }));
vi.mock("@/lib/owner/server-deletion-register", () => ({ resumeNextMemorialDeletion: mocks.resume }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { signInWithOtp: mocks.send, verifyOtp: mocks.verify } }),
}));

import { changeMemorialDeletionAction as action } from "./deletion-actions";

const memorial = "9dc4284c-262b-4980-a56e-6634af22b31c";
const intent = "a02536c2-9fb5-4db8-a50d-bc259abc1a37";
const email = "owner@example.test";
const owner = { audience: "owner", identity: { id: "verified-auth-id", email }, owner: { id: "verified-owner-id" } };
const answer = (outcome: string, extra = {}) => ({ data: { outcome, ...extra }, error: null });
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("HERITAGE_MEMORIAL_DELETION", "enabled");
  mocks.actor.mockResolvedValue(owner);
});

describe("owner deletion action", () => {
  it("refuses a missing or expired session before any privileged lookup", async () => {
    mocks.actor.mockResolvedValue({ audience: "visitor" });
    for (const kind of ["draft", "published"]) {
      expect(await action(memorial, kind, "fr", "confirm", intent)).toEqual({ outcome: "refused" });
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("requires the localized word, only sends to the verified account, and forbids account creation", async () => {
    expect(await action(memorial, "published", "es", "send", intent, "SUPPRIMER")).toEqual({ outcome: "refused" });
    mocks.rpc.mockResolvedValue(answer("send"));
    mocks.send.mockResolvedValue({ error: null });
    expect(await action(memorial, "published", "es", "send", intent, "eliminar")).toEqual({ outcome: "sent" });
    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.rpc).toHaveBeenCalledWith("owner_memorial_deletion_v1", expect.objectContaining({ p_intent: intent, p_email: email }));
    expect(mocks.send).toHaveBeenCalledWith({ email, options: { shouldCreateUser: false } });
  });

  it("does not record proof for a rejected code or a changed identity", async () => {
    mocks.rpc.mockResolvedValue(answer("check", { attempt: 2 }));
    mocks.verify.mockResolvedValueOnce({ data: { user: null }, error: { code: "otp_expired" } })
      .mockResolvedValueOnce({ data: { user: { id: "verified-auth-id", email } }, error: null });
    expect(await action(memorial, "published", "fr", "verify", intent, "123456")).toEqual({ outcome: "refused" });
    mocks.actor.mockResolvedValueOnce(owner).mockResolvedValueOnce({ ...owner, identity: { ...owner.identity, id: "changed" } });
    expect(await action(memorial, "published", "fr", "verify", intent, "123456")).toEqual({ outcome: "refused" });
    expect(mocks.rpc.mock.calls.map((call) => call[1].p_operation)).toEqual(["check", "check"]);
  });

  it("records recent proof separately from the explicit final confirmation", async () => {
    mocks.rpc.mockResolvedValueOnce(answer("check", { attempt: 2 })).mockResolvedValueOnce(answer("verified"))
      .mockResolvedValueOnce(answer("pending")).mockResolvedValueOnce(answer("closed"))
      .mockResolvedValueOnce({ data: true, error: null });
    mocks.resume.mockResolvedValue(intent);
    mocks.verify.mockResolvedValue({ data: { user: { id: "verified-auth-id", email } }, error: null });
    expect(await action(memorial, "published", "fr", "verify", intent, "654321")).toEqual({ outcome: "verified" });
    expect(mocks.rpc.mock.calls.map((call) => call[1].p_operation)).toEqual(["check", "prove"]);
    expect(mocks.rpc).toHaveBeenLastCalledWith("owner_memorial_deletion_v1", expect.objectContaining({ p_attempt: 2 }));
    expect(await action(memorial, "published", "fr", "confirm", intent)).toEqual({ outcome: "closed" });
    expect(mocks.rpc).toHaveBeenLastCalledWith("claim_memorial_deletion_family_notice_v1", expect.objectContaining({ p_id: intent }));
  });

  it("keeps the operation pending during an outage and does not ask for another OTP", async () => {
    mocks.rpc.mockResolvedValueOnce(answer("pending")).mockResolvedValueOnce(answer("closed"))
      .mockResolvedValueOnce({ data: false, error: null });
    mocks.resume.mockRejectedValueOnce(new Error("provider is unavailable"));
    expect(await action(memorial, "published", "fr", "confirm", intent)).toEqual({ outcome: "pending" });
    expect(await action(memorial, "published", "fr", "confirm", intent)).toEqual({ outcome: "alreadyConfirmed" });
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.verify).not.toHaveBeenCalled();
  });
});
