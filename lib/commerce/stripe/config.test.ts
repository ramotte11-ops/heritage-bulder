import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const providerFactory = vi.fn();
const serviceClient = vi.fn(() => ({}));
vi.mock("./stripe-provider", () => ({ createStripeProvider: (...args: unknown[]) => providerFactory(...args) }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => serviceClient() }));

const { readCommerceCheckoutConfig, readCommercePricingConfig, readCommerceReconcileConfig, readCommerceWebhookConfig, RETIRED_PRICE_VARIABLES } = await import("./config");
const { commerceCheckoutRuntime, commerceWebhookRuntime, resetCommerceReportsForTests, scheduledCommerceReconcile } = await import("./runtime");
const { POST } = await import("@/app/api/stripe/webhook/route");

const KEY = "rk_test_ConfigUnitOnly0000";
const WHSEC = "whsec_ConfigUnitOnly000000000";
const base = { HERITAGE_COMMERCE_ENVIRONMENT: "test", STRIPE_RESTRICTED_KEY: KEY };
const checkoutEnv = {
  ...base,
  HERITAGE_CHECKOUT: "enabled",
  HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY: "sim_config_pointer",
  HERITAGE_CHECKOUT_PRODUCT_ID: "prod_ConfigUnit",
  NEXT_PUBLIC_SITE_URL: "https://heritage.test/path",
};

beforeEach(() => {
  providerFactory.mockReset();
  providerFactory.mockReturnValue({});
  serviceClient.mockClear();
  resetCommerceReportsForTests();
});
afterEach(() => vi.restoreAllMocks());

