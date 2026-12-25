import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { createCheckoutService, type CheckoutService } from "./checkout-service";
import { createSupabaseCommerceRepository } from "./commerce-repository";
import { readCommerceCheckoutConfig, readCommerceReconcileConfig, readCommerceWebhookConfig } from "./config";
import { createPaymentSync } from "./payment-sync";
import { DEFAULT_RECONCILE_LIMITS, createRunClock, runCommerceReconcile, type ReconcileSummary } from "./reconcile";
import { createStripeProvider } from "./stripe-provider";
import { handleStripeWebhook, type WebhookResponse } from "./webhook";
import { anomalyReporter, journalEnvironment, premiumJournalGate } from "@/lib/premium-journal/runtime";
import { stripeGrantJournal } from "@/lib/premium-journal/wiring";

/**
 * SERVER ONLY. 10-C.1-B — l'unique point d'assemblage du commerce Stripe :
 * configuration → client service_role → dépôt SQL → adaptateur Stripe.
 *
 * Chaque mécanisme est `null` / « disabled » tant que SA configuration n'est
 * pas complète ET son interrupteur explicitement « enabled » : aucun
 * client Stripe n'est alors construit, aucun appel fournisseur n'a lieu.
 * Configuration demandée mais invalide : les NOMS en cause sont journalisés
 * une fois par instance, jamais les valeurs.
 */

type Env = Readonly<Record<string, string | undefined>>;

/** S2 — preuve indépendante des attributions Stripe quand le journal Premium est activé. */
export function grantJournal(env: Env): ((sessionId: string) => Promise<boolean>) | undefined {
  const gate = premiumJournalGate(env as NodeJS.ProcessEnv);
  if (!gate) return undefined;
  const report = anomalyReporter(createServiceRoleSupabaseClient(), journalEnvironment(env as NodeJS.ProcessEnv));
  return stripeGrantJournal(gate, report);
}

const reported = new Set<string>();
export function reportIncompleteCommerce(mechanism: string, invalid: readonly string[], log: (line: string) => void = console.warn): void {
  const key = `${mechanism}:${[...invalid].sort().join(",")}`;
  if (reported.has(key)) return;
  reported.add(key);
  log(JSON.stringify({ event: "commerce_config_incomplete", mechanism, invalid: [...invalid].sort() }));
}
export function resetCommerceReportsForTests(): void {
  reported.clear();
}

export interface CommerceWebhookRuntime {
  handle(rawBody: string, signatureHeader: string | null): Promise<WebhookResponse>;
}

export function commerceWebhookRuntime(env: Env = process.env): CommerceWebhookRuntime | null {
  const read = readCommerceWebhookConfig(env);
  if (read.status === "incomplete") reportIncompleteCommerce("webhook", read.invalid);
  if (read.status !== "configured") return null;
  const { config } = read;
  const repository = createSupabaseCommerceRepository(createServiceRoleSupabaseClient(), config.environment);
  const provider = createStripeProvider({ apiKey: config.restrictedKey });
  const sync = createPaymentSync({ provider, repository, environment: config.environment, now: Date.now, afterGrant: grantJournal(env) });
  return {
    handle: (rawBody, signatureHeader) =>
      handleStripeWebhook({ environment: config.environment, secrets: config.webhookSecrets, repository, sync, nowMs: Date.now }, rawBody, signatureHeader),
  };
}

export function commerceCheckoutRuntime(env: Env = process.env): CheckoutService | null {
  const read = readCommerceCheckoutConfig(env);
  if (read.status === "incomplete") reportIncompleteCommerce("checkout", read.invalid);
  if (read.status !== "configured") return null;
  const { config } = read;
  const repository = createSupabaseCommerceRepository(createServiceRoleSupabaseClient(), config.environment);
  const provider = createStripeProvider({ apiKey: config.restrictedKey });
  const sync = createPaymentSync({ provider, repository, environment: config.environment, now: Date.now, afterGrant: grantJournal(env) });
  return createCheckoutService({ config, provider, repository, sync });
}

/**
 * Point d'entrée du rapprochement, appelé par la fonction planifiée
 * Netlify commerce-reconcile (test ou live, interrupteur fermé par défaut).
 */
/**
 * 10-C.1-I — compatibilité avec la restauration sécurisée du Chef 11
 * (11-E.3-B.5). Une tâche planifiée ne passe pas par `proxy.ts` : comme
 * `netlify/functions/media-sweep.mts`, elle ne touche à rien tant que le
 * trafic n'est pas rouvert par la libération signée de l'opérateur. Sinon un
 * rapprochement lancé sur une base restaurée mais pas encore rejouée depuis le
 * registre indépendant pourrait appliquer un paiement à un hommage encore
 * vivant dans la sauvegarde et pourtant définitivement fermé. Rien n'est
 * perdu : Stripe conserve les sessions, le rapprochement suivant les retrouve.
 */
export async function scheduledCommerceReconcile(
  env: Env = process.env,
): Promise<{ status: "disabled" } | { status: "recovery_locked" } | { status: "ran"; summary: ReconcileSummary }> {
  const read = readCommerceReconcileConfig(env);
  if (read.status === "incomplete") reportIncompleteCommerce("reconcile", read.invalid);
  if (read.status !== "configured") return { status: "disabled" };
  if (!heritageTrafficAllowed(env as NodeJS.ProcessEnv)) return { status: "recovery_locked" };
  const { config } = read;
  // R2 : une seule horloge pour l'exécution ET pour le délai de chaque requête Stripe.
  const limits = { ...DEFAULT_RECONCILE_LIMITS, deadlineMs: config.deadlineMs };
  const clock = createRunClock(Date.now, limits);
  const summary = await runCommerceReconcile(
    {
      provider: createStripeProvider({ apiKey: config.restrictedKey, requestTimeoutMs: clock.callTimeoutMs }),
      repository: createSupabaseCommerceRepository(createServiceRoleSupabaseClient(), config.environment),
      environment: config.environment,
      now: Date.now,
      log: (event) => console.info(JSON.stringify(event)),
      clock,
      absenceProofTrusted: config.absenceProofTrusted,
      afterGrant: grantJournal(env),
    },
    limits,
  );
  return { status: "ran", summary };
}
