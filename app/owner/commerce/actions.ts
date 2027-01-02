"use server";

import { authorizeMemorialForRequest } from "@/lib/auth/heritage-session";
import { familyCommerceRuntime } from "@/lib/commerce/family/runtime";
import { siteUrlFromRequestHeaders } from "@/lib/supabase/site-url";
import { confirmPartnerCode, familyPartnerOffer, presentedPartnerOf, removePartnerCode } from "@/lib/partners/family-offer";
import { normalizePartnerCode } from "@/lib/partners/offer";
import type { CommerceStatusResult, FamilyStartResult, PartnerCodeResult, PresentedPartner, PresentedQuote } from "@/lib/commerce/family/family-commerce-types";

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
  const partner = presentedPartner((value as Record<string, unknown>).partner);
  return { version, amountMinor, ...(partner === null ? {} : { partner }) };
}

/** INFLUENCE-01 — la remise montrée ; forme invalide : aucun code montré. Le serveur recalcule le total. */
function presentedPartner(value: unknown): PresentedPartner | null {
  if (value === null || typeof value !== "object") return null;
  const { code, totalMinor } = value as Record<string, unknown>;
  const normalized = normalizePartnerCode(code);
  return normalized !== null && typeof totalMinor === "number" && Number.isSafeInteger(totalMinor) && totalMinor >= 0 && totalMinor <= 999_999_999
    ? { code: normalized, totalMinor }
    : null;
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
  const quote = presentedQuote(presented);
  const result = await runtime.start(access.ownerId, access.memorialId, quote);
  // INFLUENCE-01 — nouveau tarif : la remise est recalculée dessus avant d'être montrée.
  return result.kind === "price_changed" && quote?.partner
    ? { ...result, price: { ...result.price, partner: presentedPartnerOf(await familyPartnerOffer(access.ownerId, access.memorialId), result.price.amountMinor) } }
    : result;
}

/**
 * INFLUENCE-01 — la famille saisit, ou retire, le code d'un partenaire sur
 * l'offre complète. L'hommage est ré-autorisé pour la session ; la base
 * valide le code. Rien n'est engagé et aucun montant n'est reçu du navigateur.
 */
export async function applyPartnerCodeAction(memorialId: string, code: unknown): Promise<PartnerCodeResult> {
  const normalized = normalizePartnerCode(code);
  if (normalized === null) return { kind: "unavailable" };
  try {
    const access = await authorizeMemorialForRequest(memorialId);
    if (access.status !== "granted") return { kind: "failed" };
    const offer = await confirmPartnerCode(access.ownerId, access.memorialId, normalized);
    if (offer === null) return { kind: "failed" };
    return offer === "unavailable" ? { kind: "unavailable" }
      : { kind: "applied", partner: { code: offer.code, displayName: offer.display_name, discountBasisPoints: offer.discount_basis_points } };
  } catch {
    return { kind: "failed" };
  }
}

export async function removePartnerCodeAction(memorialId: string): Promise<PartnerCodeResult> {
  try {
    const access = await authorizeMemorialForRequest(memorialId);
    if (access.status !== "granted") return { kind: "failed" };
    return { kind: (await removePartnerCode(access.ownerId, access.memorialId)) ? "removed" : "failed" };
  } catch {
    return { kind: "failed" };
  }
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
