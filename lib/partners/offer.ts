/**
 * INFLUENCE-01 — règles PURES partagées par le navigateur et le serveur :
 * forme d'un code et total remisé. Aucun import.
 *
 * Le total affiché n'est qu'une promesse d'affichage : la base le recalcule
 * (`partner_discount_cents_v1`) et refuse le départ s'il diffère ; le montant
 * de référence d'une commission est celui que Stripe a réellement encaissé.
 */

/** Lettres sans accent, chiffres et tirets, 3 à 24 caractères ; ni tiret au début, ni à la fin. */
export const PARTNER_CODE = /^[A-Z0-9][A-Z0-9-]{1,22}[A-Z0-9]$/;

/** « camille 10 » → « CAMILLE10 » ; `null` : ce ne peut pas être un code. */
export function normalizePartnerCode(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 60) return null;
  const code = value.replace(/\s+/g, "").toUpperCase();
  return PARTNER_CODE.test(code) ? code : null;
}

/** Même arrondi que `partner_discount_cents_v1` : la remise au centime le plus proche. */
export function discountedTotal(amountMinor: number, discountBasisPoints: number): number {
  return amountMinor - Math.round((amountMinor * discountBasisPoints) / 10_000);
}

/** « 10 », « 12,5 » : pour l'affichage d'un taux en points de base. */
export function percentText(basisPoints: number, locale = "fr-FR"): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(basisPoints / 100);
}

/** Lien public d'un partenaire. Le code n'est pas un secret : il est fait pour être partagé. */
export const partnerPath = (code: string): string => `/avec/${encodeURIComponent(code)}`;
