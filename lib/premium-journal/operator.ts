// S2 — Façade opérateur du journal Premium : mise en service, retour
// arrière et récupération après restauration, depuis le poste opérateur, HORS Netlify. Jamais importée par
// l'application (verrou no-runtime-import) ; seul point d'entrée :
// scripts/premium-journal/journal-operator.mjs.
//
// Accès : jeton Blobs créé pour l'intervention puis révoqué
// (HERITAGE_DELETION_BLOBS_SITE, HERITAGE_RECOVERY_BLOBS_TOKEN), clé
// service_role de la base visée. Aucune valeur n'est journalisée ni écrite
// ailleurs que dans les enregistrements du journal.
//
// Chaque commande vérifie d'abord que le portail de suspension est FERMÉ
// sur l'URL de production : aucune consommation ne peut avoir lieu pendant
// l'export, le solde ou la révocation.
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { deletionKey, readDeletionEvidence, verifyDeletionRestore, type DeletionRegister } from "@/lib/owner/deletion-ledger";
import { heritageTrafficAllowed } from "@/lib/owner/deletion-recovery-gate";
import { netlifyDeletionRegister, operatorDeletionRegisterAccess } from "@/lib/owner/netlify-deletion-register";
import { getSupabaseServiceRoleEnv } from "@/lib/supabase/env";
import { premiumJournalStore } from "./blobs-store";
import { exportInitialJournal, type ExportReport, type PremiumReadModel } from "./journal-export";
import {
  activationState, attestExport, decideExceptions, persistAttestation, probeSuspension, revokeExport,
  type ActivationState, type ExportAttestation,
} from "./activation";
import type { KeyConsumptionDeps } from "./key-consumption";
import { claimKeyPath, grantPath, isJournalUuid, readStrong, termPath, type GrantSource } from "./premium-journal";
import { recentDays, recoverJournal, recoverJournalFull, recoveryPagePath, routineRecovery, type RecoveryReport } from "./recovery";
import { supabasePremiumEngine } from "./supabase-engine";
import { supabasePremiumReadModel } from "./supabase-read-model";

type Env = Readonly<Record<string, string | undefined>>;

/** Même fenêtre que le contrôle planifié (runtime.ROUTINE_WINDOW_DAYS, vérifié par test). */
export const SETTLE_WINDOW_DAYS = 35;

export type OperatorContext = {
  deps: KeyConsumptionDeps;
  model: PremiumReadModel;
  productionUrl: string;
  fetchImpl: typeof fetch;
  /** Refus d'accès de la base rencontrés, sans adresse ni secret (« fonction : HTTP 401 »). */
  refusals?: ReadonlySet<string>;
};

/**
 * Réserve R-4 : un accès refusé se lisait « incomplete » ou « unresolved » sans
 * motif. Relève seulement le nom de la table ou fonction, le statut et le code.
 */
export function recordingFetch(refusals: Set<string>, base: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const name = new URL(input instanceof Request ? input.url : String(input)).pathname.split("/").pop();
    let response: Response;
    try {
      response = await base(input, init);
    } catch (error) {
      refusals.add(`${name} : injoignable`);
      throw error;
    }
    if (!response.ok) {
      const body = await response.clone().json().catch(() => null) as { code?: unknown } | null;
      const code = typeof body?.code === "string" && /^[A-Z0-9]{3,10}$/.test(body.code) ? ` ${body.code}` : "";
      refusals.add(`${name} : HTTP ${response.status}${code}`);
    }
    return response;
  };
}

export class PortalOpenError extends Error {
  constructor(status: number) {
    super(`premium journal operator: suspension portal is not closed on production (HTTP ${status})`);
    this.name = "PortalOpenError";
  }
}

/** Contexte réel : jeton Blobs d'intervention, clé service_role, URL de production. */
export function operatorContext(env: Env = process.env): OperatorContext {
  const productionUrl = env.HERITAGE_PREMIUM_JOURNAL_PRODUCTION_URL;
  if (!productionUrl || new URL(productionUrl).protocol !== "https:") {
    throw new Error("premium journal operator: HERITAGE_PREMIUM_JOURNAL_PRODUCTION_URL (https) is required");
  }
  const store = premiumJournalStore(operatorDeletionRegisterAccess(env));
  if (!store) throw new Error("premium journal operator: journal access unavailable");
  const { url, serviceRoleKey } = getSupabaseServiceRoleEnv();
  const refusals = new Set<string>();
  const client = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: recordingFetch(refusals) } });
  return { deps: { store, engine: supabasePremiumEngine(client), now: () => new Date() }, model: supabasePremiumReadModel(client),
    productionUrl, fetchImpl: fetch, refusals };
}

