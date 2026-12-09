import { describe, expect, it, vi } from "vitest";
import { COMMERCE_READ_CAPABILITY, createCommerceAdminReads, type AdminRpcClient, type CommerceAdminContext } from "./admin-reads";

const ADMIN: CommerceAdminContext = { adminAuthUserId: "11111111-2222-4333-8444-555555555555", capabilities: [COMMERCE_READ_CAPABILITY] };
const PERIOD = { from: "2021-03-10T00:00:00Z", to: "2021-03-11T00:00:00Z" };
const ORDER = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

function setup(opts: { traffic?: boolean; data?: unknown; error?: { code?: string } | null; throws?: boolean } = {}) {
  const rpc = vi.fn(async (...call: [string, Record<string, unknown>]) => {
    void call;
    if (opts.throws) throw new Error("network down: secret detail");
    return { data: opts.data === undefined ? { outcome: "ok", items: [] } : opts.data, error: opts.error ?? null };
  });
  const client: AdminRpcClient = { rpc };
  const reads = createCommerceAdminReads({
    client,
    environment: "test",
    trafficAllowed: () => opts.traffic ?? true,
  });
  return { reads, rpc };
}

describe("10-C.1-K admin commerce reads — deny by default", () => {
  it("refuses without context, with a malformed identity, or without the commerce.read capability, before any database call", async () => {
    const { reads, rpc } = setup();
    expect(await reads.summary(null, PERIOD)).toEqual({ status: "denied" });
    expect(await reads.summary({ adminAuthUserId: "not-a-uuid", capabilities: [COMMERCE_READ_CAPABILITY] }, PERIOD)).toEqual({ status: "denied" });
    expect(await reads.listOrders({ adminAuthUserId: ADMIN.adminAuthUserId, capabilities: ["commerce.write"] }, PERIOD)).toEqual({ status: "denied" });
    expect(await reads.currentPrice({ adminAuthUserId: ADMIN.adminAuthUserId, capabilities: [] })).toEqual({ status: "denied" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reads nothing while the Chef 11 restore barrier is closed", async () => {
    const { reads, rpc } = setup({ traffic: false });
    expect(await reads.listPayments(ADMIN, PERIOD)).toEqual({ status: "recovery_locked" });
    expect(await reads.currentPrice(ADMIN)).toEqual({ status: "recovery_locked" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("10-C.1-K admin commerce reads — strict validation", () => {
  it.each([
    [{ from: "2021-03-11T00:00:00Z", to: "2021-03-10T00:00:00Z" }, "period"],
    [{ from: "2021-03-10", to: "2021-03-11T00:00:00Z" }, "period"],
    [{ from: "2021-03-10T00:00:00", to: "2021-03-11T00:00:00Z" }, "period"],
    [{ from: "2021-01-01T00:00:00Z", to: "2022-01-02T00:00:01Z" }, "period_too_long"],
  ])("rejects the period %j (%s)", async (p, field) => {
    const { reads, rpc } = setup();
    expect(await reads.summary(ADMIN, p)).toEqual({ status: "invalid", field });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("accepts exactly 8784 hours, sends the server environment, never the caller's", async () => {
    const { reads, rpc } = setup();
    const r = await reads.summary(ADMIN, { from: "2021-01-01T00:00:00Z", to: "2022-01-02T00:00:00Z" });
    expect(r.status).toBe("ok");
    expect(rpc).toHaveBeenCalledWith("read_commerce_admin_summary_v1", { p_environment: "test", p_from: "2021-01-01T00:00:00Z", p_to: "2022-01-02T00:00:00Z" });
  });

  it("rejects bad limits, half cursors, unknown enum values and free-text searches", async () => {
    const { reads, rpc } = setup();
    expect(await reads.listOrders(ADMIN, { ...PERIOD, limit: 0 })).toEqual({ status: "invalid", field: "limit" });
    expect(await reads.listOrders(ADMIN, { ...PERIOD, limit: 101 })).toEqual({ status: "invalid", field: "limit" });
    expect(await reads.listOrders(ADMIN, { ...PERIOD, limit: 2.5 })).toEqual({ status: "invalid", field: "limit" });
    expect(await reads.listOrders(ADMIN, { ...PERIOD, cursor: { after: "x", afterId: ORDER } })).toEqual({ status: "invalid", field: "cursor" });
    expect(await reads.listOrders(ADMIN, { ...PERIOD, paymentState: "PAID" as never })).toEqual({ status: "invalid", field: "paymentState" });
    expect(await reads.listOrders(ADMIN, { ...PERIOD, search: "dupont" })).toEqual({ status: "invalid", field: "search" });
    expect(await reads.listOrders(ADMIN, { ...PERIOD, search: "x' or 1=1 --" })).toEqual({ status: "invalid", field: "search" });
    expect(await reads.listPayments(ADMIN, { ...PERIOD, currency: "EUR" })).toEqual({ status: "invalid", field: "currency" });
    expect(await reads.listPayments(ADMIN, { ...PERIOD, role: "refund" as never })).toEqual({ status: "invalid", field: "role" });
    expect(await reads.listPayments(ADMIN, { ...PERIOD, search: "cs_test_abc" })).toEqual({ status: "invalid", field: "search" });
    expect(await reads.listIncidents(ADMIN, { ...PERIOD, incidentType: "fraud" as never })).toEqual({ status: "invalid", field: "incidentType" });
    expect(await reads.listIncidents(ADMIN, { ...PERIOD, priority: "P0" as never })).toEqual({ status: "invalid", field: "priority" });
    expect(await reads.orderSheet(ADMIN, "CMD-123")).toEqual({ status: "invalid", field: "orderId" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("maps filters and the keyset cursor to the SQL contract, dropping absent filters", async () => {
    const { reads, rpc } = setup();
    await reads.listOrders(ADMIN, { ...PERIOD, limit: 3, paymentState: "paid", hasOpenIncident: true, search: " CMD-0123456789ab ", cursor: { after: "2021-03-10T10:05:00+00:00", afterId: ORDER } });
    expect(rpc).toHaveBeenLastCalledWith("list_commerce_orders_admin_v1", {
      p_environment: "test", p_from: PERIOD.from, p_to: PERIOD.to, p_limit: 3, p_after_created_at: "2021-03-10T10:05:00+00:00",
      p_after_id: ORDER, p_payment_state: "paid", p_has_open_incident: true, p_search: "CMD-0123456789ab",
    });
    await reads.listPayments(ADMIN, { ...PERIOD, role: "orphan", currency: "usd", reconciliation: "orphan_unreconciled" });
    expect(rpc).toHaveBeenLastCalledWith("list_commerce_payments_admin_v1", {
      p_environment: "test", p_from: PERIOD.from, p_to: PERIOD.to, p_limit: 50, p_role: "orphan", p_currency: "usd", p_reconciliation: "orphan_unreconciled",
    });
    await reads.listIncidents(ADMIN, { ...PERIOD, state: "active", priority: "P1" });
    expect(rpc).toHaveBeenLastCalledWith("list_commerce_incidents_admin_v1", {
      p_environment: "test", p_from: PERIOD.from, p_to: PERIOD.to, p_limit: 50, p_priority: "P1", p_state: "active",
    });
  });
});

describe("10-C.1-K admin commerce reads — responses", () => {
  it("passes the SQL answer through and maps not_found", async () => {
    expect(await setup({ data: { outcome: "ok", items: [{ order_id: ORDER }] } }).reads.listOrders(ADMIN, PERIOD))
      .toEqual({ status: "ok", data: { outcome: "ok", items: [{ order_id: ORDER }] } });
    expect(await setup({ data: { outcome: "not_found" } }).reads.orderSheet(ADMIN, ORDER)).toEqual({ status: "not_found" });
  });

  it("never leaks a database error: 22023 is 'invalid', anything else 'unavailable'", async () => {
    expect(await setup({ data: null, error: { code: "22023" } }).reads.summary(ADMIN, PERIOD)).toEqual({ status: "invalid", field: "parameters" });
    expect(await setup({ data: null, error: { code: "HC403" } }).reads.summary(ADMIN, PERIOD)).toEqual({ status: "unavailable" });
    expect(await setup({ throws: true }).reads.summary(ADMIN, PERIOD)).toEqual({ status: "unavailable" });
    expect(await setup({ data: [1, 2] }).reads.summary(ADMIN, PERIOD)).toEqual({ status: "unavailable" });
  });

  it("current price comes from the active registry version only (10-C.2), without any Stripe identifier", async () => {
    const ACTIVE = {
      outcome: "active", version_id: ORDER, version_key: `pv:${ORDER}`, amount_cents: 11_900, currency: "eur", tax_behavior: "inclusive",
      stripe_price_ref: "price_FakeHidden", stripe_product_ref: "prod_FakeHidden", activated_at: "2026-12-08T10:00:00+00:00",
    };
    const { reads, rpc } = setup({ data: ACTIVE });
    const r = await reads.currentPrice(ADMIN);
    expect(r).toEqual({
      status: "ok",
      data: { source: "price_registry", version: `pv:${ORDER}`, amountMinor: 11_900, activatedAt: "2026-12-08T10:00:00+00:00", currency: "EUR", taxIncluded: true, payment: "one_time" },
    });
    expect(JSON.stringify(r)).not.toMatch(/price_[A-Z]|prod_|rk_|sk_|FakeHidden/);
    expect(rpc).toHaveBeenCalledWith("read_commerce_active_price_v1", { p_environment: "test" });
    expect(await setup({ data: { outcome: "none", engaged: false } }).reads.currentPrice(ADMIN)).toEqual({ status: "not_configured" });
    expect(await setup({ data: { ...ACTIVE, amount_cents: 119.5 } }).reads.currentPrice(ADMIN)).toEqual({ status: "unavailable" });
    expect(await setup({ data: null, error: { code: "HC403" } }).reads.currentPrice(ADMIN)).toEqual({ status: "unavailable" });
    expect(await setup({ throws: true }).reads.currentPrice(ADMIN)).toEqual({ status: "unavailable" });
  });
});
