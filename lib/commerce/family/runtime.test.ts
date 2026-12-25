import { beforeEach, describe, expect, it, vi } from "vitest";

const providerFactory = vi.fn();
const rpc = vi.fn();
const serviceClient = vi.fn(() => ({ rpc }));
vi.mock("@/lib/commerce/stripe/stripe-provider", () => ({ createStripeProvider: (...args: unknown[]) => providerFactory(...args) }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => serviceClient() }));
const syncDeps = vi.fn();
vi.mock("@/lib/commerce/stripe/payment-sync", async (original) => {
  const actual = await original<typeof import("@/lib/commerce/stripe/payment-sync")>();
  return { ...actual, createPaymentSync: (deps: Parameters<typeof actual.createPaymentSync>[0]) => { syncDeps(deps); return actual.createPaymentSync(deps); } };
});

const { completeOfferAvailability, familyCommerceRuntime, resumePrice } = await import("./runtime");
const { resetCommerceReportsForTests } = await import("@/lib/commerce/stripe/runtime");

/**
 * Chef 10, 10-C.1-C — le parcours familial n'existe que derrière les
 * interrupteurs de 10-C.1-B ; le prix affiché a UNE source quand l'achat
 * est possible, celle que le service vérifie chez Stripe.
 */

const checkoutEnv = {
  HERITAGE_COMMERCE_ENVIRONMENT: "test",
  STRIPE_RESTRICTED_KEY: "rk_test_ConfigUnitOnly0000",
  HERITAGE_CHECKOUT: "enabled",
  HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY: "sim_config_pointer",
  HERITAGE_CHECKOUT_PRODUCT_ID: "prod_ConfigUnit",
  NEXT_PUBLIC_SITE_URL: "https://heritage.test",
};

beforeEach(() => {
  providerFactory.mockReset();
  providerFactory.mockReturnValue({});
  serviceClient.mockClear();
  rpc.mockReset();
  resetCommerceReportsForTests();
});

