import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { PaymentProviderError } from "./provider";
import { STRIPE_API_VERSION, classifyStripeError, createStripeProvider } from "./stripe-provider";

/**
 * 10-C.1-B (B1) — l'adaptateur RÉEL, exercé sans aucune connexion : le SDK
 * officiel reçoit un client HTTP dont le `fetch` est simulé. On vérifie ce
 * qui part (version d'API, clé d'idempotence, paramètres) et la traduction
 * de chaque famille d'erreur.
 */

interface Seen {
  url: URL;
  method: string;
  headers: Headers;
  body: string;
}

function fakeStripe(respond: (request: Seen) => { status: number; body: unknown; headers?: Record<string, string> } | Error) {
  const seen: Seen[] = [];
  const fetchFn = (async (input: string | URL, init?: RequestInit) => {
    const request: Seen = { url: new URL(String(input)), method: init?.method ?? "GET", headers: new Headers(init?.headers as HeadersInit), body: String(init?.body ?? "") };
    seen.push(request);
    const answer = respond(request);
    if (answer instanceof Error) throw answer;
    return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json", ...(answer.headers ?? {}) } });
  }) as typeof fetch;
  const provider = createStripeProvider({ apiKey: "rk_test_UnitOnly000000", httpClient: Stripe.createFetchHttpClient(fetchFn) });
  return { provider, seen };
}

const session = {
  id: "cs_test_Unit1",
  object: "checkout.session",
  livemode: false,
  mode: "payment",
  status: "complete",
  payment_status: "paid",
  client_reference_id: "11111111-1111-4111-8111-111111111111",
  metadata: { heritage_order_id: "11111111-1111-4111-8111-111111111111" },
  currency: "eur",
  amount_subtotal: 11900,
  amount_total: 10710,
  total_details: { amount_discount: 1190, amount_tax: 0 },
  created: 1_796_000_000,
  expires_at: 1_796_007_200,
  line_items: { object: "list", has_more: false, data: [{ quantity: 1, price: { id: "price_Unit", product: "prod_Unit" } }] },
  discounts: [{ coupon: null, promotion_code: { id: "promo_Unit", code: "UNITTEN", promotion: { coupon: "unit10" } } }],
  payment_intent: {
    id: "pi_Unit",
    status: "succeeded",
    amount_received: 10710,
    currency: "eur",
    livemode: false,
    latest_charge: { id: "ch_Unit", status: "succeeded", paid: true, captured: true, created: 1_796_000_100, amount_captured: 10710, currency: "eur", payment_method_details: { type: "card" } },
  },
};

