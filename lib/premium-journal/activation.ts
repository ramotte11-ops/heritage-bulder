// S2 — Mise en service du journal Premium : attestation d'export initial.
//
// L'export initial (journal-export.ts) est rendu durable et opposable :
//   - son rapport complet est écrit dans le journal, en création seule, sous
//     `export/<exportId>/report` (jamais remplacé, jamais supprimé) ;
//   - il porte la preuve que le portail de suspension était fermé avant ET
//     après l'export (la production répondait 503 au proxy) : aucune
//     consommation n'a pu se glisser entre l'énumération et l'activation ;
//   - chaque exception (droit non restituable par le journal) porte une
//     décision explicite de l'opérateur ; aucune n'est ignorée en silence.
// Le runtime n'active le journal que pour un export référencé par
// HERITAGE_PREMIUM_JOURNAL_EXPORT dont l'attestation est complète, acceptée
// et non révoquée (retour arrière : `export/<exportId>/revoked`).
import { createHash } from "node:crypto";
import type { ExportReport } from "./journal-export";
import { canonicalJson, createOnce, isJournalUuid, readStrong, type JournalStore } from "./premium-journal";

export const exportReportPath = (exportId: string) => `export/${exportId}/report`;
export const exportRevocationPath = (exportId: string) => `export/${exportId}/revoked`;

/** Réponse de la production pendant la fenêtre d'export : le portail doit être fermé (503 du proxy). */
export type SuspensionProbe = { at: string; status: number; suspended: boolean };

export type ExportException = { ref: string; reason: string; decision: string | null };

export type ExportAttestation = {
  version: 1;
  kind: "premium-journal-export";
  exportId: string;
  startedAt: string;
  completedAt: string;
  suspension: { before: SuspensionProbe; after: SuspensionProbe };
  report: ExportReport;
  exceptions: ExportException[];
  /** Empreinte du fichier de décisions de l'opérateur (null : aucun fichier). */
  decisionsSha256: string | null;
  /** Vrai seulement si l'export est complet, le portail fermé avant et après, chaque exception décidée. */
  activatable: boolean;
};

