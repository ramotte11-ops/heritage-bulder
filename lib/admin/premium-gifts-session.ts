import { randomUUID } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import { SupabaseAdminGiftRepository } from "@/lib/adapters/supabase/admin-gift-repository";
import { generateActivationKey } from "@/lib/entitlement/activation-key";
import { premiumJournalGate } from "@/lib/premium-journal/runtime";
import { changeGift, giftJournal, issueGift } from "@/lib/premium-journal/wiring";
import { createServerSupabaseClient } from "@/lib/supabase/server-client";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { requireAdminForRequest } from "./admin-session";
import { verifyAdminCapability } from "./commerce-access";
import { reading, type Reading } from "./dashboard-session";
import { GIFT_OFFER, type ChangeGiftOutcome, type CreateGiftOutcome, type GiftRefusal, type PremiumGiftPage } from "./premium-gifts";
import { COMMERCE_PRICE_MANAGE_CAPABILITY, recentSecondFactor } from "./price-access";

/**
 * SERVER ONLY. Mission 12-C.5 — the only way into the Premium gifts. The gate
 * is inside, as for every entry point of ./admin-session.ts.
 *
 * Reading: any HERITAGE administrator. Creating, replacing a key and revoking
 * give or take Premium away, so they reuse Chef 10's sensitive-operation gate
 * as it is: session checked online, second factor of less than ten minutes,
 * `commerce.price.manage`. No capability is added.
 *
 * Every write goes through the independent journal (S2): without it, nothing
 * is attempted. A raw key only exists in the answer, once the journal has
 * proved the hash; it is never stored nor logged.
 */
const repository = () => new SupabaseAdminGiftRepository(createServiceRoleSupabaseClient());
const journal = () => giftJournal(premiumJournalGate());

export async function loadPremiumGifts(page: number): Promise<{ status: "denied" } | Reading<PremiumGiftPage>> {
  if ((await requireAdminForRequest()).status !== "granted") return { status: "denied" };
  return reading("premium gifts", async () => {
    const first = await repository().findPage(page);
    // A page number beyond the end opens the last page.
    const result = page > first.pageCount ? await repository().findPage(first.pageCount) : first;
    return { ...result, open: result.open && await journal().then(Boolean, () => false) };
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

async function authorize(code: string | null): Promise<{ adminAuthUserId: string } | { status: GiftRefusal }> {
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

async function guarded<T extends { status: string }>(action: string, code: string | null,
  run: (deps: NonNullable<Awaited<ReturnType<typeof journal>>>, adminUserId: string) => Promise<T>): Promise<T | { status: GiftRefusal }> {
  try {
    const access = await authorize(code);
    if ("status" in access) return access;
    const deps = await journal();
    return deps ? await run(deps, access.adminAuthUserId) : { status: "unavailable" };
  } catch (error) {
    unstable_rethrow(error);
    console.error("Admin gift action failed:", action);
    return { status: "unconfirmed" };
  }
}

/** Creates ONE gift. `operationId` names the request: sent twice, it creates nothing more. */
export async function createPremiumGift({ operationId, code }: { operationId: string; code: string | null }): Promise<CreateGiftOutcome> {
  return guarded<CreateGiftOutcome>("create", code, async (deps, adminUserId) => {
    const { rawKey, hash } = generateActivationKey();
    const result = await issueGift(deps, { operationId, adminUserId, offerId: GIFT_OFFER, keyHash: hash });
    if (result.status === "issued") {
      return result.keyHash === hash ? { status: "created", rawKey, expiresAt: result.expiresAt } : { status: "already_created" };
    }
    console.error("Admin gift action failed:", "create", result.status);
    return { status: result.status === "verifying" ? "unconfirmed" : "failed" };
  });
}

/** Refusals after which the gift can still be acted upon by trying again. */
const RETRY: readonly string[] = ["key_mismatch", "same_activation_key", "admin_action_in_progress"];

/** A lost key is replaced (the former one stops working), an unused gift is revoked. */
export async function changePremiumGift({ giftId, change, code }: {
  giftId: string; change: "replace" | "revoke"; code: string | null;
}): Promise<ChangeGiftOutcome> {
  return guarded<ChangeGiftOutcome>(change, code, async (deps, adminUserId) => {
    const key = change === "replace" ? generateActivationKey() : null;
    // A new identifier each time: an answer can only prove the key made here.
    const result = await changeGift(deps, { giftId, adminOp: randomUUID(), adminUserId, nextKeyHash: key?.hash ?? null });
    if (result.status === "applied") return key ? { status: "replaced", rawKey: key.rawKey } : { status: "revoked" };
    if (result.status === "refused" && !RETRY.includes(result.reason)) return { status: "not_available" };
    console.error("Admin gift action failed:", change, result.status);
    return { status: result.status === "verifying" ? "unconfirmed" : "failed" };
  });
}