describe("commerce configuration — closed by default", () => {
  it("is disabled without its explicit switch, whatever else is set", () => {
    expect(readCommerceWebhookConfig({ ...base, STRIPE_WEBHOOK_SECRET: WHSEC })).toEqual({ status: "disabled" });
    expect(readCommerceCheckoutConfig({ ...checkoutEnv, HERITAGE_CHECKOUT: "true" })).toEqual({ status: "disabled" });
    expect(readCommerceReconcileConfig(base)).toEqual({ status: "disabled" });
  });
  it("builds no Stripe client and makes no provider call while disabled", async () => {
    expect(commerceWebhookRuntime({})).toBeNull();
    expect(commerceCheckoutRuntime({ ...checkoutEnv, HERITAGE_CHECKOUT: undefined })).toBeNull();
    expect(await scheduledCommerceReconcile({})).toEqual({ status: "disabled" });
    expect(providerFactory).not.toHaveBeenCalled();
    expect(serviceClient).not.toHaveBeenCalled();
  });
  it("the webhook route answers 503 without reading the body when disabled", async () => {
    const response = await POST(new Request("https://heritage.test/api/stripe/webhook", { method: "POST", body: "{}" }));
    expect(response.status).toBe(503);
  });
  it("reports incomplete configuration by NAME only, once, and stays closed", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = { HERITAGE_STRIPE_WEBHOOK: "enabled", HERITAGE_COMMERCE_ENVIRONMENT: "test", STRIPE_RESTRICTED_KEY: "rk_live_ConfigUnitOnly0000", STRIPE_WEBHOOK_SECRET: "not-a-secret-value" };
    expect(commerceWebhookRuntime(env)).toBeNull();
    expect(commerceWebhookRuntime(env)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(JSON.parse(line)).toEqual({ event: "commerce_config_incomplete", mechanism: "webhook", invalid: ["STRIPE_RESTRICTED_KEY", "STRIPE_WEBHOOK_SECRET"] });
    expect(line).not.toContain("rk_live");
    expect(line).not.toContain("not-a-secret-value");
    expect(providerFactory).not.toHaveBeenCalled();
  });
  it("refuses a key of the other environment, an identical previous secret, any retired price variable", () => {
    expect(readCommerceReconcileConfig({ HERITAGE_COMMERCE_RECONCILE: "enabled", HERITAGE_COMMERCE_ENVIRONMENT: "live", STRIPE_RESTRICTED_KEY: KEY })).toEqual({ status: "incomplete", invalid: ["STRIPE_RESTRICTED_KEY"] });
    expect(readCommerceWebhookConfig({ ...base, HERITAGE_STRIPE_WEBHOOK: "enabled", STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_WEBHOOK_SECRET_PREVIOUS: WHSEC })).toEqual({ status: "incomplete", invalid: ["STRIPE_WEBHOOK_SECRET_PREVIOUS"] });
    expect(readCommerceCheckoutConfig({ ...checkoutEnv, NEXT_PUBLIC_SITE_URL: "http://heritage.test" })).toEqual({ status: "incomplete", invalid: ["NEXT_PUBLIC_SITE_URL"] });
    // 10-C.2 — no amount and no fixed price id in configuration any more: present = fail closed.
    expect(RETIRED_PRICE_VARIABLES).toEqual(["HERITAGE_CHECKOUT_PRICE_ID", "HERITAGE_CHECKOUT_EXPECTED_AMOUNT", "HERITAGE_COMPLETE_OFFER_PRICE_CENTS"]);
    for (const name of RETIRED_PRICE_VARIABLES) {
      expect(readCommerceCheckoutConfig({ ...checkoutEnv, [name]: "12900" })).toEqual({ status: "incomplete", invalid: [name] });
    }
    // The pointer is required, well formed, and never a per-version registry key.
    for (const bad of [undefined, "", "has space", "heritage_pv_0123", "x".repeat(201)]) {
      expect(readCommerceCheckoutConfig({ ...checkoutEnv, HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY: bad })).toEqual({ status: "incomplete", invalid: ["HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY"] });
    }
  });
  it("10-C.2: carries no amount at all — only the product and the pointer that designates the current price — and keeps only the origin", () => {
    const read = readCommerceCheckoutConfig(checkoutEnv);
    expect(read).toEqual({
      status: "configured",
      config: { environment: "test", restrictedKey: KEY, productId: "prod_ConfigUnit", pointerLookupKey: "sim_config_pointer", siteOrigin: "https://heritage.test" },
    });
  });
  it("10-C.2: price management has its own switch, closed by default, independent of Checkout", () => {
    const pricingEnv = { ...base, HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY: "sim_config_pointer", HERITAGE_CHECKOUT_PRODUCT_ID: "prod_ConfigUnit" };
    expect(readCommercePricingConfig(pricingEnv)).toEqual({ status: "disabled" });
    expect(readCommercePricingConfig({ ...pricingEnv, HERITAGE_COMMERCE_PRICING: "true" })).toEqual({ status: "disabled" });
    expect(readCommercePricingConfig({ ...pricingEnv, HERITAGE_COMMERCE_PRICING: "enabled" })).toEqual({
      status: "configured",
      config: { environment: "test", restrictedKey: KEY, productId: "prod_ConfigUnit", pointerLookupKey: "sim_config_pointer" },
    });
    expect(readCommercePricingConfig({ ...pricingEnv, HERITAGE_COMMERCE_PRICING: "enabled", HERITAGE_CHECKOUT_EXPECTED_AMOUNT: "12900" })).toEqual({ status: "incomplete", invalid: ["HERITAGE_CHECKOUT_EXPECTED_AMOUNT"] });
    expect(readCommercePricingConfig({ ...pricingEnv, HERITAGE_COMMERCE_PRICING: "enabled", HERITAGE_COMMERCE_ENVIRONMENT: "live" })).toEqual({ status: "incomplete", invalid: ["STRIPE_RESTRICTED_KEY"] });
  });
  it("R2/R3: reconciliation budget 20 s by default, 5 to 25 s; absence proof untrusted unless explicitly 'trusted'", () => {
    const env = { ...base, HERITAGE_COMMERCE_RECONCILE: "enabled" };
    expect(readCommerceReconcileConfig(env)).toEqual({ status: "configured", config: { environment: "test", restrictedKey: KEY, deadlineMs: 11_000, absenceProofTrusted: false } });
    expect(readCommerceReconcileConfig({ ...env, HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS: "25", HERITAGE_COMMERCE_ABSENCE_PROOF: "trusted" })).toMatchObject({ config: { deadlineMs: 11_000, absenceProofTrusted: true } });
    expect(readCommerceReconcileConfig({ ...env, HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS: "8" })).toMatchObject({ config: { deadlineMs: 8_000 } });
    for (const bad of ["4", "26", "30", "20.5", "x"]) {
      expect(readCommerceReconcileConfig({ ...env, HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS: bad })).toEqual({ status: "incomplete", invalid: ["HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS"] });
    }
    expect(readCommerceReconcileConfig({ ...env, HERITAGE_COMMERCE_ABSENCE_PROOF: "true" })).toEqual({ status: "incomplete", invalid: ["HERITAGE_COMMERCE_ABSENCE_PROOF"] });
  });
  it("10-C.1-I: the scheduled reconciliation stays locked during a Chef 11 recovery (no signed release): no client, no call", async () => {
    const env = { ...base, HERITAGE_COMMERCE_RECONCILE: "enabled" };
    expect(await scheduledCommerceReconcile({ ...env, HERITAGE_RECOVERY_INCIDENT: "11111111-1111-4111-8111-111111111111" })).toEqual({ status: "recovery_locked" });
    expect(await scheduledCommerceReconcile({ ...env, CONTEXT: "production" })).toEqual({ status: "recovery_locked" });
    expect(providerFactory).not.toHaveBeenCalled();
    expect(serviceClient).not.toHaveBeenCalled();
  });
  it("builds the runtime only when configured and enabled", () => {
    expect(commerceCheckoutRuntime(checkoutEnv)).not.toBeNull();
    expect(providerFactory).toHaveBeenCalledWith({ apiKey: KEY });
    expect(commerceWebhookRuntime({ ...base, HERITAGE_STRIPE_WEBHOOK: "enabled", STRIPE_WEBHOOK_SECRET: WHSEC })).not.toBeNull();
  });
});
