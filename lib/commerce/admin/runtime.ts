import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { readCommerceCheckoutConfig } from "@/lib/commerce/stripe/config";
import { createCommerceAdminReads, type CommerceAdminReads } from "./admin-reads";

/**
 * SERVER ONLY. Chef 10, 10-C.1-K — assemblage des lectures d'administration.
 *
 * Il n'existe que si la base commerciale est déclarée : l'environnement
 * vient de `HERITAGE_COMMERCE_ENVIRONMENT` (test | live), jamais du
 * navigateur. Aucune clé Stripe n'est lue ni nécessaire : ces lectures
 * n'appellent jamais Stripe. Rien ne s'exécute à l'import.
 *
 * Le Chef 12 ne l'appelle que depuis un code serveur déjà protégé par sa
 * propre autorisation administrateur (identité, MFA, session, capacité) ;
 * voir docs/commerce-stripe-lectures-admin-10c1k.md.
 */

type Env = Readonly<Record<string, string | undefined>>;

export function commerceAdminReadsRuntime(env: Env = process.env): CommerceAdminReads | null {
  const environment = env.HERITAGE_COMMERCE_ENVIRONMENT;
  if (environment !== "test" && environment !== "live") return null;
  return createCommerceAdminReads({
    client: createServiceRoleSupabaseClient(),
    environment,
    trafficAllowed: () => heritageTrafficAllowed(env as NodeJS.ProcessEnv),
    expectedAmountCents: () => {
      const read = readCommerceCheckoutConfig(env);
      return read.status === "configured" && read.config.environment === environment ? read.config.expectedAmountCents : null;
    },
  });
}
