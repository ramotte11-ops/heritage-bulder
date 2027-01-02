import type { SupabaseClient } from "@supabase/supabase-js";
import { parseFamilyQuote, type FamilyQuote } from "@/lib/commerce/pricing/price-registry";
import type { CommerceEnvironment, FinancialPayload, ApplySessionPayload } from "./normalize";

/**
 * SERVER ONLY. 10-C.1-B — accès au contrat transactionnel SQL de 10-C.1-A /
 * R1 (et à ses adaptations C.1-B), UNIQUEMENT par ses fonctions, avec le
 * client service_role. Aucune règle commerciale n'est réécrite ici : chaque
 * décision (éligibilité, attribution, incidents, verrous) appartient au SQL.
 *
 * Chaque appel est sa propre transaction PostgreSQL : aucun appel au
 * fournisseur ne peut donc avoir lieu sous un verrou de la base.
 */

export interface PriceSnapshot {
  price_id: string;
  product_id: string;
  unit_amount: number;
  currency: string;
  tax_behavior: string;
  version: string;
}

export type BeginCheckoutResult =
  | { outcome: "create"; orderId: string; idempotencyKey: string; createParams: Record<string, unknown> }
  | { outcome: "reuse"; orderId: string; checkoutUrl: string }
  | { outcome: "expire_first"; orderId: string; sessionId: string | null }
  | { outcome: "in_progress"; reason: string }
  | { outcome: "refused"; reason: string }
  /** 10-C.2 — le tarif présenté n'est plus celui qui s'appliquerait : rien n'est engagé. */
  | { outcome: "price_changed"; quote: PresentedPrice & { source: "order" | "registry"; currency: string } };

/** 10-C.2 — le tarif que la famille a VU (version du registre ou de sa commande, montant). */
export interface PresentedPrice {
  version: string;
  amountCents: number;
}

export type ReplayResult =
  | { outcome: "replay"; idempotencyKey: string; createParams: Record<string, unknown> }
  | { outcome: "replay_refused"; reason: string }
  | { outcome: "replay_closed" | "not_needed" };

export interface ApplyResult {
  outcome: string;
  paymentState: string | null;
  grantState: string | null;
}

export interface ClaimedOrder {
  orderId: string;
  memorialId: string;
  paymentState: string;
  checkoutSessionId: string | null;
  memorialDeleted: boolean;
  replayOpen: boolean;
  mustExpire: boolean;
  attempts: number;
}

export interface OrderTimeline {
  paymentState: string;
  checkoutSessionId: string | null;
  createStartedAt: string;
  lastCreateAttemptAt: string;
  requestedExpiresAt: string;
  replayDeadline: string;
}

export interface AbsenceInventory {
  complete: boolean;
  created_from: string;
  created_to: string;
  sessions_examined: number;
  matched: number;
}

export interface EventRecordInput {
  eventId: string;
  eventType: string;
  objectType: string | null;
  objectId: string | null;
  stripeCreatedAt: string;
  livemode: boolean;
}

export interface EventClaim {
  eventId: string;
  eventType: string;
  objectType: string | null;
  objectId: string | null;
  claimToken: string;
  attempts: number;
}

export type EventResult = "applied" | "noop" | "ignored_type" | "deferred" | "retry";

export interface ClaimedOrphan {
  paymentIntentId: string;
  checkoutSessionId: string | null;
}

/**
 * 10-C.1-C — l'état commercial d'un hommage tel que son PROPRIÉTAIRE peut le
 * connaître (`read_commerce_status_for_owner_v1`). Aucun identifiant
 * fournisseur, aucun montant, aucun code d'incident.
 */
export interface OwnerCommerceStatus {
  accessLevel: string;
  closed: boolean;
  deletionPending: boolean;
  /** `memorials.status` (draft, ready, published, editing, archived). */
  memorialStatus: string;
  language: string | null;
  skinVariant: string | null;
  /** Raison de blocage de `commerce_memorial_checkout_block_v1`, ou `null`. */
  block: string | null;
  latest: { paymentState: string; grantState: string; sessionOpen: boolean } | null;
}

/** INFLUENCE-01 — la remise partenaire telle que l'écran l'a montrée ; le serveur la recalcule. */
export interface PresentedPartnerOffer {
  code: string;
  totalCents: number;
}

