// S2 — Composition d'exécution du journal Premium. SERVEUR SEULEMENT.
//
// NON RACCORDÉE : aucun chemin runtime ne l'importe (verrou
// no-runtime-import.test.ts). Son raccordement (lots 5 et 6 du contrat S2-A :
// activation, conversion, Stripe, admin, publication, étape « journal » de
// commerce-reconcile) attend les fonctions §5.1 à §5.5 de la migration
// additive Codex ; l'appeler avant ferait échouer chaque appel au moteur
// (issue « nous vérifions »).
import { runtimeDeletionRegisterAccess, operatorDeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { premiumJournalStore } from "./blobs-store";
import type { KeyConsumptionDeps } from "./key-consumption";
import { recentDays, recoverJournal, recoverJournalFull, routineRecovery, type FullRecoveryResult, type RecoveryReport } from "./recovery";
import { supabasePremiumEngine } from "./supabase-engine";

/** Fenêtre de la reprise planifiée : couvre le point de restauration Supabase le plus ancien (contrat §7.1). */
export const ROUTINE_WINDOW_DAYS = 35;

type Env = NodeJS.ProcessEnv;

/** Dépendances du journal dans une fonction de production ; null hors production vérifiée. */
export function runtimePremiumJournal(env: Env = process.env, now: () => Date = () => new Date(), deadline?: AbortSignal):
  (KeyConsumptionDeps & { writable: boolean }) | null {
  const access = runtimeDeletionRegisterAccess(env);
  const store = premiumJournalStore(access, deadline);
  if (!access || !store) return null;
  return { store, engine: supabasePremiumEngine(createServiceRoleSupabaseClient()), now, writable: access.writable };
}

export type ScheduledJournalResult =
  | { status: "recovery_locked" }
  | { status: "unavailable" }
  | { status: "read_only" }
  | { status: "done"; report: RecoveryReport };

/**
 * Étape « journal » destinée à `scheduledCommerceReconcile` (lot 6) :
 * routine seulement, jamais de date imposée. Suspendue pendant une
 * restauration (portail Chef 15), comme le reste du rapprochement.
 */
export async function scheduledJournalRecovery(env: Env = process.env, now: () => Date = () => new Date()):
  Promise<ScheduledJournalResult> {
  if (!heritageTrafficAllowed(env)) return { status: "recovery_locked" };
  const deps = runtimePremiumJournal(env, now);
  if (!deps) return { status: "unavailable" };
  if (!deps.writable) return { status: "read_only" };
  return { status: "done", report: await recoverJournal(deps, recentDays(now(), ROUTINE_WINDOW_DAYS), routineRecovery) };
}

/**
 * Récupération exhaustive, étape 3 de la procédure de restauration Chef 15,
 * APRÈS `verifyDeletionRestore` : `deletedMemorials` vient de ses reçus
 * vérifiés. Accès opérateur ponctuel ; trafic encore suspendu.
 */
export async function operatorFullRecovery(env: Env, deletedMemorials: ReadonlySet<string>, options: { pageSize?: number } = {}):
  Promise<FullRecoveryResult> {
  const incident = env.HERITAGE_RECOVERY_INCIDENT;
  if (!incident || heritageTrafficAllowed(env)) throw new Error("premium journal: full recovery requires an open restore incident");
  const store = premiumJournalStore(operatorDeletionRegisterAccess(env));
  if (!store) throw new Error("premium journal: operator access unavailable");
  const deps = { store, engine: supabasePremiumEngine(createServiceRoleSupabaseClient()), now: () => new Date() };
  return recoverJournalFull(deps, { kind: "incident", incident, deletedMemorials }, options);
}
