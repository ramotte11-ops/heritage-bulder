import { describe, expect, it } from "vitest";
import type { AbsenceInventory, ClaimedOrder, CommerceRepository, OrderTimeline } from "./commerce-repository";
import { FakeStripe } from "./fake-provider";
import { PaymentProviderError } from "./provider";
import { DEFAULT_RECONCILE_LIMITS, budgetedProvider, runCommerceReconcile } from "./reconcile";
import { stubRepository } from "./test-repository";

const ORDER = "33333333-3333-4333-8333-333333333333";
const NOW_MS = 1_796_100_000_000;
const NOW = NOW_MS / 1000;

const unknownOrder: ClaimedOrder = { orderId: ORDER, memorialId: "m", paymentState: "unknown", checkoutSessionId: null, memorialDeleted: false, replayOpen: false, mustExpire: false, attempts: 1 };
const timeline: OrderTimeline = {
  paymentState: "unknown",
  checkoutSessionId: null,
  createStartedAt: new Date(NOW_MS - 3 * 3600_000).toISOString(),
  lastCreateAttemptAt: new Date(NOW_MS - 3 * 3600_000).toISOString(),
  requestedExpiresAt: new Date(NOW_MS - 3600_000).toISOString(),
  replayDeadline: new Date(NOW_MS - 2 * 3600_000).toISOString(),
};

function setup(order: ClaimedOrder = unknownOrder, overrides: Partial<CommerceRepository> = {}) {
  const fake = new FakeStripe({ nowSeconds: NOW });
  const proofs: AbsenceInventory[] = [];
  const applied: string[] = [];
  const repository = stubRepository({
    claimOrders: async () => [order],
    readOrderTimeline: async () => timeline,
    resolveAbsent: async (_id, proof) => (proofs.push(proof), { outcome: proof.complete ? "absent" : "insufficient_proof" }),
    applySession: async (payload, cause) => (applied.push(`${payload.id}:${cause}`), { outcome: "applied", paymentState: "open", grantState: "pending" }),
    claimEvents: async () => [],
    claimOrphans: async () => [],
    markUnknown: async () => ({ outcome: "unknown" }),
    ...overrides,
  });
  const run = (limits = {}) => runCommerceReconcile({ provider: fake, repository, environment: "test", now: () => NOW_MS }, { ...DEFAULT_RECONCILE_LIMITS, ...limits });
  return { fake, repository, proofs, applied, run };
}

describe("budgeted provider", () => {
  it("wraps the methods of a CLASS instance (prototype methods), and stops at the budget", async () => {
    const fake = new FakeStripe({ nowSeconds: NOW });
    fake.addPrice({ id: "price_B", productId: "prod_B" });
    const { provider, exhausted } = budgetedProvider(fake, 1);
    await expect(provider.retrievePrice({ priceId: "price_B" })).resolves.toMatchObject({ id: "price_B" });
    await expect(provider.retrievePrice({ priceId: "price_B" })).rejects.toMatchObject({ kind: "temporary", code: "budget_exhausted" });
    expect(exhausted()).toBe(true);
    expect(fake.totalCalls()).toBe(1);
  });
});

describe("reconciliation (B6)", () => {
  it("proves absence only with a complete inventory over the closed window", async () => {
    const { proofs, run } = setup();
    const summary = await run();
    expect(summary.absenceProven).toBe(1);
    expect(proofs[0]).toMatchObject({ complete: true, matched: 0, created_to: new Date(NOW_MS).toISOString(), created_from: new Date(Date.parse(timeline.createStartedAt) - 6 * 60_000).toISOString() });
  });
  it.each([
    ["truncated (page limit)", { inventoryPages: 1 }, 150, null],
    ["network error", {}, 0, new PaymentProviderError("ambiguous", "network", null)],
    ["rate limited", {}, 0, new PaymentProviderError("temporary", "rate_limited", 429)],
  ] as const)("never proves absence when the inventory is incomplete: %s", async (_label, limits, noise, error) => {
    const { fake, proofs, run } = setup();
    for (let i = 0; i < noise; i += 1) fake.seedSession({ clientReferenceId: `other-${i}`, created: NOW - 600 });
    if (error) fake.inject("listCheckoutSessions", error);
    const summary = await run(limits);
    expect(summary.absenceProven).toBe(0);
    expect(proofs.every((proof) => !proof.complete)).toBe(true);
  });
  it("applies a session found late (and every session of a contradictory inventory), never an absence proof", async () => {
    const { fake, proofs, applied, run } = setup();
    const a = fake.seedSession({ clientReferenceId: ORDER, created: NOW - 900 });
    const b = fake.seedSession({ clientReferenceId: "x", metadata: { heritage_order_id: ORDER }, created: NOW - 800 });
    await run();
    expect(proofs).toEqual([]);
    expect(applied).toEqual([`${a}:inventory`, `${b}:inventory`]);
  });
  it("waits until the inventory window is closed after the last attempt", async () => {
    const { proofs, repository, run } = setup(unknownOrder, { readOrderTimeline: async () => ({ ...timeline, lastCreateAttemptAt: new Date(NOW_MS - 60_000).toISOString() }) });
    await run();
    expect(proofs).toEqual([]);
    expect(repository.calls).not.toContain("resolveAbsent");
  });
  it("replays inside the window; a failed replay proves nothing", async () => {
    const { fake, repository, run } = setup({ ...unknownOrder, replayOpen: true }, { beginReplay: async () => ({ outcome: "replay", idempotencyKey: "k", createParams: { mode: "payment" } }) });
    fake.inject("createCheckoutSession", new PaymentProviderError("definitive", "parameter_invalid", 400));
    const summary = await run();
    expect(summary.replayed).toBe(1);
    expect(repository.calls).not.toContain("markCreateFailed");
    expect(repository.calls).not.toContain("resolveAbsent");
    expect(repository.calls).not.toContain("recordSession");
  });
  it("expires an open session flagged must_expire, then re-reads it", async () => {
    const { fake, applied, run } = setup({ ...unknownOrder, paymentState: "open", checkoutSessionId: "cs_test_Flag", mustExpire: true });
    fake.seedSession({ id: "cs_test_Flag", expiresAt: NOW + 3600 });
    const summary = await run();
    expect(summary.expired).toBe(1);
    expect(fake.session("cs_test_Flag").status).toBe("expired");
    expect(applied).toEqual(["cs_test_Flag:reconcile"]);
  });
  it("stops at the provider budget: no unbounded network loop", async () => {
    const { fake, run } = setup();
    for (let i = 0; i < 1000; i += 1) fake.seedSession({ clientReferenceId: `other-${i}`, created: NOW - 600 });
    const summary = await run({ providerCalls: 3, inventoryPages: 100 });
    expect(fake.calls.listCheckoutSessions).toBe(3);
    expect(summary.budgetExhausted).toBe(true);
    expect(summary.absenceProven).toBe(0);
  });
  it("marks a stale creating order uncertain, never failed", async () => {
    const { repository, run } = setup({ ...unknownOrder, paymentState: "creating" });
    await run();
    expect(repository.calls).toContain("markUnknown");
  });
});