describe("Stripe adapter (offline)", () => {
  it("pins the SDK API version and sends it with every call", async () => {
    expect(Stripe.API_VERSION).toBe(STRIPE_API_VERSION);
    const { provider, seen } = fakeStripe(() => ({ status: 200, body: session }));
    await provider.retrieveCheckoutSession("cs_test_Unit1");
    expect(seen).toHaveLength(1);
    expect(seen[0].headers.get("stripe-version")).toBe(STRIPE_API_VERSION);
    expect(seen[0].url.hostname).toBe("api.stripe.com");
    expect(seen[0].url.pathname).toBe("/v1/checkout/sessions/cs_test_Unit1");
    expect(["expand[0]", "expand[1]", "expand[2]"].map((key) => seen[0].url.searchParams.get(key))).toEqual(["line_items", "payment_intent.latest_charge", "discounts.promotion_code"]);
  });

  it("maps a re-read session strictly: lines, discount, payment, charge", async () => {
    const { provider } = fakeStripe(() => ({ status: 200, body: session }));
    const mapped = await provider.retrieveCheckoutSession("cs_test_Unit1");
    expect(mapped.lineItems).toEqual({ complete: true, items: [{ priceId: "price_Unit", productId: "prod_Unit", quantity: 1 }] });
    expect(mapped.discounts).toEqual([{ promotionCodeId: "promo_Unit", promotionCodeText: "UNITTEN", couponId: "unit10" }]);
    expect(mapped.amountDiscount).toBe(1190);
    expect(mapped.paymentIntent?.latestCharge).toMatchObject({ id: "ch_Unit", paymentMethodType: "card", created: 1_796_000_100 });
  });

  it("creates with exactly the stored parameters and the stored idempotency key", async () => {
    const { provider, seen } = fakeStripe(() => ({ status: 200, body: { id: "cs_test_New", url: "https://checkout.stripe.com/c/pay/cs_test_New", expires_at: 1_796_007_200, client_reference_id: "o1", livemode: false } }));
    const created = await provider.createCheckoutSession(
      { mode: "payment", expires_at: 1_796_007_200, allowed_payment_method_types: ["card"], adaptive_pricing: { enabled: false }, line_items: [{ price: "price_Unit", quantity: 1 }] },
      "heritage-checkout:o1",
    );
    expect(created).toEqual({ id: "cs_test_New", url: "https://checkout.stripe.com/c/pay/cs_test_New", expiresAt: 1_796_007_200, clientReferenceId: "o1", livemode: false });
    expect(seen[0].method).toBe("POST");
    expect(seen[0].headers.get("idempotency-key")).toBe("heritage-checkout:o1");
    const form = new URLSearchParams(seen[0].body);
    expect(form.get("allowed_payment_method_types[0]")).toBe("card");
    expect(form.get("adaptive_pricing[enabled]")).toBe("false");
    expect(form.get("expires_at")).toBe("1796007200");
    expect(form.has("payment_method_types[0]")).toBe(false);
  });

  it("creates a refund with only the durable amount, correlation and idempotency key", async () => {
    const refund = { id: "re_Unit", object: "refund", status: "pending", amount: 2500, currency: "eur", payment_intent: "pi_Unit", charge: "ch_Unit", created: 1_796_000_200, metadata: { heritage_refund_request_id: "33333333-3333-4333-8333-333333333333" } };
    const { provider, seen } = fakeStripe(() => ({ status: 200, body: refund }));
    const mapped = await provider.createRefund({ paymentIntentId: "pi_Unit", amount: 2500, reason: "requested_by_customer", heritageRefundRequestId: "33333333-3333-4333-8333-333333333333" }, "heritage-refund:33333333-3333-4333-8333-333333333333");
    expect(mapped).toMatchObject({ id: "re_Unit", amount: 2500, heritageRefundRequestId: "33333333-3333-4333-8333-333333333333" });
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe("POST");
    expect(seen[0].url.pathname).toBe("/v1/refunds");
    expect(seen[0].headers.get("idempotency-key")).toBe("heritage-refund:33333333-3333-4333-8333-333333333333");
    const form = new URLSearchParams(seen[0].body);
    expect(Object.fromEntries(form)).toEqual({ payment_intent: "pi_Unit", amount: "2500", reason: "requested_by_customer", "metadata[heritage_refund_request_id]": "33333333-3333-4333-8333-333333333333" });
  });

  it("refuses an unexpected create parameter without any call", async () => {
    const { provider, seen } = fakeStripe(() => ({ status: 200, body: {} }));
    await expect(provider.createCheckoutSession({ mode: "payment", customer_email: "x" }, "k")).rejects.toMatchObject({ kind: "definitive", code: "unexpected_create_param" });
    expect(seen).toHaveLength(0);
  });

  it("requires exactly one active price for a lookup key", async () => {
    const price = { id: "price_Unit", object: "price", active: true, type: "one_time", billing_scheme: "per_unit", currency: "eur", unit_amount: 11900, tax_behavior: "inclusive", livemode: false, created: 1, product: { id: "prod_Unit", active: true } };
    const two = fakeStripe(() => ({ status: 200, body: { object: "list", has_more: false, data: [price, { ...price, id: "price_Other" }] } }));
    await expect(two.provider.retrievePrice({ lookupKey: "unit_key" })).rejects.toMatchObject({ code: "price_ambiguous" });
    const none = fakeStripe(() => ({ status: 200, body: { object: "list", has_more: false, data: [] } }));
    await expect(none.provider.retrievePrice({ lookupKey: "unit_key" })).rejects.toMatchObject({ code: "price_not_found" });
    const one = fakeStripe(() => ({ status: 200, body: { object: "list", has_more: false, data: [price] } }));
    expect(await one.provider.retrievePrice({ lookupKey: "unit_key" })).toMatchObject({ id: "price_Unit", productId: "prod_Unit", productActive: true, unitAmount: 11900 });
    expect(one.seen[0].url.searchParams.get("lookup_keys[0]")).toBe("unit_key");
    expect(one.seen[0].url.searchParams.get("active")).toBe("true");
  });

  it("lists sessions over a closed created window with a cursor", async () => {
    const { provider, seen } = fakeStripe(() => ({ status: 200, body: { object: "list", has_more: true, data: [{ ...session, metadata: {} }] } }));
    const page = await provider.listCheckoutSessions({ createdGte: 10, createdLte: 20, startingAfter: "cs_test_Prev", limit: 500 });
    expect(page.hasMore).toBe(true);
    expect(page.sessions[0]).toMatchObject({ id: "cs_test_Unit1", metadataOrderId: null });
    const query = seen[0].url.searchParams;
    expect([query.get("created[gte]"), query.get("created[lte]"), query.get("starting_after"), query.get("limit")]).toEqual(["10", "20", "cs_test_Prev", "100"]);
  });

  it.each([
    [500, "ambiguous", "server_error"],
    [503, "ambiguous", "server_error"],
    [429, "temporary", "rate_limited"],
    [409, "temporary", "idempotency_in_progress"],
    [401, "definitive", "authentication"],
    [403, "definitive", "permission"],
    [404, "definitive", "resource_missing"],
  ] as const)("classifies HTTP %i as %s", async (status, kind, code) => {
    const { provider } = fakeStripe(() => ({ status, body: { error: { type: status === 401 ? "authentication_error" : status === 403 ? "invalid_request_error" : status === 429 ? "rate_limit_error" : status >= 500 ? "api_error" : "invalid_request_error", code: status === 404 ? "resource_missing" : undefined, message: "secret detail cus_X" } } }));
    const error = await provider.retrieveRefund("re_Unit").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PaymentProviderError);
    expect(error).toMatchObject({ kind, code });
    expect(String((error as Error).message)).not.toContain("cus_X");
  });

  it("classifies a network failure as ambiguous, never definitive", async () => {
    const { provider } = fakeStripe(() => new TypeError("fetch failed"));
    await expect(provider.retrieveRefund("re_Unit")).rejects.toMatchObject({ kind: "ambiguous" });
  });

  it("honours Stripe-Should-Retry on a client error", () => {
    const error = Stripe.errors.StripeError.generate({ type: "invalid_request_error", code: "lock_timeout", statusCode: 400, headers: { "stripe-should-retry": "true" } } as never);
    expect(classifyStripeError(error)).toMatchObject({ kind: "temporary", code: "lock_timeout" });
    expect(classifyStripeError(new Error("x"))).toMatchObject({ kind: "ambiguous", code: "unexpected" });
  });

  it("R2: applies the remaining-time budget as the SDK timeout of each request (ambiguous when cut)", async () => {
    // Comme le vrai fetch : ne répond jamais, mais respecte le signal d'annulation.
    const fetchFn = ((_input: string | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)))) as typeof fetch;
    let budget = 80;
    const provider = createStripeProvider({ apiKey: "rk_test_UnitOnly000000", httpClient: Stripe.createFetchHttpClient(fetchFn), requestTimeoutMs: () => budget });
    const started = Date.now();
    await expect(provider.retrieveRefund("re_Unit")).rejects.toMatchObject({ kind: "ambiguous" });
    expect(Date.now() - started).toBeLessThan(2_000);
    budget = 0;
    await expect(provider.retrieveRefund("re_Unit")).rejects.toMatchObject({ kind: "ambiguous" });
  });

  it("reads dispute fund movements from its balance transactions", async () => {
    const { provider } = fakeStripe(() => ({ status: 200, body: { id: "du_Unit", object: "dispute", status: "lost", amount: 11900, currency: "eur", payment_intent: "pi_Unit", charge: "ch_Unit", balance_transactions: [{ amount: -11900 }, { amount: 11900 }] } }));
    expect(await provider.retrieveDispute("du_Unit")).toEqual({ id: "du_Unit", status: "lost", amount: 11900, currency: "eur", paymentIntentId: "pi_Unit", chargeId: "ch_Unit", fundsMovements: [-11900, 11900] });
  });
});

