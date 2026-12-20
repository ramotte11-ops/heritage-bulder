"use server";

import type { CommerceStatusResult } from "@/lib/commerce/family/family-commerce-types";
import type { FamilyCommerceStatus, FamilyStartResult, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";
import type { KeyConversionView } from "@/lib/entitlement/key-conversion-view";

/** Local demonstration only: neither a key nor a right is read or written. */
export async function pilotKeyConversionAction(_previous: KeyConversionView, form: FormData): Promise<KeyConversionView> {
  if (process.env.NODE_ENV === "production") return { step: "stopped", notice: "refused" };
  if (form.get("intent") === "check") return { step: "confirm", stage: "draft", keyExpiresAt: null, notice: null };
  if (form.get("intent") === "confirm" && form.get("confirmTarget") === "pilot-tribute") {
    return { step: "done", stage: "draft", completeUntil: null };
  }
  return { step: "confirm", stage: "draft", keyExpiresAt: null, notice: "confirmation_required" };
}

/**
 * 10-C.1-C — actions du PILOTE (page de développement `page.dev.tsx`).
 * Aucune session, aucune base, aucun Stripe : des résultats SIMULÉS. Le
 * départ ne renvoie JAMAIS d'URL de paiement (aucune redirection possible).
 */
const START_KINDS: readonly Exclude<FamilyStartResult["kind"], "redirect">[] = [
  "pending", "verifying", "already_complete", "email_unverified", "review", "closed", "refused", "unavailable",
];

/**
 * 10-C.2 — `price_changed` : le tarif « en vigueur » du pilote est `nextCents`
 * (fictif). Un tarif présenté différent rend `price_changed` ; le même rend
 * l'attente simulée (aucune redirection).
 */
export async function pilotStartAction(kind: string, nextCents: number, presented: PresentedQuote | null): Promise<FamilyStartResult> {
  if (process.env.NODE_ENV === "production") return { kind: "unavailable" };
  await new Promise((resolve) => setTimeout(resolve, 600));
  if (kind === "price_changed") {
    const current = { version: `pv:pilot-${nextCents}`, amountMinor: nextCents };
    return presented?.version === current.version && presented.amountMinor === current.amountMinor
      ? { kind: "pending" }
      : { kind: "price_changed", price: current };
  }
  const found = START_KINDS.find((value) => value === kind);
  return { kind: found ?? "unavailable" } as FamilyStartResult;
}

export async function pilotRefreshAction(status: FamilyCommerceStatus): Promise<CommerceStatusResult> {
  if (process.env.NODE_ENV === "production") return { kind: "unavailable" };
  return { kind: "status", status };
}