describe("10-C.1-C — familyCommerceRuntime : fermé par défaut", () => {
  it("does not exist without the Checkout switch: no Stripe client, no database client", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(familyCommerceRuntime({})).toBeNull();
    expect(familyCommerceRuntime({ ...checkoutEnv, HERITAGE_CHECKOUT: "true" })).toBeNull();
    expect(familyCommerceRuntime({ ...checkoutEnv, STRIPE_RESTRICTED_KEY: "sk_test_SecretKeysAreRefused0" })).toBeNull();
    expect(providerFactory).not.toHaveBeenCalled();
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("is assembled from the received engine when the Checkout configuration is complete", () => {
    const runtime = familyCommerceRuntime(checkoutEnv);
    expect(runtime).not.toBeNull();
    expect(Object.keys(runtime ?? {}).sort()).toEqual(["quote", "returnFromCheckout", "start", "status"]);
    expect(providerFactory).toHaveBeenCalledTimes(1);
  });

  it("R-2: Stripe sends the family back to the address it left from, where its session is", async () => {
    const VERSION_119 = { source: "registry", version: "pv:a", amount_cents: 11_900, currency: "eur", tax_behavior: "inclusive", stripe_price_ref: "price_A", stripe_product_ref: "prod_ConfigUnit" };
    const back = async (origin: string | null) => {
      rpc.mockReset();
      rpc.mockImplementation(async (name: string) => ({ data: name === "read_commerce_family_quote_v1" ? { outcome: "quote", applicable: VERSION_119, last_attempt: null } : null, error: null }));
      providerFactory.mockReturnValue({ retrievePrice: async () => ({ id: "price_A", active: true, currency: "eur", unitAmount: 11_900, type: "one_time", billingScheme: "per_unit", taxBehavior: "inclusive",
        product: "prod_ConfigUnit", productId: "prod_ConfigUnit", productActive: true, livemode: false, lookupKey: "sim_config_pointer", metadata: {} }) });
      await familyCommerceRuntime(checkoutEnv, origin)?.start("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", { version: "pv:a", amountMinor: 11_900 });
      const begun = rpc.mock.calls.find(([, args]) => args && "p_success_url" in args)?.[1];
      return [begun?.p_success_url, begun?.p_cancel_url];
    };
    const from = (site: string) => [`${site}/owner/commerce/retour?session_id={CHECKOUT_SESSION_ID}`, `${site}/owner/commerce/annule?memorial=22222222-2222-4222-8222-222222222222`];
    expect(await back("https://app.heritage.test")).toEqual(from("https://app.heritage.test"));
    for (const unsafe of [null, "", "http://heritage.test", "javascript:alert(1)"]) expect(await back(unsafe)).toEqual(from("https://heritage.test"));
  });

  it("R-2: the browser return journals a grant like the webhook does; journal unwritable: the grant is never taken for proven", async () => {
    syncDeps.mockClear();
    familyCommerceRuntime(checkoutEnv);
    expect(syncDeps.mock.lastCall![0].afterGrant).toBeUndefined();
    familyCommerceRuntime({ ...checkoutEnv, HERITAGE_PREMIUM_JOURNAL: "enabled" });
    await expect(syncDeps.mock.lastCall![0].afterGrant("cs_test_Abc")).resolves.toBe(false);
  });

  it("does nothing during an unreleased Chef 11 recovery (no read, no Stripe call)", async () => {
    const recovering = { ...checkoutEnv, NODE_ENV: "production", HERITAGE_RECOVERY_INCIDENT: "incident-1" };
    const runtime = familyCommerceRuntime(recovering);
    await expect(runtime?.start("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", null)).resolves.toEqual({ kind: "unavailable" });
    await expect(runtime?.returnFromCheckout("11111111-1111-4111-8111-111111111111", "cs_test_Abc")).resolves.toEqual({ kind: "unavailable" });
  });
});

const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMORIAL = "22222222-2222-4222-8222-222222222222";
const VERSION = "pv:44444444-4444-4444-8444-444444444444";
const REGISTRY = {
  outcome: "quote",
  applicable: { source: "registry", version: VERSION, amount_cents: 11_900, currency: "eur", tax_behavior: "inclusive", stripe_price_ref: "price_Hidden", stripe_product_ref: "prod_Hidden" },
  last_attempt: null,
};

describe("10-C.2 — completeOfferAvailability : le registre, seule source tarifaire", () => {
  it("Checkout closed: no price at all (the 10-B1 provisional variable is retired), no client built", async () => {
    await expect(completeOfferAvailability(OWNER, MEMORIAL, { HERITAGE_COMPLETE_OFFER_PRICE_CENTS: "9900" })).resolves.toEqual({ acquisition: "unavailable", price: null });
    await expect(completeOfferAvailability(OWNER, MEMORIAL, {})).resolves.toEqual({ acquisition: "unavailable", price: null });
    expect(serviceClient).not.toHaveBeenCalled();
  });

  it("the retired price variables make the Checkout configuration incomplete (fail closed)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    for (const name of ["HERITAGE_CHECKOUT_PRICE_ID", "HERITAGE_CHECKOUT_EXPECTED_AMOUNT", "HERITAGE_COMPLETE_OFFER_PRICE_CENTS"]) {
      await expect(completeOfferAvailability(OWNER, MEMORIAL, { ...checkoutEnv, [name]: "12900" })).resolves.toEqual({ acquisition: "unavailable", price: null });
    }
  });

  it("Checkout open: the price shown is the active registry version, with its version, read in SQL only", async () => {
    rpc.mockResolvedValue({ data: REGISTRY, error: null });
    await expect(completeOfferAvailability(OWNER, MEMORIAL, checkoutEnv)).resolves.toEqual({
      acquisition: "checkout",
      price: { version: VERSION, amountMinor: 11_900, currency: "EUR", taxIncluded: true, payment: "one_time" },
    });
    expect(rpc).toHaveBeenCalledWith("read_commerce_family_quote_v1", { p_environment: "test", p_owner_id: OWNER, p_memorial_id: MEMORIAL });
    // Building the Stripe client is not a call: no Stripe request is made for a display.
    expect(providerFactory.mock.results.every(({ value }) => Object.keys(value as object).length === 0)).toBe(true);
  });

  it("an engaged open session shows ITS snapshot (the price the family will pay)", async () => {
    rpc.mockResolvedValue({ data: { ...REGISTRY, applicable: { source: "order", version: "pv:old", amount_cents: 9_900, currency: "eur", tax_behavior: "inclusive" } }, error: null });
    expect((await completeOfferAvailability(OWNER, MEMORIAL, checkoutEnv)).price).toMatchObject({ version: "pv:old", amountMinor: 9_900 });
  });

  it("no active price, a database error or an unreleased recovery: no price, no purchase", async () => {
    rpc.mockResolvedValue({ data: { outcome: "quote", applicable: null, last_attempt: null }, error: null });
    await expect(completeOfferAvailability(OWNER, MEMORIAL, checkoutEnv)).resolves.toEqual({ acquisition: "unavailable", price: null });
    rpc.mockResolvedValue({ data: null, error: { code: "XX000" } });
    await expect(completeOfferAvailability(OWNER, MEMORIAL, checkoutEnv)).resolves.toEqual({ acquisition: "unavailable", price: null });
    rpc.mockResolvedValue({ data: REGISTRY, error: null });
    await expect(completeOfferAvailability(OWNER, MEMORIAL, { ...checkoutEnv, NODE_ENV: "production", HERITAGE_RECOVERY_INCIDENT: "incident-1" })).resolves.toEqual({ acquisition: "unavailable", price: null });
  });

  it("resume price: the last attempt first, else the applicable one; failures show none", async () => {
    const runtime = familyCommerceRuntime(checkoutEnv)!;
    rpc.mockResolvedValue({ data: { ...REGISTRY, last_attempt: { version: "pv:old", amount_cents: 9_900, currency: "eur" } }, error: null });
    await expect(resumePrice(runtime, OWNER, MEMORIAL)).resolves.toEqual({ version: "pv:old", amountMinor: 9_900 });
    rpc.mockResolvedValue({ data: REGISTRY, error: null });
    await expect(resumePrice(runtime, OWNER, MEMORIAL)).resolves.toEqual({ version: VERSION, amountMinor: 11_900 });
    rpc.mockRejectedValue(new Error("down"));
    await expect(resumePrice(runtime, OWNER, MEMORIAL)).resolves.toBeNull();
  });
});
