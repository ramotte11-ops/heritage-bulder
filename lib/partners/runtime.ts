import { createStripeProvider } from "@/lib/commerce/stripe/stripe-provider";
import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { partnersEnvironment, partnersStripeKey } from "./config";
import { createPartnerManager, type PartnerManager } from "./partner-manager";
import { createPartnerRepository, type PartnerRepository } from "./partner-repository";

/** SERVER ONLY. INFLUENCE-01 — assemblage. `null` : programme fermé, ou restauration non libérée (Chef 11). */
type Env = Readonly<Record<string, string | undefined>>;

export function partnerRepositoryRuntime(env: Env = process.env): PartnerRepository | null {
  const environment = partnersEnvironment(env);
  if (environment === null || !heritageTrafficAllowed(env as NodeJS.ProcessEnv)) return null;
  return createPartnerRepository(createServiceRoleSupabaseClient(), environment);
}

export function partnerManagerRuntime(repository: PartnerRepository, env: Env = process.env): PartnerManager | null {
  const apiKey = partnersStripeKey(env);
  return apiKey === null ? null : createPartnerManager({ repository, provider: createStripeProvider({ apiKey }) });
}

/**
 * Rapprochement complet, borné : pages de 200 commandes jusqu'à l'échéance.
 * Idempotent ; utilisé par l'administration et la tâche planifiée existante.
 */
export async function reconcilePartnerSales(repository: PartnerRepository, deadline: number, now: () => number = Date.now) {
  const total = { examined: 0, recorded: 0, failed: 0, validated: 0, complete: false };
  let after: string | null = null;
  do {
    const page: Awaited<ReturnType<PartnerRepository["reconcile"]>> = await repository.reconcile(after, 200);
    total.examined += page.examined;
    total.recorded += page.recorded;
    total.failed += page.failed;
    total.validated += page.validated;
    after = page.next;
  } while (after !== null && now() < deadline);
  return { ...total, complete: after === null };
}

/** Appelé par la tâche planifiée existante, à côté du rapprochement commerce. Programme fermé : rien. */
export async function scheduledPartnerReconcile(env: Env = process.env): Promise<{ status: "disabled" } | { status: "ran"; failed: number }> {
  const repository = partnerRepositoryRuntime(env);
  if (repository === null) return { status: "disabled" };
  const result = await reconcilePartnerSales(repository, Date.now() + 5_000);
  return { status: "ran", failed: result.failed };
}
