import { describe, expect, it } from "vitest";
import { pointerNonConformities } from "@/lib/commerce/pricing/price-manager";
import type { AppliedQuote, FamilyQuote } from "@/lib/commerce/pricing/price-registry";
import { createCheckoutService, type StartCheckoutInput } from "./checkout-service";
import { CommerceRepositoryError, type BeginCheckoutResult, type CommerceRepository } from "./commerce-repository";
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
  productId: "prod_Svc",
  pointerLookupKey: "sim_svc_pointer",
  siteOrigin: "https://heritage.test",
};

const VERSION = "pv:44444444-4444-4444-8444-444444444444";
const ACTIVE: AppliedQuote = {
  source: "registry", version: VERSION, amountCents: 11_900, currency: "eur", taxBehavior: "inclusive",
  stripePriceRef: "price_Svc", stripeProductRef: "prod_Svc",
};
const QUOTE: FamilyQuote = { applicable: ACTIVE, lastAttempt: null };
/** Ce que la famille a vu : la version active, 119 € (fictif). */
function input(presented: StartCheckoutInput["presented"] = { version: VERSION, amountCents: 11_900 }): StartCheckoutInput {
  return { ownerId: OWNER, memorialId: MEMORIAL, presented };
}

function createParams(): Record<string, unknown> {
  return { mode: "payment", client_reference_id: ORDER, line_items: [{ price: "price_Svc", quantity: 1 }], expires_at: NOW + 7200, allowed_payment_method_types: ["card"], adaptive_pricing: { enabled: false } };
}

