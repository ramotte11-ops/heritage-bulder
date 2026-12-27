import type { CommerceEnvironment } from "./normalize";

/**
 * SERVER ONLY. 10-C.1-B — configuration du commerce Stripe.
 *
 * FERMÉ PAR DÉFAUT, à deux niveaux : chaque mécanisme exige sa
 * configuration complète ET son propre interrupteur explicite (« enabled »).
 * Rien ne s'exécute à l'import. Aucun nom n'est préfixé `NEXT_PUBLIC_`.
 * Aucune valeur n'est jamais journalisée ni renvoyée : seuls les NOMS
 * manquants ou invalides le sont.
 *
 *   HERITAGE_COMMERCE_ENVIRONMENT       test | live (doit égaler commerce_settings)
 *   STRIPE_RESTRICTED_KEY               clé RESTREINTE rk_test_… / rk_live_… (même environnement)
 *   STRIPE_WEBHOOK_SECRET               secret de signature du point de notification (whsec_…)
 *   STRIPE_WEBHOOK_SECRET_PREVIOUS      facultatif : ancien secret pendant une rotation
 *   HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY  clé de recherche Stripe qui DÉSIGNE le prix courant
 *                                       (pointeur ; jamais un montant)
 *   HERITAGE_CHECKOUT_PRODUCT_ID        produit Stripe de l'offre complète (prod_…)
 *   NEXT_PUBLIC_SITE_URL                origine des adresses de retour (non secrète)
 *   HERITAGE_CHECKOUT                   « enabled » : création de sessions Checkout
 *   HERITAGE_COMMERCE_PRICING           « enabled » : gestion des tarifs (10-C.2)
 *   HERITAGE_STRIPE_WEBHOOK             « enabled » : réception des notifications
 *   HERITAGE_COMMERCE_RECONCILE         « enabled » : tâche de rapprochement
 */

/**
 * 10-C.2 — UNE seule source tarifaire : le registre versionné en base
 * (`commerce_price_versions`). Les anciennes variables qui portaient un prix
 * ou un montant ne sont plus lues ; PRÉSENTES, elles rendent la
 * configuration incomplète (échec fermé) plutôt que de laisser croire
 * qu'elles décident encore : aucun prix concurrent.
 */
export const RETIRED_PRICE_VARIABLES = [
  "HERITAGE_CHECKOUT_PRICE_ID",
  "HERITAGE_CHECKOUT_EXPECTED_AMOUNT",
  "HERITAGE_COMPLETE_OFFER_PRICE_CENTS",
] as const;

export interface CommerceBaseConfig {
  environment: CommerceEnvironment;
  restrictedKey: string;
}

export interface CommerceWebhookConfig extends CommerceBaseConfig {
  /** Secrets acceptés, le courant d'abord (rotation : jusqu'à deux). */
  webhookSecrets: readonly string[];
}

export interface CommerceCheckoutConfig extends CommerceBaseConfig {
  /** Produit Stripe de l'offre complète : chaque version du registre doit lui appartenir. */
  productId: string;
  /** Clé de recherche Stripe désignant le prix courant (témoin indépendant de la base). */
  pointerLookupKey: string;
  siteOrigin: string;
}

export type ConfigRead<T> = { status: "configured"; config: T } | { status: "disabled" } | { status: "incomplete"; invalid: readonly string[] };

type Env = Readonly<Record<string, string | undefined>>;

const KEY = /^rk_(test|live)_[A-Za-z0-9]{10,255}$/;
const WHSEC = /^whsec_[A-Za-z0-9+/=_-]{16,255}$/;

function readBase(env: Env, invalid: string[]): CommerceBaseConfig | null {
  const environment = env.HERITAGE_COMMERCE_ENVIRONMENT;
  if (environment !== "test" && environment !== "live") invalid.push("HERITAGE_COMMERCE_ENVIRONMENT");
  const key = env.STRIPE_RESTRICTED_KEY ?? "";
  const match = KEY.exec(key);
  if (!match || match[1] !== environment) invalid.push("STRIPE_RESTRICTED_KEY");
  if (invalid.length > 0) return null;
  return { environment: environment as CommerceEnvironment, restrictedKey: key };
}

export function readCommerceWebhookConfig(env: Env = process.env): ConfigRead<CommerceWebhookConfig> {
  if (env.HERITAGE_STRIPE_WEBHOOK !== "enabled") return { status: "disabled" };
  const invalid: string[] = [];
  const base = readBase(env, invalid);
  const current = env.STRIPE_WEBHOOK_SECRET ?? "";
  const previous = env.STRIPE_WEBHOOK_SECRET_PREVIOUS ?? "";
  if (!WHSEC.test(current)) invalid.push("STRIPE_WEBHOOK_SECRET");
  if (previous !== "" && (!WHSEC.test(previous) || previous === current)) invalid.push("STRIPE_WEBHOOK_SECRET_PREVIOUS");
  if (base === null || invalid.length > 0) return { status: "incomplete", invalid };
  return { status: "configured", config: { ...base, webhookSecrets: previous === "" ? [current] : [current, previous] } };
}

