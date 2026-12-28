// S2 — Export initial des droits acquis et balayage des attributions et
// échéances récentes (contrat S2-A §5.5, §6, §7.2).
//
// Les droits viennent de la base (lectures seules) et sont écrits dans le
// journal en CRÉATION SEULE : un export ou un balayage rejoué ne réécrit
// rien, ne remplace jamais un enregistrement existant et n'attribue rien.
//   - Export initial (une fois, avant la mise en service) : consommations
//     antérieures au journal (opération `legacy` dérivée du droit),
//     attributions Stripe et administratives passées, échéances.
//   - Balayage de routine (étape « journal » de commerce-reconcile) : les
//     attributions et échéances des 35 derniers jours, quel que soit le
//     chemin qui les a produites (webhook, rapprochement, décision sur une
//     commande retenue, publication). Il complète la preuve écrite sur le
//     chemin lui-même quand celui-ci a perdu sa réponse.
import type { KeyConsumptionDeps } from "./key-consumption";
import {
  canonicalTimestamp, claimKeyPath, createOnce, dayIndexPath, decodeGrant, decodeTerm, encodeEntry, grantPath, legacyOperationId,
  readStrong, sameTerm, timestampMicros, utcDay, type GrantSource, type KeyClaim, type KeyTarget, type PremiumTerm,
} from "./premium-journal";
import { journalGrant, sameGrant } from "./admin-actions";
import { inParallel, untilStopped } from "./bounded-work";
import { journalTerm } from "./key-consumption";

export type AccessEventRow = { id: string; source: GrantSource; externalReference: string; memorialId: string; ownerId: string; at: string };
export type MemorialRow = { id: string; entitlementId: string | null; memorialType: string; skinId: string; skinVariant: string;
  term: PremiumTerm | null };
export type KeyEntitlementRow = { id: string; ownerId: string; keyHash: string };

/** Curseur strict d'une page d'attributions : ordre total (created_at, id), comme la RPC S2-R1. */
export type AccessEventCursor = { at: string; id: string };

/** Lectures seules de la base, paginées par curseur strict (`after` exclusif). */
export interface PremiumReadModel {
  /** Droits consommés avec une clé et sans opération du journal (antérieurs à S2), par identifiant croissant. */
  redeemedKeyEntitlements(after: string | null, limit: number): Promise<KeyEntitlementRow[]>;
  /** Droits consommés SANS clé (parcours Etsy historique, attributions directes) : aucune opération journalisable. */
  keylessRedeemedEntitlements(after: string | null, limit: number): Promise<{ id: string }[]>;
  /** Attributions `access.upgraded` Stripe et administratives depuis `since` (null : toutes), ordre (created_at, id). */
  accessEvents(since: string | null, after: AccessEventCursor | null, limit: number): Promise<AccessEventRow[]>;
  /** Hommages non supprimés dont l'échéance a commencé depuis `since` (null : tous), avant `until`, par identifiant croissant. */
  completeMemorials(since: string | null, after: string | null, limit: number, until?: string): Promise<{ id: string; term: PremiumTerm }[]>;
  memorials(ids: readonly string[]): Promise<Map<string, MemorialRow>>;
}

/** `complete` : énumération menée jusqu'à une page finale ; `incomplete` : lecture en échec ou page incohérente. */
export type EnumerationState = "complete" | "incomplete" | "not_requested";

export type ExportReport = {
  written: string[];
  /** Déjà présents dans le journal avec les mêmes valeurs essentielles. */
  existing: number;
  anomalies: { path: string; reason: string }[];
  unresolved: string[];
  /** Droits acquis que le journal ne peut pas restituer ; signalés, jamais inventés (aucune opération, aucun droit recréé). */
  unrecoverable: { ref: string; reason: string }[];
  enumerations: { keys: EnumerationState; keyless: EnumerationState; grants: EnumerationState; terms: EnumerationState };
  /**
   * Vrai seulement si toutes les énumérations demandées sont complètes, sans
   * entrée incertaine ni anomalie. Un export ou un balayage non réussi est rejoué ;
   * il n'est jamais présenté comme fait.
   */
  succeeded: boolean;
};

