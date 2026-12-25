"use server";

import { createPremiumGift } from "@/lib/admin/premium-gifts-session";
import type { CreateGiftOutcome } from "@/lib/admin/premium-gifts";

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Mission 12-C.5 — two fields are read: the request's name and a code. Who is asking comes from the session. */
export async function offerPremiumGiftAction(form: FormData): Promise<CreateGiftOutcome> {
  const operationId = form.get("operationId");
  const code = form.get("code");
  if (typeof operationId !== "string" || !UUID.test(operationId)) return { status: "failed" };
  return createPremiumGift({ operationId, code: typeof code === "string" ? code.replace(/\s/g, "") : null });
}
