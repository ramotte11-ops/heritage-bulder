"use server";

import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import { familyCommerceRuntime } from "@/lib/commerce/family/runtime";
import type { CommerceStatusResult, FamilyStartResult } from "@/lib/commerce/family/family-commerce-types";

/**
 * Chef 10, 10-C.1-C — les deux actions du parcours familial de paiement.
 *
 * Le navigateur ne transmet QU'UN identifiant d'hommage : il est
 * ré-autorisé pour la session à chaque appel (`authorizeMemorialForRequest`,
 * réponse unique pour « inexistant » et « pas à vous »). Le propriétaire est
 * celui de la session ; le prix, la devise, la commande et les droits sont
 * décidés par le serveur seul (lib/commerce/family/family-commerce.ts).
 */

export async function startCompleteCheckoutAction(memorialId: string): Promise<FamilyStartResult> {
  const runtime = familyCommerceRuntime();
  if (runtime === null) return { kind: "unavailable" };
  let access;
  try {
    access = await authorizeMemorialForRequest(memorialId);
  } catch {
    return { kind: "unavailable" };
  }
  if (access.status !== "granted") return { kind: "refused" };
  return runtime.start(access.ownerId, access.memorialId);
}

export type { CommerceStatusResult } from "@/lib/commerce/family/family-commerce-types";

/**
 * Relecture de l'état en base, SANS appel au fournisseur : la consultation
 * répétée côté navigateur est bornée et espacée (CommerceStatusPanel), et
 * ne coûte qu'une lecture SQL. La convergence vient du webhook et du
 * rapprochement.
 */
export async function readCommerceStatusAction(memorialId: string, context: "space" | "return" = "return"): Promise<CommerceStatusResult> {
  const runtime = familyCommerceRuntime();
  if (runtime === null) return { kind: "unavailable" };
  try {
    const access = await authorizeMemorialForRequest(memorialId);
    if (access.status !== "granted") return { kind: "refused" };
    const status = await runtime.status(access.ownerId, access.memorialId, context === "space" ? "space" : "return");
    return status === null ? { kind: "refused" } : { kind: "status", status };
  } catch {
    return { kind: "unavailable" };
  }
}
