import { normalizeRefund, type FinancialPayload } from "@/lib/commerce/stripe/normalize";
import { isProviderError, type PaymentProvider, type ProviderRefund } from "@/lib/commerce/stripe/provider";
import { runWithTransportAuthorization, transportScope } from "@/lib/commerce/stripe/transport-authorization";
import type { PrepareRefundInput, RefundPreview, RefundRepository, RefundRequest } from "./refund-repository";

/**
 * 10-C.4-B — orchestration financière isolée. Aucun appel n'est assemblé dans
 * le runtime de production : le futur point d'administration devra fournir sa
 * capacité, sa MFA et la garde opérationnelle. Aucun droit n'est modifié ici.
 */

export type RefundManagerResult =
  | { status: "ok"; request: RefundRequest }
  | { status: "pending"; request: RefundRequest; reason: string }
  | { status: "refused"; reason: string }
  | { status: "not_found" }
  | { status: "reauthorization_required" };

export interface RefundManager {
  preview(paymentId: string): Promise<RefundPreview | null>;
  prepare(input: PrepareRefundInput): Promise<RefundManagerResult>;
  execute(requestId: string, actorId: string, reauthorize: () => Promise<boolean>): Promise<RefundManagerResult>;
  reconcile(requestId: string, actorId: string, reauthorize: () => Promise<boolean>): Promise<RefundManagerResult>;
}

