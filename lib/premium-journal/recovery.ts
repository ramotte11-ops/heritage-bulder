// S1 — Attributions hors clé et reprise automatique du journal indépendant.
// Contrat : docs/s1-journal-independant.md §3 et §4.
//
// Attribution Stripe ou administrative : la preuve préalable existe déjà hors
// de Supabase (paiement Stripe, identifiant stable de session ; décision
// administrative tracée). Le moteur attribue, puis l'entrée immuable est
// écrite ; la famille n'est confirmée qu'après sa relecture.
//
// Reprise (contrôle planifié, sans intervention) sur les jours récents :
//   - réclamation en attente : l'opération est menée à son solde ;
//   - réclamation soldée ou attribution journalisée : rejouée à l'identique
//     auprès du moteur, avec sa date d'origine. Sans restauration, le moteur
//     répond « déjà appliqué » ; après une restauration, il réapplique.
// Aucune issue incertaine ne libère une clé ; toute incohérence est remontée.
import { advanceClaim, load, type KeyConsumptionDeps, type KeyConsumptionStatus } from "./key-consumption";
import {
  createOnce, dayIndexPath, decodeGrant, encodeGrant, grantPath, readStrong, utcDay, type GrantEntry, type JournalStore,
} from "./premium-journal";

export type GrantJournalStatus =
  | { status: "confirmed" }
  | { status: "verifying" }
  | { status: "anomaly"; reason: string };

/** À appeler APRÈS l'attribution par le moteur, AVANT toute confirmation à la famille. */
export async function journalGrant(store: JournalStore, grant: GrantEntry): Promise<GrantJournalStatus> {
  const entry = encodeGrant(decodeGrant(encodeGrant(grant)));
  const path = grantPath(grant.source, grant.externalReference);
  try {
    const index = await createOnce(store, dayIndexPath(utcDay(grant.at), "grant", path.split("/").pop()!), path);
    if (index === "unresolved") return { status: "verifying" };
    const written = await createOnce(store, path, entry);
    if (written === "written") return { status: "confirmed" };
    if (written === "unresolved") return { status: "verifying" };
    return { status: "anomaly", reason: "external reference journaled with other values" };
  } catch {
    return { status: "verifying" };
  }
}

export type RecoveryReport = {
  /** Réclamations en attente reprises, avec leur nouvel état. */
  resumed: { entitlementId: string; status: KeyConsumptionStatus["status"] }[];
  /** Droits absents du moteur (restauration) et réappliqués à leur date d'origine. */
  restored: string[];
  /** Incohérences : alerte P1 dans la file d'incidents du commerce, décision humaine. */
  anomalies: { path: string; reason: string }[];
  /** Entrées dont l'issue n'a pas pu être établie : reprises au passage suivant. */
  unresolved: string[];
};

/** Jours UTC à parcourir, du plus récent au plus ancien. */
export function recentDays(now: Date, count: number): string[] {
  return Array.from({ length: count }, (_, i) => utcDay(new Date(now.getTime() - i * 86_400_000).toISOString()));
}

async function recoverKey(deps: KeyConsumptionDeps, entitlementId: string, report: RecoveryReport): Promise<void> {
  const path = `key/${entitlementId}`;
  const loaded = await load(deps.store, entitlementId);
  if (loaded === "unresolved") { report.unresolved.push(path); return; }
  if (loaded === null) return; // index écrit, réclamation jamais créée : rien n'a été consommé
  const { claim } = loaded;
  if (claim.state === "pending") {
    const status = await advanceClaim(deps, loaded);
    report.resumed.push({ entitlementId, status: status.status });
    if (status.status === "anomaly") report.anomalies.push({ path, reason: status.reason });
    return;
  }
  if (claim.state === "anomaly") { report.anomalies.push({ path, reason: claim.reason }); return; }
  if (claim.state === "released") return;
  // Consommation soldée : le moteur doit la détenir, à la même date et pour le même hommage.
  try {
    const result = await deps.engine.consumeKey(claim.operationId, claim.request, claim.outcome.at);
    if (result.kind !== "consumed") {
      report.anomalies.push({ path, reason: result.kind === "refused"
        ? `journaled consumption refused by the engine (${result.reason})` : "journaled consumption owned by another operation" });
      return;
    }
    if (result.at !== claim.outcome.at || result.memorialId !== claim.outcome.memorialId || result.result !== claim.outcome.result) {
      report.anomalies.push({ path, reason: "engine consumption differs from the journal" });
      return;
    }
  } catch {
    report.unresolved.push(path);
  }
}

async function recoverGrant(store: JournalStore, deps: KeyConsumptionDeps, path: string, report: RecoveryReport): Promise<void> {
  let grant: GrantEntry;
  try {
    const stored = await readStrong(store, path);
    if (stored === null) return; // index écrit, entrée jamais créée : la famille n'a pas été confirmée
    grant = decodeGrant(stored.data);
  } catch {
    report.unresolved.push(path);
    return;
  }
  try {
    const result = await deps.engine.replayGrant(grant);
    if (result === "applied") report.restored.push(path);
    if (result === "refused") report.anomalies.push({ path, reason: "journaled grant refused by the engine" });
  } catch {
    report.unresolved.push(path);
  }
}

/**
 * Un passage de reprise sur `days` (index du journal). Idempotent : deux
 * passages successifs ou concurrents ne produisent jamais un second droit,
 * le moteur étant idempotent par opération et par référence externe.
 * La fenêtre doit couvrir le point de restauration le plus ancien possible
 * de Supabase (contrat : 35 jours par défaut).
 */
export async function recoverJournal(deps: KeyConsumptionDeps, days: readonly string[]): Promise<RecoveryReport> {
  const report: RecoveryReport = { resumed: [], restored: [], anomalies: [], unresolved: [] };
  for (const day of days) {
    let keys: string[];
    try {
      keys = (await deps.store.list({ prefix: `day/${day}/` })).blobs.map((b) => b.key);
    } catch {
      report.unresolved.push(`day/${day}/`);
      continue;
    }
    for (const key of [...new Set(keys)].sort()) {
      const [, , kind] = key.split("/");
      if (kind === "key") {
        await recoverKey(deps, key.split("/")[3], report);
      } else if (kind === "grant") {
        let path: string;
        try {
          path = (await readStrong(deps.store, key))?.data ?? "";
        } catch {
          report.unresolved.push(key);
          continue;
        }
        if (path.startsWith("grant/")) await recoverGrant(deps.store, deps, path, report);
      }
    }
  }
  // Une même entrée indexée deux jours n'est rapportée qu'une fois.
  report.anomalies = report.anomalies.filter((a, i, all) => all.findIndex((b) => b.path === a.path && b.reason === a.reason) === i);
  return report;
}
