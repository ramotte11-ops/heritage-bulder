import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ actor: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/auth/heritage-session", () => ({ getHeritageActor: mocks.actor }));
vi.mock("@/lib/supabase/service-role-client", () => ({
  createServiceRoleSupabaseClient: () => ({ rpc: mocks.rpc }),
}));

import { changeTributeVisibilityAction } from "./visibility-actions";

const memorial = "9dc4284c-262b-4980-a56e-6634af22b31c";
const owner = { audience: "owner", identity: { id: "verified-auth-id" }, owner: { id: "verified-owner-id" } };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.actor.mockResolvedValue(owner);
});

describe("owner visibility mutation", () => {
  it("refuses a visitor without a session and a session that no longer validates", async () => {
    mocks.actor.mockResolvedValueOnce({ audience: "visitor" }).mockResolvedValueOnce({ audience: "visitor" });
    await expect(changeTributeVisibilityAction(memorial, "withdraw", 0)).resolves.toBe("refused");
    await expect(changeTributeVisibilityAction(memorial, "restore", 1)).resolves.toBe("refused");
    expect(mocks.actor).toHaveBeenCalledTimes(2);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("sends the authenticated identities and the displayed revision to the service RPC", async () => {
    mocks.rpc.mockResolvedValue({ data: "expired", error: null });
    await expect(changeTributeVisibilityAction(memorial, "restore", 7)).resolves.toBe("expired");
    expect(mocks.rpc).toHaveBeenCalledWith("set_memorial_withdrawal_v1", {
      p_memorial_id: memorial,
      p_owner_id: owner.owner.id,
      p_auth_user_id: owner.identity.id,
      p_withdraw: false,
      p_expected_revision: 7,
    });
  });

  it("rejects malformed or forged action parameters before consulting the session", async () => {
    await expect(changeTributeVisibilityAction("fake", "withdraw", 0)).resolves.toBe("refused");
    await expect(changeTributeVisibilityAction(memorial, "publish", 0)).resolves.toBe("refused");
    await expect(changeTributeVisibilityAction(memorial, "withdraw", -1)).resolves.toBe("refused");
    expect(mocks.actor).not.toHaveBeenCalled();
  });
});
