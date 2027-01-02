import Stripe from "stripe";
import {
  CHECKOUT_CREATE_PARAM_KEYS,
  PaymentProviderError,
  type PaymentProvider,
  type PriceReference,
  type PromotionProvider,
  type ProviderCharge,
  type ProviderCheckoutSession,
  type ProviderCoupon,
  type ProviderDispute,
  type ProviderPaymentIntent,
  type ProviderPrice,
  type ProviderPromotionCode,
  type ProviderRefund,
  type ProviderRefundCreateRequest,
} from "./provider";
import { AuthorizedHttpClient, type TransportAuthorizationMode } from "./transport-authorization";

/**
 * SERVER ONLY. 10-C.1-B (B1) — adaptateur Stripe RÉEL (SDK officiel).
 *
 * Épinglages : `stripe` 23.2.0 (package.json, version exacte) et version
 * d'API `2026-11-18.endive` (celle de ce SDK, imposée à chaque appel).
 * Aucune nouvelle tentative automatique configurée (`maxNetworkRetries: 0`) :
 * les reprises appartiennent à l'orchestration, qui les borne et les
 * journalise. Délai par appel : 20 s. EXCEPTION du SDK (10-C.2-R2) : une
 * connexion fermée (`ECONNRESET`, `EPIPE`) est renvoyée UNE fois malgré ce
 * réglage ; les POST portent alors une clé d'idempotence (la nôtre pour
 * `createPrice`, celle du SDK sinon).
 *
 * 10-C.2-R2 — chaque émission HTTP passe par `AuthorizedHttpClient`
 * (transport-authorization.ts) : dans une portée d'opération tarifaire
 * administrative, l'autorisation est revérifiée avant CHAQUE requête, renvoi
 * automatique compris.
 *
 * Erreurs : TOUTES traduites en `PaymentProviderError` (definitive,
 * temporary, ambiguous) ; le message d'origine, qui peut citer des
 * paramètres, n'est jamais propagé.
 */

export const STRIPE_API_VERSION = "2026-11-18.endive" as const;
const REQUEST_TIMEOUT_MS = 20_000;
/** Les sessions sont relues avec leurs lignes, leur paiement et leur code promotionnel. */
const SESSION_EXPAND = ["line_items", "payment_intent.latest_charge", "discounts.promotion_code"];

export interface StripeProviderOptions {
  /** Clé RESTREINTE (`rk_test_…` / `rk_live_…`). */
  apiKey: string;
  /** Tests seulement : client HTTP simulé (aucune connexion). */
  httpClient?: Stripe.HttpClient;
  /**
   * R2 — délai de CHAQUE requête, évalué à son départ (temps restant d'une
   * exécution bornée). Absent : 20 s.
   */
  requestTimeoutMs?: () => number;
  /**
   * R2 — `required` : client réservé aux opérations tarifaires
   * administratives ; toute émission hors portée d'autorisation est refusée.
   * Défaut `when_scoped` : contrôle seulement dans une portée.
   */
  transportAuthorization?: TransportAuthorizationMode;
}

export function createStripeClient(options: StripeProviderOptions): Stripe {
  if (Stripe.API_VERSION !== STRIPE_API_VERSION) {
    throw new Error("stripe SDK API version drifted from the pinned version");
  }
  return new Stripe(options.apiKey, {
    apiVersion: STRIPE_API_VERSION,
    maxNetworkRetries: 0,
    timeout: REQUEST_TIMEOUT_MS,
    telemetry: false,
    httpClient: new AuthorizedHttpClient(options.httpClient ?? Stripe.createNodeHttpClient(), options.transportAuthorization ?? "when_scoped"),
  });
}