/**
 * 10-C.2 — le rattachement de l'offre à Stripe (jamais un montant) : le
 * produit, et la clé de recherche qui DÉSIGNE le prix courant. Les
 * variables tarifaires retirées sont refusées.
 */
function readPriceBinding(env: Env, invalid: string[]): { productId: string; pointerLookupKey: string } {
  for (const name of RETIRED_PRICE_VARIABLES) if ((env[name] ?? "") !== "") invalid.push(name);
  const pointerLookupKey = env.HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY ?? "";
  // Jamais une clé propre à une version du registre : ce sont deux rôles distincts.
  if (!/^[A-Za-z0-9_.:-]{1,200}$/.test(pointerLookupKey) || /^heritage_pv_/.test(pointerLookupKey)) invalid.push("HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY");
  const productId = env.HERITAGE_CHECKOUT_PRODUCT_ID ?? "";
  if (!/^prod_[A-Za-z0-9]{1,200}$/.test(productId)) invalid.push("HERITAGE_CHECKOUT_PRODUCT_ID");
  return { productId, pointerLookupKey };
}

export interface CommercePricingConfig extends CommerceBaseConfig {
  productId: string;
  pointerLookupKey: string;
}

/**
 * 10-C.2 — la gestion des tarifs (création et désignation de prix chez
 * Stripe). Son propre interrupteur, FERMÉ par défaut :
 *   HERITAGE_COMMERCE_PRICING  « enabled » : changements de tarif permis
 * Indépendant de HERITAGE_CHECKOUT : la fondatrice peut préparer et
 * qualifier un tarif avant que l'achat soit ouvert.
 */
export function readCommercePricingConfig(env: Env = process.env): ConfigRead<CommercePricingConfig> {
  if (env.HERITAGE_COMMERCE_PRICING !== "enabled") return { status: "disabled" };
  const invalid: string[] = [];
  const base = readBase(env, invalid);
  const { productId, pointerLookupKey } = readPriceBinding(env, invalid);
  if (base === null || invalid.length > 0) return { status: "incomplete", invalid };
  return { status: "configured", config: { ...base, productId, pointerLookupKey } };
}

export function readCommerceCheckoutConfig(env: Env = process.env): ConfigRead<CommerceCheckoutConfig> {
  if (env.HERITAGE_CHECKOUT !== "enabled") return { status: "disabled" };
  const invalid: string[] = [];
  const base = readBase(env, invalid);
  const { productId, pointerLookupKey } = readPriceBinding(env, invalid);
  let siteOrigin = "";
  try {
    const url = new URL(env.NEXT_PUBLIC_SITE_URL ?? "");
    if (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost")) siteOrigin = url.origin;
  } catch {
    siteOrigin = "";
  }
  if (siteOrigin === "") invalid.push("NEXT_PUBLIC_SITE_URL");
  if (base === null || invalid.length > 0) return { status: "incomplete", invalid };
  return { status: "configured", config: { ...base, productId, pointerLookupKey, siteOrigin } };
}

/**
 * R2 — durée d'une exécution du rapprochement. QG-QUAL-01 : Netlify coupe
 * l'appel planifié à 15 s, constaté en production (H-NETLIFY supposait 30 s).
 * Une valeur de 5 à 25 s reste acceptée, pour qu'un réglage déjà posé
 * n'arrête pas le rapprochement ; elle est ramenée à ce maximum.
 */
export const DEFAULT_RECONCILE_BUDGET_SECONDS = 11;

export interface CommerceReconcileConfig extends CommerceBaseConfig {
  deadlineMs: number;
  /** R3 — preuve d'absence retenue en LIVE (GO PO, H-INV levée). Défaut : non. */
  absenceProofTrusted: boolean;
}

export function readCommerceReconcileConfig(env: Env = process.env): ConfigRead<CommerceReconcileConfig> {
  if (env.HERITAGE_COMMERCE_RECONCILE !== "enabled") return { status: "disabled" };
  const invalid: string[] = [];
  const base = readBase(env, invalid);
  const budgetText = env.HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS ?? "";
  const budget = budgetText === "" ? DEFAULT_RECONCILE_BUDGET_SECONDS : /^[0-9]{1,2}$/.test(budgetText) ? Number(budgetText) : NaN;
  if (!(budget >= 5 && budget <= 25)) invalid.push("HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS");
  const proof = env.HERITAGE_COMMERCE_ABSENCE_PROOF ?? "";
  if (proof !== "" && proof !== "trusted") invalid.push("HERITAGE_COMMERCE_ABSENCE_PROOF");
  if (base === null || invalid.length > 0) return { status: "incomplete", invalid };
  return { status: "configured", config: { ...base, deadlineMs: Math.min(budget, DEFAULT_RECONCILE_BUDGET_SECONDS) * 1000, absenceProofTrusted: proof === "trusted" } };
}
