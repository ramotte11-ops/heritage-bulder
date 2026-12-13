import type { SupabaseClient } from "@supabase/supabase-js";
import type { CommerceEnvironment } from "@/lib/commerce/stripe/normalize";

/**
 * 10-C.4-B — contrat SQL du noyau de remboursement. Il ne connaît ni
 * collection, ni hommage, ni droit Premium. Les conséquences métier restent
 * volontairement indisponibles jusqu'aux contrats des Chefs 11 et 14.
 */

export type RefundRequestState =
  | "prepared"
  | "submitting"
  | "unknown"
  | "provider_pending"
  | "succeeded"
  | "failed"
  | "canceled"
  | "intervention";

export interface RefundPreview {
  paymentId: string;
  paymentIntentId: string;
  chargeId: string | null;
  role: "primary" | "excess" | "orphan";
  amountCents: number;
  currency: string;
  refundedCents: number;
  pendingCents: number;
  reservedCents: number;
  availableCents: number;
  disputeBlocking: boolean;
  /** Empreinte opaque des faits financiers relus sous verrou. */
  revision: string;
}

export interface RefundRequest {
  id: string;
  paymentId: string;
  paymentIntentId: string;
  chargeId: string | null;
  amountCents: number;
  currency: string;
  reasonCode: string;
  providerReason: "duplicate" | "fraudulent" | "requested_by_customer" | null;
  state: RefundRequestState;
  idempotencyKey: string;
  replayUntil: string;
  submissionLeaseUntil: string;
  providerRefundId: string | null;
  attempts: number;
  lastErrorCode: string | null;
}

export interface PrepareRefundInput {
  requestId: string;
  paymentId: string;
  amountCents: number;
  reasonCode: string;
  providerReason: RefundRequest["providerReason"];
  previewRevision: string;
  actorId: string;
}

export type BeginSubmission =
  | { outcome: "ready"; request: RefundRequest }
  | { outcome: "guard_closed" | "not_found" | "not_submittable" };

export interface RefundRepository {
  preview(paymentId: string): Promise<RefundPreview | null>;
  prepare(input: PrepareRefundInput): Promise<{ outcome: "prepared" | "duplicate"; request: RefundRequest } | { outcome: "stale" | "insufficient" | "blocked" }>;
  read(requestId: string): Promise<RefundRequest | null>;
  beginSubmission(requestId: string, actorId: string, expectedAttempts: number): Promise<BeginSubmission>;
  recordProviderReference(request: RefundRequest, providerRefundId: string, chargeId: string | null): Promise<{ stored: boolean; request: RefundRequest }>;
  completeObservation(requestId: string): Promise<RefundRequest>;
  recordAttemptOutcome(request: RefundRequest, state: "unknown" | "provider_pending" | "failed" | "intervention", errorCode: string): Promise<RefundRequest>;
}

export class RefundRepositoryError extends Error {
  constructor(readonly code: "invalid" | "environment" | "unavailable", operation: string) {
    super(`refund repository ${operation} failed: ${code}`);
    this.name = "RefundRepositoryError";
  }
}

type Json = Record<string, unknown>;
const text = (value: unknown): string => String(value ?? "");
const nullable = (value: unknown): string | null => typeof value === "string" ? value : null;

function request(row: unknown): RefundRequest {
  const r = row as Json;
  return {
    id: text(r.request_id), paymentId: text(r.payment_id), paymentIntentId: text(r.payment_intent_id),
    chargeId: nullable(r.charge_id), amountCents: Number(r.amount_cents), currency: text(r.currency),
    reasonCode: text(r.reason_code), providerReason: nullable(r.provider_reason) as RefundRequest["providerReason"],
    state: text(r.state) as RefundRequestState, idempotencyKey: text(r.idempotency_key),
    replayUntil: text(r.replay_until), submissionLeaseUntil: text(r.submission_lease_until),
    providerRefundId: nullable(r.provider_refund_id),
    attempts: Number(r.attempts), lastErrorCode: nullable(r.last_error_code),
  };
}

export function createSupabaseRefundRepository(client: SupabaseClient, environment: CommerceEnvironment): RefundRepository {
  async function rpc(name: string, args: Json): Promise<Json> {
    const { data, error } = await client.rpc(name, { p_environment: environment, ...args });
    if (error) {
      const code = error.code === "22023" ? "invalid" : error.code === "HC403" ? "environment" : "unavailable";
      throw new RefundRepositoryError(code, name);
    }
    if (data === null || typeof data !== "object" || Array.isArray(data)) throw new RefundRepositoryError("unavailable", name);
    return data as Json;
  }
  return {
    async preview(paymentId) {
      const r = await rpc("preview_commerce_refund_v1", { p_payment_id: paymentId });
      if (r.outcome === "not_found") return null;
      if (r.outcome !== "ok") throw new RefundRepositoryError("unavailable", "preview_commerce_refund_v1");
      return {
        paymentId: text(r.payment_id), paymentIntentId: text(r.payment_intent_id), chargeId: nullable(r.charge_id),
        role: text(r.role) as RefundPreview["role"], amountCents: Number(r.amount_cents), currency: text(r.currency),
        refundedCents: Number(r.refunded_cents), pendingCents: Number(r.pending_cents), reservedCents: Number(r.reserved_cents),
        availableCents: Number(r.available_cents), disputeBlocking: r.dispute_blocking === true, revision: text(r.revision),
      };
    },
    async prepare(input) {
      const r = await rpc("prepare_commerce_refund_v1", {
        p_request_id: input.requestId, p_payment_id: input.paymentId, p_amount_cents: input.amountCents,
        p_reason_code: input.reasonCode, p_provider_reason: input.providerReason,
        p_preview_revision: input.previewRevision, p_actor: input.actorId,
      });
      if (r.outcome === "prepared" || r.outcome === "duplicate") return { outcome: r.outcome, request: request(r.request) };
      return { outcome: r.outcome as "stale" | "insufficient" | "blocked" };
    },
    async read(requestId) {
      const r = await rpc("read_commerce_refund_request_v1", { p_request_id: requestId });
      return r.outcome === "found" ? request(r.request) : null;
    },
    async beginSubmission(requestId, actorId, expectedAttempts) {
      const r = await rpc("begin_commerce_refund_submission_v1", {
        p_request_id: requestId, p_actor: actorId, p_expected_attempts: expectedAttempts,
      });
      if (r.outcome === "ready") return { outcome: "ready", request: request(r.request) };
      return { outcome: r.outcome as "guard_closed" | "not_found" | "not_submittable" };
    },
    async recordProviderReference(snapshot, providerRefundId, chargeId) {
      const r = await rpc("record_commerce_refund_provider_v1", {
        p_request_id: snapshot.id, p_provider_refund_id: providerRefundId, p_charge_id: chargeId,
        p_expected_attempts: snapshot.attempts,
      });
      return { stored: r.outcome === "recorded", request: request(r.request) };
    },
    async completeObservation(requestId) {
      const r = await rpc("complete_commerce_refund_observation_v1", { p_request_id: requestId });
      return request(r.request);
    },
    async recordAttemptOutcome(snapshot, state, errorCode) {
      const r = await rpc("record_commerce_refund_attempt_v1", {
        p_request_id: snapshot.id, p_state: state, p_error_code: errorCode,
        p_expected_attempts: snapshot.attempts, p_expected_state: snapshot.state,
      });
      return request(r.request);
    },
  };
}