/** Texte du proxy quand le portail est fermé (proxy.ts). */
const SUSPENDED_BODY = "Service temporairement indisponible.";
const DECISION = /^[\p{L}\p{N} .,:;'’()_/-]{3,200}$/u;

/** Sonde le portail de suspension sur l'URL de production (lecture seule, sans identifiant). */
export async function probeSuspension(productionUrl: string, fetchImpl: typeof fetch = fetch, now: () => Date = () => new Date()):
  Promise<SuspensionProbe> {
  const url = new URL(productionUrl);
  if (url.protocol !== "https:") throw new Error("premium journal export: production URL must be https");
  const at = now().toISOString();
  try {
    const response = await fetchImpl(url, { method: "GET", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(10_000) });
    const body = response.status === 503 ? (await response.text()).trim() : "";
    return { at, status: response.status, suspended: response.status === 503 && body === SUSPENDED_BODY };
  } catch {
    return { at, status: 0, suspended: false };
  }
}

/**
 * Décisions de l'opérateur : `{ "<ref d'exception>": "<décision>" }`. Une
 * décision pour une référence absente du rapport est refusée (fichier
 * périmé ou erroné) ; une exception sans décision rend l'export non activable.
 */
export function decideExceptions(report: ExportReport, decisions: Readonly<Record<string, unknown>>): ExportException[] {
  const refs = new Set(report.unrecoverable.map((u) => u.ref));
  for (const [ref, decision] of Object.entries(decisions)) {
    if (!refs.has(ref)) throw new Error(`premium journal export: decision for an unknown exception (${ref})`);
    if (typeof decision !== "string" || !DECISION.test(decision)) throw new Error(`premium journal export: invalid decision (${ref})`);
  }
  return report.unrecoverable.map((u) => ({ ref: u.ref, reason: u.reason,
    decision: typeof decisions[u.ref] === "string" ? decisions[u.ref] as string : null }));
}

export function attestExport(input: { exportId: string; startedAt: string; completedAt: string; report: ExportReport;
  suspension: { before: SuspensionProbe; after: SuspensionProbe }; decisions: Readonly<Record<string, unknown>>;
  decisionsText: string | null }): ExportAttestation {
  if (!isJournalUuid(input.exportId)) throw new Error("premium journal export: invalid export id");
  const exceptions = decideExceptions(input.report, input.decisions);
  const activatable = input.report.succeeded && input.suspension.before.suspended && input.suspension.after.suspended
    && exceptions.every((e) => e.decision !== null);
  return { version: 1, kind: "premium-journal-export", exportId: input.exportId, startedAt: input.startedAt,
    completedAt: input.completedAt, suspension: input.suspension, report: input.report, exceptions,
    decisionsSha256: input.decisionsText === null ? null : createHash("sha256").update(input.decisionsText, "utf8").digest("hex"),
    activatable };
}

/** Écriture durable, en création seule ; relue pour confirmation. */
export async function persistAttestation(store: JournalStore, attestation: ExportAttestation): Promise<"written" | "unresolved"> {
  const text = canonicalJson(attestation);
  const written = await createOnce(store, exportReportPath(attestation.exportId), text);
  if (written !== "written") return "unresolved";
  const stored = await readStrong(store, exportReportPath(attestation.exportId));
  return stored?.data === text ? "written" : "unresolved";
}

function decodeAttestation(text: string, exportId: string): ExportAttestation | null {
  try {
    const value = JSON.parse(text) as ExportAttestation;
    if (value?.version !== 1 || value.kind !== "premium-journal-export" || value.exportId !== exportId) return null;
    return value;
  } catch {
    return null;
  }
}

export type ActivationState =
  | { status: "active"; attestation: ExportAttestation }
  | { status: "inactive"; reason: "invalid_export_id" | "export_missing" | "export_invalid" | "export_not_activatable" | "export_revoked" };

/** Revérifie l'attestation : rapport complet ET accepté ET portail fermé ET non révoqué. */
export async function activationState(store: JournalStore, exportId: string | undefined): Promise<ActivationState> {
  if (!isJournalUuid(exportId)) return { status: "inactive", reason: "invalid_export_id" };
  const stored = await readStrong(store, exportReportPath(exportId));
  if (stored === null) return { status: "inactive", reason: "export_missing" };
  const attestation = decodeAttestation(stored.data, exportId);
  if (attestation === null) return { status: "inactive", reason: "export_invalid" };
  const report = attestation.report;
  const recomputed = report?.succeeded === true && attestation.suspension?.before?.suspended === true
    && attestation.suspension?.after?.suspended === true && Array.isArray(attestation.exceptions)
    && attestation.exceptions.length === report.unrecoverable?.length
    && attestation.exceptions.every((e) => typeof e.decision === "string" && DECISION.test(e.decision));
  if (!attestation.activatable || !recomputed) return { status: "inactive", reason: "export_not_activatable" };
  if (await readStrong(store, exportRevocationPath(exportId)) !== null) return { status: "inactive", reason: "export_revoked" };
  return { status: "active", attestation };
}

/** Retour arrière : l'export ne pourra plus jamais activer le journal (création seule). */
export async function revokeExport(store: JournalStore, exportId: string, reason: string, at: Date): Promise<"written" | "unresolved"> {
  if (!isJournalUuid(exportId)) throw new Error("premium journal export: invalid export id");
  if (!DECISION.test(reason)) throw new Error("premium journal export: invalid revocation reason");
  const text = canonicalJson({ version: 1, kind: "premium-journal-export-revocation", exportId, reason, at: at.toISOString() });
  const written = await createOnce(store, exportRevocationPath(exportId), text);
  return written === "unresolved" ? "unresolved" : "written"; // "occupied" : déjà révoqué
}
