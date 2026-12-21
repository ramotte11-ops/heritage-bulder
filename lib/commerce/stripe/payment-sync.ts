import { CommerceRepositoryError, type CommerceRepository, type EventResult } from "./commerce-repository";
import { NormalizationError, normalizeCheckoutSession, normalizeDispute, normalizeRefund, type CommerceEnvironment } from "./normalize";
import { isProviderError, type PaymentProvider } from "./provider";

/**
 * SERVER ONLY. 10-C.1-B (B4) — vérification et application des
 * encaissements : UN seul chemin pour le webhook, le futur retour
 * navigateur et la tâche de rapprochement.
 *
 * Aucun de ces canaux n'a son propre moteur : chacun ne transmet qu'un
 * IDENTIFIANT ; l'objet est TOUJOURS relu chez Stripe, normalisé
 * strictement, puis appliqué par les fonctions SQL de 10-C.1-A / R1, seules
 * juges de l'attribution (point unique `commerce_decide_grant_v1`). Rien
 * n'est accordé sur la foi d'une URL, d'un corps d'événement ou d'une
 * déclaration du navigateur.
 *
 * Résultat d'un traitement (pour `finish_stripe_event_v1`) :
 *  - applied / noop : traité définitivement ;
 *  - deferred : l'objet attend un autre fait (remboursement reçu avant son
 *    paiement) ;
 *  - retry : échec réessayable ou relecture incohérente. JAMAIS « traité ».
 * La base indisponible n'est pas un résultat : l'erreur remonte (le webhook
 * répond 500, Stripe renverra l'événement).
 */

export interface SyncOutcome {
  result: EventResult;
  /** Code court, sans donnée, pour le journal d'événements. */
  code: string | null;
}

export interface PaymentSync {
  syncSession(sessionId: string, cause: string): Promise<SyncOutcome>;
  syncRefund(refundId: string): Promise<SyncOutcome>;
  syncChargeRefunds(chargeId: string): Promise<SyncOutcome>;
  syncDispute(disputeId: string, eventType: string | null): Promise<SyncOutcome>;
  processEvent(event: { eventId: string; eventType: string; objectType: string | null; objectId: string | null }): Promise<SyncOutcome>;
}

export interface PaymentSyncDeps {
  provider: PaymentProvider;
  repository: CommerceRepository;
  environment: CommerceEnvironment;
  now: () => number;
  /**
   * S2 — preuve indépendante d'une attribution Stripe (journal Premium) :
   * appelée quand la session est décidée `granted`. false : l'événement
   * n'est pas considéré comme traité et sera repris.
   */
  afterGrant?: (sessionId: string) => Promise<boolean>;
}

const MAX_REFUND_PAGES = 5;
const CAUSE = /^[A-Za-z0-9_.:-]{1,128}$/;

function failure(error: unknown): SyncOutcome {
  if (isProviderError(error)) return { result: "retry", code: `provider_${error.kind}` };
  if (error instanceof NormalizationError) return { result: "retry", code: `inconsistent_${error.code}`.slice(0, 64) };
  if (error instanceof CommerceRepositoryError && error.code !== "unavailable") return { result: "retry", code: `contract_${error.code}` };
  throw error;
}

/**
 * R4 : `deferred` (paiement encore inconnu) et `reread` (observation qui
 * contredirait un état plus récent) ne sont JAMAIS un traitement définitif.
 */
function recordedOutcome(outcome: string): SyncOutcome {
  if (outcome === "deferred") return { result: "deferred", code: "payment_unknown" };
  if (outcome === "reread") return { result: "retry", code: "observation_conflict" };
  return { result: "applied", code: null };
}

const merge = (outcomes: readonly SyncOutcome[]): SyncOutcome => {
  for (const level of ["retry", "deferred"] as const) {
    const found = outcomes.find((outcome) => outcome.result === level);
    if (found) return found;
  }
  return outcomes.some((outcome) => outcome.result === "applied") ? { result: "applied", code: null } : { result: "noop", code: null };
};

