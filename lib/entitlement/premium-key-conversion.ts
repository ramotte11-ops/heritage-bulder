import type { ActivationRateLimiter } from "@/lib/adapters/activation-rate-limiter";
import { hashActivationKey, parseActivationKey } from "./activation-key";

/**
 * SERVER ONLY. Chef 14, 14-T2 — conversion Premium d'un hommage existant
 * par une clé HERITAGE (carte cadeau payante, cadeau gratuit HERITAGE, clé
 * professionnelle, clé historique).
 *
 * Aucun second moteur : la décision et l'écriture appartiennent aux deux RPC
 * SQL `preview_memorial_key_conversion_v1` (lecture seule) et
 * `convert_memorial_with_activation_key_v1` (consommation), qui passent par
 * le même moteur que Stripe (`premium_conversion_core_v1`). Ce module :
 *  - n'accepte que des identités issues de la session validée (le serveur
 *    les fournit, jamais le navigateur) ;
 *  - ne transmet que l'EMPREINTE de la clé, jamais la clé saisie ;
 *  - compte chaque essai de clé dans le limiteur existant de /activate ;
 *  - traduit le résultat SQL en un état d'écran fermé, sans identifiant
 *    interne ni code brut.
 * Rien n'est jamais déduit côté application : l'état montré est relu en base.
 */

export interface PremiumKeyConversionPort {
  preview(input: { ownerId: string; authUserId: string; memorialId: string; keyHash: string }): Promise<unknown>;
  convert(input: { ownerId: string; authUserId: string; memorialId: string; keyHash: string; attemptId: string }): Promise<unknown>;
}

export interface PremiumKeyConversionDeps {
  port: PremiumKeyConversionPort;
  rateLimiter: ActivationRateLimiter;
  /** Barrière de restauration du Chef 11 (`heritageTrafficAllowed`). */
  trafficAllowed: () => boolean;
}

/** L'état réel de l'hommage, relu en base après la décision. */
export interface ConvertedTributeState {
  accessLevel: "avis" | "complet";
  status: string;
  everPublished: boolean;
  publiclyVisible: boolean;
  withdrawn: boolean;
  pendingPublication: boolean;
  completeUntil: string | null;
}

export type KeyRefusal =
  | "key_refused"
  | "key_expired"
  | "key_pending"
  | "authority_required"
  | "already_premium"
  | "not_recoverable"
  | "memorial_closed"
  | "deletion_pending"
  | "email_unverified"
  | "payment_in_progress"
  | "conversion_pending"
  | "refused";

export type KeyConversionResult =
  | { kind: "eligible"; state: ConvertedTributeState; keyExpiresAt: string | null }
  | { kind: "converted"; state: ConvertedTributeState }
  | { kind: "refused"; reason: KeyRefusal; state: ConvertedTributeState | null }
  | { kind: "invalid_key" }
  | { kind: "rate_limited"; retryAfterSeconds: number }
  | { kind: "unavailable" };

export interface KeyConversionIdentity {
  ownerId: string;
  authUserId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}T/;