describe("INFLUENCE-01 — coupons et codes promotionnels", () => {
  const coupon = { id: "hhp-1", object: "coupon", percent_off: 10, duration: "once", valid: true, livemode: false };
  const promotion = { id: "promo_1", object: "promotion_code", code: "CAMILLE10", active: true, livemode: false, promotion: { type: "coupon", coupon: "hhp-1" } };
  it("crée un coupon à usage par paiement puis son code, avec clé d'idempotence", async () => {
    const { provider, seen } = fakeStripe(({ url }) => ({ status: 200, body: url.pathname.endsWith("/coupons") ? coupon : promotion }));
    expect(await provider.createCoupon({ id: "hhp-1", percentOff: 10, metadata: { a: "b" } }, "k1")).toMatchObject({ id: "hhp-1", percentOff: 10, duration: "once", valid: true });
    expect(await provider.createPromotionCode({ couponId: "hhp-1", code: "CAMILLE10", metadata: {} }, "k2")).toEqual({ id: "promo_1", code: "CAMILLE10", active: true, couponId: "hhp-1", livemode: false });
    expect(seen.map(({ url, headers }) => [url.pathname, headers.get("idempotency-key")])).toEqual([["/v1/coupons", "k1"], ["/v1/promotion_codes", "k2"]]);
    expect(Object.fromEntries(new URLSearchParams(seen[0]!.body))).toMatchObject({ id: "hhp-1", percent_off: "10", duration: "once" });
    expect(Object.fromEntries(new URLSearchParams(seen[1]!.body))).toMatchObject({ "promotion[type]": "coupon", "promotion[coupon]": "hhp-1", code: "CAMILLE10" });
  });
  it("retrouve, ferme, et ne conclut jamais d'une liste incomplète", async () => {
    let more = false;
    const { provider, seen } = fakeStripe(({ method }) => ({ status: 200, body: method === "GET" ? { object: "list", has_more: more, data: [promotion] } : { ...promotion, active: false } }));
    expect(await provider.findPromotionCodes("hhp-1")).toHaveLength(1);
    expect(seen[0]!.url.searchParams.get("coupon")).toBe("hhp-1");
    expect((await provider.setPromotionCodeActive("promo_1", false)).active).toBe(false);
    more = true;
    await expect(provider.findPromotionCodes("hhp-1")).rejects.toMatchObject({ kind: "ambiguous" });
  });
});
