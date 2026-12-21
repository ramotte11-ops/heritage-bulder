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
  canonicalTimestamp, claimKeyPath, createOnce, dayIndexPath, decodeGrant, encodeEntry, grantPath, legacyOperationId,
  readStrong, sameInstant, utcDay, type GrantSource, type KeyClaim, type KeyTarget, type PremiumTerm,
} from "./premium-journal";
import { journalGrant } from "./admin-actions";
import { journalTerm } from "./key-consumption";

export type AccessEventRow = { id: string; source: GrantSource; externalReference: string; memorialId: string; ownerId: string; at: string };
export type MemorialRow = { id: string; entitlementId: string | null; memorialType: string; skinId: string; skinVariant: string;
  term: PremiumTerm | null };
export type KeyEntitlementRow = { id: string; ownerId: string; keyHash: string };

/** Lectures seules de la base, paginées par identifiant croissant (`after` exclusif). */
export interface PremiumReadModel {
  /** Droits consommés avec une clé et sans opération du journal (antérieurs à S2). */
  redeemedKeyEntitlements(after: string | null, limit: number): Promise<KeyEntitlementRow[]>;
  /**
   * Attributions `access.upgraded` Stripe et administratives, depuis `since` (null : toutes).
   * Absent : la base n'offre aucune lecture énumérable de ces événements au
   * serveur (privilèges révoqués à `service_role`) ; l'export le signale
   * (`grants: "unavailable"`) au lieu de le taire.
   */
  accessEvents?(since: string | null, after: string | null, limit: number): Promise<AccessEventRow[]>;
  /** Hommages dont l'échéance a commencé depuis `since` (null : tous). */
  completeMemorials(since: string | null, after: string | null, limit: number): Promise<{ id: string; term: PremiumTerm }[]>;
  memorials(ids: readonly string[]): Promise<Map<string, MemorialRow>>;
}

export type ExportReport = {
  written: string[];
  /** Déjà présents dans le journal avec les mêmes valeurs essentielles. */
  existing: number;
  anomalies: { path: string; reason: string }[];
  unresolved: string[];
  /** Énumération des attributions : faite, ou impossible faute de lecture en base. */
  grants: "swept" | "unavailable";
};

const PAGE = 200;
const emptyExport = (): ExportReport => ({ written: [], existing: 0, anomalies: [], unresolved: [], grants: "swept" });

