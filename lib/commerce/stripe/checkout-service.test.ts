import { describe, expect, it } from "vitest";
import { createCheckoutService, priceNonConformities } from "./checkout-service";
import type { BeginCheckoutResult, CommerceRepository } from "./commerce-repository";
import type { CommerceCheckoutConfig } from "./config";
import { FakeStripe } from "./fake-provider";
import type { PaymentSync } from "./payment-sync";
import { PaymentProviderError } from "./provider";
import { stubRepository } from "./test-repository";

const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMORIAL = "22222222-2222-4222-8222-222222222222";
const ORDER = "33333333-3333-4333-8333-333333333333";
const NOW = 1_796_000_000;

const config: CommerceCheckoutConfig = {
  environment: "test",
  restrictedKey: "rk_test_ServiceUnit00000",
  price: { priceId: "price_Svc" },
  productId: "prod_Svc",
  expectedAmountCents: 11_900,
  siteOrigin: "https://heritage.test",
};

function createParams(): Record<string, unknown> {
  return { mode: "payment", client_reference_id: ORDER, line_items: [{ price: "price_Svc", quantity: 1 }], expires_at: NOW + 7200, allowed_payment_method_types: ["card"], adaptive_pricing: { enabled: false } };
}

function setup(begin: BeginCheckoutResult | BeginCheckoutResult[], overrides: Partial<CommerceRepository> = {}) {
  const fake = new FakeStripe({ nowSeconds: NOW });
  fake.addPrice({ id: "price_Svc", productId: "prod_Svc" });
  const queue = Array.isArray(begin) ? [...begin] : [begin];
  const recorded: unknown[][] = [];
  const repository = stubRepository({
    beginCheckout: async () => queue.shift() ?? { outcome: "in_progress", reason: "exhausted" },
    recordSession: async (...args) => {
      recorded.push(args);
      return { outcome: "recorded" };
    },
    checkoutOfferable: async () => ({ offerable: true, reason: null, checkoutUrl: "https://checkout.stripe.com/c/pay/from-db" }),
    markUnknown: async () => ({ outcome: "unknown" }),
    markCreateFailed: async () => ({ outcome: "create_failed" }),
    ...overrides,
  });
  const synced: string[] = [];
  const sync = { syncSession: async (id: string, cause: string) => (synced.push(`${id}:${cause}`), { result: "applied", code: null }) } as unknown as PaymentSync;
  const service = createCheckoutService({ config, provider: fake, repository, sync });
  return { fake, repository, service, recorded, synced };
}

const create: BeginCheckoutResult = { outcome: "create", orderId: ORDER, idempotencyKey: `heritage-checkout:${ORDER}`, createParams: createParams() };

