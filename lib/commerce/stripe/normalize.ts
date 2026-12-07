import type { ProviderCharge, ProviderCheckoutSession, ProviderDispute, ProviderRefund } from "./provider";

/**
 * SERVER ONLY. 10-C.1-B (B1, B4, B5) — normalisation STRICTE des objets
 * fournisseur relus vers les charges attendues par le contrat SQL
 * (`apply_checkout_session_v1`, `record_commerce_refund_v1`,
 * `record_commerce_dispute_v1`). Fonctions pures : aucune E/S.
 *
 * Règles (B4) :
 *  - Une session n'est « payée » que si son PaymentIntent, relu, est
 *    `succeeded`. Une session `paid` dont le paiement relu ne l'est pas est
 *    INCOHÉRENTE : rien n'est conclu (`NormalizationError`, à réessayer).
 *  - Montant et devise d'un paiement = ceux EFFECTIVEMENT encaissés
 *    (`amount_received`, devise du PaymentIntent), jamais ceux annoncés par la
 *    session : un écart (montant, devise) est ainsi enregistré tel quel et
 *    fait échouer la vérification SQL (commande suspendue), sans rien perdre.
 *  - Un échec de paiement différé se lit sur l'objet (session `complete`,
 *    `unpaid`, paiement relu revenu à `requires_payment_method` ou
 *    `canceled`), pas sur le type d'événement : la reprise le voit aussi.
 *  - Liste de lignes tronquée : comptée comme « plus d'une ligne » (refus).
 *
 * B5 — date effective du paiement (`payment_confirmed_at`) : voir
 * `paymentConfirmedAt`.
 */

export class NormalizationError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`provider object cannot be normalized: ${code}`);
    this.name = "NormalizationError";
    this.code = code;
  }
}

export type CommerceEnvironment = "test" | "live";

const CURRENCY = /^[a-z]{3}$/;
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]+$/;
const PAYMENT_INTENT_ID = /^pi_[A-Za-z0-9]+$/;
const SAFE_TEXT = /^[A-Za-z0-9_.:-]{1,255}$/;

const safe = (value: string | null | undefined): string | null => (typeof value === "string" && SAFE_TEXT.test(value) ? value : null);

/**
 * B5 — date du paiement SELON STRIPE, ou `null`.
 *
 * Aucune propriété documentée de l'API ne donne l'instant où un paiement
 * réussit. La seule date fournisseur fiable retenue est `created` de la
 * charge réussie, et SEULEMENT pour la carte (portefeuilles compris) : la
 * charge y est créée par la confirmation du client, autorisée et capturée
 * dans la même requête synchrone ; sa création EST la confirmation du
 * paiement. Pour un moyen différé (prélèvement…), la charge est créée à la
 * soumission et réussit plus tard : sa date n'est pas celle du paiement
 * effectif → `null`, et le SQL applique le comportement prudent.
 * Jamais la création de la session ni celle du PaymentIntent. Jamais une
 * date HERITAGE. (Hypothèse H-B5 à confirmer en mode test réel.)
 */
export function paymentConfirmedAt(charge: ProviderCharge | null, expectedCurrency: string): string | null {
  if (charge === null) return null;
  if (charge.status !== "succeeded" || !charge.paid || !charge.captured) return null;
  if (charge.paymentMethodType !== "card" || charge.currency !== expectedCurrency) return null;
  if (!Number.isInteger(charge.created) || charge.created <= 0) return null;
  return new Date(charge.created * 1000).toISOString();
}

export type ApplySessionPayload = Record<string, string | number | boolean | null>;

