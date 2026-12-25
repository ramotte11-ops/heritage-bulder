"use server";

import { changePremiumGift, createPremiumGift } from "@/lib/admin/premium-gifts-session";
import type { ChangeGiftOutcome, CreateGiftOutcome } from "@/lib/admin/premium-gifts";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function codeOf(form: FormData): string | null {
  const code = form.get("code");
  return typeof code === "string" ? code.replace(/\s/g, "") : null;
}

/** Only the named fields are read. Who is asking comes from the session. */
export async function offerPremiumGiftAction(form: FormData): Promise<CreateGiftOutcome> {
  const operationId = form.get("operationId");
  if (typeof operationId !== "string" || !UUID.test(operationId)) return { status: "failed" };
  return createPremiumGift({ operationId, code: codeOf(form) });
}

export async function changePremiumGiftAction(form: FormData): Promise<ChangeGiftOutcome> {
  const giftId = form.get("giftId");
  const change = form.get("change");
  if (typeof giftId !== "string" || !UUID.test(giftId) || (change !== "replace" && change !== "revoke")) return { status: "failed" };
  return changePremiumGift({ giftId, change, code: codeOf(form) });
}