/** Traduction structurée d'une erreur du SDK. */
export function classifyStripeError(error: unknown): PaymentProviderError {
  if (error instanceof PaymentProviderError) return error;
  if (!(error instanceof Stripe.errors.StripeError)) return new PaymentProviderError("ambiguous", "unexpected");
  const status = typeof error.statusCode === "number" ? error.statusCode : null;
  const shouldRetry = error.headers?.["stripe-should-retry"];
  const code = typeof error.code === "string" && /^[a-z0-9_]{1,64}$/.test(error.code) ? error.code : null;
  if (error instanceof Stripe.errors.StripeConnectionError) return new PaymentProviderError("ambiguous", "network", status);
  // Clé déjà utilisée avec d'AUTRES paramètres : une première exécution existe.
  if (error instanceof Stripe.errors.StripeIdempotencyError) return new PaymentProviderError("ambiguous", "idempotency_mismatch", status);
  if (error instanceof Stripe.errors.StripeRateLimitError || status === 429) return new PaymentProviderError("temporary", "rate_limited", status);
  if (status === 409) return new PaymentProviderError("temporary", "idempotency_in_progress", status);
  if (status !== null && status >= 500) return new PaymentProviderError("ambiguous", "server_error", status);
  if (status === null) return new PaymentProviderError("ambiguous", "no_status");
  if (shouldRetry === "true") return new PaymentProviderError("temporary", code ?? "should_retry", status);
  if (error instanceof Stripe.errors.StripeAuthenticationError) return new PaymentProviderError("definitive", "authentication", status);
  if (error instanceof Stripe.errors.StripePermissionError) return new PaymentProviderError("definitive", "permission", status);
  return new PaymentProviderError("definitive", code ?? `http_${status}`, status);
}

async function call<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    throw classifyStripeError(error);
  }
}

const idOf = (value: string | { id: string } | null | undefined): string | null =>
  value === null || value === undefined ? null : typeof value === "string" ? value : value.id;

function chargeOf(value: string | Stripe.Charge | null): ProviderCharge | null {
  if (value === null || typeof value === "string") return null;
  return {
    id: value.id,
    status: value.status,
    paid: value.paid,
    captured: value.captured,
    created: value.created,
    amountCaptured: value.amount_captured,
    currency: value.currency,
    paymentMethodType: value.payment_method_details?.type ?? null,
  };
}

function paymentIntentOf(value: Stripe.PaymentIntent): ProviderPaymentIntent {
  return {
    id: value.id,
    status: value.status,
    amountReceived: value.amount_received,
    currency: value.currency,
    livemode: value.livemode,
    latestCharge: chargeOf(value.latest_charge),
  };
}

function priceOf(price: Stripe.Price): ProviderPrice {
  const product = price.product;
  const productActive = typeof product === "object" && product !== null && !("deleted" in product && product.deleted) ? (product as Stripe.Product).active : false;
  return {
    id: price.id,
    productId: idOf(product as string | { id: string }) ?? "",
    productActive,
    active: price.active,
    type: price.type,
    billingScheme: price.billing_scheme,
    currency: price.currency,
    unitAmount: price.unit_amount,
    taxBehavior: price.tax_behavior,
    livemode: price.livemode,
    created: price.created,
    lookupKey: price.lookup_key ?? null,
    metadataVersion: price.metadata?.heritage_price_version ?? null,
  };
}

export function sessionOf(session: Stripe.Checkout.Session): ProviderCheckoutSession {
  const lineItems = session.line_items;
  const paymentIntent = session.payment_intent;
  return {
    id: session.id,
    livemode: session.livemode,
    mode: session.mode,
    status: session.status,
    paymentStatus: session.payment_status,
    clientReferenceId: session.client_reference_id,
    metadata: { ...(session.metadata ?? {}) },
    currency: session.currency,
    amountSubtotal: session.amount_subtotal,
    amountTotal: session.amount_total,
    amountDiscount: session.total_details?.amount_discount ?? null,
    amountTax: session.total_details?.amount_tax ?? null,
    created: session.created,
    expiresAt: session.expires_at,
    lineItems: {
      complete: lineItems !== undefined && !lineItems.has_more,
      items: (lineItems?.data ?? []).map((item) => ({
        priceId: item.price?.id ?? null,
        productId: item.price ? idOf(item.price.product as string | { id: string }) : null,
        quantity: item.quantity,
      })),
    },
    discounts: (session.discounts ?? []).map((discount) => {
      const promotion = discount.promotion_code;
      const promotionObject = promotion !== null && typeof promotion === "object" ? promotion : null;
      return {
        promotionCodeId: idOf(promotion),
        promotionCodeText: promotionObject?.code ?? null,
        couponId: idOf(discount.coupon) ?? idOf(promotionObject?.promotion.coupon ?? null),
      };
    }),
    paymentIntentId: idOf(paymentIntent),
    paymentIntent: paymentIntent !== null && typeof paymentIntent === "object" ? paymentIntentOf(paymentIntent) : null,
  };
}

