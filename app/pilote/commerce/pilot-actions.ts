"use server";

import type { CommerceStatusResult } from "@/lib/commerce/family/family-commerce-types";
import type { FamilyCommerceStatus, FamilyStartResult } from "@/lib/commerce/family/family-commerce-types";

/**
 * 10-C.1-C — actions du PILOTE (page de développement `page.dev.tsx`).
 * Aucune session, aucune base, aucun Stripe : des résultats SIMULÉS. Le
 * départ ne renvoie JAMAIS d'URL de paiement (aucune redirection possible).
 */
const START_KINDS: readonly Exclude<FamilyStartResult["kind"], "redirect">[] = [
  "pending", "verifying", "already_complete", "email_unverified", "review", "closed", "refused", "unavailable",
];

export async function pilotStartAction(kind: string): Promise<FamilyStartResult> {
  if (process.env.NODE_ENV === "production") return { kind: "unavailable" };
  await new Promise((resolve) => setTimeout(resolve, 600));
  const found = START_KINDS.find((value) => value === kind);
  return { kind: found ?? "unavailable" } as FamilyStartResult;
}

export async function pilotRefreshAction(status: FamilyCommerceStatus): Promise<CommerceStatusResult> {
  if (process.env.NODE_ENV === "production") return { kind: "unavailable" };
  return { kind: "status", status };
}
