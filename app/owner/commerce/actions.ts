"use server";

import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import { familyCommerceRuntime } from "@/lib/commerce/family/runtime";
import { siteUrlFromRequestHeaders } from "@/lib/supabase/site-url";
import type { CommerceStatusResult, FamilyStartResult, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";

/**
 * Chef 10, 10-C.1-C — les deux actions du parcours familial de paiement.
 *
 * Le navigateur ne transmet qu'un identifiant d'hommage (et, au départ, le
 * tarif qu'il a AFFICHÉ, 10-C.2 — simple affirmation comparée par le
 * serveur au tarif applicable, jamais un montant imposé). L'identifiant est
 * ré-autorisé pour la session à chaque appel (`authorizeMemorialForRequest`,
 * réponse unique pour « inexistant » et « pas à vous »). Le propriétaire est
 * celui de la session ; le prix, la devise, la commande et les droits sont
 * décidés par le serveur seul (lib/commerce/family/family-commerce.ts).
 */

/** Forme stricte du tarif présenté ; toute autre valeur vaut « aucun tarif vu ». */
function presentedQuote(value: unknown): PresentedQuote | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const { version, amountMinor } = value as Record<string, unknown>;
  if (typeof version !== "string" || !/^[A-Za-z0-9:._-]{1,64}$/.test(version)) return null;
  if (typeof amountMinor !== "number" || !Number.isSafeInteger(amountMinor) || amountMinor < 0 || amountMinor > 999_999_999) return null;
  return { version, amountMinor };
}

export async function startCompleteCheckoutAction(memorialId: string, presented: unknown = null): Promise<FamilyStartResult> {
  const runtime = familyCommerceRuntime(process.env, await siteUrlFromRequestHeaders());
  if (runtime === null) return { kind: "unavailable" };
  let access;
  try {
    access = await authorizeMemorialForRequest(memorialId);
  } catch {
    return { kind: "unavailable" };
  }
  if (access.status !== "granted") return { kind: "refused" };
  // Aucun tarif vu (ou forme invalide) : le serveur rend le tarif applicable à confirmer.
  return runtime.start(access.ownerId, access.memorialId, presentedQuote(presented));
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