function refundOf(refund: Stripe.Refund): ProviderRefund {
  return {
    id: refund.id,
    status: refund.status,
    amount: refund.amount,
    currency: refund.currency,
    paymentIntentId: idOf(refund.payment_intent),
    chargeId: idOf(refund.charge),
    created: refund.created,
    heritageRefundRequestId: refund.metadata?.heritage_refund_request_id ?? null,
  };
}

function refundCreateParams(request: ProviderRefundCreateRequest): Stripe.RefundCreateParams {
  if (!/^pi_[A-Za-z0-9]+$/.test(request.paymentIntentId)
      || !Number.isSafeInteger(request.amount) || request.amount <= 0
      || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(request.heritageRefundRequestId)
      || (request.reason !== null && !["duplicate", "fraudulent", "requested_by_customer"].includes(request.reason))) {
    throw new PaymentProviderError("definitive", "invalid_refund_request");
  }
  return {
    payment_intent: request.paymentIntentId,
    amount: request.amount,
    ...(request.reason === null ? {} : { reason: request.reason }),
    metadata: { heritage_refund_request_id: request.heritageRefundRequestId },
  };
}

const couponOf = (coupon: Stripe.Coupon): ProviderCoupon => ({
  id: coupon.id,
  percentOff: coupon.percent_off,
  duration: coupon.duration,
  valid: coupon.valid,
  livemode: coupon.livemode,
});

const promotionOf = (promotion: Stripe.PromotionCode): ProviderPromotionCode => ({
  id: promotion.id,
  code: promotion.code,
  active: promotion.active,
  couponId: idOf(promotion.promotion.coupon),
  livemode: promotion.livemode,
});

