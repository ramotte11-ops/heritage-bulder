// S2 — Composition d'exécution du journal Premium. SERVEUR SEULEMENT.
//
// Activée par `HERITAGE_PREMIUM_JOURNAL=enabled`, à poser APRÈS
// l'application de la migration S2-B sur la base visée (mission QG
// nommée) : sans le drapeau, chaque chemin garde son comportement
// antérieur. Avec le drapeau, une clé ne se consomme que si le journal de
// production (projet `hommages`, déploiement publié) est accessible en
// écriture, que le portail de restauration laisse passer le trafic ET que
// `HERITAGE_PREMIUM_JOURNAL_EXPORT` désigne un export initial attesté,
// activable et non révoqué (activation.ts ; procédure : docs §6).
import { runtimeDeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { premiumJournalStore } from "./blobs-store";
import { inParallel, untilStopped } from "./bounded-work";
import { sweepRecentJournal, type PremiumReadModel } from "./journal-export";
import { activationState } from "./activation";
import type { JournalStore } from "./premium-journal";
import type { KeyConsumptionDeps } from "./key-consumption";
import { recentDays, recoverJournal, routineRecovery } from "./recovery";
import { supabasePremiumEngine, type RpcClient } from "./supabase-engine";
import { supabasePremiumReadModel } from "./supabase-read-model";
import type { JournalGate } from "./wiring";

/** Fenêtre de la reprise planifiée : couvre le point de restauration Supabase le plus ancien (contrat §7.1). */
export const ROUTINE_WINDOW_DAYS = 35;

/**
 * QG-QUAL-01 — la plateforme coupe une fonction planifiée au bout de quinze
 * secondes, sans laisser de trace. Un passage s'arrête donc de lui-même, puis
 * garde de quoi remonter les anomalies déjà trouvées.
 */
export const JOURNAL_PASS_MS = 9_500;
const REPORTING_MS = 2_000;

/** Les jours récents, où vivent les opérations interrompues, sont vus à chaque passage ; les autres le sont au moins une fois par heure. */
const RECENT_DAYS = 3;
const DAYS_PER_TURN = 3;
const PASS_INTERVAL_MS = 5 * 60_000;

export type PassPeriod = { days: string[]; from: string; until?: string; due: boolean };

/**
 * Ordre d'un passage : les jours récents, le tour du moment, puis tout le
 * reste. Tant que le volume le permet, chaque passage couvre donc les 35
 * jours ; au-delà, les tours se succèdent sans rien à mémoriser d'un passage
 * à l'autre, et onze passages (55 minutes) les couvrent tous.
 */
export function passPlan(now: Date): PassPeriod[] {
  const days = recentDays(now, ROUTINE_WINDOW_DAYS + 1).reverse();
  const older = days.length - RECENT_DAYS;
  const turn = (Math.floor(now.getTime() / PASS_INTERVAL_MS) % (older / DAYS_PER_TURN)) * DAYS_PER_TURN;
  const period = (start: number, end: number, due: boolean): PassPeriod => ({ days: days.slice(start, end), due,
    from: `${days[start]}T00:00:00.000Z`, ...(end < days.length ? { until: `${days[end]}T00:00:00.000Z` } : {}) });
  return [period(older, days.length, true), period(turn, turn + DAYS_PER_TURN, true),
    period(turn + DAYS_PER_TURN, older, false), period(0, turn, false)].filter(({ days }) => days.length > 0);
}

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
  return { deps: deps?.writable ? deps : null, trafficAllowed: () => heritageTrafficAllowed(env),
    activated: () => (deps ? journalActivated(deps.store, env.HERITAGE_PREMIUM_JOURNAL_EXPORT) : Promise.resolve(false)) };
}

/**
 * Mise en service conditionnée : le drapeau seul ne suffit pas. L'export
 * référencé doit être attesté complet, accepté, pris portail fermé et non
 * révoqué (activation.ts). Sans cela, rien n'est consommé ni attribué par
 * les chemins raccordés. Seule une attestation valide est gardée en mémoire,
 * cinq minutes au plus ; un refus est revérifié à chaque appel.
 */
const ACTIVATION_TTL_MS = 5 * 60_000;
let activationCache: { exportId: string; until: number } | null = null;
export async function journalActivated(store: JournalStore, exportId: string | undefined, nowMs = Date.now()): Promise<boolean> {
  if (activationCache && activationCache.exportId === exportId && activationCache.until > nowMs) return true;
  try {
    const state = await activationState(store, exportId);
    if (state.status !== "active") return false;
    activationCache = { exportId: exportId!, until: nowMs + ACTIVATION_TTL_MS };
    return true;
  } catch {
    return false;
  }
}
export function resetJournalActivationCache(): void { activationCache = null; }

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
  /** Drapeau posé sans export attesté valide : configuration incomplète, jamais un passage réussi. */
  | { status: "not_activated" }
  | { status: "disabled" }
  | { status: "recovery_locked" }
  | { status: "unavailable" }
  | { status: "read_only" }
  | { status: "done"; summary: JournalPassSummary }
  /**
   * Énumération en échec, jours récents ou tour du moment inachevés : jamais un
   * passage réussi, repris au suivant.
   */
  | { status: "incomplete"; summary: JournalPassSummary };

