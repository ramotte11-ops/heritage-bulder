import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { readCommercePricingConfig } from "@/lib/commerce/stripe/config";
import { reportIncompleteCommerce } from "@/lib/commerce/stripe/runtime";
import { createStripeProvider } from "@/lib/commerce/stripe/stripe-provider";
import { createPriceManager, type PriceManager } from "./price-manager";
import { createSupabasePriceRegistry } from "./price-registry";

/**
 * SERVER ONLY. Chef 10, 10-C.2 — assemblage de la gestion des tarifs.
 *
 * N'existe que si `HERITAGE_COMMERCE_PRICING=enabled` ET la configuration
 * (environnement, clé restreinte, produit, clé du pointeur) est complète.
 * Absent : aucun changement de tarif n'est possible (refus par défaut).
 * Rien ne s'exécute à l'import ; aucun appel Stripe à la construction.
 *
 * Ce runtime n'est PAS une autorisation : seul lib/admin/price-access.ts
 * l'appelle, après sa propre vérification (identité, AAL2, réauthentification
 * récente, capacité « commerce.price.manage », barrière de restauration).
 */

type Env = Readonly<Record<string, string | undefined>>;

export function commercePricingRuntime(env: Env = process.env): PriceManager | null {
  const read = readCommercePricingConfig(env);
  if (read.status === "incomplete") reportIncompleteCommerce("pricing", read.invalid);
  if (read.status !== "configured") return null;
  const { config } = read;
  return createPriceManager({
    registry: createSupabasePriceRegistry(createServiceRoleSupabaseClient(), config.environment),
    // 10-C.2-R2 : client réservé à la gestion du tarif, FERMÉ hors portée
    // d'autorisation administrative (chaque requête HTTP est revérifiée).
    provider: createStripeProvider({ apiKey: config.restrictedKey, transportAuthorization: "required" }),
    environment: config.environment,
    productId: config.productId,
    pointerLookupKey: config.pointerLookupKey,
  });
}
