import type { CommerceEnvironment } from "@/lib/commerce/stripe/normalize";

/**
 * SERVER ONLY. INFLUENCE-01 — l'interrupteur du programme de partenariats.
 *
 *   HERITAGE_PARTNERS  « enabled » : codes, espace partenaire, administration
 *
 * Fermé par défaut : départ vers le paiement strictement inchangé (contrat
 * v2), liens et espace partenaire introuvables, administration indisponible.
 * L'environnement et la clé restreinte sont ceux du commerce existant.
 */
type Env = Readonly<Record<string, string | undefined>>;

export function partnersEnabled(env: Env = process.env): boolean {
  return env.HERITAGE_PARTNERS === "enabled";
}

export function partnersEnvironment(env: Env = process.env): CommerceEnvironment | null {
  const environment = env.HERITAGE_COMMERCE_ENVIRONMENT;
  return partnersEnabled(env) && (environment === "test" || environment === "live") ? environment : null;
}

/** Clé restreinte du même environnement, nécessaire seulement pour les codes chez Stripe. */
export function partnersStripeKey(env: Env = process.env): string | null {
  const environment = partnersEnvironment(env);
  const key = env.STRIPE_RESTRICTED_KEY ?? "";
  return environment !== null && new RegExp(`^rk_${environment}_[A-Za-z0-9]{10,255}$`).test(key) ? key : null;
}
