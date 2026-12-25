// S2 — Adaptateur du port `PremiumEngine` sur le moteur commun Supabase.
// SERVEUR SEULEMENT (client service_role injecté par runtime.ts).
//
// Fonctions EXISTANTES (inchangées) : admin_mutate_activation_key,
// admin_revoke_entitlement, upgrade_memorial_access_v1. Les deux premières
// passent par admin_premium_key_change_v1, qui conduit une clé de cadeau au
// moteur HH1 (20261225120000) ; sur une base qui n'a pas encore cette
// fonction, aucun cadeau n'existe et l'appel direct reste exact.
// Fonctions du contrat S2-A §5.1 à §5.5, à livrer par la migration additive
// Codex (Chef 10) : consume_activation_key_v2, read_entitlement_journal_state_v1,
// read_premium_access_event_v1, replay_premium_grant_v1, restore_premium_term_v1.
// Tant qu'elles n'existent pas en base, tout appel lève : le journal traite
// une levée comme une issue inconnue (« nous vérifions », jamais une libération).
//
// Toute réponse hors du contrat lève aussi : une forme inattendue n'est
// jamais interprétée comme un refus ou un succès.
import { createHash } from "node:crypto";
import { activationMemorialId, canonicalTimestamp, encodeEntry, isJournalUuid, timestampMicros, type KeyRequest, type KeyTarget, type PremiumTerm } from "./premium-journal";
import type {
  AccessEvent, EngineDate, EngineKeyResult, EntitlementState, GrantReplay, IssuedGift, PremiumEngine,
} from "./key-consumption";

/** Sous-ensemble du client Supabase utilisé : un seul appel `.rpc`, jamais d'écriture directe. */
export type RpcClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

export class EngineContractError extends Error {
  constructor(fn: string, detail: string) {
    super(`premium engine: ${fn} answered outside the contract (${detail})`);
    this.name = "EngineContractError";
  }
}

async function call(client: RpcClient, fn: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new Error(`premium engine: ${fn} failed`, { cause: error });
  return data;
}

const missing = (error: unknown) => ((error as { cause?: { code?: unknown } } | null)?.cause?.code) === "PGRST202";

/** Date du moteur conservée à la microseconde (forme canonique), jamais via `Date`. */
const iso = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  if (timestampMicros(value) === null) throw new TypeError("date");
  return canonicalTimestamp(value);
};

function term(row: Record<string, unknown>): PremiumTerm | null {
  const firstPublishedAt = iso(row.first_published_at);
  const completeStartedAt = iso(row.complete_started_at);
  const completeUntil = iso(row.complete_until);
  if (completeStartedAt === null && completeUntil === null) return null;
  if (firstPublishedAt === null || completeStartedAt === null || completeUntil === null) throw new TypeError("term");
  return { firstPublishedAt, completeStartedAt, completeUntil };
}

function oneRow(fn: string, data: unknown): Record<string, unknown> | null {
  const rows = Array.isArray(data) ? data : data === null ? [] : [data];
  if (rows.length > 1 || (rows.length === 1 && (typeof rows[0] !== "object" || rows[0] === null))) {
    throw new EngineContractError(fn, "rows");
  }
  return (rows[0] as Record<string, unknown> | undefined) ?? null;
}

function outcome<T extends string>(fn: string, data: unknown, allowed: readonly T[]): T {
  const value = typeof data === "string" ? data : oneRow(fn, data)?.outcome;
  if (typeof value !== "string" || !allowed.includes(value as T)) throw new EngineContractError(fn, "outcome");
  return value as T;
}

/** Paramètres de `consume_activation_key_v2` pour une opération (contrat §5.1). */
export function consumeArgs(operationId: string, request: KeyRequest, date: EngineDate): Record<string, unknown> {
  const t = request.target;
  return {
    p_operation_id: operationId,
    p_entitlement_id: request.entitlementId,
    p_key_hash: request.keyHash,
    p_owner_id: request.ownerId,
    p_target: t.type,
    p_memorial_id: t.type === "convert" ? t.memorialId : activationMemorialId(operationId),
    p_memorial_type: t.type === "activate" ? t.memorialType : null,
    p_skin_id: t.type === "activate" ? t.skinId : null,
    p_skin_variant: t.type === "activate" ? t.skinVariant : null,
    p_at: date.at,
    p_recovery_incident: date.incident,
  };
}