const PAGE = 200;
const emptyExport = (): ExportReport => ({ written: [], existing: 0, anomalies: [], unresolved: [], unrecoverable: [],
  enumerations: { keys: "not_requested", keyless: "not_requested", grants: "not_requested", terms: "not_requested" }, succeeded: false });

function settle(report: ExportReport): ExportReport {
  const requested = Object.values(report.enumerations).filter((s) => s !== "not_requested");
  report.succeeded = requested.length > 0 && requested.every((s) => s === "complete")
    && report.unresolved.length === 0 && report.anomalies.length === 0;
  return report;
}

/** Période balayée : depuis `since` (null : tout), avant `until` (absent : jusqu'à maintenant), jusqu'à l'échéance `stop`. */
export type SweepRange = { since: string | null; until?: string; stop?: AbortSignal };

/**
 * Parcours paginé défensif : une lecture en échec, une page trop longue, un
 * curseur qui ne progresse pas strictement ou une échéance atteinte rend
 * l'énumération `incomplete` (jamais une fin silencieuse). Une page plus
 * courte que la limite, ou vide, est la fin ; `each` peut aussi l'annoncer.
 */
async function paginate<R, C>(list: (after: C | null) => Promise<R[]>, cursorOf: (row: R) => C,
  strictlyAfter: (previous: C, next: C) => boolean, each: (rows: R[]) => Promise<"end" | void>, stop?: AbortSignal): Promise<EnumerationState> {
  let cursor: C | null = null;
  for (;;) {
    let rows: R[];
    try {
      rows = await untilStopped(list(cursor), stop);
    } catch {
      return "incomplete";
    }
    if (!Array.isArray(rows) || rows.length > PAGE) return "incomplete";
    for (const row of rows) {
      const next = cursorOf(row);
      if (cursor !== null && !strictlyAfter(cursor, next)) return "incomplete";
      cursor = next;
    }
    if (rows.length > 0) {
      try {
        const end = await each(rows);
        if (stop?.aborted) return "incomplete";
        if (end === "end") return "complete";
      } catch {
        return "incomplete";
      }
    }
    if (rows.length < PAGE) return "complete";
  }
}

const byId = (previous: string, next: string) => next > previous;
const byInstantThenId = (previous: AccessEventCursor, next: AccessEventCursor) => {
  const p = timestampMicros(previous.at);
  const n = timestampMicros(next.at);
  if (p === null || n === null) return false;
  return n > p || (n === p && next.id > previous.id);
};

async function exportGrant(deps: KeyConsumptionDeps, row: AccessEventRow, term: PremiumTerm | null, report: ExportReport) {
  const path = grantPath(row.source, row.externalReference);
  const stored = await readStrong(deps.store, path);
  if (stored !== null) {
    if (sameGrant(decodeGrant(stored.data), row)) report.existing += 1;
    else report.anomalies.push({ path, reason: "journaled grant differs from the engine" });
    return;
  }
  const status = await journalGrant(deps.store, { version: 1, kind: "grant", source: row.source,
    externalReference: row.externalReference, memorialId: row.memorialId, ownerId: row.ownerId, at: canonicalTimestamp(row.at), term });
  if (status.status === "confirmed") report.written.push(path);
  else if (status.status === "anomaly") report.anomalies.push({ path, reason: status.reason });
  else report.unresolved.push(path);
}