export interface RefundManagerDeps {
  provider: PaymentProvider;
  repository: RefundRepository;
  /** Raccord au registre financier existant (`record_commerce_refund_v1`). */
  observeRefund: (payload: FinancialPayload, observedAt: string) => Promise<{ outcome: string }>;
  /** Fermée par défaut dans tout futur runtime. */
  effectsAllowed: () => boolean;
  /** Qualification explicite de la fenêtre d'idempotence fournisseur. */
  replayAllowed: (request: RefundRequest, now: Date) => boolean;
  now?: () => Date;
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const CODE = /^[a-z0-9_]{1,64}$/;
const MAX_REFUND_PAGES = 10;

function validPreparation(input: PrepareRefundInput): boolean {
  return UUID.test(input.requestId) && UUID.test(input.paymentId) && UUID.test(input.actorId)
    && Number.isSafeInteger(input.amountCents) && input.amountCents > 0
    && CODE.test(input.reasonCode) && input.previewRevision.length >= 16 && input.previewRevision.length <= 128;
}

function matches(request: RefundRequest, refund: ProviderRefund): boolean {
  return refund.heritageRefundRequestId === request.id
    && refund.paymentIntentId === request.paymentIntentId
    && refund.amount === request.amountCents
    && refund.currency === request.currency;
}

export function createRefundManager(deps: RefundManagerDeps): RefundManager {
  const now = deps.now ?? (() => new Date());

  function resultFor(request: RefundRequest, reason: string): RefundManagerResult {
    return ["succeeded", "failed", "canceled"].includes(request.state)
      ? { status: "ok", request }
      : { status: "pending", request, reason };
  }

  async function intervention(request: RefundRequest, reason: string): Promise<RefundManagerResult> {
    const saved = await deps.repository.recordAttemptOutcome(request, "intervention", reason);
    return resultFor(saved, saved.lastErrorCode === reason ? reason : "observation_superseded");
  }

  async function applyObserved(request: RefundRequest, refund: ProviderRefund, observedAt: string, fromSubmission = false): Promise<RefundManagerResult> {
    if (!matches(request, refund) || refund.status === null) {
      return intervention(request, "provider_refund_mismatch");
    }
    const payload = normalizeRefund(refund);
    if (payload === null) {
      return intervention(request, "provider_refund_invalid");
    }
    const { request: bound, stored } = await deps.repository.recordProviderReference(request, refund.id, refund.chargeId);
    if (bound.attempts !== request.attempts || bound.providerRefundId !== refund.id || (fromSubmission && !stored)) {
      return resultFor(bound, "observation_superseded");
    }
    const observed = await deps.observeRefund(payload, observedAt);
    if (observed.outcome !== "applied" && observed.outcome !== "noop") {
      const current = (await deps.repository.read(request.id))!;
      return { status: "pending", request: current, reason: "financial_observation_pending" };
    }
    return resultFor(await deps.repository.completeObservation(request.id), "provider_pending");
  }

  function canReplay(request: RefundRequest): boolean {
    const instant = now();
    return instant.getTime() < Date.parse(request.replayUntil) && deps.replayAllowed(request, instant);
  }

  async function submit(requestId: string, actorId: string, reauthorize: () => Promise<boolean>, replay = false): Promise<RefundManagerResult> {
    if (!UUID.test(requestId) || !UUID.test(actorId)) return { status: "refused", reason: "invalid_request" };
    if (!deps.effectsAllowed()) return { status: "refused", reason: "guard_closed" };
    if (!(await reauthorize())) return { status: "reauthorization_required" };
    const request = await deps.repository.read(requestId);
    if (!request) return { status: "not_found" };
    if (replay ? request.attempts === 0 || !canReplay(request) : request.state !== "prepared") {
      return { status: "refused", reason: "not_submittable" };
    }

    // Inventaire juste avant émission : il ferme la fenêtre entre la
    // préparation locale et un remboursement fait directement chez Stripe.
    // Chaque lecture distante est précédée d'une réautorisation fraîche.
    if (!(await reauthorize())) return { status: "reauthorization_required" };
    let chargeId: string | null;
    try {
      const intent = await deps.provider.retrievePaymentIntent(request.paymentIntentId);
      if (intent.id !== request.paymentIntentId || intent.currency !== request.currency) {
        return intervention(request, "payment_intent_mismatch");
      }
      chargeId = intent.latestCharge?.id ?? null;
    } catch {
      return { status: "pending", request, reason: "payment_read_failed" };
    }
    if (chargeId === null) return { status: "pending", request, reason: "charge_unknown" };

    const exact: { refund: ProviderRefund; observedAt: string }[] = [];
    let cursor: string | undefined;
    let complete = false;
    try {
      for (let page = 0; page < MAX_REFUND_PAGES; page += 1) {
        if (!(await reauthorize())) return { status: "reauthorization_required" };
        const observedAt = now().toISOString();
        const result = await deps.provider.listRefundsForCharge(chargeId, cursor);
        for (const refund of result.refunds) {
          if (matches(request, refund)) {
            exact.push({ refund, observedAt });
            continue;
          }
          const payload = normalizeRefund(refund);
          if (!payload) throw new Error("invalid refund in provider inventory");
          const observation = await deps.observeRefund(payload, observedAt);
          if (observation.outcome !== "applied" && observation.outcome !== "noop") {
            throw new Error("refund inventory observation not confirmed");
          }
        }
        if (!result.hasMore) { complete = true; break; }
        if (result.refunds.length === 0 || result.refunds.at(-1)?.id === cursor) break;
        cursor = result.refunds.at(-1)!.id;
      }
    } catch {
      return { status: "pending", request, reason: "refund_inventory_incomplete" };
    }
    if (exact.length > 1 || !complete) {
      const reason = exact.length > 1 ? "refund_match_ambiguous" : "refund_inventory_incomplete";
      return intervention(request, reason);
    }
    if (exact.length === 1) return applyObserved(request, exact[0].refund, exact[0].observedAt);

    // Après l'inventaire, réserver une seule tentative sous verrou et recalculer le solde.
    if (!(await reauthorize())) return { status: "reauthorization_required" };
    const revalidated = await deps.repository.beginSubmission(requestId, actorId, request.attempts);
    if (revalidated.outcome !== "ready") return { status: "refused", reason: revalidated.outcome };
    const claim = revalidated.request;
    const canSend = () => now().getTime() < Math.min(Date.parse(claim.submissionLeaseUntil), Date.parse(claim.replayUntil))
      && (!replay || canReplay(claim));
    if (!(await reauthorize())) return { status: "reauthorization_required" };
    if (!deps.effectsAllowed()) return { status: "refused", reason: "guard_closed" };
    if (!canSend()) return { status: "refused", reason: "not_submittable" };
    // Le SDK peut renvoyer après une coupure, même avec maxNetworkRetries à zéro.
    // Seule la réconciliation peut décider d'une nouvelle émission.
    const scope = transportScope(async () => scope.emitted === 0 && await reauthorize()
      && deps.effectsAllowed() && canSend());
    try {
      const observedAt = now().toISOString();
      const refund = await runWithTransportAuthorization(scope, () => deps.provider.createRefund({
        paymentIntentId: request.paymentIntentId,
        amount: request.amountCents,
        reason: request.providerReason,
        heritageRefundRequestId: request.id,
      }, request.idempotencyKey));
      return applyObserved(claim, refund, observedAt, true);
    } catch (error) {
      const kind = isProviderError(error) ? error.kind : "ambiguous";
      const code = isProviderError(error) && CODE.test(error.code) ? error.code : "unexpected";
      const state = kind === "definitive" && !replay ? "failed" : kind === "temporary" ? "provider_pending" : "unknown";
      const saved = await deps.repository.recordAttemptOutcome(claim, state, code);
      return resultFor(saved, saved.lastErrorCode === code ? code : "observation_superseded");
    }
  }

  async function reconcile(requestId: string, actorId: string, reauthorize: () => Promise<boolean>): Promise<RefundManagerResult> {
    if (!UUID.test(requestId) || !UUID.test(actorId)) return { status: "refused", reason: "invalid_request" };
    if (!(await reauthorize())) return { status: "reauthorization_required" };
    const request = await deps.repository.read(requestId);
    if (!request) return { status: "not_found" };
    if (request.providerRefundId) {
      try {
        const observedAt = now().toISOString();
        return applyObserved(request, await deps.provider.retrieveRefund(request.providerRefundId), observedAt);
      } catch (error) {
        const code = isProviderError(error) && CODE.test(error.code) ? error.code : "provider_read_failed";
        return { status: "pending", request, reason: code };
      }
    }

    const exact: { refund: ProviderRefund; observedAt: string }[] = [];
    let chargeId = request.chargeId;
    if (chargeId === null) {
      try {
        const intent = await deps.provider.retrievePaymentIntent(request.paymentIntentId);
        chargeId = intent.latestCharge?.id ?? null;
      } catch {
        return { status: "pending", request, reason: "payment_read_failed" };
      }
      if (chargeId === null) return { status: "pending", request, reason: "charge_unknown" };
    }
    let cursor: string | undefined;
    let complete = false;
    try {
      for (let page = 0; page < MAX_REFUND_PAGES; page += 1) {
        if (!(await reauthorize())) return { status: "reauthorization_required" };
        const observedAt = now().toISOString();
        const result = await deps.provider.listRefundsForCharge(chargeId, cursor);
        for (const refund of result.refunds) {
          if (matches(request, refund)) exact.push({ refund, observedAt });
          const payload = normalizeRefund(refund);
          if (payload) await deps.observeRefund(payload, observedAt);
        }
        if (!result.hasMore) { complete = true; break; }
        if (result.refunds.length === 0 || result.refunds.at(-1)?.id === cursor) break;
        cursor = result.refunds.at(-1)!.id;
      }
    } catch {
      return { status: "pending", request, reason: "refund_inventory_incomplete" };
    }
    if (exact.length > 1 || !complete) {
      return intervention(request, exact.length > 1 ? "refund_match_ambiguous" : "refund_inventory_incomplete");
    }
    if (exact.length === 1) return applyObserved(request, exact[0].refund, exact[0].observedAt);
    if (request.state === "prepared" || request.state === "failed" || request.state === "canceled") {
      return { status: "refused", reason: "not_submittable" };
    }
    if (request.state === "submitting" && now().getTime() < Date.parse(request.submissionLeaseUntil)) {
      return resultFor(request, "submission_in_progress");
    }
    if (canReplay(request)) {
      return submit(requestId, actorId, reauthorize, true);
    }
    return intervention(request, "provider_result_unproven");
  }

  return {
    preview: (paymentId) => UUID.test(paymentId) ? deps.repository.preview(paymentId) : Promise.resolve(null),
    async prepare(input) {
      if (!validPreparation(input)) return { status: "refused", reason: "invalid_request" };
      const result = await deps.repository.prepare(input);
      return "request" in result ? { status: "ok", request: result.request } : { status: "refused", reason: result.outcome };
    },
    execute: (requestId, actorId, reauthorize) => submit(requestId, actorId, reauthorize),
    reconcile,
  };
}
