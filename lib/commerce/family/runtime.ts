import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import type { CompleteOfferPrice } from "@/lib/memorial/publication-preview-types";
import { createCheckoutService } from "@/lib/commerce/stripe/checkout-service";
import { createSupabaseCommerceRepository } from "@/lib/commerce/stripe/commerce-repository";
import { readCommerceCheckoutConfig } from "@/lib/commerce/stripe/config";
import { createPaymentSync } from "@/lib/commerce/stripe/payment-sync";
import { grantJournal, reportIncompleteCommerce } from "@/lib/commerce/stripe/runtime";
import { createStripeProvider } from "@/lib/commerce/stripe/stripe-provider";
import { createFamilyCommerce, type FamilyCommerce } from "./family-commerce";
import { partnersEnabled } from "@/lib/partners/config";
import { familyPartnerOffer, partnerPriceOf, presentedPartnerOf } from "@/lib/partners/family-offer";
import type { PresentedQuote } from "./family-commerce-types";

/**
 * SERVER ONLY. Chef 10, 10-C.1-C — assemblage du parcours familial.
 *
 * Il n'existe QUE si la configuration Checkout de 10-C.1-B est complète et
 * son interrupteur `HERITAGE_CHECKOUT=enabled` : aucun nouvel interrupteur,
 * aucune autre voie. Absent : l'offre complète reste « non disponible »,
 * l'espace familial ne montre aucun état commercial et les routes de retour
 * renvoient la famille vers son espace. Rien ne s'exécute à l'import.
 */

type Env = Readonly<Record<string, string | undefined>>;

/**
 * R-2 — la famille revient de Stripe à l'adresse d'où elle est partie : le
 * site répond sous plusieurs adresses, et la session n'existe que sous celle
 * où elle s'est connectée. `origin` : l'adresse de la requête en cours ;
 * absente ou non sûre, l'adresse configurée.
 */
function returnOrigin(configured: string, origin: string | null): string {
  try {
    const url = new URL(origin ?? "");
    return url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost") ? url.origin : configured;
  } catch {
    return configured;
  }
}

export function familyCommerceRuntime(env: Env = process.env, origin: string | null = null): FamilyCommerce | null {
  const read = readCommerceCheckoutConfig(env);
  if (read.status === "incomplete") reportIncompleteCommerce("checkout", read.invalid);
  if (read.status !== "configured") return null;
  const config = { ...read.config, siteOrigin: returnOrigin(read.config.siteOrigin, origin) };
  const repository = createSupabaseCommerceRepository(createServiceRoleSupabaseClient(), config.environment);
  const provider = createStripeProvider({ apiKey: config.restrictedKey });
  // S2 : le retour du navigateur peut attribuer AVANT le webhook ; même preuve indépendante que lui.
  const sync = createPaymentSync({ provider, repository, environment: config.environment, now: Date.now, afterGrant: grantJournal(env) });
  return createFamilyCommerce({
    environment: config.environment,
    checkout: createCheckoutService({ config, provider, repository, sync }),
    repository,
    sync,
    trafficAllowed: () => heritageTrafficAllowed(env as NodeJS.ProcessEnv),
    partners: partnersEnabled(env),
  });
}

/** 10-C.2 — tarif d'une reprise (retour, annulation) : la dernière tentative, sinon l'applicable. Échec : aucun. */
export async function resumePrice(runtime: FamilyCommerce, ownerId: string, memorialId: string): Promise<PresentedQuote | null> {
  try {
    const quote = await runtime.quote(ownerId, memorialId);
    const price = quote?.last ?? quote?.applicable ?? null;
    // INFLUENCE-01 — la reprise présente la même remise que le premier départ.
    return price === null || !partnersEnabled() ? price
      : { ...price, partner: presentedPartnerOf(await familyPartnerOffer(ownerId, memorialId), price.amountMinor) };
  } catch {
    return null;
  }
}

/** Le tarif rendu au navigateur : montant ET version, pour qu'il la présente au choix. */
export function offerPriceOf(quote: PresentedQuote | null): CompleteOfferPrice | null {
  return quote === null ? null : { version: quote.version, amountMinor: quote.amountMinor, currency: "EUR", taxIncluded: true, payment: "one_time" };
}

/**
 * Le tarif affiché de l'hommage complet et la possibilité de l'obtenir, pour
 * CETTE famille et CET hommage (identifiants résolus côté serveur).
 *
 * 10-C.2 — UNE seule source : le registre tarifaire (version active), ou
 * l'instantané de la session déjà engagée par la famille — exactement ce
 * que le paiement appliquera. Lecture SQL seule, aucun appel Stripe à
 * l'affichage ; le prix désigné chez Stripe est vérifié au départ vers le
 * paiement (`pointerNonConformities`), et un écart rend l'achat indisponible.
 *
 * Aucune configuration commerciale, restauration non libérée, aucun tarif
 * actif ou base indisponible : aucun tarif affiché (« à venir »), aucune
 * action d'achat. L'ancien tarif provisoire de 10-B1
 * (HERITAGE_COMPLETE_OFFER_PRICE_CENTS) est retiré : plus de seconde source.
 */
export async function completeOfferAvailability(
  ownerId: string,
  memorialId: string,
  env: Env = process.env,
): Promise<{ acquisition: "checkout" | "unavailable"; price: CompleteOfferPrice | null }> {
  const none = { acquisition: "unavailable" as const, price: null };
  const runtime = familyCommerceRuntime(env);
  if (runtime === null) return none;
  try {
    const quote = await runtime.quote(ownerId, memorialId);
    const price = offerPriceOf(quote?.applicable ?? null);
    if (price !== null && partnersEnabled(env)) price.partner = partnerPriceOf(await familyPartnerOffer(ownerId, memorialId), price.amountMinor);
    return { acquisition: price === null ? "unavailable" : "checkout", price };
  } catch {
    return none;
  }
}
