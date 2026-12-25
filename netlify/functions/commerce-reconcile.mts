import { scheduledCommerceReconcile } from "../../lib/commerce/stripe/runtime";
import { scheduledJournalRecovery } from "../../lib/premium-journal/runtime";

type ReconcileContext = { deploy: { context: string; published: boolean } };

export const config = { schedule: "*/5 * * * *" };

/** S2 — vérification de routine du journal Premium ; isolée du rapprochement commerce. */
async function journalRecovery(): Promise<"ok" | "locked" | "failed"> {
  try {
    const result = await scheduledJournalRecovery();
    if (result.status === "incomplete") {
      console.error("premium_journal_sweep_incomplete");
      return "failed";
    }
    if (result.status === "not_activated") {
      console.error("premium_journal_not_activated");
      return "failed";
    }
    return result.status === "recovery_locked" ? "locked" : "ok";
  } catch {
    console.error("premium_journal_recovery_failed");
    return "failed";
  }
}

export default async function handler(_request: Request, context: ReconcileContext): Promise<Response> {
  if (context.deploy?.context !== "production" || !context.deploy.published) {
    return new Response(null, { status: 204 });
  }
  // Le journal ne dépend pas de l'environnement commercial : son propre
  // drapeau (HERITAGE_PREMIUM_JOURNAL) décide, et il ne tourne qu'ici.
  const journal = await journalRecovery();
  const journalStatus = journal === "failed" ? 500 : journal === "locked" ? 503 : 204;

  // Test et live. L'ouverture reste celle de HERITAGE_COMMERCE_RECONCILE, avec
  // l'accord exigé entre environnement, clé Stripe et base (config.ts, HC403).
  const environment = process.env.HERITAGE_COMMERCE_ENVIRONMENT;
  if (environment !== "test" && environment !== "live") {
    return new Response(null, { status: journalStatus });
  }

  try {
    const result = await scheduledCommerceReconcile();
    const commerceStatus = result.status === "recovery_locked" ? 503 : 204;
    return new Response(null, { status: Math.max(journalStatus, commerceStatus) });
  } catch {
    console.error("commerce_reconcile_failed");
    return new Response(null, { status: 500 });
  }
}
