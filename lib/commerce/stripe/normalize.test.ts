import { describe, expect, it } from "vitest";
import { NormalizationError, normalizeCheckoutSession, normalizeDispute, normalizeRefund, paymentConfirmedAt } from "./normalize";
import type { ProviderCharge, ProviderCheckoutSession } from "./provider";

const ORDER = "11111111-1111-4111-8111-111111111111";
const charge: ProviderCharge = { id: "ch_N", status: "succeeded", paid: true, captured: true, created: 1_796_000_100, amountCaptured: 11900, currency: "eur", paymentMethodType: "card" };

function paidSession(over: Partial<ProviderCheckoutSession> = {}): ProviderCheckoutSession {
  return {
    id: "cs_test_N1",
    livemode: false,
    mode: "payment",
    status: "complete",
    paymentStatus: "paid",
    clientReferenceId: ORDER,
    metadata: { heritage_order_id: ORDER, heritage_memorial_id: "22222222-2222-4222-8222-222222222222", heritage_environment: "test" },
    currency: "eur",
    amountSubtotal: 11900,
    amountTotal: 11900,
    amountDiscount: 0,
    amountTax: 0,
    created: 1_796_000_000,
    expiresAt: 1_796_007_200,
    lineItems: { complete: true, items: [{ priceId: "price_N", productId: "prod_N", quantity: 1 }] },
    discounts: [],
    paymentIntentId: "pi_N",
    paymentIntent: { id: "pi_N", status: "succeeded", amountReceived: 11900, currency: "eur", livemode: false, latestCharge: charge },
    ...over,
  };
}

describe("B5 payment date", () => {
  it("is the creation of a succeeded, captured card charge", () => {
    expect(paymentConfirmedAt(charge, "eur")).toBe(new Date(1_796_000_100_000).toISOString());
  });
  it.each([
    ["no charge", null],
    ["pending charge", { ...charge, status: "pending" }],
    ["uncaptured", { ...charge, captured: false }],
    ["deferred method", { ...charge, paymentMethodType: "sepa_debit" }],
    ["unknown method", { ...charge, paymentMethodType: null }],
    ["other currency", { ...charge, currency: "usd" }],
  ])("is absent for %s", (_label, value) => {
    expect(paymentConfirmedAt(value as ProviderCharge | null, "eur")).toBeNull();
  });
});

describe("checkout session normalization", () => {
  it("produces the SQL apply payload with the amount actually collected", () => {
    const payload = normalizeCheckoutSession(paidSession({ amountTotal: 11900, paymentIntent: { id: "pi_N", status: "succeeded", amountReceived: 13000, currency: "usd", livemode: false, latestCharge: { ...charge, currency: "usd" } } }), "test");
    expect(payload).toMatchObject({ id: "cs_test_N1", payment_intent_id: "pi_N", amount_total: 13000, currency: "usd", line_count: 1, price_id: "price_N", quantity: 1, metadata_order_id: ORDER });
    expect(payload.payment_confirmed_at).toBe(new Date(1_796_000_100_000).toISOString());
  });
  it("omits null keys and never invents a date", () => {
    const payload = normalizeCheckoutSession(paidSession({ paymentIntent: { id: "pi_N", status: "succeeded", amountReceived: 11900, currency: "eur", livemode: false, latestCharge: null } }), "test");
    expect("payment_confirmed_at" in payload).toBe(false);
    expect("promotion_code_id" in payload).toBe(false);
  });
  it("counts a truncated line list as more than one line", () => {
    expect(normalizeCheckoutSession(paidSession({ lineItems: { complete: false, items: [{ priceId: "price_N", productId: "prod_N", quantity: 1 }] } }), "test").line_count).toBe(2);
  });
  it.each([
    ["payment not settled", { paymentIntent: { id: "pi_N", status: "processing", amountReceived: 0, currency: "eur", livemode: false, latestCharge: null } }, "payment_not_settled"],
    ["payment missing", { paymentIntent: null }, "payment_intent_missing"],
    ["paid but open", { status: "open" }, "paid_session_not_complete"],
    ["payment livemode differs", { paymentIntent: { id: "pi_N", status: "succeeded", amountReceived: 11900, currency: "eur", livemode: true, latestCharge: charge } }, "payment_livemode"],
    ["bad id", { id: "cs_x" }, "session_id"],
  ])("refuses an inconsistent re-read (%s)", (_label, over, code) => {
    expect(() => normalizeCheckoutSession(paidSession(over as Partial<ProviderCheckoutSession>), "test")).toThrow(new NormalizationError(code));
  });
  it("refuses a session of the other environment", () => {
    expect(() => normalizeCheckoutSession(paidSession(), "live")).toThrow(new NormalizationError("livemode"));
  });
  it("derives an async failure from the object, not from the event type", () => {
    const failed = normalizeCheckoutSession(paidSession({ paymentStatus: "unpaid", paymentIntent: { id: "pi_N", status: "requires_payment_method", amountReceived: 0, currency: "eur", livemode: false, latestCharge: null } }), "test");
    expect(failed.async_payment_failed).toBe(true);
    const pending = normalizeCheckoutSession(paidSession({ paymentStatus: "unpaid", paymentIntent: { id: "pi_N", status: "processing", amountReceived: 0, currency: "eur", livemode: false, latestCharge: null } }), "test");
    expect(pending.async_payment_failed).toBe(false);
    expect("payment_intent_id" in pending).toBe(false);
  });
  it("drops unsafe text instead of forwarding it", () => {
    const payload = normalizeCheckoutSession(paidSession({ clientReferenceId: "x'; drop table", discounts: [{ promotionCodeId: "promo_N", promotionCodeText: "TEN OFF!", couponId: "c10" }] }), "test");
    expect("client_reference_id" in payload).toBe(false);
    expect(payload.promotion_code_id).toBe("promo_N");
    expect("promotion_code_text" in payload).toBe(false);
  });
});

describe("refund and dispute normalization", () => {
  it("keeps a refund attached to its payment, ignores one without payment", () => {
    expect(normalizeRefund({ id: "re_N", status: "failed", amount: 100, currency: "eur", paymentIntentId: "pi_N", chargeId: "ch_N", created: 1, heritageRefundRequestId: null })).toEqual({ object_id: "re_N", payment_intent_id: "pi_N", amount: 100, currency: "eur", status: "failed" });
    expect(normalizeRefund({ id: "re_N", status: "succeeded", amount: 100, currency: "eur", paymentIntentId: null, chargeId: null, created: 1, heritageRefundRequestId: null })).toBeNull();
    expect(() => normalizeRefund({ id: "re_N", status: "weird", amount: 100, currency: "eur", paymentIntentId: "pi_N", chargeId: null, created: 1, heritageRefundRequestId: null })).toThrow(NormalizationError);
  });
  it("accepts appeal statuses and reads fund movements", () => {
    expect(normalizeDispute({ id: "du_N", status: "appeal_under_review", amount: 11900, currency: "eur", paymentIntentId: "pi_N", chargeId: "ch_N", fundsMovements: [-11900, 11900] })).toEqual({
      payload: { object_id: "du_N", payment_intent_id: "pi_N", amount: 11900, currency: "eur", status: "appeal_under_review" },
      fundsMovements: ["withdrawn", "reinstated"],
    });
    expect(() => normalizeDispute({ id: "du_N", status: "appealed", amount: 1, currency: "eur", paymentIntentId: "pi_N", chargeId: null, fundsMovements: [] })).toThrow(NormalizationError);
  });
});