async function requireClosedPortal(ctx: OperatorContext) {
  const probe = await probeSuspension(ctx.productionUrl, ctx.fetchImpl, ctx.deps.now);
  if (!probe.suspended) throw new PortalOpenError(probe.status);
  return probe;
}

/** Fichier de décisions : objet `{ "<ref>": "<décision>" }`, rien d'autre. */
export function parseDecisions(text: string | null): Record<string, unknown> {
  if (text === null) return {};
  const value: unknown = JSON.parse(text);
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("premium journal operator: decisions file must be a JSON object");
  }
  return value as Record<string, unknown>;
}

export type ExportRun = {
  attestation: ExportAttestation;
  persisted: "written" | "unresolved";
  /** Décisions refusées (référence inconnue ou texte invalide) : aucune n'a été retenue. */
  decisionsRejected: string | null;
};

/**
 * Export initial attesté : portail fermé avant, export complet, portail
 * toujours fermé après, décisions explicites sur chaque exception, puis
 * rapport conservé durablement dans le journal (`export/<id>/report`,
 * création seule). Toujours persisté, même non activable : chaque passage
 * laisse sa preuve ; seul un rapport activable peut mettre le journal en service.
 */
export async function runInitialExport(ctx: OperatorContext, decisionsText: string | null,
  exportId: string = randomUUID()): Promise<ExportRun> {
  const decisions = parseDecisions(decisionsText);
  const before = await requireClosedPortal(ctx);
  const startedAt = before.at;
  const report: ExportReport = await exportInitialJournal(ctx.deps, ctx.model);
  const after = await probeSuspension(ctx.productionUrl, ctx.fetchImpl, ctx.deps.now);
  let accepted: Readonly<Record<string, unknown>> = decisions;
  let decisionsRejected: string | null = null;
  try {
    decideExceptions(report, decisions);
  } catch (error) {
    accepted = {};
    decisionsRejected = error instanceof Error ? error.message : "invalid decisions";
  }
  const attestation = attestExport({ exportId, startedAt, completedAt: after.at, report, suspension: { before, after },
    decisions: accepted, decisionsText: decisionsRejected === null ? decisionsText : null });
  const persisted = await persistAttestation(ctx.deps.store, attestation);
  return { attestation, persisted, decisionsRejected };
}

export const exportStatus = (ctx: Pick<OperatorContext, "deps">, exportId: string): Promise<ActivationState> =>
  activationState(ctx.deps.store, exportId);

/**
 * Solde avant retour arrière : reprend les opérations interrompues de la
 * fenêtre de routine. Le retour arrière n'est sûr que si `unresolved` et
 * `anomalies` sont vides.
 */
export async function settleJournal(ctx: OperatorContext): Promise<RecoveryReport> {
  await requireClosedPortal(ctx);
  return recoverJournal(ctx.deps, recentDays(ctx.deps.now(), SETTLE_WINDOW_DAYS), routineRecovery);
}

export type RestoreRecovery = { complete: boolean; pagesDone: number; clean: boolean; report: RecoveryReport };

/**
 * Récupération des droits après une restauration (contrat §7.2, étape 3),
 * APRÈS `deletion-recovery.mjs replay` et AVANT `release`. Les hommages
 * supprimés viennent de la borne signée et des reçus revérifiés, jamais d'une
 * liste saisie. Reprenable : une passe interrompue se relance à l'identique.
 * La base refuse de son côté tout incident non rejoué ou déjà libéré (HH423).
 */
export async function recoverAfterRestore(ctx: OperatorContext, signedCut: string, env: Env = process.env,
  register: DeletionRegister = netlifyDeletionRegister(env, undefined, operatorDeletionRegisterAccess(env))): Promise<RestoreRecovery> {
  const { HERITAGE_RECOVERY_INCIDENT: incident, HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY: publicKey, NEXT_PUBLIC_SUPABASE_URL: url } = env;
  if (!isJournalUuid(incident) || !publicKey || !url || heritageTrafficAllowed(env as NodeJS.ProcessEnv)) {
    throw new Error("premium journal operator: recover requires an open restore incident");
  }
  await requireClosedPortal(ctx);
  return recoverVerified(ctx.deps, register, signedCut, { incident, publicKey, url, receiptKey: env.HERITAGE_DELETION_RECEIPT_KEY });
}