async function exportGrant(deps: KeyConsumptionDeps, row: AccessEventRow, term: PremiumTerm | null, report: ExportReport) {
  const path = grantPath(row.source, row.externalReference);
  const stored = await readStrong(deps.store, path);
  if (stored !== null) {
    // L'échéance a pu commencer après l'écriture de l'entrée : seules les valeurs de l'attribution comptent.
    const g = decodeGrant(stored.data);
    if (g.memorialId === row.memorialId && g.ownerId === row.ownerId && sameInstant(g.at, row.at)) report.existing += 1;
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
  const existed = await readStrong(deps.store, path);
  const status = await journalTerm(deps.store, memorialId, term, deps.now());
  if (status === "divergent") report.anomalies.push({ path, reason: "journaled term differs from the engine" });
  else if (status === "unresolved") report.unresolved.push(path);
  else if (existed === null) report.written.push(path);
  else report.existing += 1;
}

async function sweepGrants(deps: KeyConsumptionDeps, model: PremiumReadModel, since: string | null, report: ExportReport) {
  const list = model.accessEvents?.bind(model);
  if (!list) { report.grants = "unavailable"; return; }
  for (let after: string | null = null; ;) {
    const rows = await list(since, after, PAGE);
    if (rows.length === 0) return;
    const memorials = await model.memorials(rows.map((r) => r.memorialId));
    for (const row of rows) {
      try {
        await exportGrant(deps, row, memorials.get(row.memorialId)?.term ?? null, report);
      } catch {
        report.unresolved.push(grantPath(row.source, row.externalReference));
      }
    }
    after = rows[rows.length - 1].id;
  }
}

async function sweepTerms(deps: KeyConsumptionDeps, model: PremiumReadModel, since: string | null, report: ExportReport) {
  for (let after: string | null = null; ;) {
    const rows = await model.completeMemorials(since, after, PAGE);
    if (rows.length === 0) return;
    for (const row of rows) {
      try {
        await exportTerm(deps, row.id, row.term, report);
      } catch {
        report.unresolved.push(`term/${row.id}`);
      }
    }
    after = rows[rows.length - 1].id;
  }
}

/** Consommations antérieures au journal : `consumed` sous une opération `legacy`, jamais par-dessus un enregistrement. */
async function exportLegacyKeys(deps: KeyConsumptionDeps, model: PremiumReadModel, report: ExportReport) {
  for (let after: string | null = null; ;) {
    const rows = await model.redeemedKeyEntitlements(after, PAGE);
    if (rows.length === 0) return;
    const states = new Map<string, Awaited<ReturnType<typeof deps.engine.readEntitlement>>>();
    for (const row of rows) states.set(row.id, await deps.engine.readEntitlement(row.id));
    const memorials = await model.memorials([...states.values()].flatMap((s) => (s?.memorialId ? [s.memorialId] : [])));
    for (const row of rows) {
      const path = claimKeyPath(row.id);
      const state = states.get(row.id) ?? null;
      const memorial = state?.memorialId ? memorials.get(state.memorialId) : undefined;
      if (!state || state.status !== "redeemed" || !state.consumedAt || !memorial) {
        report.anomalies.push({ path, reason: "redeemed entitlement without a readable consumption" });
        continue;
      }
      const target: KeyTarget = memorial.entitlementId === row.id
        ? { type: "activate", memorialType: memorial.memorialType, skinId: memorial.skinId, skinVariant: memorial.skinVariant }
        : { type: "convert", memorialId: memorial.id };
      const at = canonicalTimestamp(state.consumedAt);
      const claim: KeyClaim = { version: 1, kind: "key", entitlementId: row.id, requestedAt: deps.now().toISOString(),
        state: "consumed", legacy: true, operationId: legacyOperationId(row.id),
        request: { entitlementId: row.id, keyHash: row.keyHash, ownerId: row.ownerId, target },
        outcome: { result: "converted", memorialId: memorial.id, at, term: memorial.term } };
      try {
        // Déjà présent (export rejoué ou enregistrement S2) : jamais remplacé.
        if (await readStrong(deps.store, path) !== null) { report.existing += 1; continue; }
        const index = await createOnce(deps.store, dayIndexPath(utcDay(at), "key", row.id), claim.operationId);
        const written = index === "unresolved" ? "unresolved" : await createOnce(deps.store, path, encodeEntry(claim));
        if (written === "written") report.written.push(path);
        else if (written === "unresolved") report.unresolved.push(path);
        else report.existing += 1; // un enregistrement existe déjà (S2) : jamais remplacé
      } catch {
        report.unresolved.push(path);
      }
    }
    after = rows[rows.length - 1].id;
  }
}

/** Export initial complet, reprenable (création seule) ; à rejouer jusqu'à `unresolved` vide. */
export async function exportInitialJournal(deps: KeyConsumptionDeps, model: PremiumReadModel): Promise<ExportReport> {
  const report = emptyExport();
  await exportLegacyKeys(deps, model, report);
  await sweepGrants(deps, model, null, report);
  await sweepTerms(deps, model, null, report);
  return report;
}

/** Balayage de routine : attributions et échéances depuis `since`. */
export async function sweepRecentJournal(deps: KeyConsumptionDeps, model: PremiumReadModel, since: string): Promise<ExportReport> {
  const report = emptyExport();
  await sweepGrants(deps, model, since, report);
  await sweepTerms(deps, model, since, report);
  return report;
}