export function createStripeProvider(options: StripeProviderOptions): PaymentProvider & PromotionProvider {
  const stripe = createStripeClient(options);
  const timed = (extra: Stripe.RequestOptions = {}): Stripe.RequestOptions =>
    options.requestTimeoutMs ? { ...extra, timeout: Math.max(1, Math.min(REQUEST_TIMEOUT_MS, Math.floor(options.requestTimeoutMs()))) } : extra;

  return {
    async retrievePrice(reference: PriceReference) {
      if ("priceId" in reference) {
        return priceOf(await call(() => stripe.prices.retrieve(reference.priceId, { expand: ["product"] }, timed())));
      }
      const list = await call(() => stripe.prices.list({ lookup_keys: [reference.lookupKey], active: true, limit: 2, expand: ["data.product"] }, timed()));
      if (list.data.length !== 1) throw new PaymentProviderError("definitive", list.data.length === 0 ? "price_not_found" : "price_ambiguous");
      return priceOf(list.data[0]);
    },

    async createCheckoutSession(params, idempotencyKey) {
      for (const key of Object.keys(params)) {
        if (!CHECKOUT_CREATE_PARAM_KEYS.has(key)) throw new PaymentProviderError("definitive", "unexpected_create_param");
      }
      const created = await call(() =>
        stripe.checkout.sessions.create(params as Stripe.Checkout.SessionCreateParams, timed({ idempotencyKey })),
      );
      return {
        id: created.id,
        url: created.url,
        expiresAt: created.expires_at,
        clientReferenceId: created.client_reference_id,
        livemode: created.livemode,
      };
    },

    async retrieveCheckoutSession(sessionId) {
      return sessionOf(await call(() => stripe.checkout.sessions.retrieve(sessionId, { expand: SESSION_EXPAND }, timed())));
    },

    async expireCheckoutSession(sessionId) {
      await call(() => stripe.checkout.sessions.expire(sessionId, {}, timed()));
    },

    async listCheckoutSessions({ createdGte, createdLte, startingAfter, limit }) {
      const page = await call(() =>
        stripe.checkout.sessions.list({
          created: { gte: createdGte, lte: createdLte },
          limit: Math.max(1, Math.min(100, limit)),
          ...(startingAfter ? { starting_after: startingAfter } : {}),
        }, timed()),
      );
      return {
        hasMore: page.has_more,
        sessions: page.data.map((session) => ({
          id: session.id,
          created: session.created,
          livemode: session.livemode,
          status: session.status,
          paymentStatus: session.payment_status,
          clientReferenceId: session.client_reference_id,
          metadataOrderId: session.metadata?.heritage_order_id ?? null,
        })),
      };
    },

    async retrievePaymentIntent(paymentIntentId) {
      return paymentIntentOf(await call(() => stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["latest_charge"] }, timed())));
    },

    async createRefund(request, idempotencyKey) {
      if (!/^heritage-refund:[0-9a-f-]{36}$/i.test(idempotencyKey)) {
        throw new PaymentProviderError("definitive", "invalid_refund_idempotency_key");
      }
      return refundOf(await call(() => stripe.refunds.create(refundCreateParams(request), timed({ idempotencyKey }))));
    },

    async retrieveRefund(refundId) {
      return refundOf(await call(() => stripe.refunds.retrieve(refundId, {}, timed())));
    },

    async listRefundsForCharge(chargeId, startingAfter) {
      const page = await call(() => stripe.refunds.list({ charge: chargeId, limit: 100, ...(startingAfter ? { starting_after: startingAfter } : {}) }, timed()));
      return { refunds: page.data.map(refundOf), hasMore: page.has_more };
    },

    async createPrice(request, idempotencyKey) {
      return priceOf(await call(() => stripe.prices.create({
        product: request.product,
        currency: request.currency,
        unit_amount: request.unitAmount,
        tax_behavior: request.taxBehavior,
        lookup_key: request.lookupKey,
        metadata: { ...request.metadata },
        expand: ["product"],
      }, timed({ idempotencyKey }))));
    },

    async findPricesByLookupKey(lookupKey) {
      // La liste par défaut ne rend que les prix actifs : les archivés sont
      // demandés explicitement. Deux lectures de liste, pas de recherche
      // (la recherche Stripe n'est pas faite pour relire une écriture).
      // R2 : le résultat n'est rendu que COMPLET. Une page tronquée
      // (`has_more`) ou une seconde lecture qui échoue lève une erreur : une
      // recherche partielle n'est jamais une preuve d'absence.
      const found: ProviderPrice[] = [];
      for (const active of [true, false]) {
        const list = await call(() => stripe.prices.list({ lookup_keys: [lookupKey], active, limit: 10, expand: ["data.product"] }, timed()));
        if (list.has_more) throw new PaymentProviderError("ambiguous", "lookup_incomplete");
        found.push(...list.data.map(priceOf));
      }
      return found;
    },

    async createCoupon(request, idempotencyKey) {
      return couponOf(await call(() => stripe.coupons.create({
        id: request.id,
        percent_off: request.percentOff,
        duration: "once",
        name: "Remise partenaire",
        metadata: { ...request.metadata },
      }, timed({ idempotencyKey }))));
    },

    async retrieveCoupon(couponId) {
      return couponOf(await call(() => stripe.coupons.retrieve(couponId, {}, timed())));
    },

    async createPromotionCode(request, idempotencyKey) {
      return promotionOf(await call(() => stripe.promotionCodes.create({
        promotion: { type: "coupon", coupon: request.couponId },
        code: request.code,
        metadata: { ...request.metadata },
      }, timed({ idempotencyKey }))));
    },

    async findPromotionCodes(couponId) {
      const list = await call(() => stripe.promotionCodes.list({ coupon: couponId, limit: 100 }, timed()));
      if (list.has_more) throw new PaymentProviderError("ambiguous", "lookup_incomplete");
      return list.data.map(promotionOf);
    },

    async setPromotionCodeActive(promotionCodeId, active) {
      return promotionOf(await call(() => stripe.promotionCodes.update(promotionCodeId, { active }, timed())));
    },

    async designatePrice(priceId, lookupKey) {
      return priceOf(await call(() =>
        stripe.prices.update(priceId, { lookup_key: lookupKey, transfer_lookup_key: true, expand: ["product"] }, timed()),
      ));
    },

    async retrieveDispute(disputeId) {
      const dispute = await call(() => stripe.disputes.retrieve(disputeId, {}, timed()));
      return {
        id: dispute.id,
        status: dispute.status,
        amount: dispute.amount,
        currency: dispute.currency,
        paymentIntentId: idOf(dispute.payment_intent),
        chargeId: idOf(dispute.charge),
        fundsMovements: (dispute.balance_transactions ?? []).map((transaction) => transaction.amount),
      } satisfies ProviderDispute;
    },
  };
}