async function exportTerm(deps: KeyConsumptionDeps, memorialId: string, term: PremiumTerm, report: ExportReport) {
  const path = `term/${memorialId}`;
  const stored = await readStrong(deps.store, path);
  if (stored !== null) {
    // Déjà journalisée : comparée, jamais réécrite. La réécrire l'inscrivait chaque jour dans l'index du jour.
    if (sameTerm(decodeTerm(stored.data).term, term)) report.existing += 1;
    else report.anomalies.push({ path, reason: "journaled term differs from the engine" });
    return;
  }
  const status = await journalTerm(deps.store, memorialId, term, deps.now());
  if (status === "divergent") report.anomalies.push({ path, reason: "journaled term differs from the engine" });
  else if (status === "unresolved") report.unresolved.push(path);
  else report.written.push(path);
}

async function sweepGrants(deps: KeyConsumptionDeps, model: PremiumReadModel, { since, until, stop }: SweepRange, report: ExportReport) {
  const inRange = (row: AccessEventRow) => until === undefined || timestampMicros(row.at)! < timestampMicros(until)!;
  report.enumerations.grants = await paginate((after: AccessEventCursor | null) => model.accessEvents(since, after, PAGE),
    (row) => ({ at: row.at, id: row.id }), byInstantThenId, async (page) => {
      const rows = page.filter(inRange);
      const memorials = await untilStopped(model.memorials(rows.map((r) => r.memorialId)), stop);
      await inParallel(rows, async (row) => {
        try {
          await exportGrant(deps, row, memorials.get(row.memorialId)?.term ?? null, report);
        } catch {
          report.unresolved.push(grantPath(row.source, row.externalReference));
        }
      }, stop);
      // Ordre chronologique : après la première attribution hors période, il n'y a plus rien à lire.
      return rows.length < page.length ? "end" : undefined;
    }, stop);
}

async function sweepTerms(deps: KeyConsumptionDeps, model: PremiumReadModel, { since, until, stop }: SweepRange, report: ExportReport) {
  report.enumerations.terms = await paginate((after: string | null) => model.completeMemorials(since, after, PAGE, until),
    (row) => row.id, byId, async (rows) => {
      await inParallel(rows, async (row) => {
        try {
          await exportTerm(deps, row.id, row.term, report);
        } catch {
          report.unresolved.push(`term/${row.id}`);
        }
      }, stop);
    }, stop);
}

/** Parcours Etsy historique et attributions sans clé : droits acquis inchangés, signalés non restituables par le journal. */
async function reportKeyless(model: PremiumReadModel, report: ExportReport) {
  report.enumerations.keyless = await paginate((after: string | null) => model.keylessRedeemedEntitlements(after, PAGE),
    (row) => row.id, byId, async (rows) => {
      for (const row of rows) {
        report.unrecoverable.push({ ref: `entitlement:${row.id}`,
          reason: "redeemed without an activation key: no journal operation, the engine remains the only proof" });
      }
    });
}

/** Consommations antérieures au journal : `consumed` sous une opération `legacy`, jamais par-dessus un enregistrement. */
function claimState(text: string): string | null {
  try { const value = JSON.parse(text) as { state?: unknown }; return typeof value?.state === "string" ? value.state : null; } catch { return null; }
}

