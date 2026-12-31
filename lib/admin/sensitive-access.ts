import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { verifyAdminCapability } from "./commerce-access";
import { COMMERCE_PRICE_MANAGE_CAPABILITY, recentSecondFactor } from "./price-access";

/**
 * SERVER ONLY. The sensitive-operation gate of the administration, moved
 * unchanged out of ./premium-gifts-session.ts (12-C.5) to be shared with the
 * partners (INFLUENCE-01): session checked online, second factor of less than
 * ten minutes — asked on the spot when it is older — and
 * `commerce.price.manage`. No capability is added.
 */
export type SensitiveRefusal = "denied" | "locked" | "failed" | "code_required" | "code_refused" | "too_many_codes";

type CodeCheck = "verified" | "code_refused" | "too_many_codes" | "failed";

async function verifyCode(code: string): Promise<CodeCheck> {
  const { auth } = await createServerSupabaseClient();
  const factors = await auth.mfa.listFactors();
  if (factors.error) return "failed";
  // Any registered device will do: the main one or the spare one.
  for (const { id, status } of factors.data.totp) {
    if (status !== "verified") continue;
    const { error } = await auth.mfa.challengeAndVerify({ factorId: id, code });
    if (!error) return "verified";
    if (error.status === 429) return "too_many_codes";
    if (error.status === undefined || error.status >= 500) return "failed";
  }
  return "code_refused";
}

export async function authorizeSensitiveOperation(code: string | null): Promise<{ adminAuthUserId: string } | { status: SensitiveRefusal }> {
  const verify = () => verifyAdminCapability(COMMERCE_PRICE_MANAGE_CAPABILITY);
  const recent = (amr: unknown) => recentSecondFactor(amr, Math.floor(Date.now() / 1000));
  const refusal = (status: "denied" | "recovery_locked" | "unavailable") =>
    ({ status: status === "recovery_locked" ? "locked" : status === "unavailable" ? "failed" : "denied" }) as const;

  const gate = await verify();
  if (gate.status !== "granted") return refusal(gate.status);
  if (recent(gate.admin.amr)) return { adminAuthUserId: gate.admin.userId };
  if (code === null) return { status: "code_required" };
  if (!/^\d{6}$/.test(code)) return { status: "code_refused" };

  const check = await verifyCode(code);
  if (check !== "verified") return { status: check };
  const again = await verify();
  if (again.status !== "granted") return refusal(again.status);
  // Same person, same session as before the code.
  if (again.admin.userId !== gate.admin.userId || again.admin.sessionId !== gate.admin.sessionId) return { status: "denied" };
  return recent(again.admin.amr) ? { adminAuthUserId: again.admin.userId } : { status: "code_required" };
}