function setup(begin: BeginCheckoutResult | BeginCheckoutResult[], overrides: Partial<CommerceRepository> = {}) {
  const fake = new FakeStripe({ nowSeconds: NOW });
  fake.addPrice({ id: "price_Svc", productId: "prod_Svc" }, "sim_svc_pointer");
  const queue = Array.isArray(begin) ? [...begin] : [begin];
  const recorded: unknown[][] = [];
  const begins: Parameters<CommerceRepository["beginCheckout"]>[0][] = [];
  const repository = stubRepository({
    readFamilyQuote: async () => QUOTE,
    beginCheckout: async (args) => (begins.push(args), queue.shift() ?? { outcome: "in_progress", reason: "exhausted" }),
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
  return { fake, repository, service, recorded, synced, begins };
}

const create: BeginCheckoutResult = { outcome: "create", orderId: ORDER, idempotencyKey: `heritage-checkout:${ORDER}`, createParams: createParams() };

describe("checkout service (B2)", () => {
  it("checks the price Stripe designates against the active registry version before any write", async () => {
    const { fake, repository, service } = setup(create);
    fake.addPrice({ id: "price_Svc", productId: "prod_Svc", unitAmount: 9_900 }, "sim_svc_pointer");
    expect(await service.startCheckout(input())).toEqual({ status: "unavailable", reason: "price_mismatch" });
    expect(repository.calls).toEqual(["readFamilyQuote"]);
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
    const price = { id: "price_Svc", productId: "prod_Svc", productActive: true, active: true, type: "one_time", billingScheme: "per_unit", currency: "eur", unitAmount: 11_900, taxBehavior: "inclusive", livemode: false, created: 1, lookupKey: "sim_svc_pointer", metadataVersion: null, ...over };
    expect(pointerNonConformities(price, ACTIVE, config.productId, config.environment)).toEqual([issue]);
  });
  it("refuses identifiers that are not UUIDs, without any call", async () => {
    const { fake, repository, service } = setup(create);
    expect(await service.startCheckout({ ...input(), ownerId: "x" })).toEqual({ status: "refused", reason: "invalid_request" });
    expect(fake.totalCalls() + repository.calls.length).toBe(0);
  });
  it("creates with the stored parameters and key, records, then hands out the URL the database confirms", async () => {
    const { fake, service, recorded } = setup(create);
    expect(await service.startCheckout(input())).toEqual({ status: "redirect", checkoutUrl: "https://checkout.stripe.com/c/pay/from-db" });
    const [orderId, sessionId, url, expiresAt] = recorded[0] as string[];
    expect([orderId, url, expiresAt]).toEqual([ORDER, `https://checkout.stripe.com/c/pay/${sessionId}`, new Date((NOW + 7200) * 1000).toISOString()]);
    expect(fake.session(sessionId).clientReferenceId).toBe(ORDER);
  });
  it("reuses an open session without calling Stripe to create, after the LAST offerable check (R1)", async () => {
    const { fake, repository, service } = setup({ outcome: "reuse", orderId: ORDER, checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_Old" });
    expect(await service.startCheckout(input())).toEqual({ status: "redirect", checkoutUrl: "https://checkout.stripe.com/c/pay/from-db" });
    expect(fake.calls.createCheckoutSession ?? 0).toBe(0);
    expect(repository.calls).toEqual(["readFamilyQuote", "beginCheckout", "checkoutOfferable"]);
  });
  it.each(["memorial_closed", "already_complete", "incident_open", "deletion_pending"])(
    "R1: a reused session no longer offerable (%s) is never handed out; it is expired and re-read",
    async (reason) => {
      const timeline = { paymentState: "open", checkoutSessionId: "cs_test_Reused", createStartedAt: "", lastCreateAttemptAt: "", requestedExpiresAt: "", replayDeadline: "" };
      const { fake, service, synced } = setup(
        { outcome: "reuse", orderId: ORDER, checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_Reused" },
        { checkoutOfferable: async () => ({ offerable: false, reason, checkoutUrl: null }), readOrderTimeline: async () => timeline },
      );
      fake.seedSession({ id: "cs_test_Reused" });
      expect(await service.startCheckout(input())).toEqual({ status: "refused", reason });
      expect(fake.session("cs_test_Reused").status).toBe("expired");
      expect(synced).toEqual(["cs_test_Reused:offer_withdrawn"]);
    },
  );
  it("R1: if the payment won the race, the expiry fails and the re-read applies the payment; nothing is erased", async () => {
    const timeline = { paymentState: "open", checkoutSessionId: "cs_test_Won", createStartedAt: "", lastCreateAttemptAt: "", requestedExpiresAt: "", replayDeadline: "" };
    const { fake, repository, service, synced } = setup(
      { outcome: "reuse", orderId: ORDER, checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_Won" },
      { checkoutOfferable: async () => ({ offerable: false, reason: "memorial_closed", checkoutUrl: null }), readOrderTimeline: async () => timeline },
    );
    fake.seedSession({ id: "cs_test_Won" });
    fake.pay("cs_test_Won");
    expect(await service.startCheckout(input())).toEqual({ status: "refused", reason: "memorial_closed" });
    expect(fake.session("cs_test_Won").status).toBe("complete");
    expect(synced).toEqual(["cs_test_Won:offer_withdrawn"]);
    expect(repository.calls).not.toContain("markCreateFailed");
  });
  it("R1: an expiry that cannot reach Stripe still never hands out the URL, and still re-reads", async () => {
    const timeline = { paymentState: "open", checkoutSessionId: "cs_test_Net", createStartedAt: "", lastCreateAttemptAt: "", requestedExpiresAt: "", replayDeadline: "" };
    const { fake, service, synced } = setup(
      { outcome: "reuse", orderId: ORDER, checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_Net" },
      { checkoutOfferable: async () => ({ offerable: false, reason: "incident_open", checkoutUrl: null }), readOrderTimeline: async () => timeline },
    );
    fake.seedSession({ id: "cs_test_Net" });
    fake.inject("expireCheckoutSession", new PaymentProviderError("ambiguous", "network", null));
    expect(await service.startCheckout(input())).toEqual({ status: "refused", reason: "incident_open" });
    expect(fake.session("cs_test_Net").status).toBe("open");
    expect(synced).toEqual(["cs_test_Net:offer_withdrawn"]);
  });
  it("a definitive refusal on the first call is a proven failure", async () => {
    const { fake, repository, service } = setup(create);
    fake.inject("createCheckoutSession", new PaymentProviderError("definitive", "parameter_invalid", 400));
    expect(await service.startCheckout(input())).toEqual({ status: "unavailable", reason: "provider_refused" });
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
    expect(await service.startCheckout(input())).toEqual({ status: "in_progress", reason: "creation_pending" });
    expect(repository.calls).toContain("markUnknown");
    expect(repository.calls).not.toContain("markCreateFailed");
  });
  it.each([
    ["expiry changed", { expiresAt: NOW + 3600 }],
    ["other order", { clientReferenceId: "44444444-4444-4444-8444-444444444444" }],
    ["live session in test", { livemode: true }],
    ["live session reference in test", { id: "cs_live_Wrong" }],
    ["other checkout origin", { url: "https://checkout.stripe.com.example.test/pay" }],
    ["no URL", { url: null }],
  ])("an incoherent response (%s) is uncertain, never recorded nor handed out", async (_label, change) => {
    const { fake, repository } = setup(create);
    const provider = Object.create(fake) as FakeStripe;
    provider.createCheckoutSession = async (params, key) => ({ ...(await fake.createCheckoutSession(params, key)), ...change });
    const sync = { syncSession: async () => ({ result: "applied", code: null }) } as unknown as PaymentSync;
    const service = createCheckoutService({ config, provider, repository, sync });
    expect(await service.startCheckout(input())).toEqual({ status: "in_progress", reason: "creation_pending" });
    expect(repository.calls).toContain("markUnknown");
    expect(repository.calls).not.toContain("recordSession");
  });
  it("CI-11-01: a session no longer offerable after creation is expired at Stripe and refused", async () => {
    const { fake, service, synced, recorded } = setup(create, { checkoutOfferable: async () => ({ offerable: false, reason: "deletion_pending", checkoutUrl: null }) });
    expect(await service.startCheckout(input())).toEqual({ status: "refused", reason: "deletion_pending" });
    const sessionId = (recorded[0] as string[])[1];
    expect(fake.session(sessionId).status).toBe("expired");
    expect(synced).toEqual([`${sessionId}:offer_withdrawn`]);
  });
  it("expires a stale open session first, then creates (at most two rounds)", async () => {
    const { fake, service, synced } = setup([{ outcome: "expire_first", orderId: ORDER, sessionId: "cs_test_Stale" }, create]);
    fake.seedSession({ id: "cs_test_Stale" });
    expect((await service.startCheckout(input())).status).toBe("redirect");
    expect(fake.session("cs_test_Stale").status).toBe("expired");
    expect(synced[0]).toBe("cs_test_Stale:expire_first");
    const looping = setup([
      { outcome: "expire_first", orderId: ORDER, sessionId: "cs_test_Stale" },
      { outcome: "expire_first", orderId: ORDER, sessionId: "cs_test_Stale" },
      create,
    ]);
    looping.fake.seedSession({ id: "cs_test_Stale" });
    expect(await looping.service.startCheckout(input())).toEqual({ status: "in_progress", reason: "session_pending" });
  });
  it("an expiry that cannot be confirmed (network) never proceeds to a new creation", async () => {
    const { fake, service } = setup([{ outcome: "expire_first", orderId: ORDER, sessionId: "cs_test_Stale" }, create]);
    fake.seedSession({ id: "cs_test_Stale" });
    fake.inject("expireCheckoutSession", new PaymentProviderError("ambiguous", "network", null));
    expect(await service.startCheckout(input())).toEqual({ status: "in_progress", reason: "session_pending" });
    expect(fake.calls.createCheckoutSession ?? 0).toBe(0);
  });
});

describe("checkout service — 10-C.2 price registry", () => {
  it("a displayed price that is no longer the active version is never charged: nothing engaged, the new quote is returned", async () => {
    const { fake, repository, service } = setup(create);
    const stale = await service.startCheckout(input({ version: "pv:11111111-1111-4111-8111-000000000000", amountCents: 11_900 }));
    expect(stale).toEqual({ status: "price_changed", quote: { version: VERSION, amountCents: 11_900 } });
    expect(await service.startCheckout(input({ version: VERSION, amountCents: 12_900 }))).toEqual({ status: "price_changed", quote: { version: VERSION, amountCents: 11_900 } });
    expect(await service.startCheckout(input(null))).toEqual({ status: "price_changed", quote: { version: VERSION, amountCents: 11_900 } });
    expect(fake.totalCalls()).toBe(0);
    expect(repository.calls.filter((name) => name !== "readFamilyQuote")).toEqual([]);
  });
  it("rejects a malformed presented price without any call", async () => {
    const { fake, repository, service } = setup(create);
    for (const presented of [{ version: "x y", amountCents: 1 }, { version: VERSION, amountCents: 1.5 }, { version: VERSION, amountCents: -1 }]) {
      expect(await service.startCheckout(input(presented))).toEqual({ status: "refused", reason: "invalid_request" });
    }
    expect(fake.totalCalls() + repository.calls.length).toBe(0);
  });
  it("hands the database the exact registry snapshot and the presented price", async () => {
    const { service, begins } = setup(create);
    expect((await service.startCheckout(input())).status).toBe("redirect");
    expect(begins[0].presented).toEqual({ version: VERSION, amountCents: 11_900 });
    expect(begins[0].price).toEqual({ price_id: "price_Svc", product_id: "prod_Svc", unit_amount: 11_900, currency: "eur", tax_behavior: "inclusive", version: VERSION });
  });
  it("an engaged open session keeps its own snapshot: no Stripe price read, no registry snapshot", async () => {
    const order: FamilyQuote = { applicable: { ...ACTIVE, source: "order", version: "pv:55555555-5555-4555-8555-555555555555", amountCents: 9_900, stripePriceRef: null, stripeProductRef: null }, lastAttempt: null };
    const { fake, service, begins } = setup({ outcome: "reuse", orderId: ORDER, checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_Old" }, { readFamilyQuote: async () => order });
    expect((await service.startCheckout(input({ version: "pv:55555555-5555-4555-8555-555555555555", amountCents: 9_900 }))).status).toBe("redirect");
    expect(fake.calls.retrievePrice ?? 0).toBe(0);
    expect(begins[0].price).toBeNull();
  });
  it("the database's own late comparison wins (price changed between read and write)", async () => {
    const { service } = setup({ outcome: "price_changed", quote: { source: "registry", version: "pv:66666666-6666-4666-8666-666666666666", amountCents: 12_900, currency: "eur" } });
    expect(await service.startCheckout(input())).toEqual({ status: "price_changed", quote: { version: "pv:66666666-6666-4666-8666-666666666666", amountCents: 12_900 } });
  });
  it("no active price, or a memorial that is not the family's: unavailable / refused, without Stripe", async () => {
    const none = setup(create, { readFamilyQuote: async () => ({ applicable: null, lastAttempt: null }) });
    expect(await none.service.startCheckout(input())).toEqual({ status: "unavailable", reason: "price_unavailable" });
    const foreign = setup(create, { readFamilyQuote: async () => null });
    expect(await foreign.service.startCheckout(input())).toEqual({ status: "refused", reason: "not_owner" });
    expect(none.fake.totalCalls() + foreign.fake.totalCalls()).toBe(0);
  });
  it("Stripe designating another price (activation in flight, restored database) makes purchase unavailable", async () => {
    const { fake, service, repository } = setup(create);
    fake.addPrice({ id: "price_Next", productId: "prod_Svc", unitAmount: 12_900 }, "sim_svc_pointer");
    expect(await service.startCheckout(input())).toEqual({ status: "unavailable", reason: "price_mismatch" });
    expect(repository.calls).toEqual(["readFamilyQuote"]);
  });
  it("an unreachable pointer or database never guesses a price", async () => {
    const { fake, service } = setup(create);
    fake.inject("retrievePrice", new PaymentProviderError("temporary", "timeout"));
    expect(await service.startCheckout(input())).toEqual({ status: "unavailable", reason: "price_unavailable" });
    const db = setup(create, { readFamilyQuote: async () => { throw new CommerceRepositoryError("unavailable", "read_commerce_family_quote_v1"); } });
    expect(await db.service.startCheckout(input())).toEqual({ status: "unavailable", reason: "database" });
  });
});

describe("INFLUENCE-01 — code partenaire au départ", () => {
  const PARTNER = { code: "CAMILLE10", totalCents: 10_710 };
  it("programme fermé : la clé `partner` n'existe pas, le contrat v2 est inchangé", async () => {
    const { service, begins } = setup(create);
    await service.startCheckout(input());
    expect(begins[0]).not.toHaveProperty("partner");
  });
  it("présente le code et le total montrés à la base, seule juge", async () => {
    const { service, begins } = setup({ outcome: "refused", reason: "partner_offer_changed" });
    expect(await service.startCheckout({ ...input(), partner: PARTNER })).toEqual({ status: "refused", reason: "partner_offer_changed" });
    expect(begins[0].partner).toEqual(PARTNER);
  });
  it.each([{ code: "camille", totalCents: 1 }, { code: "CAMILLE10", totalCents: -1 }, { code: "CAMILLE10", totalCents: 1.5 }])("refuse une forme invalide sans rien écrire : %o", async (partner) => {
    const { service, repository, fake } = setup(create);
    expect(await service.startCheckout({ ...input(), partner })).toEqual({ status: "refused", reason: "partner_code_unavailable" });
    expect([repository.calls, fake.totalCalls()]).toEqual([[], 0]);
  });
  it("remise refusée par Stripe : la famille peut continuer sans code ; sans remise, le refus existant demeure", async () => {
    const withCode = setup({ ...create, createParams: { ...createParams(), discounts: [{ promotion_code: "promo_Off" }] } } as BeginCheckoutResult);
    expect(await withCode.service.startCheckout({ ...input(), partner: PARTNER })).toEqual({ status: "refused", reason: "partner_code_unavailable" });
    const without = setup(create);
    without.fake.inject("createCheckoutSession", new PaymentProviderError("definitive", "parameter_invalid", 400));
    expect(await without.service.startCheckout({ ...input(), partner: null })).toEqual({ status: "unavailable", reason: "provider_refused" });
  });
});