const REFUSALS: Readonly<Record<string, KeyRefusal>> = {
  key_invalid: "key_refused",
  key_expired: "key_expired",
  key_pending: "key_pending",
  // Clé retenue en incident après une décision d'autorité (hommage non
  // convertible à l'instant décidé) : la famille est invitée à patienter,
  // la clé n'est jamais réutilisable.
  key_held: "key_pending",
  // Clé gérée par le protocole HH1 : elle ne se consomme que par une
  // opération `redeem` confirmée par l'autorité (fermée en production).
  authority_required: "authority_required",
  already_premium: "already_premium",
  not_recoverable: "not_recoverable",
  memorial_closed: "memorial_closed",
  deletion_pending: "deletion_pending",
  email_unverified: "email_unverified",
  payment_in_progress: "payment_in_progress",
  // Une conversion par clé gérée est réservée pour cet hommage et attend sa décision.
  conversion_pending: "conversion_pending",
  refused: "refused",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function timestamp(value: unknown): string | null {
  if (typeof value !== "string" || !ISO.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

/** Lecture stricte de l'état renvoyé par la base. Toute forme inattendue : `null`. */
export function parseTributeState(value: unknown): ConvertedTributeState | null {
  if (!isRecord(value)) return null;
  const { accessLevel, status, everPublished, publiclyVisible, withdrawn, pendingPublication } = value;
  if ((accessLevel !== "avis" && accessLevel !== "complet") || typeof status !== "string" ||
      typeof everPublished !== "boolean" || typeof publiclyVisible !== "boolean" ||
      typeof withdrawn !== "boolean" || typeof pendingPublication !== "boolean") {
    return null;
  }
  return {
    accessLevel, status, everPublished, publiclyVisible, withdrawn, pendingPublication,
    completeUntil: timestamp(value.completeUntil),
  };
}

function parseResult(value: unknown, mode: "preview" | "convert"): KeyConversionResult {
  if (!isRecord(value) || typeof value.outcome !== "string") return { kind: "unavailable" };
  const state = value.state === undefined ? null : parseTributeState(value.state);
  if (value.outcome === "converted") {
    return state === null ? { kind: "unavailable" } : { kind: "converted", state };
  }
  if (value.outcome === "eligible" && mode === "preview") {
    return state === null ? { kind: "unavailable" } : { kind: "eligible", state, keyExpiresAt: timestamp(value.keyExpiresAt) };
  }
  const reason = REFUSALS[value.outcome];
  return reason === undefined ? { kind: "unavailable" } : { kind: "refused", reason, state };
}

export function createPremiumKeyConversion({ port, rateLimiter, trafficAllowed }: PremiumKeyConversionDeps) {
  type Guarded = { stop: KeyConversionResult } | { keyHash: string };

  async function guard(identity: KeyConversionIdentity, memorialId: string, rawKey: string): Promise<Guarded> {
    if (!trafficAllowed()) return { stop: { kind: "unavailable" } };
    if (!UUID.test(identity.ownerId) || !UUID.test(identity.authUserId) || !UUID.test(memorialId)) {
      return { stop: { kind: "refused", reason: "refused", state: null } };
    }
    const parsed = parseActivationKey(rawKey);
    if (!parsed.ok) return { stop: { kind: "invalid_key" } };
    const decision = await rateLimiter.recordAttempt(identity.authUserId);
    if (!decision.allowed) return { stop: { kind: "rate_limited", retryAfterSeconds: decision.retryAfterSeconds } };
    return { keyHash: hashActivationKey(parsed.key) };
  }

  /** Aucune écriture : la clé, la cible et l'état de l'hommage, relus. */
  async function preview(identity: KeyConversionIdentity, memorialId: string, rawKey: string): Promise<KeyConversionResult> {
    try {
      const checked = await guard(identity, memorialId, rawKey);
      if ("stop" in checked) return checked.stop;
      return parseResult(await port.preview({ ...identity, memorialId, keyHash: checked.keyHash }), "preview");
    } catch {
      return { kind: "unavailable" };
    }
  }

  /**
   * La consommation. `attemptId` est fixé à l'affichage de la confirmation :
   * un double envoi ou un réessai après réponse perdue rejoue le même
   * résultat, sans seconde consommation.
   */
  async function convert(
    identity: KeyConversionIdentity, memorialId: string, rawKey: string, attemptId: string,
  ): Promise<KeyConversionResult> {
    if (!UUID.test(attemptId)) return { kind: "refused", reason: "refused", state: null };
    try {
      const checked = await guard(identity, memorialId, rawKey);
      if ("stop" in checked) return checked.stop;
      return parseResult(await port.convert({ ...identity, memorialId, keyHash: checked.keyHash, attemptId }), "convert");
    } catch {
      return { kind: "unavailable" };
    }
  }

  return { preview, convert };
}

export type PremiumKeyConversion = ReturnType<typeof createPremiumKeyConversion>;