/** Des nombres seulement : ni chemin, ni identifiant. */
export type JournalPassSummary = {
  /** Jours entièrement vérifiés, sur `window`. */
  days: number; window: number;
  resumed: number; written: number; anomalies: number; reported: number; unresolved: number;
};

/** L'index et les attributions sont immuables (création seule) : une lecture de chacun suffit à la reprise et au balayage. */
function readOnce(store: JournalStore): JournalStore {
  const kept = new Map<string, NonNullable<Awaited<ReturnType<JournalStore["getWithMetadata"]>>>>();
  return {
    set: (key, value, options) => store.set(key, value, options),
    list: (options) => store.list(options),
    async getWithMetadata(key, options) {
      const known = kept.get(key);
      if (known) return known;
      const stored = await store.getWithMetadata(key, options);
      if (stored !== null && /^(day|grant)\//.test(key)) kept.set(key, stored);
      return stored;
    },
  };
}

/** Un passage borné : reprise des entrées, puis balayage de la base, période par période. */
export async function runJournalPass({ store, ...rest }: KeyConsumptionDeps, model: PremiumReadModel,
  report: (path: string, reason: string) => Promise<void>, passMs = JOURNAL_PASS_MS): Promise<ScheduledJournalResult> {
  const deps: KeyConsumptionDeps = { ...rest, store: readOnce(store) };
  const plan = passPlan(deps.now());
  const summary: JournalPassSummary = { days: 0, window: plan.reduce((n, { days }) => n + days.length, 0),
    resumed: 0, written: 0, anomalies: 0, reported: 0, unresolved: 0 };
  const anomalies = new Map<string, { path: string; reason: string }>();
  const covered = new Set<PassPeriod>();
  let failed = false;
  await withDeadline(passMs, async (stop) => {
    for (const period of plan) {
      const { days, from, until } = period;
      const recovered = await recoverJournal(deps, days, routineRecovery, stop);
      const swept = await sweepRecentJournal(deps, model, from, { until, stop });
      for (const anomaly of [...recovered.anomalies, ...swept.anomalies]) anomalies.set(`${anomaly.path} ${anomaly.reason}`, anomaly);
      summary.resumed += recovered.resumed.length;
      summary.written += swept.written.length;
      summary.unresolved += recovered.unresolved.length + swept.unresolved.length;
      // Un reste coupé par l'échéance sera le tour d'un prochain passage ; une énumération en échec, elle, se signale.
      if (stop.aborted) return;
      if (Object.values(swept.enumerations).includes("incomplete") || recovered.unresolved.some((path) => /^day\/[^/]+\/$/.test(path))) {
        failed = true;
        continue;
      }
      covered.add(period);
      summary.days += days.length;
    }
  });
  const complete = !failed && plan.every((period) => !period.due || covered.has(period));
  summary.anomalies = anomalies.size;
  await withDeadline(REPORTING_MS, (stop) => inParallel([...anomalies.values()], async (anomaly) => {
    try { await report(anomaly.path, anomaly.reason); summary.reported += 1; } catch { /* repris au passage suivant */ }
  }, stop));
  return { status: complete ? "done" : "incomplete", summary };
}

async function withDeadline<T>(ms: number, work: (stop: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try { return await work(controller.signal); } finally { clearTimeout(timer); }
}

/**
 * Étape « journal » de `commerce-reconcile` : reprise de routine (jamais
 * de date imposée), balayage des attributions et échéances récentes,
 * remontée des anomalies. Suspendue pendant une restauration.
 */
export async function scheduledJournalRecovery(env: Env = process.env, now: () => Date = () => new Date()):
  Promise<ScheduledJournalResult> {
  const startedAt = performance.now();
  if (!premiumJournalEnabled(env)) return { status: "disabled" };
  if (!heritageTrafficAllowed(env)) return { status: "recovery_locked" };
  const deps = runtimePremiumJournal(env, now);
  if (!deps) return { status: "unavailable" };
  if (!deps.writable) return { status: "read_only" };
  const activated = await withDeadline(JOURNAL_PASS_MS / 2, (stop) =>
    untilStopped(journalActivated(deps.store, env.HERITAGE_PREMIUM_JOURNAL_EXPORT), stop));
  if (!activated) return { status: "not_activated" };
  const client = createServiceRoleSupabaseClient();
  const result = await runJournalPass(deps, supabasePremiumReadModel(client), anomalyReporter(client, journalEnvironment(env)),
    JOURNAL_PASS_MS - (performance.now() - startedAt));
  if ("summary" in result) {
    console.info(JSON.stringify({ event: "premium_journal", status: result.status, ...result.summary, ms: Math.round(performance.now() - startedAt) }));
  }
  return result;
}
