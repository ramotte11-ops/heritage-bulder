// S1 — Journal indépendant des droits Premium (orientation simplifiée V1).
// Contrat : docs/s1-journal-independant.md.
//
// Le moteur commercial commun (Supabase) reste la SEULE autorité
// d'attribution et de consommation. Ce journal, dans Netlify Blobs, n'en est
// qu'une preuve indépendante, qui survit à une restauration de Supabase.
//
// Réserve contractuelle résolue ici : une clé est d'abord RÉCLAMÉE dans le
// journal (preuve durable préalable, identifiant d'opération stable), et
// seulement ensuite consommée par le moteur. Tant qu'une réclamation n'est
// pas soldée, la clé n'est JAMAIS disponible pour une autre opération, même
// si une restauration de Supabase la fait réapparaître « disponible » en base.
// La réclamation ne décide rien : elle n'attribue aucun droit, elle bloque
// seulement la réutilisation d'une consommation incertaine. Le moteur tranche.
//
// Garanties portées par les écritures conditionnelles qualifiées
// (lib/blobs/write-decision.ts) : création seulement si absente, remplacement
// seulement sur l'etag lu, relecture forte comme seule preuve. Aucune
// suppression. La liste (cohérence non garantie) ne sert qu'à RETROUVER le
// travail à reprendre, jamais à décider.
//
// Aucun runtime n'importe ce module tant que S2 n'est pas autorisée
// (verrou lib/blobs/no-runtime-import.test.ts).
import { createHash } from "node:crypto";
import { writeDecision, type DecisionStore } from "@/lib/blobs/write-decision";

/** Store Blobs du journal : écritures conditionnelles, lecture forte, liste pour la reprise seulement. */
export interface JournalStore extends DecisionStore {
  list(options: { prefix: string }): Promise<{ blobs: { key: string }[] }>;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hex64 = /^[0-9a-f]{64}$/;
const label = /^[a-z0-9_-]{1,64}$/;

/** Cible de la consommation : création de l'hommage (activation) ou conversion d'un hommage existant. */
export type KeyTarget =
  | { type: "activate"; memorialType: string; skinId: string }
  | { type: "convert"; memorialId: string };

export type KeyRequest = {
  entitlementId: string;
  /** Empreinte SHA-256 de la clé présentée (jamais la clé). */
  keyHash: string;
  ownerId: string;
  target: KeyTarget;
};

/** Issue d'une consommation appliquée par le moteur, avec SA date (date originale à conserver). */
export type KeyOutcome = { result: "converted" | "held"; memorialId: string; at: string };

export type KeyClaim = {
  version: 1;
  kind: "key";
  operationId: string;
  request: KeyRequest;
  /** Instant de la réclamation (horloge de la fonction), avant tout appel au moteur. */
  requestedAt: string;
} & (
  | { state: "pending" }
  | { state: "consumed"; outcome: KeyOutcome }
  /** Refus DÉFINITIF du moteur : clé non consommée, une autre opération peut la réclamer. */
  | { state: "released"; reason: string }
  /** Incohérence : la clé n'est plus jamais disponible automatiquement, alerte P1. */
  | { state: "anomaly"; reason: string }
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
};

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
  if (!uuid.test(request.entitlementId) || !uuid.test(request.ownerId)) throw new JournalArgumentError("identifier");
  if (!hex64.test(request.keyHash)) throw new JournalArgumentError("key hash");
  const t = request.target;
  if (t.type === "convert") {
    if (!uuid.test(t.memorialId)) throw new JournalArgumentError("memorial");
  } else if (t.type !== "activate" || !label.test(t.memorialType) || !label.test(t.skinId)) {
    throw new JournalArgumentError("target");
  }
}

/**
 * Identifiant d'opération STABLE : une même demande (clé, propriétaire,
 * cible) donne toujours la même opération, quel que soit le nombre de
 * nouvelles tentatives ou de reprises. Une autre demande sur la même clé est
 * une autre opération.
 */
export function keyOperationId(request: KeyRequest): string {
  assertKeyRequest(request);
  return asUuid(sha256(`heritage-premium-journal-v1:key-operation:${canonicalJson(request)}`));
}

export const claimKeyPath = (entitlementId: string) => `key/${entitlementId}`;
export const grantPath = (source: GrantSource, externalReference: string) =>
  `grant/${source}/${sha256(externalReference)}`;
/** Index par jour : retrouve le travail récent à reprendre ou à vérifier après restauration. */
export const dayIndexPath = (day: string, kind: "key" | "grant", id: string) => `day/${day}/${kind}/${id}`;

export const encodeClaim = (claim: KeyClaim) => canonicalJson(claim);
export const encodeGrant = (grant: GrantEntry) => canonicalJson(grant);

export function decodeClaim(text: string): KeyClaim {
  const value = JSON.parse(text) as KeyClaim;
  if (value?.version !== 1 || value.kind !== "key" || !uuid.test(value.operationId)) {
    throw new Error("premium journal: unreadable key claim");
  }
  assertKeyRequest(value.request);
  if (keyOperationId(value.request) !== value.operationId) throw new Error("premium journal: claim operation mismatch");
  if (!["pending", "consumed", "released", "anomaly"].includes(value.state)) throw new Error("premium journal: unknown claim state");
  return value;
}

export function decodeGrant(text: string): GrantEntry {
  const value = JSON.parse(text) as GrantEntry;
  if (value?.version !== 1 || value.kind !== "grant" || !["direct_payment", "admin"].includes(value.source) ||
      !uuid.test(value.memorialId) || !uuid.test(value.ownerId) || !value.externalReference || Number.isNaN(Date.parse(value.at))) {
    throw new Error("premium journal: unreadable grant entry");
  }
  return value;
}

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

export const utcDay = (iso: string) => iso.slice(0, 10);

/**
 * Identifiant de l'hommage créé par une activation : dérivé de l'opération,
 * de sorte qu'un rejeu après restauration recrée le MÊME hommage (contrat :
 * le moteur l'impose à la création), jamais un second.
 */
export function activationMemorialId(operationId: string): string {
  if (!uuid.test(operationId)) throw new JournalArgumentError("operation");
  return asUuid(sha256(`heritage-premium-journal-v1:activation-memorial:${operationId}`));
}