/** Identité rendue (`operation`) : mêmes noms que les paramètres, sans préfixe `p_`. */
function operationFrom(value: unknown): { operationId: string; request: KeyRequest } {
  const o = value as Record<string, unknown>;
  if (!o || typeof o !== "object" || !isJournalUuid(o.operation_id)) throw new TypeError("operation");
  const target: KeyTarget = o.target === "convert"
    ? { type: "convert", memorialId: String(o.memorial_id) }
    : { type: "activate", memorialType: String(o.memorial_type), skinId: String(o.skin_id),
      skinVariant: String(o.skin_variant) };
  return { operationId: o.operation_id, request: { entitlementId: String(o.entitlement_id), keyHash: String(o.key_hash),
    ownerId: String(o.owner_id), target } };
}

export function parseConsumeResult(data: unknown): EngineKeyResult {
  const fn = "consume_activation_key_v2";
  const r = data as Record<string, unknown>;
  if (!r || typeof r !== "object" || Array.isArray(r)) throw new EngineContractError(fn, "shape");
  try {
    switch (r.kind) {
      case "consumed": {
        if ((r.result !== "converted" && r.result !== "held") || !isJournalUuid(r.memorial_id)) throw new TypeError("consumed");
        return { kind: "consumed", result: r.result, memorialId: r.memorial_id, at: iso(r.at)!, term: term(r),
          operation: operationFrom(r.operation) };
      }
      case "refused":
        if (typeof r.reason !== "string" || !r.reason) throw new TypeError("reason");
        return { kind: "refused", reason: r.reason };
      case "consumed_by_other":
      case "operation_mismatch":
        return { kind: r.kind };
      default:
        throw new TypeError("kind");
    }
  } catch (error) {
    throw new EngineContractError(fn, error instanceof Error ? error.message : "shape");
  }
}

const KEY_CHANGE = "admin_premium_key_change_v1";

function issuedGift(fn: string, giftId: string, data: unknown): IssuedGift {
  const g = (data ?? {}) as Record<string, unknown>;
  try {
    if (!isJournalUuid(g.operationId) || !isJournalUuid(g.adminUserId) || typeof g.offerId !== "string"
      || typeof g.keyHash !== "string" || !Number.isSafeInteger(g.policyVersion)) throw new TypeError("gift");
    return { giftId, operationId: g.operationId, adminUserId: g.adminUserId, offerId: g.offerId, keyHash: g.keyHash,
      policyVersion: g.policyVersion as number, at: canonicalTimestamp(g.issuedAt), expiresAt: canonicalTimestamp(g.expiresAt) };
  } catch (error) {
    throw new EngineContractError(fn, error instanceof Error ? error.message : "gift");
  }
}

