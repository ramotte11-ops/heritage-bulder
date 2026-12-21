// S1/S2 — Journal indépendant des droits Premium (architecture simplifiée V1).
// Contrats : docs/s1-journal-independant.md, docs/s2a-contrat-interface.md.
//
// Le moteur commercial commun (Supabase) reste la SEULE autorité
// d'attribution et de consommation. Ce journal, dans Netlify Blobs (store de
// site du projet `hommages`, arbitrage PO), n'en est qu'une preuve
// indépendante, qui survit à une restauration de Supabase.
//
// Une clé est d'abord RÉCLAMÉE dans le journal (preuve durable préalable,
// identifiant d'opération stable), puis consommée par le moteur. Tant
// qu'une réclamation n'est pas soldée, la clé n'est JAMAIS disponible pour
// une autre opération, même si une restauration la fait réapparaître
// « disponible » en base. Le journal ne décide rien : il bloque seulement la
// réutilisation d'une clé incertaine, remplacée, révoquée ou neutralisée.
//
// Écritures : uniquement les écritures conditionnelles qualifiées
// (lib/blobs/write-decision.ts) — création si absente, remplacement sur etag,
// relecture forte comme seule preuve. Aucune suppression. La liste
// (cohérence non garantie) ne sert qu'à RETROUVER le travail, jamais à décider.
import { createHash } from "node:crypto";
import { writeDecision, type DecisionStore } from "@/lib/blobs/write-decision";

/** Store Blobs du journal : écritures conditionnelles, lecture forte, liste paginable pour la reprise. */
export interface JournalStore extends DecisionStore {
  /** Liste exhaustive (le client réel parcourt toutes les pages) ; jamais une preuve. */
  list(options: { prefix: string }): Promise<{ blobs: { key: string }[] }>;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex64 = /^[0-9a-f]{64}$/;
const label = /^[a-z0-9_-]{1,64}$/;
const isIso = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));

export const isJournalUuid = (value: unknown): value is string => typeof value === "string" && uuid.test(value);

/** Cible de la consommation : création de l'hommage (activation) ou conversion d'un hommage existant. */
export type KeyTarget =
  | { type: "activate"; memorialType: string; skinId: string; skinVariant: string | null }
  | { type: "convert"; memorialId: string };

export type KeyRequest = {
  entitlementId: string;
  /** Empreinte SHA-256 de la clé présentée (jamais la clé). */
  keyHash: string;
  ownerId: string;
  target: KeyTarget;
};

/** Échéance Premium d'origine (déclencheur `set_memorial_complete_term_v1`), null si elle n'a pas commencé. */
export type PremiumTerm = { firstPublishedAt: string; completeStartedAt: string; completeUntil: string };

/** Issue d'une consommation appliquée par le moteur, avec SA date (date originale à conserver). */
export type KeyOutcome = { result: "converted" | "held"; memorialId: string; at: string; term: PremiumTerm | null };

export type AdminKeyAction =
  | { action: "replace"; nextKeyHash: string }
  | { action: "invalidate" }
  | { action: "revoke" };

type ClaimBase = {
  version: 1;
  kind: "key";
  entitlementId: string;
  /** Instant de l'écriture de cet état (horloge de la fonction). */
  requestedAt: string;
};

/**
 * Empreinte seule recevable, héritée d'un remplacement ou d'une invalidation
 * (null : aucune clé recevable). Elle suit les états de consommation, pour
 * qu'une ancienne clé remise en base par une restauration reste refusée.
 */
export type KeyGuard = { adminOp: string; adminUserId: string; keyHash: string | null };

/** Opération de consommation : son identité complète accompagne chaque état qui la concerne. */
type ConsumptionFields = { operationId: string; request: KeyRequest; legacy?: true; guard?: KeyGuard };

export type KeyClaim = ClaimBase & (
  | ({ state: "pending" } & ConsumptionFields)
  | ({ state: "consumed"; outcome: KeyOutcome } & ConsumptionFields)
  /** Refus DÉFINITIF du moteur : clé non consommée ; l'opération est neutralisée à jamais. */
  | ({ state: "released"; reason: string } & ConsumptionFields)
  /** Action d'administration en cours : bloque toute consommation. */
  | { state: "maintenance"; adminOp: string; adminUserId: string; expectedKeyHash: string | null; change: AdminKeyAction;
      previous: string | null }
  /** Clé remplacée (keyHash) ou invalidée (null) : seule l'empreinte courante est recevable. */
  | { state: "rekeyed"; adminOp: string; adminUserId: string; keyHash: string | null; at: string }
  /** Droit révoqué : final. */
  | { state: "revoked"; adminOp: string; adminUserId: string; at: string }
  /** Incohérence : la clé n'est plus jamais disponible automatiquement, alerte P1. */
  | { state: "anomaly"; reason: string; operationId?: string }
);

export type GrantSource = "direct_payment" | "admin";