/** Le même parcours, une fois le site prouvé fermé — ou sur une copie qu'aucun site n'utilise (restore-rehearsal.ts). */
export async function recoverVerified(deps: KeyConsumptionDeps, register: DeletionRegister, signedCut: string,
  { incident, publicKey, url, receiptKey }: { incident: string; publicKey: string; url: string; receiptKey: string | undefined }): Promise<RestoreRecovery> {
  const target = (readDeletionEvidence(publicKey, "cut", signedCut) as { target?: unknown } | null)?.target;
  if (target !== new URL(url).origin) throw new Error("premium journal operator: signed cut is for a different database");
  const { receipts } = await verifyDeletionRestore(register, deletionKey(receiptKey), publicKey, signedCut, incident);
  const run = await recoverJournalFull(deps, { kind: "incident", incident, deletedMemorials: new Set(receipts.map((r) => r.memorialId)) });
  // Bilan de TOUTES les passes : une anomalie d'une page déjà traitée ne disparaît pas à la relance.
  const total: RecoveryReport = { resumed: [], restored: [], deleted: [], anomalies: [], unresolved: run.report.unresolved };
  for (let page = 0; page < run.pagesDone; page += 1) {
    const stored = await readStrong(deps.store, recoveryPagePath(incident, page));
    if (stored === null) throw new Error("premium journal operator: recovery page unavailable");
    const { report } = JSON.parse(stored.data) as { report: RecoveryReport };
    total.resumed.push(...report.resumed);
    total.restored.push(...report.restored);
    total.deleted.push(...report.deleted);
    total.anomalies.push(...report.anomalies);
  }
  return { complete: run.complete, pagesDone: run.pagesDone,
    clean: run.complete && total.anomalies.length === 0 && total.unresolved.length === 0, report: total };
}

/** Révocation définitive d'un export : il ne peut plus jamais mettre le journal en service. */
export async function revokeInitialExport(ctx: OperatorContext, exportId: string, reason: string):
  Promise<"written" | "unresolved"> {
  await requireClosedPortal(ctx);
  return revokeExport(ctx.deps.store, exportId, reason, ctx.deps.now());
}

/** Résumé imprimable : aucun secret, aucune empreinte de clé. */
export function exportSummary(run: ExportRun) {
  const { attestation: a } = run;
  return {
    exportId: a.exportId, persisted: run.persisted, activatable: a.activatable, decisionsRejected: run.decisionsRejected,
    portal: { before: a.suspension.before.status, after: a.suspension.after.status },
    enumerations: a.report.enumerations, succeeded: a.report.succeeded,
    written: a.report.written.length, existing: a.report.existing,
    anomalies: a.report.anomalies, unresolved: a.report.unresolved,
    exceptions: a.exceptions.map((e) => ({ ref: e.ref, reason: e.reason, decided: e.decision !== null })),
  };
}

export type InspectTarget =
  | { kind: "key"; entitlementId: string }
  | { kind: "grant"; source: GrantSource; externalReference: string }
  | { kind: "term"; memorialId: string };

export function parseInspectTarget(args: readonly string[]): InspectTarget {
  const [kind, a, b] = args;
  if (kind === "key" && isJournalUuid(a) && b === undefined) return { kind, entitlementId: a };
  if (kind === "term" && isJournalUuid(a) && b === undefined) return { kind, memorialId: a };
  if (kind === "grant" && (a === "direct_payment" || a === "admin") && typeof b === "string" && b.length > 0 && b.length <= 255) {
    return { kind, source: a, externalReference: b };
  }
  throw new Error("usage: inspect key <entitlementId> | inspect term <memorialId> | inspect grant direct_payment|admin <référence>");
}

/** Lecture seule d'une entrée du journal, pour la qualification ; empreintes de clé masquées. */
export async function inspectJournal(ctx: Pick<OperatorContext, "deps">, target: InspectTarget):
  Promise<{ path: string; present: boolean; entry: unknown }> {
  const path = target.kind === "key" ? claimKeyPath(target.entitlementId)
    : target.kind === "term" ? termPath(target.memorialId) : grantPath(target.source, target.externalReference);
  const stored = await readStrong(ctx.deps.store, path);
  if (stored === null) return { path, present: false, entry: null };
  const entry = JSON.parse(stored.data, (key, value) =>
    (/keyhash/i.test(key) && typeof value === "string" ? "[masquée]" : value)) as unknown;
  return { path, present: true, entry };
}