export function supabasePremiumEngine(client: RpcClient): PremiumEngine {
  return {
    async consumeKey(operationId, request, date) {
      return parseConsumeResult(await call(client, "consume_activation_key_v2", consumeArgs(operationId, request, date)));
    },

    async readEntitlement(entitlementId): Promise<EntitlementState | null> {
      const fn = "read_entitlement_journal_state_v1";
      const row = oneRow(fn, await call(client, fn, { p_entitlement_id: entitlementId }));
      if (row === null) return null;
      try {
        if (typeof row.status !== "string") throw new TypeError("status");
        return { status: row.status, activationKeyHash: (row.activation_key_hash as string | null) ?? null,
          consumptionOperationId: (row.consumption_operation_id as string | null) ?? null,
          memorialId: (row.memorial_id as string | null) ?? null, consumedAt: iso(row.consumed_at),
          memorialPermanentlyDeletedAt: iso(row.memorial_permanently_deleted_at) };
      } catch (error) {
        throw new EngineContractError(fn, error instanceof Error ? error.message : "row");
      }
    },

    async readAccessEvent(source, externalReference): Promise<AccessEvent | null> {
      const fn = "read_premium_access_event_v1";
      const row = oneRow(fn, await call(client, fn, { p_source: source, p_external_reference: externalReference }));
      if (row === null) return null;
      try {
        if (!isJournalUuid(row.memorial_id) || !isJournalUuid(row.owner_id)) throw new TypeError("identifiers");
        return { memorialId: row.memorial_id, ownerId: row.owner_id, at: iso(row.at)!, term: term(row) };
      } catch (error) {
        throw new EngineContractError(fn, error instanceof Error ? error.message : "row");
      }
    },

    async replayGrant(grant: GrantReplay, date: EngineDate) {
      const fn = "replay_premium_grant_v1";
      return outcome(fn, await call(client, fn, { p_memorial_id: grant.memorialId, p_owner_id: grant.ownerId,
        p_source: grant.source, p_external_reference: grant.externalReference, p_at: date.at,
        p_recovery_incident: date.incident }), ["applied", "already_applied", "refused", "operation_mismatch"] as const);
    },

    async restoreTerm(memorialId, t, incident) {
      const fn = "restore_premium_term_v1";
      return outcome(fn, await call(client, fn, { p_memorial_id: memorialId, p_first_published_at: t.firstPublishedAt,
        p_complete_started_at: t.completeStartedAt, p_complete_until: t.completeUntil, p_recovery_incident: incident }),
      ["restored", "already_equal", "refused", "divergent"] as const);
    },

    async mutateKey(entitlementId, adminUserId, expectedKeyHash, nextKeyHash, incident) {
      const outcomes = ["replaced", "invalidated", "not_found", "not_available", "key_mismatch", "no_activation_key", "same_activation_key"] as const;
      try {
        return outcome(KEY_CHANGE, await call(client, KEY_CHANGE, { p_entitlement_id: entitlementId, p_admin_auth_user_id: adminUserId,
          p_revoke: false, p_expected_key_hash: expectedKeyHash, p_next_key_hash: nextKeyHash, p_recovery_incident: incident ?? null }), outcomes);
      } catch (error) {
        if (!missing(error)) throw error;
      }
      const fn = "admin_mutate_activation_key";
      return outcome(fn, await call(client, fn, { p_entitlement_id: entitlementId, p_admin_auth_user_id: adminUserId,
        p_expected_activation_key_hash: expectedKeyHash, p_next_activation_key_hash: nextKeyHash }), outcomes);
    },

    async revokeEntitlement(entitlementId, adminUserId) {
      const outcomes = ["revoked", "not_found", "not_available"] as const;
      try {
        return outcome(KEY_CHANGE, await call(client, KEY_CHANGE, { p_entitlement_id: entitlementId, p_admin_auth_user_id: adminUserId,
          p_revoke: true, p_expected_key_hash: null, p_next_key_hash: null, p_recovery_incident: null }), outcomes);
      } catch (error) {
        if (!missing(error)) throw error;
      }
      const fn = "admin_revoke_entitlement";
      return outcome(fn, await call(client, fn, { p_entitlement_id: entitlementId, p_admin_auth_user_id: adminUserId }), outcomes);
    },

    async issueGift(gift, policyVersion, date) {
      const fn = "admin_gift_issue_v2";
      const answer = await call(client, fn, { p_operation_id: gift.operationId, p_gift_id: gift.giftId,
        p_admin_auth_user_id: gift.adminUserId, p_offer_id: gift.offerId, p_key_hash: gift.keyHash,
        p_journal_digest: createHash("sha256").update(encodeEntry(gift), "utf8").digest("hex"), p_policy_version: policyVersion,
        p_at: date.at, p_recovery_incident: date.incident });
      return outcome(fn, answer, ["issued", "conflict"] as const) === "conflict" ? "conflict" : issuedGift(fn, gift.giftId, answer);
    },

    async readGift(giftId) {
      const fn = "read_gift_issue_v1";
      const answer = await call(client, fn, { p_gift_id: giftId });
      return answer === null ? null : issuedGift(fn, giftId, answer);
    },

    async upgradeAdmin(memorialId, ownerId, externalReference) {
      const fn = "upgrade_memorial_access_v1";
      return outcome(fn, await call(client, fn, { p_memorial_id: memorialId, p_owner_id: ownerId, p_source: "admin",
        p_external_reference: externalReference }), ["upgraded", "already_complete", "refused"] as const);
    },
  };
}
