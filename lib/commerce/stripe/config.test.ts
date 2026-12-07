import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const providerFactory = vi.fn();
const serviceClient = vi.fn(() => ({}));
vi.mock("./stripe-provider", () => ({ createStripeProvider: (...args: unknown[]) => providerFactory(...args) }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => serviceClient() }));

const { readCommerceCheckoutConfig, readCommerceReconcileConfig, readCommerceWebhookConfig } = await import("./config");
const { commerceCheckoutRuntime, commerceWebhookRuntime, resetCommerceReportsForTests, scheduledCommerceReconcile } = await import("./runtime");
const { POST } = await import("@/app/api/stripe/webhook/route");

const KEY = "rk_test_ConfigUnitOnly0000";
const WHSEC = "whsec_ConfigUnitOnly000000000";
const base = { HERITAGE_COMMERCE_ENVIRONMENT: "test", STRIPE_RESTRICTED_KEY: KEY };
const checkoutEnv = {
  ...base,
  HERITAGE_CHECKOUT: "enabled",
  HERITAGE_CHECKOUT_PRICE_ID: "price_ConfigUnit",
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
  it("refuses a key of the other environment, an identical previous secret, both price references", () => {
    expect(readCommerceReconcileConfig({ HERITAGE_COMMERCE_RECONCILE: "enabled", HERITAGE_COMMERCE_ENVIRONMENT: "live", STRIPE_RESTRICTED_KEY: KEY })).toEqual({ status: "incomplete", invalid: ["STRIPE_RESTRICTED_KEY"] });
    expect(readCommerceWebhookConfig({ ...base, HERITAGE_STRIPE_WEBHOOK: "enabled", STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_WEBHOOK_SECRET_PREVIOUS: WHSEC })).toEqual({ status: "incomplete", invalid: ["STRIPE_WEBHOOK_SECRET_PREVIOUS"] });
    const both = readCommerceCheckoutConfig({ ...checkoutEnv, HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY: "unit_key" });
    expect(both.status).toBe("incomplete");
    expect(readCommerceCheckoutConfig({ ...checkoutEnv, NEXT_PUBLIC_SITE_URL: "http://heritage.test" })).toEqual({ status: "incomplete", invalid: ["NEXT_PUBLIC_SITE_URL"] });
    expect(readCommerceCheckoutConfig({ ...checkoutEnv, HERITAGE_CHECKOUT_EXPECTED_AMOUNT: "119.00" })).toEqual({ status: "incomplete", invalid: ["HERITAGE_CHECKOUT_EXPECTED_AMOUNT"] });
  });
  it("defaults the expected amount to 11900 cents EUR, configurable server-side, and keeps only the origin", () => {
    const read = readCommerceCheckoutConfig(checkoutEnv);
    expect(read).toEqual({
      status: "configured",
      config: { environment: "test", restrictedKey: KEY, price: { priceId: "price_ConfigUnit" }, productId: "prod_ConfigUnit", expectedAmountCents: 11_900, siteOrigin: "https://heritage.test" },
    });
    const custom = readCommerceCheckoutConfig({ ...checkoutEnv, HERITAGE_CHECKOUT_PRICE_ID: undefined, HERITAGE_CHECKOUT_PRICE_LOOKUP_KEY: "unit_key", HERITAGE_CHECKOUT_EXPECTED_AMOUNT: "12900" });
    expect(custom.status === "configured" && custom.config).toMatchObject({ price: { lookupKey: "unit_key" }, expectedAmountCents: 12_900 });
  });
  it("R2/R3: reconciliation budget 20 s by default, 5 to 25 s; absence proof untrusted unless explicitly 'trusted'", () => {
    const env = { ...base, HERITAGE_COMMERCE_RECONCILE: "enabled" };
    expect(readCommerceReconcileConfig(env)).toEqual({ status: "configured", config: { environment: "test", restrictedKey: KEY, deadlineMs: 20_000, absenceProofTrusted: false } });
    expect(readCommerceReconcileConfig({ ...env, HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS: "25", HERITAGE_COMMERCE_ABSENCE_PROOF: "trusted" })).toMatchObject({ config: { deadlineMs: 25_000, absenceProofTrusted: true } });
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
