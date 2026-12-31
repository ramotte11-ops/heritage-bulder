import { scheduledCommerceReconcile } from "../../lib/commerce/stripe/runtime";
import { scheduledPartnerReconcile } from "../../lib/partners/runtime";
import { scheduledJournalRecovery } from "../../lib/premium-journal/runtime";

type ReconcileContext = { deploy: { context: string; published: boolean } };

export const config = { schedule: "*/5 * * * *" };

/**
 * QG-QUAL-01 — Netlify coupe l'appel au bout de quinze secondes, sans rien
 * journaliser, puis le rejoue jusqu'à trois fois. Les étapes s'arrêtent
 * d'elles-mêmes bien avant ; ce dernier garde-fou répond si l'une se fige.
 */
const LIMIT_MS = 13_000;

type StageResult = "ok" | "locked" | "failed";

/** S2 — vérification de routine du journal Premium ; isolée du rapprochement commerce. */
async function journalRecovery(): Promise<StageResult> {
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

async function commerceReconcile(): Promise<StageResult> {
  // Test et live. L'ouverture reste celle de HERITAGE_COMMERCE_RECONCILE, avec
  // l'accord exigé entre environnement, clé Stripe et base (config.ts, HC403).
  const environment = process.env.HERITAGE_COMMERCE_ENVIRONMENT;
  if (environment !== "test" && environment !== "live") return "ok";
  try {
    return (await scheduledCommerceReconcile()).status === "recovery_locked" ? "locked" : "ok";
  } catch {
    console.error("commerce_reconcile_failed");
    return "failed";
  }
}

/** INFLUENCE-01 — rattrapage des commissions ; isolé : son échec ne touche ni paiement ni droit. Fermé par défaut. */
async function partnerReconcile(): Promise<StageResult> {
  try {
    const result = await scheduledPartnerReconcile();
    if (result.status === "disabled" || result.failed === 0) return "ok";
    console.error("partner_reconcile_incomplete");
    return "failed";
  } catch {
    console.error("partner_reconcile_failed");
    return "failed";
  }
}

export default async function handler(_request: Request, context: ReconcileContext): Promise<Response> {
  if (context.deploy?.context !== "production" || !context.deploy.published) {
    return new Response(null, { status: 204 });
  }
  // Le journal ne dépend pas de l'environnement commercial : son propre
  // drapeau (HERITAGE_PREMIUM_JOURNAL) décide, et il ne tourne qu'ici. Les
  // étapes sont indépendantes : menées ensemble, aucune ne prend le
  // temps de l'autre (le moteur sérialise déjà un paiement et sa reprise).
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<StageResult[]>((resolve) => {
    timer = setTimeout(() => { console.error("commerce_reconcile_time_limit"); resolve(["failed"]); }, LIMIT_MS);
  });
  const results = await Promise.race([Promise.all([journalRecovery(), commerceReconcile(), partnerReconcile()]), limit]);
  clearTimeout(timer);
  return new Response(null, { status: results.includes("failed") ? 500 : results.includes("locked") ? 503 : 204 });
}