export function createPaymentSync({ provider, repository, environment, now, afterGrant }: PaymentSyncDeps): PaymentSync {
  const observedAt = () => new Date(now()).toISOString();

  async function syncSession(sessionId: string, cause: string): Promise<SyncOutcome> {
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId) || !CAUSE.test(cause)) return { result: "retry", code: "invalid_reference" };
    try {
      const session = await provider.retrieveCheckoutSession(sessionId);
      if (session.id !== sessionId) return { result: "retry", code: "inconsistent_session_id" };
      const applied = await repository.applySession(normalizeCheckoutSession(session, environment), cause);
      if (applied.grantState === "granted" && afterGrant && !(await afterGrant(sessionId))) {
        return { result: "retry", code: "journal_unconfirmed" };
      }
      return { result: applied.outcome === "noop" ? "noop" : "applied", code: null };
    } catch (error) {
      return failure(error);
    }
  }

  async function recordRefundObject(refundId: string): Promise<SyncOutcome> {
    // R4 : l'observation est datée AVANT la lecture (borne inférieure de l'état lu).
    const at = observedAt();
    const refund = await provider.retrieveRefund(refundId);
    const payload = normalizeRefund(refund);
    if (payload === null) return { result: "noop", code: "not_a_payment" };
    return recordedOutcome((await repository.recordRefund(payload, at)).outcome);
  }

  async function syncRefund(refundId: string): Promise<SyncOutcome> {
    try {
      return await recordRefundObject(refundId);
    } catch (error) {
      return failure(error);
    }
  }

  async function syncChargeRefunds(chargeId: string): Promise<SyncOutcome> {
    if (!/^(ch|py)_[A-Za-z0-9]+$/.test(chargeId)) return { result: "retry", code: "invalid_reference" };
    try {
      const outcomes: SyncOutcome[] = [];
      let startingAfter: string | undefined;
      for (let page = 0; page < MAX_REFUND_PAGES; page += 1) {
        const at = observedAt();
        const { refunds, hasMore } = await provider.listRefundsForCharge(chargeId, startingAfter);
        for (const refund of refunds) {
          const payload = normalizeRefund(refund);
          if (payload === null) continue;
          outcomes.push(recordedOutcome((await repository.recordRefund(payload, at)).outcome));
        }
        if (!hasMore || refunds.length === 0) return merge(outcomes);
        startingAfter = refunds[refunds.length - 1].id;
      }
      // Pagination bornée : ce qui est lu est inscrit, le reste sera relu.
      return merge([...outcomes, { result: "retry", code: "refund_pages_exceeded" }]);
    } catch (error) {
      return failure(error);
    }
  }

  async function syncDispute(disputeId: string, eventType: string | null): Promise<SyncOutcome> {
    try {
      const at = observedAt();
      const dispute = await provider.retrieveDispute(disputeId);
      const normalized = normalizeDispute(dispute);
      if (normalized === null) return { result: "noop", code: "not_a_payment" };
      const movements = new Set(normalized.fundsMovements);
      if (eventType === "charge.dispute.funds_withdrawn") movements.add("withdrawn");
      if (eventType === "charge.dispute.funds_reinstated") movements.add("reinstated");
      const first = recordedOutcome((await repository.recordDispute(normalized.payload, at, null)).outcome);
      if (first.result !== "applied") return first;
      const outcomes: SyncOutcome[] = [first];
      for (const movement of ["withdrawn", "reinstated"] as const) {
        if (movements.has(movement)) outcomes.push(recordedOutcome((await repository.recordDispute(normalized.payload, at, movement)).outcome));
      }
      return merge(outcomes);
    } catch (error) {
      return failure(error);
    }
  }

  async function processEvent(event: { eventId: string; eventType: string; objectType: string | null; objectId: string | null }): Promise<SyncOutcome> {
    const id = event.objectId ?? "";
    switch (event.eventType) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
      case "checkout.session.async_payment_failed":
      case "checkout.session.expired":
        return syncSession(id, event.eventId);
      case "refund.created":
      case "refund.updated":
      case "refund.failed":
        return /^(re|pyr)_[A-Za-z0-9]+$/.test(id) ? syncRefund(id) : { result: "retry", code: "invalid_reference" };
      case "charge.refunded":
        return syncChargeRefunds(id);
      case "charge.dispute.created":
      case "charge.dispute.updated":
      case "charge.dispute.closed":
      case "charge.dispute.funds_withdrawn":
      case "charge.dispute.funds_reinstated":
        return /^du_[A-Za-z0-9]+$/.test(id) ? syncDispute(id, event.eventType) : { result: "retry", code: "invalid_reference" };
      default:
        return { result: "ignored_type", code: null };
    }
  }

  return { syncSession, syncRefund, syncChargeRefunds, syncDispute, processEvent };
}