export interface CommerceRepository {
  beginCheckout(input: {
    ownerId: string;
    memorialId: string;
    /** 10-C.2 — tarif vu par la famille ; tout écart rend `price_changed`, sans engagement. */
    presented: PresentedPrice | null;
    /** Instantané du tarif en vigueur, vérifié chez Stripe ; `null` si seule une commande engagée peut s'appliquer. */
    price: PriceSnapshot | null;
    successUrl: string;
    cancelUrl: string;
    waiverAcceptedAt: string | null;
    waiverTextVersion: string | null;
    /**
     * INFLUENCE-01 — absent : programme fermé, contrat 10-C.2 inchangé (v2).
     * `null` : aucun code montré. Sinon le code et le total MONTRÉS.
     */
    partner?: PresentedPartnerOffer | null;
  }): Promise<BeginCheckoutResult>;
  recordSession(orderId: string, sessionId: string, checkoutUrl: string, expiresAt: string): Promise<{ outcome: string }>;
  markUnknown(orderId: string, cause: string): Promise<{ outcome: string }>;
  markCreateFailed(orderId: string, failureCode: string): Promise<{ outcome: string }>;
  beginReplay(orderId: string): Promise<ReplayResult>;
  resolveAbsent(orderId: string, inventory: AbsenceInventory): Promise<{ outcome: string }>;
  applySession(payload: ApplySessionPayload, cause: string): Promise<ApplyResult>;
  checkoutOfferable(orderId: string): Promise<{ offerable: boolean; reason: string | null; checkoutUrl: string | null }>;
  claimOrders(limit: number): Promise<ClaimedOrder[]>;
  readOrderTimeline(orderId: string): Promise<OrderTimeline | null>;
  recordEvent(input: EventRecordInput): Promise<{ action: "process" | "done" | "ignore" | "intervention" }>;
  claimEvent(eventId: string, leaseSeconds: number): Promise<EventClaim | null>;
  claimEvents(limit: number, leaseSeconds: number): Promise<EventClaim[]>;
  finishEvent(eventId: string, claimToken: string, result: EventResult, errorCode: string | null): Promise<{ outcome: string }>;
  recordRefund(payload: FinancialPayload, observedAt: string): Promise<{ outcome: string }>;
  recordDispute(payload: FinancialPayload, observedAt: string, fundsMovement: "withdrawn" | "reinstated" | null): Promise<{ outcome: string }>;
  claimOrphans(limit: number): Promise<ClaimedOrphan[]>;
  /** 10-C.1-C — `null` : hommage inexistant ou d'une autre famille (réponse unique). */
  readOwnerStatus(ownerId: string, memorialId: string): Promise<OwnerCommerceStatus | null>;
  /** 10-C.1-C — l'hommage de la commande portant cette session, pour CE propriétaire ; `null` sinon. */
  readOwnerReturn(ownerId: string, sessionId: string): Promise<{ memorialId: string } | null>;
  /** 10-C.2 — le tarif applicable pour CETTE famille et CET hommage (commande engagée, sinon registre). Aucun appel Stripe. */
  readFamilyQuote(ownerId: string, memorialId: string): Promise<FamilyQuote | null>;
}

/** Erreur de la base, sans détail : `invalid` (22023), `environment` (HC403), `unavailable`. */
export class CommerceRepositoryError extends Error {
  readonly code: "invalid" | "environment" | "unavailable";
  constructor(code: "invalid" | "environment" | "unavailable", operation: string) {
    super(`commerce repository ${operation} failed: ${code}`);
    this.name = "CommerceRepositoryError";
    this.code = code;
  }
}

type Json = Record<string, unknown>;
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

