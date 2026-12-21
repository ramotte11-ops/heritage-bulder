// S2 — Composition d'exécution du journal Premium. SERVEUR SEULEMENT.
//
// Activée par `HERITAGE_PREMIUM_JOURNAL=enabled`, à poser APRÈS
// l'application de la migration S2-B sur la base visée (mission QG
// nommée) : sans le drapeau, chaque chemin garde son comportement
// antérieur. Avec le drapeau, une clé ne se consomme que si le journal de
// production (projet `hommages`, déploiement publié) est accessible en
// écriture et que le portail de restauration laisse passer le trafic.
import { runtimeDeletionRegisterAccess, operatorDeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { premiumJournalStore } from "./blobs-store";
import { exportInitialJournal, sweepRecentJournal, type ExportReport } from "./journal-export";
import type { KeyConsumptionDeps } from "./key-consumption";
import { recentDays, recoverJournal, recoverJournalFull, routineRecovery, type FullRecoveryResult, type RecoveryReport } from "./recovery";
import { supabasePremiumEngine, type RpcClient } from "./supabase-engine";
import { supabasePremiumReadModel } from "./supabase-read-model";
import type { JournalGate } from "./wiring";

/** Fenêtre de la reprise planifiée : couvre le point de restauration Supabase le plus ancien (contrat §7.1). */
export const ROUTINE_WINDOW_DAYS = 35;

type Env = NodeJS.ProcessEnv;

export const premiumJournalEnabled = (env: Env = process.env) => env.HERITAGE_PREMIUM_JOURNAL === "enabled";

/** Dépendances du journal dans une fonction de production ; null hors production vérifiée. */
export function runtimePremiumJournal(env: Env = process.env, now: () => Date = () => new Date(), deadline?: AbortSignal):
  (KeyConsumptionDeps & { writable: boolean }) | null {
  const access = runtimeDeletionRegisterAccess(env);
  const store = premiumJournalStore(access, deadline);
  if (!access || !store) return null;
  return { store, engine: supabasePremiumEngine(createServiceRoleSupabaseClient()), now, writable: access.writable };
}

/**
 * Portail des chemins famille et admin : null quand le journal n'est pas
 * activé (comportement antérieur) ; sinon `deps` est null si le journal
 * n'est pas accessible en écriture (rien n'est alors consommé).
 */
export function premiumJournalGate(env: Env = process.env): JournalGate | null {
  if (!premiumJournalEnabled(env)) return null;
  const deps = runtimePremiumJournal(env);
  return { deps: deps?.writable ? deps : null, trafficAllowed: () => heritageTrafficAllowed(env) };
}

/** Sujet d'incident accepté par `open_premium_journal_anomaly_v1` (^[A-Za-z0-9_:-]{1,255}$). */
export const anomalySubject = (path: string) => `journal:${path}`.replace(/[^A-Za-z0-9_:-]/g, ":").slice(0, 255);

/** Remontée d'une anomalie dans la file d'incidents du commerce (P1, bloquante), une par entrée. */
export function anomalyReporter(client: RpcClient, environment: "test" | "live") {
  return async (path: string, _reason: string): Promise<void> => {
    const { error } = await client.rpc("open_premium_journal_anomaly_v1",
      { p_environment: environment, p_subject: anomalySubject(path), p_memorial_id: null });
    if (error) throw new Error("premium journal: anomaly not recorded");
  };
}

export const journalEnvironment = (env: Env): "test" | "live" => (env.HERITAGE_COMMERCE_ENVIRONMENT === "live" ? "live" : "test");

export type ScheduledJournalResult =
  | { status: "disabled" }
  | { status: "recovery_locked" }
  | { status: "unavailable" }
  | { status: "read_only" }
  | { status: "done"; report: RecoveryReport; sweep: ExportReport; reported: number }
  /** Énumération du balayage incomplète : jamais un passage réussi, rejoué au suivant. */
  | { status: "incomplete"; report: RecoveryReport; sweep: ExportReport; reported: number };

/**
 * Étape « journal » de `commerce-reconcile` : reprise de routine (jamais
 * de date imposée), balayage des attributions et échéances récentes,
 * remontée des anomalies. Suspendue pendant une restauration.
 */
export async function scheduledJournalRecovery(env: Env = process.env, now: () => Date = () => new Date()):
  Promise<ScheduledJournalResult> {
  if (!premiumJournalEnabled(env)) return { status: "disabled" };
  if (!heritageTrafficAllowed(env)) return { status: "recovery_locked" };
  const deps = runtimePremiumJournal(env, now);
  if (!deps) return { status: "unavailable" };
  if (!deps.writable) return { status: "read_only" };
  const client = createServiceRoleSupabaseClient();
  const report = await recoverJournal(deps, recentDays(now(), ROUTINE_WINDOW_DAYS), routineRecovery);
  const since = new Date(now().getTime() - ROUTINE_WINDOW_DAYS * 86_400_000).toISOString();
  const sweep = await sweepRecentJournal(deps, supabasePremiumReadModel(client), since);
  const report_ = anomalyReporter(client, journalEnvironment(env));
  let reported = 0;
  for (const anomaly of [...report.anomalies, ...sweep.anomalies]) {
    try { await report_(anomaly.path, anomaly.reason); reported += 1; } catch { /* repris au passage suivant */ }
  }
  const complete = Object.values(sweep.enumerations).every((state) => state !== "incomplete");
  return { status: complete ? "done" : "incomplete", report, sweep, reported };
}

function operatorDeps(env: Env): KeyConsumptionDeps {
  const store = premiumJournalStore(operatorDeletionRegisterAccess(env));
  if (!store) throw new Error("premium journal: operator access unavailable");
  return { store, engine: supabasePremiumEngine(createServiceRoleSupabaseClient()), now: () => new Date() };
}

/** Export initial des droits acquis (lot 7), avant l'activation du drapeau. Accès opérateur ponctuel. */
export async function operatorInitialExport(env: Env): Promise<ExportReport> {
  return exportInitialJournal(operatorDeps(env), supabasePremiumReadModel(createServiceRoleSupabaseClient()));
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
  return recoverJournalFull(operatorDeps(env), { kind: "incident", incident, deletedMemorials }, options);
}