async function exportLegacyKeys(deps: KeyConsumptionDeps, model: PremiumReadModel, report: ExportReport) {
  report.enumerations.keys = await paginate((after: string | null) => model.redeemedKeyEntitlements(after, PAGE),
    (row) => row.id, byId, async (rows) => {
    const states = new Map<string, Awaited<ReturnType<typeof deps.engine.readEntitlement>>>();
    const unread = new Set<string>();
    for (const row of rows) {
      try { states.set(row.id, await deps.engine.readEntitlement(row.id)); } catch { unread.add(row.id); }
    }
    const memorials = await model.memorials([...states.values()].flatMap((s) => (s?.memorialId ? [s.memorialId] : [])));
    for (const row of rows) {
      const path = claimKeyPath(row.id);
      if (unread.has(row.id)) { report.unresolved.push(path); continue; }
      const state = states.get(row.id) ?? null;
      const memorial = state?.memorialId ? memorials.get(state.memorialId) : undefined;
      if (!state || state.status !== "redeemed" || !state.consumedAt || !memorial) {
        report.anomalies.push({ path, reason: "redeemed entitlement without a readable consumption" });
        continue;
      }
      const activation = memorial.entitlementId === row.id;
      const target: KeyTarget = activation
        ? { type: "activate", memorialType: memorial.memorialType, skinId: memorial.skinId, skinVariant: memorial.skinVariant }
        : { type: "convert", memorialId: memorial.id };
      const at = canonicalTimestamp(state.consumedAt);
      // Déjà présent (export rejoué ou enregistrement S2) : jamais remplacé.
      // Une réclamation non consommée alors que le droit est consommé hors
      // journal (retour arrière puis réactivation) est une exception à décider.
      let existing;
      try { existing = await readStrong(deps.store, path); } catch { report.unresolved.push(path); continue; }
      if (existing !== null) {
        if (claimState(existing.data) === "consumed") report.existing += 1;
        else report.unrecoverable.push({ ref: `entitlement:${row.id}`,
          reason: "journal claim not consumed while the entitlement was redeemed outside the journal: kept as is" });
        continue;
      }
      if (!activation) {
        // Conversion antérieure : « converted » seulement prouvé par son événement d'accès
        // (`activation_key`, `key:<droit>`) ; sans lui, aucun résultat n'est inventé.
        let event;
        try { event = await deps.engine.readAccessEvent("activation_key", `key:${row.id}`); } catch { report.unresolved.push(path); continue; }
        if (event === null) {
          report.unrecoverable.push({ ref: `entitlement:${row.id}`,
            reason: "legacy key conversion without an access event: result not provable, nothing journaled" });
          continue;
        }
        if (event.memorialId !== memorial.id || event.ownerId !== row.ownerId) {
          report.anomalies.push({ path, reason: "legacy key conversion event differs from the entitlement" });
          continue;
        }
      }
      const claim: KeyClaim = { version: 1, kind: "key", entitlementId: row.id, requestedAt: deps.now().toISOString(),
        state: "consumed", legacy: true, operationId: legacyOperationId(row.id),
        request: { entitlementId: row.id, keyHash: row.keyHash, ownerId: row.ownerId, target },
        outcome: { result: "converted", memorialId: memorial.id, at, term: memorial.term } };
      try {
        const index = await createOnce(deps.store, dayIndexPath(utcDay(at), "key", row.id), claim.operationId);
        const written = index === "unresolved" ? "unresolved" : await createOnce(deps.store, path, encodeEntry(claim));
        if (written === "written") report.written.push(path);
        else if (written === "unresolved") report.unresolved.push(path);
        else report.existing += 1; // un enregistrement existe déjà (S2) : jamais remplacé
      } catch {
        report.unresolved.push(path);
      }
    }
    });
}

/** Export initial complet, reprenable (création seule) ; à rejouer jusqu'à `succeeded`. */
export async function exportInitialJournal(deps: KeyConsumptionDeps, model: PremiumReadModel): Promise<ExportReport> {
  const report = emptyExport();
  await exportLegacyKeys(deps, model, report);
  await reportKeyless(model, report);
  await sweepGrants(deps, model, { since: null }, report);
  await sweepTerms(deps, model, { since: null }, report);
  return settle(report);
}

/** Balayage de routine : attributions et échéances depuis `since`, sur une période bornée si `until` est donné. */
export async function sweepRecentJournal(deps: KeyConsumptionDeps, model: PremiumReadModel, since: string,
  { until, stop }: Omit<SweepRange, "since"> = {}): Promise<ExportReport> {
  const report = emptyExport();
  await sweepGrants(deps, model, { since, until, stop }, report);
  await sweepTerms(deps, model, { since, until, stop }, report);
  return settle(report);
}
