// T5-B2 — vague 2, lot B2.7. Spécification : docs/hh1-couts.md.
//
// Logique pure, sans raccordement aux fonctions Netlify (CR-7.4) :
//
// - reconcile : reprend les opérations encore réservées par un rejeu
//   IDENTIQUE (C4) de Hh1Durability.execute, sous échéance par décision et
//   budget global (réconciliateur d'arrière-plan, 15 min). Une issue inconnue
//   reste en attente pour le passage suivant : jamais un refus. Aucune
//   annulation n'est décidée ici (politique produit, vague 3). Deux passages
//   simultanés ou rejoués par la plateforme (réessais à 1 et 2 min) sont sans
//   effet double : toute l'opération est idempotente.
// - scheduledCheck : contrôle planifié (≤ 30 s), lecture seule, incrémental
//   à partir de la dernière coupe vérifiée ; rend la nouvelle coupe et un
//   signal de mode sûr. Il rend la main à l'échéance sans attendre ses
//   lectures abandonnées.
import { Hh1AuthorityUnresolved } from "./hh1-authority-blobs";
import { Hh1SinkUnresolved, verifyRecord, type Hh1Record, type Hh1Sink, type Verifier, type Witness } from "./hh1-continuity";
import { canonical, digest, type Request } from "./hh1-proof";

export type ReconcileEntry = {
  operationId: string;
  result: "applied" | "cancelled" | "unresolved" | "failed";
  /** Raison d'échec sans valeur ni clé (W8) : message d'erreur HH1 tronqué. */
  reason?: string;
};

export type ReconcileReport = {
  entries: ReconcileEntry[];
  stopped: "done" | "budget" | "deadline" | "source-unavailable";
  /** Alerte requise : au moins un échec déterministe (non transitoire). */
  alert: boolean;
};

export type ReconcileOptions = {
  /** Opérations réservées en attente (projection), au plus `limit`. */
  pending(limit: number): Promise<Request[]>;
  /** Rejeu identique, avec une autorité dont le store est lié à `deadline` (deadlineFetch). */
  execute(request: Request, deadline: AbortSignal): Promise<{ outcome: "applied" | "cancelled" }>;
  /** Échéance du passage entier (arrière-plan : 13 min, docs/hh1-couts.md §3). */
  runDeadline: AbortSignal;
  /** Temps restant avant l'échéance du passage (ms). */
  remainingMs(): number;
  /** Échéance de chaque décision (60 s). */
  perDecisionMs: number;
  limit: number;
};

function transient(error: unknown): boolean {
  if (error instanceof Hh1AuthorityUnresolved || error instanceof Hh1SinkUnresolved) return true;
  const name = (error as { name?: string })?.name;
  return name === "AbortError" || name === "TimeoutError";
}

function safeReason(error: unknown): string {
  const message = String((error as { message?: string })?.message ?? error);
  // Seuls les messages HH1 (sans valeur) sont rapportés ; tout autre texte est masqué.
  return /^(HH1|Invalid HH1)[\w\s:-]*$/.test(message) ? message.slice(0, 120) : "erreur non HH1 masquée";
}

export async function reconcile(options: ReconcileOptions): Promise<ReconcileReport> {
  let requests: Request[];
  try {
    requests = await options.pending(options.limit);
  } catch {
    return { entries: [], stopped: "source-unavailable", alert: true };
  }
  const entries: ReconcileEntry[] = [];
  for (const request of requests) {
    if (options.runDeadline.aborted) return report(entries, "deadline");
    // Ne jamais commencer une décision qui ne pourrait pas finir dans le passage.
    if (options.remainingMs() < options.perDecisionMs) return report(entries, "budget");
    const deadline = AbortSignal.any([options.runDeadline, AbortSignal.timeout(options.perDecisionMs)]);
    try {
      const { outcome } = await options.execute(request, deadline);
      entries.push({ operationId: request.operationId, result: outcome });
    } catch (error) {
      entries.push(transient(error) || deadline.aborted
        ? { operationId: request.operationId, result: "unresolved" }
        : { operationId: request.operationId, result: "failed", reason: safeReason(error) });
    }
  }
  return report(entries, "done");
}

function report(entries: ReconcileEntry[], stopped: ReconcileReport["stopped"]): ReconcileReport {
  return { entries, stopped, alert: entries.some((e) => e.result === "failed") };
}

export type ScheduledCheck =
  | { status: "ok"; verified: Witness; checked: number }
  | { status: "inconclusive"; verified: Witness; checked: number }
  | { status: "divergent" | "gap"; verified: Witness; rank: number; reason: string };

export const checkRequiresSafeMode = (check: ScheduledCheck) => check.status === "divergent" || check.status === "gap";

/**
 * Vérifie la queue de `primary` depuis la dernière coupe vérifiée `from`
 * (témoin persistant), et compare chaque nouveau rang aux copies qui le
 * possèdent déjà (une copie peut être en retard, jamais différente). Durée
 * proportionnelle aux nouveaux rangs seulement. L'unicité d'opération sur
 * toute l'époque relève de la vérification complète (checkContinuity) ;
 * l'index `done` de l'adaptateur la garantit à l'écriture.
 */
export async function scheduledCheck(epoch: string, primary: Hh1Sink, copies: Hh1Sink[], from: Witness,
  verify: Verifier, deadline: AbortSignal): Promise<ScheduledCheck> {
  let verified: Witness = { source: "scheduled-check", rank: from.rank, digest: from.digest };
  if (from.rank > 0) {
    const anchorText = await primary.read(epoch, from.rank);
    const anchorDigest = anchorText ? digest(canonical((JSON.parse(anchorText) as Hh1Record).decision.value)) : null;
    if (anchorDigest !== from.digest) {
      return { status: anchorText ? "divergent" : "gap", verified, rank: from.rank, reason: "verified cut no longer present" };
    }
  }
  const operations = new Set<string>();
  let checked = 0;
  for (let rank = from.rank + 1; ; rank++) {
    if (deadline.aborted) return { status: "inconclusive", verified, checked };
    const text = await primary.read(epoch, rank);
    if (text === null) {
      const announced = await primary.maxRank(epoch);
      return announced >= rank
        ? { status: "gap", verified, rank, reason: "announced rank missing" }
        : { status: "ok", verified, checked };
    }
    const reason = verifyRecord(text, epoch, rank, verified.digest, verify, operations);
    if (reason) return { status: "divergent", verified, rank, reason };
    for (const copy of copies) {
      const replica = await copy.read(epoch, rank);
      if (replica !== null && replica !== text) return { status: "divergent", verified, rank, reason: "copy differs" };
    }
    const record = JSON.parse(text) as Hh1Record;
    operations.add(record.decision.value.operationId);
    verified = { source: "scheduled-check", rank, digest: digest(canonical(record.decision.value)) };
    checked++;
  }
}