export function normalizeCheckoutSession(session: ProviderCheckoutSession, environment: CommerceEnvironment): ApplySessionPayload {
  if (!SESSION_ID.test(session.id)) throw new NormalizationError("session_id");
  if (session.status !== "open" && session.status !== "complete" && session.status !== "expired") throw new NormalizationError("session_status");
  if (!["paid", "unpaid", "no_payment_required"].includes(session.paymentStatus)) throw new NormalizationError("payment_status");

  const payload: ApplySessionPayload = {
    id: session.id,
    livemode: session.livemode,
    mode: session.mode,
    status: session.status,
    payment_status: session.paymentStatus,
    client_reference_id: safe(session.clientReferenceId),
    metadata_order_id: safe(session.metadata.heritage_order_id),
    metadata_memorial_id: safe(session.metadata.heritage_memorial_id),
    metadata_environment: safe(session.metadata.heritage_environment),
    currency: session.currency !== null && CURRENCY.test(session.currency) ? session.currency : null,
    line_count: session.lineItems.complete ? session.lineItems.items.length : session.lineItems.items.length + 1,
    price_id: null,
    product_id: null,
    quantity: null,
    amount_subtotal: session.amountSubtotal,
    amount_discount: session.amountDiscount,
    amount_tax: session.amountTax,
    amount_total: session.amountTotal,
    payment_intent_id: null,
    discount_count: session.discounts.length,
    promotion_code_id: null,
    promotion_code_text: null,
    coupon_id: null,
    async_payment_failed: false,
  };
  if (session.lineItems.items.length === 1) {
    const [item] = session.lineItems.items;
    payload.price_id = safe(item.priceId);
    payload.product_id = safe(item.productId);
    payload.quantity = item.quantity;
  }
  if (session.discounts.length > 0) {
    const [discount] = session.discounts;
    payload.promotion_code_id = safe(discount.promotionCodeId);
    payload.promotion_code_text = safe(discount.promotionCodeText);
    payload.coupon_id = safe(discount.couponId);
  }

  const intent = session.paymentIntent;
  if (session.paymentStatus === "paid") {
    if (session.status !== "complete") throw new NormalizationError("paid_session_not_complete");
    if (intent === null || !PAYMENT_INTENT_ID.test(intent.id)) throw new NormalizationError("payment_intent_missing");
    if (intent.status !== "succeeded") throw new NormalizationError("payment_not_settled");
    if (intent.livemode !== session.livemode) throw new NormalizationError("payment_livemode");
    if (!Number.isInteger(intent.amountReceived) || intent.amountReceived < 0 || !CURRENCY.test(intent.currency)) {
      throw new NormalizationError("payment_amount");
    }
    payload.payment_intent_id = intent.id;
    payload.amount_total = intent.amountReceived;
    payload.currency = intent.currency;
    const confirmedAt = paymentConfirmedAt(intent.latestCharge, intent.currency);
    if (confirmedAt !== null) payload.payment_confirmed_at = confirmedAt;
  } else if (session.status === "complete" && session.paymentStatus === "unpaid" && intent !== null) {
    payload.async_payment_failed = intent.status === "requires_payment_method" || intent.status === "canceled";
  }

  // Charge facultative : les clés nulles sont omises (le contrat les tient pour absentes).
  for (const key of Object.keys(payload)) if (payload[key] === null) delete payload[key];
  if (payload.livemode !== (environment === "live")) throw new NormalizationError("livemode");
  return payload;
}

export interface FinancialPayload {
  object_id: string;
  payment_intent_id: string;
  amount: number;
  currency: string;
  status: string;
}

const REFUND_STATUSES = new Set(["pending", "requires_action", "succeeded", "failed", "canceled"]);
const DISPUTE_STATUSES = new Set([
  "warning_needs_response",
  "warning_under_review",
  "warning_closed",
  "needs_response",
  "under_review",
  "appeal_needs_response",
  "appeal_under_review",
  "won",
  "lost",
  "prevented",
]);

/** `null` : remboursement étranger à un PaymentIntent (jamais un encaissement HERITAGE). */
export function normalizeRefund(refund: ProviderRefund): FinancialPayload | null {
  if (!/^(re|pyr)_[A-Za-z0-9]+$/.test(refund.id)) throw new NormalizationError("refund_id");
  if (refund.paymentIntentId === null) return null;
  if (!PAYMENT_INTENT_ID.test(refund.paymentIntentId)) throw new NormalizationError("refund_payment_intent");
  if (refund.status === null || !REFUND_STATUSES.has(refund.status)) throw new NormalizationError("refund_status");
  if (!Number.isInteger(refund.amount) || refund.amount <= 0 || !CURRENCY.test(refund.currency)) throw new NormalizationError("refund_amount");
  return { object_id: refund.id, payment_intent_id: refund.paymentIntentId, amount: refund.amount, currency: refund.currency, status: refund.status };
}

export interface DisputePayload {
  payload: FinancialPayload;
  /** Mouvements de fonds observés sur la contestation relue, dans l'ordre de leur journalisation. */
  fundsMovements: ReadonlyArray<"withdrawn" | "reinstated">;
}

export function normalizeDispute(dispute: ProviderDispute): DisputePayload | null {
  if (!/^du_[A-Za-z0-9]+$/.test(dispute.id)) throw new NormalizationError("dispute_id");
  if (dispute.paymentIntentId === null) return null;
  if (!PAYMENT_INTENT_ID.test(dispute.paymentIntentId)) throw new NormalizationError("dispute_payment_intent");
  if (!DISPUTE_STATUSES.has(dispute.status)) throw new NormalizationError("dispute_status");
  if (!Number.isInteger(dispute.amount) || dispute.amount <= 0 || !CURRENCY.test(dispute.currency)) throw new NormalizationError("dispute_amount");
  const movements: Array<"withdrawn" | "reinstated"> = [];
  if (dispute.fundsMovements.some((amount) => amount < 0)) movements.push("withdrawn");
  if (dispute.fundsMovements.some((amount) => amount > 0)) movements.push("reinstated");
  return {
    payload: { object_id: dispute.id, payment_intent_id: dispute.paymentIntentId, amount: dispute.amount, currency: dispute.currency, status: dispute.status },
    fundsMovements: movements,
  };
}