describe("checkout service (B2)", () => {
  it("checks the price at Stripe before any write", async () => {
    const { fake, repository, service } = setup(create);
    fake.addPrice({ id: "price_Svc", productId: "prod_Svc", unitAmount: 9_900 });
    expect(await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "unavailable", reason: "price_mismatch" });
    expect(repository.calls).toEqual([]);
  });
  it.each([
    ["inactive", { active: false }, "price_inactive"],
    ["product inactive", { productActive: false }, "product_inactive"],
    ["other product", { productId: "prod_Other" }, "product"],
    ["recurring", { type: "recurring" }, "not_one_time"],
    ["other currency", { currency: "usd" }, "currency"],
    ["tax excluded", { taxBehavior: "exclusive" }, "tax_behavior"],
    ["live price in test", { livemode: true }, "livemode"],
  ])("refuses a non-conform price (%s)", (_label, over, issue) => {
    const price = { id: "price_Svc", productId: "prod_Svc", productActive: true, active: true, type: "one_time", billingScheme: "per_unit", currency: "eur", unitAmount: 11_900, taxBehavior: "inclusive", livemode: false, created: 1, ...over };
    expect(priceNonConformities(price, config)).toEqual([issue]);
  });
  it("refuses identifiers that are not UUIDs, without any call", async () => {
    const { fake, repository, service } = setup(create);
    expect(await service.startCheckout({ ownerId: "x", memorialId: MEMORIAL })).toEqual({ status: "refused", reason: "invalid_request" });
    expect(fake.totalCalls() + repository.calls.length).toBe(0);
  });
  it("creates with the stored parameters and key, records, then hands out the URL the database confirms", async () => {
    const { fake, service, recorded } = setup(create);
    expect(await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "redirect", checkoutUrl: "https://checkout.stripe.com/c/pay/from-db" });
    const [orderId, sessionId, url, expiresAt] = recorded[0] as string[];
    expect([orderId, url, expiresAt]).toEqual([ORDER, `https://checkout.stripe.com/c/pay/${sessionId}`, new Date((NOW + 7200) * 1000).toISOString()]);
    expect(fake.session(sessionId).clientReferenceId).toBe(ORDER);
  });
  it("reuses an open session without calling Stripe to create", async () => {
    const { fake, service } = setup({ outcome: "reuse", orderId: ORDER, checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_Old" });
    expect(await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "redirect", checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_Old" });
    expect(fake.calls.createCheckoutSession ?? 0).toBe(0);
  });
  it("a definitive refusal on the first call is a proven failure", async () => {
    const { fake, repository, service } = setup(create);
    fake.inject("createCheckoutSession", new PaymentProviderError("definitive", "parameter_invalid", 400));
    expect(await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "unavailable", reason: "provider_refused" });
    expect(repository.calls).toContain("markCreateFailed");
    expect(repository.calls).not.toContain("markUnknown");
  });
  it.each([
    ["network", new PaymentProviderError("ambiguous", "network", null), false],
    ["5xx", new PaymentProviderError("ambiguous", "server_error", 502), false],
    ["429", new PaymentProviderError("temporary", "rate_limited", 429), false],
    ["lost response", new PaymentProviderError("ambiguous", "network", null), true],
  ])("an ambiguous outcome (%s) is never turned into a failure: the order becomes uncertain", async (_label, error, after) => {
    const { fake, repository, service } = setup(create);
    fake.inject("createCheckoutSession", error, after);
    expect(await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "in_progress", reason: "creation_pending" });
    expect(repository.calls).toContain("markUnknown");
    expect(repository.calls).not.toContain("markCreateFailed");
  });
  it.each([
    ["expiry changed", { expiresAt: NOW + 3600 }],
    ["other order", { clientReferenceId: "44444444-4444-4444-8444-444444444444" }],
    ["live session in test", { livemode: true }],
    ["no URL", { url: null }],
  ])("an incoherent response (%s) is uncertain, never recorded nor handed out", async (_label, change) => {
    const { fake, repository } = setup(create);
    const provider = Object.create(fake) as FakeStripe;
    provider.createCheckoutSession = async (params, key) => ({ ...(await fake.createCheckoutSession(params, key)), ...change });
    const sync = { syncSession: async () => ({ result: "applied", code: null }) } as unknown as PaymentSync;
    const service = createCheckoutService({ config, provider, repository, sync });
    expect(await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "in_progress", reason: "creation_pending" });
    expect(repository.calls).toContain("markUnknown");
    expect(repository.calls).not.toContain("recordSession");
  });
  it("CI-11-01: a session no longer offerable after creation is expired at Stripe and refused", async () => {
    const { fake, service, synced, recorded } = setup(create, { checkoutOfferable: async () => ({ offerable: false, reason: "deletion_pending", checkoutUrl: null }) });
    expect(await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "refused", reason: "deletion_pending" });
    const sessionId = (recorded[0] as string[])[1];
    expect(fake.session(sessionId).status).toBe("expired");
    expect(synced).toEqual([`${sessionId}:offer_withdrawn`]);
  });
  it("expires a stale open session first, then creates (at most two rounds)", async () => {
    const { fake, service, synced } = setup([{ outcome: "expire_first", orderId: ORDER, sessionId: "cs_test_Stale" }, create]);
    fake.seedSession({ id: "cs_test_Stale" });
    expect((await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).status).toBe("redirect");
    expect(fake.session("cs_test_Stale").status).toBe("expired");
    expect(synced[0]).toBe("cs_test_Stale:expire_first");
    const looping = setup([
      { outcome: "expire_first", orderId: ORDER, sessionId: "cs_test_Stale" },
      { outcome: "expire_first", orderId: ORDER, sessionId: "cs_test_Stale" },
      create,
    ]);
    looping.fake.seedSession({ id: "cs_test_Stale" });
    expect(await looping.service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "in_progress", reason: "session_pending" });
  });
  it("an expiry that cannot be confirmed (network) never proceeds to a new creation", async () => {
    const { fake, service } = setup([{ outcome: "expire_first", orderId: ORDER, sessionId: "cs_test_Stale" }, create]);
    fake.seedSession({ id: "cs_test_Stale" });
    fake.inject("expireCheckoutSession", new PaymentProviderError("ambiguous", "network", null));
    expect(await service.startCheckout({ ownerId: OWNER, memorialId: MEMORIAL })).toEqual({ status: "in_progress", reason: "session_pending" });
    expect(fake.calls.createCheckoutSession ?? 0).toBe(0);
  });
});
