import type { PriceReference } from "./provider";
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
 *   HERITAGE_CHECKOUT_PRICE_ID          identifiant du tarif (price_…)   } l'un OU
 *   HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY  clé de recherche du tarif        } l'autre
 *   HERITAGE_CHECKOUT_PRODUCT_ID        produit attendu (prod_…)
 *   HERITAGE_CHECKOUT_EXPECTED_AMOUNT   montant attendu en centimes EUR (défaut 11900)
 *   NEXT_PUBLIC_SITE_URL                origine des adresses de retour (non secrète)
 *   HERITAGE_CHECKOUT                   « enabled » : création de sessions Checkout
 *   HERITAGE_STRIPE_WEBHOOK             « enabled » : réception des notifications
 *   HERITAGE_COMMERCE_RECONCILE         « enabled » : tâche de rapprochement
 */

export const DEFAULT_EXPECTED_AMOUNT_CENTS = 11_900;

export interface CommerceBaseConfig {
  environment: CommerceEnvironment;
  restrictedKey: string;
}

export interface CommerceWebhookConfig extends CommerceBaseConfig {
  /** Secrets acceptés, le courant d'abord (rotation : jusqu'à deux). */
  webhookSecrets: readonly string[];
}

export interface CommerceCheckoutConfig extends CommerceBaseConfig {
  price: PriceReference;
  productId: string;
  expectedAmountCents: number;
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

export function readCommerceCheckoutConfig(env: Env = process.env): ConfigRead<CommerceCheckoutConfig> {
  if (env.HERITAGE_CHECKOUT !== "enabled") return { status: "disabled" };
  const invalid: string[] = [];
  const base = readBase(env, invalid);
  const priceId = env.HERITAGE_CHECKOUT_PRICE_ID ?? "";
  const lookupKey = env.HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY ?? "";
  let price: PriceReference | null = null;
  if (priceId !== "" && lookupKey === "" && /^price_[A-Za-z0-9]{1,200}$/.test(priceId)) price = { priceId };
  else if (lookupKey !== "" && priceId === "" && /^[A-Za-z0-9_.:-]{1,200}$/.test(lookupKey)) price = { lookupKey };
  else invalid.push("HERITAGE_CHECKOUT_PRICE_ID", "HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY");
  const productId = env.HERITAGE_CHECKOUT_PRODUCT_ID ?? "";
  if (!/^prod_[A-Za-z0-9]{1,200}$/.test(productId)) invalid.push("HERITAGE_CHECKOUT_PRODUCT_ID");
  const amountText = env.HERITAGE_CHECKOUT_EXPECTED_AMOUNT ?? "";
  const expectedAmountCents = amountText === "" ? DEFAULT_EXPECTED_AMOUNT_CENTS : /^[1-9][0-9]{0,7}$/.test(amountText) ? Number(amountText) : NaN;
  if (!Number.isInteger(expectedAmountCents)) invalid.push("HERITAGE_CHECKOUT_EXPECTED_AMOUNT");
  let siteOrigin = "";
  try {
    const url = new URL(env.NEXT_PUBLIC_SITE_URL ?? "");
    if (url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "localhost")) siteOrigin = url.origin;
  } catch {
    siteOrigin = "";
  }
  if (siteOrigin === "") invalid.push("NEXT_PUBLIC_SITE_URL");
  if (base === null || price === null || invalid.length > 0) return { status: "incomplete", invalid };
  return { status: "configured", config: { ...base, price, productId, expectedAmountCents, siteOrigin } };
}

/** R2 — durée d'une exécution du rapprochement : 20 s par défaut, de 5 à 25 s (fonction planifiée Netlify : 30 s). */
export const DEFAULT_RECONCILE_BUDGET_SECONDS = 20;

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
  return { status: "configured", config: { ...base, deadlineMs: budget * 1000, absenceProofTrusted: proof === "trusted" } };
}