/** Attribution appliquée par le moteur hors clé (paiement Stripe, administration). Immuable. */
export type GrantEntry = {
  version: 1;
  kind: "grant";
  source: GrantSource;
  externalReference: string;
  memorialId: string;
  ownerId: string;
  at: string;
  term: PremiumTerm | null;
  legacy?: true;
};

/** Intention d'attribution administrative, écrite AVANT l'appel au moteur (preuve préalable). Immuable. */
export type GrantIntent = {
  version: 1;
  kind: "grant-intent";
  adminOp: string;
  adminUserId: string;
  memorialId: string;
  ownerId: string;
  reason: string;
  requestedAt: string;
};

/** Échéance d'origine d'un hommage complet, écrite quand elle commence. Immuable. */
export type TermEntry = { version: 1; kind: "term"; memorialId: string; term: PremiumTerm };

export class JournalArgumentError extends Error {
  constructor(reason: string) {
    super(`premium journal: invalid argument (${reason})`);
    this.name = "JournalArgumentError";
  }
}

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

function asUuid(hex: string): string {
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** JSON à clés triées : mêmes octets pour une même valeur, condition de l'idempotence. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function assertKeyRequest(request: KeyRequest): void {
  if (!uuid.test(request?.entitlementId) || !uuid.test(request.ownerId)) throw new JournalArgumentError("identifier");
  if (!hex64.test(request.keyHash)) throw new JournalArgumentError("key hash");
  const t = request.target;
  if (t?.type === "convert") {
    if (!uuid.test(t.memorialId)) throw new JournalArgumentError("memorial");
  } else if (t?.type !== "activate" || !label.test(t.memorialType) || !label.test(t.skinId) ||
      !(t.skinVariant === null || label.test(t.skinVariant))) {
    throw new JournalArgumentError("target");
  }
}

/**
 * Identifiant d'opération STABLE : une même demande (clé, propriétaire,
 * cible) donne toujours la même opération. Une autre demande sur la même
 * clé est une autre opération.
 */
export function keyOperationId(request: KeyRequest): string {
  assertKeyRequest(request);
  return asUuid(sha256(`heritage-premium-journal-v1:key-operation:${canonicalJson(request)}`));
}

/** Opération des consommations antérieures au journal (export initial). */
export function legacyOperationId(entitlementId: string): string {
  if (!uuid.test(entitlementId)) throw new JournalArgumentError("entitlement");
  return asUuid(sha256(`heritage-premium-journal-v1:legacy-operation:${entitlementId}`));
}

/** Hommage créé par une activation : dérivé de l'opération, un rejeu recrée le MÊME hommage. */
export function activationMemorialId(operationId: string): string {
  if (!uuid.test(operationId)) throw new JournalArgumentError("operation");
  return asUuid(sha256(`heritage-premium-journal-v1:activation-memorial:${operationId}`));
}

export const claimKeyPath = (entitlementId: string) => `key/${entitlementId}`;
export const neutralizedPath = (operationId: string) => `neutralized/${operationId}`;
export const grantPath = (source: GrantSource, externalReference: string) =>
  `grant/${source}/${sha256(externalReference)}`;
export const grantIntentPath = (adminOp: string) => `grant-intent/admin/${adminOp}`;
export const termPath = (memorialId: string) => `term/${memorialId}`;
export const adminGrantReference = (adminOp: string) => `admin:${adminOp}`;
/** Index par jour : retrouve le travail récent à reprendre ou à vérifier. */
export const dayIndexPath = (day: string, kind: "key" | "grant" | "intent" | "term", id: string) => `day/${day}/${kind}/${id}`;

export const encodeEntry = (value: KeyClaim | GrantEntry | GrantIntent | TermEntry) => canonicalJson(value);

export function assertTerm(term: unknown): asserts term is PremiumTerm | null {
  if (term === null) return;
  const t = term as PremiumTerm;
  if (!t || !isIso(t.firstPublishedAt) || !isIso(t.completeStartedAt) || !isIso(t.completeUntil)) {
    throw new Error("premium journal: unreadable term");
  }
}

function assertAdminAction(change: AdminKeyAction) {
  if (change?.action === "replace" ? !hex64.test(change.nextKeyHash) : change?.action !== "invalidate" && change?.action !== "revoke") {
    throw new Error("premium journal: unreadable admin action");
  }
}