export function createSupabaseCommerceRepository(client: SupabaseClient, environment: CommerceEnvironment): CommerceRepository {
  async function rpc(name: string, args: Json): Promise<unknown> {
    const { data, error } = await client.rpc(name, { p_environment: environment, ...args });
    if (error) {
      const code = error.code === "22023" ? "invalid" : error.code === "HC403" ? "environment" : "unavailable";
      throw new CommerceRepositoryError(code, name);
    }
    return data;
  }
  const object = async (name: string, args: Json): Promise<Json> => {
    const data = await rpc(name, args);
    return data !== null && typeof data === "object" && !Array.isArray(data) ? (data as Json) : {};
  };
  const rows = async (name: string, args: Json): Promise<Json[]> => {
    const data = await rpc(name, args);
    return Array.isArray(data) ? (data as Json[]) : [];
  };

  return {
    async beginCheckout(input) {
      const r = await object(input.partner === undefined ? "begin_checkout_order_v2" : "begin_checkout_order_v3", {
        p_owner_id: input.ownerId,
        p_memorial_id: input.memorialId,
        p_presented: input.presented && { version: input.presented.version, amount_cents: input.presented.amountCents },
        p_price: input.price,
        p_success_url: input.successUrl,
        p_cancel_url: input.cancelUrl,
        p_waiver_accepted_at: input.waiverAcceptedAt,
        p_waiver_text_version: input.waiverTextVersion,
        ...(input.partner === undefined ? {} : { p_partner: input.partner && { code: input.partner.code, total_cents: input.partner.totalCents } }),
      });
      switch (r.outcome) {
        case "create":
          return { outcome: "create", orderId: String(r.order_id), idempotencyKey: String(r.idempotency_key), createParams: (r.create_params ?? {}) as Record<string, unknown> };
        case "reuse":
          return { outcome: "reuse", orderId: String(r.order_id), checkoutUrl: String(r.checkout_url) };
        case "expire_first":
          return { outcome: "expire_first", orderId: String(r.order_id), sessionId: str(r.session_id) };
        case "in_progress":
          return { outcome: "in_progress", reason: str(r.reason) ?? "in_progress" };
        case "price_changed": {
          const q = r.quote !== null && typeof r.quote === "object" && !Array.isArray(r.quote) ? (r.quote as Json) : {};
          const amount = q.amount_cents;
          if (typeof q.version !== "string" || typeof amount !== "number" || !Number.isSafeInteger(amount)) return { outcome: "refused", reason: "price_unavailable" };
          return { outcome: "price_changed", quote: { source: q.source === "order" ? "order" : "registry", version: q.version, amountCents: amount, currency: String(q.currency) } };
        }
        default:
          return { outcome: "refused", reason: str(r.reason) ?? "refused" };
      }
    },
    async readFamilyQuote(ownerId, memorialId) {
      return parseFamilyQuote(await object("read_commerce_family_quote_v1", { p_owner_id: ownerId, p_memorial_id: memorialId }));
    },
    async recordSession(orderId, sessionId, checkoutUrl, expiresAt) {
      const r = await object("record_checkout_session_v1", { p_order_id: orderId, p_session_id: sessionId, p_checkout_url: checkoutUrl, p_session_expires_at: expiresAt });
      return { outcome: str(r.outcome) ?? "unknown" };
    },
    async markUnknown(orderId, cause) {
      return { outcome: str((await object("mark_checkout_order_unknown_v1", { p_order_id: orderId, p_cause: cause })).outcome) ?? "unknown" };
    },
    async markCreateFailed(orderId, failureCode) {
      return { outcome: str((await object("mark_checkout_create_failed_v1", { p_order_id: orderId, p_failure_code: failureCode })).outcome) ?? "unknown" };
    },
    async beginReplay(orderId) {
      const r = await object("begin_checkout_replay_v1", { p_order_id: orderId });
      if (r.outcome === "replay") return { outcome: "replay", idempotencyKey: String(r.idempotency_key), createParams: (r.create_params ?? {}) as Record<string, unknown> };
      if (r.outcome === "replay_refused") return { outcome: "replay_refused", reason: str(r.reason) ?? "refused" };
      return { outcome: r.outcome === "replay_closed" ? "replay_closed" : "not_needed" };
    },
    async resolveAbsent(orderId, inventory) {
      return { outcome: str((await object("resolve_checkout_order_absent_v1", { p_order_id: orderId, p_inventory: inventory })).outcome) ?? "unknown" };
    },
    async applySession(payload, cause) {
      const r = await object("apply_checkout_session_v1", { p_session: payload, p_cause: cause });
      return { outcome: str(r.outcome) ?? "unknown", paymentState: str(r.payment_state), grantState: str(r.grant_state) };
    },
    async checkoutOfferable(orderId) {
      const r = await object("commerce_checkout_offerable_v1", { p_order_id: orderId });
      return { offerable: r.offerable === true, reason: str(r.reason), checkoutUrl: str(r.checkout_url) };
    },
    async claimOrders(limit) {
      return (await rows("claim_checkout_orders_for_reconcile_v1", { p_limit: limit })).map((r) => ({
        orderId: String(r.order_id),
        memorialId: String(r.memorial_id),
        paymentState: String(r.payment_state),
        checkoutSessionId: str(r.checkout_session_id),
        memorialDeleted: r.memorial_deleted === true,
        replayOpen: r.replay_open === true,
        mustExpire: r.must_expire === true,
        attempts: Number(r.attempts ?? 0),
      }));
    },
    async readOrderTimeline(orderId) {
      const r = await object("read_commerce_order_admin_v1", { p_order_id: orderId });
      const order = r.order as Json | undefined;
      if (r.outcome !== "found" || !order) return null;
      return {
        paymentState: String(order.payment_state),
        checkoutSessionId: str(order.checkout_session_id),
        createStartedAt: String(order.create_started_at),
        lastCreateAttemptAt: String(order.last_create_attempt_at),
        requestedExpiresAt: String(order.requested_expires_at),
        replayDeadline: String(order.replay_deadline),
      };
    },
    async recordEvent(input) {
      const r = await object("record_stripe_event_v1", {
        p_event_id: input.eventId,
        p_event_type: input.eventType,
        p_object_type: input.objectType,
        p_object_id: input.objectId,
        p_stripe_created_at: input.stripeCreatedAt,
        p_livemode: input.livemode,
      });
      const action = r.action === "done" || r.action === "ignore" || r.action === "intervention" ? r.action : "process";
      return { action };
    },
    async claimEvent(eventId, leaseSeconds) {
      const data = await rpc("claim_stripe_event_v1", { p_event_id: eventId, p_lease_seconds: leaseSeconds });
      if (data === null || typeof data !== "object") return null;
      const r = data as Json;
      return { eventId, eventType: String(r.event_type), objectType: str(r.object_type), objectId: str(r.object_id), claimToken: String(r.claim_token), attempts: Number(r.attempts ?? 0) };
    },
    async claimEvents(limit, leaseSeconds) {
      return (await rows("claim_stripe_events_v1", { p_limit: limit, p_lease_seconds: leaseSeconds })).map((r) => ({
        eventId: String(r.event_id),
        eventType: String(r.event_type),
        objectType: str(r.object_type),
        objectId: str(r.object_id),
        claimToken: String(r.claim_token),
        attempts: Number(r.attempts ?? 0),
      }));
    },
    async finishEvent(eventId, claimToken, result, errorCode) {
      return { outcome: str((await object("finish_stripe_event_v1", { p_event_id: eventId, p_claim_token: claimToken, p_result: result, p_error_code: errorCode })).outcome) ?? "unknown" };
    },
    async recordRefund(payload, observedAt) {
      return { outcome: str((await object("record_commerce_refund_v1", { p_refund: payload, p_observed_at: observedAt })).outcome) ?? "unknown" };
    },
    async recordDispute(payload, observedAt, fundsMovement) {
      return { outcome: str((await object("record_commerce_dispute_v1", { p_dispute: payload, p_observed_at: observedAt, p_funds_movement: fundsMovement })).outcome) ?? "unknown" };
    },
    async claimOrphans(limit) {
      return (await rows("claim_commerce_orphan_payments_v1", { p_limit: limit })).map((r) => ({
        paymentIntentId: String(r.payment_intent_id),
        checkoutSessionId: str(r.checkout_session_id),
      }));
    },
    async readOwnerStatus(ownerId, memorialId) {
      const r = await object("read_commerce_status_for_owner_v1", { p_owner_id: ownerId, p_memorial_id: memorialId });
      if (r.outcome !== "found") return null;
      const latest = r.latest !== null && typeof r.latest === "object" && !Array.isArray(r.latest) ? (r.latest as Json) : null;
      return {
        accessLevel: String(r.access_level),
        closed: r.closed === true,
        deletionPending: r.deletion_pending === true,
        memorialStatus: String(r.status),
        language: str(r.language),
        skinVariant: str(r.skin_variant),
        block: str(r.block),
        latest: latest === null ? null : { paymentState: String(latest.payment_state), grantState: String(latest.grant_state), sessionOpen: latest.session_open === true },
      };
    },
    async readOwnerReturn(ownerId, sessionId) {
      const r = await object("read_commerce_return_for_owner_v1", { p_owner_id: ownerId, p_session_id: sessionId });
      return r.outcome === "found" && typeof r.memorial_id === "string" ? { memorialId: r.memorial_id } : null;
    },
  };
}
