import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { readCompleteOfferPrice } from "@/lib/memorial/offer/offer-choice";
import type { CompleteOfferPrice } from "@/lib/memorial/publication-preview-types";
import { createCheckoutService } from "@/lib/commerce/stripe/checkout-service";
import { createSupabaseCommerceRepository } from "@/lib/commerce/stripe/commerce-repository";
import { readCommerceCheckoutConfig } from "@/lib/commerce/stripe/config";
import { createPaymentSync } from "@/lib/commerce/stripe/payment-sync";
import { reportIncompleteCommerce } from "@/lib/commerce/stripe/runtime";
import { createStripeProvider } from "@/lib/commerce/stripe/stripe-provider";
import { createFamilyCommerce, type FamilyCommerce } from "./family-commerce";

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

export function familyCommerceRuntime(env: Env = process.env): FamilyCommerce | null {
  const read = readCommerceCheckoutConfig(env);
  if (read.status === "incomplete") reportIncompleteCommerce("checkout", read.invalid);
  if (read.status !== "configured") return null;
  const { config } = read;
  const repository = createSupabaseCommerceRepository(createServiceRoleSupabaseClient(), config.environment);
  const provider = createStripeProvider({ apiKey: config.restrictedKey });
  const sync = createPaymentSync({ provider, repository, environment: config.environment, now: Date.now });
  return createFamilyCommerce({
    environment: config.environment,
    checkout: createCheckoutService({ config, provider, repository, sync }),
    repository,
    sync,
    trafficAllowed: () => heritageTrafficAllowed(env as NodeJS.ProcessEnv),
  });
}

/**
 * Le tarif affiché de l'hommage complet et la possibilité de l'obtenir.
 *
 * UNE seule source quand l'achat est possible : le montant attendu de la
 * configuration Checkout (`HERITAGE_CHECKOUT_EXPECTED_AMOUNT`, défaut 11 900),
 * celui-là même que le service compare au tarif relu chez Stripe AVANT
 * chaque session (`priceNonConformities`). Un écart rend l'achat
 * indisponible : le prix montré ne peut pas différer du prix facturé.
 *
 * Achat non disponible (configuration absente ou restauration non libérée) :
 * comportement de 10-B1 inchangé (tarif provisoire éventuel, aucune action
 * d'achat). Aucune nouvelle source tarifaire ; l'administration du prix
 * relève de 10-C.2.
 */
export function completeOfferAvailability(env: Env = process.env): { acquisition: "checkout" | "unavailable"; price: CompleteOfferPrice | null } {
  const read = readCommerceCheckoutConfig(env);
  if (read.status !== "configured") return { acquisition: "unavailable", price: readCompleteOfferPrice(env) };
  return {
    acquisition: heritageTrafficAllowed(env as NodeJS.ProcessEnv) ? "checkout" : "unavailable",
    price: { amountMinor: read.config.expectedAmountCents, currency: "EUR", taxIncluded: true, payment: "one_time" },
  };
}
