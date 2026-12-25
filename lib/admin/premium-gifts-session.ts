import { unstable_rethrow } from "next/navigation";
import { SupabaseAdminGiftRepository } from "@/lib/adapters/supabase/admin-gift-repository";
import { generateActivationKey } from "@/lib/entitlement/activation-key";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { requireAdminForRequest } from "./admin-session";
import { verifyAdminCapability } from "./commerce-access";
import { reading, type Reading } from "./dashboard-session";
import { GIFT_OFFER, type CreateGiftOutcome, type PremiumGiftPage } from "./premium-gifts";
import { COMMERCE_PRICE_MANAGE_CAPABILITY, recentSecondFactor } from "./price-access";

/**
 * SERVER ONLY. Mission 12-C.5 — the only way into the Premium gifts. The gate
 * is inside, as for every entry point of ./admin-session.ts.
 *
 * Reading: any HERITAGE administrator. Creating gives Premium away, so it
 * reuses Chef 10's sensitive-operation gate as it is: session checked online,
 * second factor of less than ten minutes, `commerce.price.manage`. No
 * capability is added.
 */
const repository = () => new SupabaseAdminGiftRepository(createServiceRoleSupabaseClient());

export async function loadPremiumGifts(page: number): Promise<{ status: "denied" } | Reading<PremiumGiftPage>> {
  if ((await requireAdminForRequest()).status !== "granted") return { status: "denied" };
  return reading("premium gifts", async () => {
    const result = await repository().findPage(page);
    // A page number beyond the end opens the last page.
    return page > result.pageCount ? repository().findPage(result.pageCount) : result;
  });
}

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

async function authorize(code: string | null): Promise<{ adminAuthUserId: string } | Exclude<CreateGiftOutcome, { status: "created" }>> {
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

/** Error codes PostgreSQL and PostgREST give when they answered: nothing was committed. */
const ANSWERED = /^(?:[0-9A-Z]{5}|PGRST[12]\d\d)$/;

/**
 * Creates ONE gift. `operationId` names the request: sent twice, it creates
 * nothing more. The raw key only exists in this answer, after the commit; it is
 * never stored nor logged.
 */
export async function createPremiumGift({ operationId, code }: { operationId: string; code: string | null }): Promise<CreateGiftOutcome> {
  try {
    const access = await authorize(code);
    if ("status" in access) return access;
    const { rawKey, hash } = generateActivationKey();
    const result = await repository().issue({ ...access, operationId, offerId: GIFT_OFFER, keyHash: hash });
    if (result.outcome === "created") return { status: "created", rawKey, expiresAt: result.expiresAt };
    return { status: result.outcome === "conflict" ? "failed" : result.outcome };
  } catch (error) {
    unstable_rethrow(error);
    const errorCode = (error as { code?: unknown } | null)?.code;
    const answered = typeof errorCode === "string" && ANSWERED.test(errorCode);
    console.error("Admin gift creation failed:", answered ? errorCode : "no answer");
    return { status: answered ? "failed" : "unconfirmed" };
  }
}
