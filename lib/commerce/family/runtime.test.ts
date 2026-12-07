import { beforeEach, describe, expect, it, vi } from "vitest";

const providerFactory = vi.fn();
const serviceClient = vi.fn(() => ({}));
vi.mock("@/lib/commerce/stripe/stripe-provider", () => ({ createStripeProvider: (...args: unknown[]) => providerFactory(...args) }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => serviceClient() }));

const { completeOfferAvailability, familyCommerceRuntime } = await import("./runtime");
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
  HERITAGE_CHECKOUT_PRICE_ID: "price_ConfigUnit",
  HERITAGE_CHECKOUT_PRODUCT_ID: "prod_ConfigUnit",
  NEXT_PUBLIC_SITE_URL: "https://heritage.test",
};

beforeEach(() => {
  providerFactory.mockReset();
  providerFactory.mockReturnValue({});
  serviceClient.mockClear();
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
    expect(Object.keys(runtime ?? {}).sort()).toEqual(["returnFromCheckout", "start", "status"]);
    expect(providerFactory).toHaveBeenCalledTimes(1);
  });

  it("does nothing during an unreleased Chef 11 recovery (no read, no Stripe call)", async () => {
    const recovering = { ...checkoutEnv, NODE_ENV: "production", HERITAGE_RECOVERY_INCIDENT: "incident-1" };
    const runtime = familyCommerceRuntime(recovering);
    await expect(runtime?.start("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222")).resolves.toEqual({ kind: "unavailable" });
    await expect(runtime?.returnFromCheckout("11111111-1111-4111-8111-111111111111", "cs_test_Abc")).resolves.toEqual({ kind: "unavailable" });
  });
});

describe("10-C.1-C — completeOfferAvailability : une seule source tarifaire", () => {
  it("Checkout closed: 10-B1 unchanged (provisional price, no purchase)", () => {
    expect(completeOfferAvailability({ HERITAGE_COMPLETE_OFFER_PRICE_CENTS: "9900" })).toEqual({
      acquisition: "unavailable",
      price: { amountMinor: 9900, currency: "EUR", taxIncluded: true, payment: "one_time" },
    });
    expect(completeOfferAvailability({})).toEqual({ acquisition: "unavailable", price: null });
  });

  it("Checkout open: the price shown IS the amount the service checks against Stripe before every session", () => {
    expect(completeOfferAvailability(checkoutEnv)).toEqual({
      acquisition: "checkout",
      price: { amountMinor: 11_900, currency: "EUR", taxIncluded: true, payment: "one_time" },
    });
    // The provisional display variable can no longer disagree with the billed price.
    expect(completeOfferAvailability({ ...checkoutEnv, HERITAGE_COMPLETE_OFFER_PRICE_CENTS: "4900" }).price?.amountMinor).toBe(11_900);
    expect(completeOfferAvailability({ ...checkoutEnv, HERITAGE_CHECKOUT_EXPECTED_AMOUNT: "12900" }).price?.amountMinor).toBe(12_900);
  });

  it("Checkout open but recovery not released: price kept, no purchase offered", () => {
    expect(completeOfferAvailability({ ...checkoutEnv, NODE_ENV: "production", HERITAGE_RECOVERY_INCIDENT: "incident-1" }).acquisition).toBe("unavailable");
  });

  it("builds no client to answer (display only)", () => {
    completeOfferAvailability(checkoutEnv);
    expect(providerFactory).not.toHaveBeenCalled();
    expect(serviceClient).not.toHaveBeenCalled();
  });
});