export function decodeClaim(text: string): KeyClaim {
  const value = JSON.parse(text) as KeyClaim;
  if (value?.version !== 1 || value.kind !== "key" || !uuid.test(value.entitlementId) || !isIso(value.requestedAt)) {
    throw new Error("premium journal: unreadable key claim");
  }
  switch (value.state) {
    case "pending":
    case "consumed":
    case "released": {
      assertKeyRequest(value.request);
      const expected = value.legacy ? legacyOperationId(value.entitlementId) : keyOperationId(value.request);
      if (value.operationId !== expected || value.request.entitlementId !== value.entitlementId) {
        throw new Error("premium journal: claim operation mismatch");
      }
      if (value.state === "consumed") {
        const o = value.outcome;
        if (!o || (o.result !== "converted" && o.result !== "held") || !uuid.test(o.memorialId) || !isIso(o.at)) {
          throw new Error("premium journal: unreadable outcome");
        }
        assertTerm(o.term);
      }
      if (value.state === "released" && !value.reason) throw new Error("premium journal: release without reason");
      if (value.guard !== undefined && (!uuid.test(value.guard?.adminOp) || !uuid.test(value.guard.adminUserId) ||
          !(value.guard.keyHash === null || hex64.test(value.guard.keyHash)))) throw new Error("premium journal: unreadable guard");
      return value;
    }
    case "maintenance":
      if (!uuid.test(value.adminOp) || !uuid.test(value.adminUserId) ||
          !(value.expectedKeyHash === null || hex64.test(value.expectedKeyHash))) throw new Error("premium journal: unreadable maintenance");
      assertAdminAction(value.change);
      if (value.previous !== null && (typeof value.previous !== "string" || decodeClaim(value.previous).state === "maintenance")) {
        throw new Error("premium journal: unreadable previous state");
      }
      return value;
    case "rekeyed":
      if (!uuid.test(value.adminOp) || !uuid.test(value.adminUserId) || !(value.keyHash === null || hex64.test(value.keyHash)) ||
          !isIso(value.at)) {
        throw new Error("premium journal: unreadable rekey");
      }
      return value;
    case "revoked":
      if (!uuid.test(value.adminOp) || !uuid.test(value.adminUserId) || !isIso(value.at)) {
        throw new Error("premium journal: unreadable revocation");
      }
      return value;
    case "anomaly":
      if (!value.reason) throw new Error("premium journal: anomaly without reason");
      return value;
    default:
      throw new Error("premium journal: unknown claim state");
  }
}

export function decodeGrant(text: string): GrantEntry {
  const value = JSON.parse(text) as GrantEntry;
  if (value?.version !== 1 || value.kind !== "grant" || !["direct_payment", "admin"].includes(value.source) ||
      !uuid.test(value.memorialId) || !uuid.test(value.ownerId) || !value.externalReference || !isIso(value.at)) {
    throw new Error("premium journal: unreadable grant entry");
  }
  assertTerm(value.term);
  return value;
}

export function decodeIntent(text: string): GrantIntent {
  const value = JSON.parse(text) as GrantIntent;
  if (value?.version !== 1 || value.kind !== "grant-intent" || !uuid.test(value.adminOp) || !uuid.test(value.adminUserId) ||
      !uuid.test(value.memorialId) || !uuid.test(value.ownerId) || !label.test(value.reason) || !isIso(value.requestedAt)) {
    throw new Error("premium journal: unreadable grant intent");
  }
  return value;
}

export function decodeTerm(text: string): TermEntry {
  const value = JSON.parse(text) as TermEntry;
  if (value?.version !== 1 || value.kind !== "term" || !uuid.test(value.memorialId) || value.term === null) {
    throw new Error("premium journal: unreadable term entry");
  }
  assertTerm(value.term);
  return value;
}

/** Deux échéances sont identiques à la milliseconde près (les représentations ISO peuvent différer). */
export function sameTerm(a: PremiumTerm | null, b: PremiumTerm | null): boolean {
  if (a === null || b === null) return a === b;
  return Date.parse(a.firstPublishedAt) === Date.parse(b.firstPublishedAt) &&
    Date.parse(a.completeStartedAt) === Date.parse(b.completeStartedAt) &&
    Date.parse(a.completeUntil) === Date.parse(b.completeUntil);
}

export const sameInstant = (a: string, b: string) => Date.parse(a) === Date.parse(b);

/** Lecture forte d'une valeur et de son etag ; null si absente. Lève si le store ne répond pas. */
export async function readStrong(store: DecisionStore, key: string): Promise<{ data: string; etag: string | null } | null> {
  const stored = await store.getWithMetadata(key, { type: "text", consistency: "strong" });
  if (stored === null) return null;
  if (typeof stored.data !== "string") throw new Error("premium journal: unreadable value");
  return { data: stored.data, etag: stored.etag ?? null };
}

export type WriteResult = "written" | "occupied" | "unresolved";

/** Création seule ; "written" aussi si la même valeur existait déjà (rejeu). */
export async function createOnce(store: DecisionStore, key: string, value: string): Promise<WriteResult> {
  const result = await writeDecision(store, key, value, { kind: "create" });
  if (result.outcome === "won") return "written";
  if (result.outcome === "lost") return "occupied";
  return "unresolved";
}

/** Remplacement conditionné à l'etag lu ; "written" si la valeur stockée est exactement la nôtre. */
export async function replaceIfMatch(store: DecisionStore, key: string, value: string, etag: string | null): Promise<WriteResult> {
  if (etag === null) return "unresolved";
  const result = await writeDecision(store, key, value, { kind: "replace", expectedEtag: etag });
  if (result.outcome === "won") return "written";
  if (result.outcome === "lost") return "occupied";
  return "unresolved";
}

export const utcDay = (iso: string) => new Date(iso).toISOString().slice(0, 10);
