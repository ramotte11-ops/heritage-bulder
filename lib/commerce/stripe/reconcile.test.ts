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
    expect(proofs[0]).toMatchObject({ complete: true, matched: 0, created_to: new Date(NOW_MS - 5 * 60_000).toISOString(), created_from: new Date(Date.parse(timeline.createStartedAt) - 6 * 60_000).toISOString() });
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
  it.each([
    ["consistent", {}, true],
    ["other environment", { livemode: true }, false],
    ["other environment reference", { id: "cs_live_Wrong" }, false],
    ["invalid reference", { id: "invalid" }, false],
    ["other origin", { url: "https://checkout.stripe.com.example.test/pay" }, false],
    ["other order", { clientReferenceId: "other" }, false],
    ["other expiry", { expiresAt: NOW + 7200 }, false],
  ] as const)("replays and records only a coherent session: %s", async (_label, change, accepted) => {
    const expiresAt = NOW + 3600;
    const { fake, repository, run } = setup({ ...unknownOrder, replayOpen: true }, {
      beginReplay: async () => ({
        outcome: "replay", idempotencyKey: "stored-key",
        createParams: { client_reference_id: ORDER, expires_at: expiresAt },
      }),
      recordSession: async () => ({ outcome: "recorded" }),
    });
    fake.createCheckoutSession = async () => ({
      id: "cs_test_Replayed", url: "https://checkout.stripe.com/c/pay/cs_test_Replayed",
      clientReferenceId: ORDER, expiresAt, livemode: false, ...change,
    });
    expect((await run()).replayed).toBe(1);
    expect(repository.calls.includes("recordSession")).toBe(accepted);
    expect(repository.calls).not.toContain("markCreateFailed");
    expect(repository.calls).not.toContain("resolveAbsent");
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

// ---------------------------------------------------------------------------
// 10-C.1-B-R1
// ---------------------------------------------------------------------------
function harness(options: { environment?: "test" | "live"; trusted?: boolean; orders?: ClaimedOrder[]; overrides?: Partial<CommerceRepository>; clockMs?: { value: number } } = {}) {
  const environment = options.environment ?? "test";
  const fake = new FakeStripe({ nowSeconds: NOW, livemode: environment === "live" });
  const clockMs = options.clockMs ?? { value: NOW_MS };
  const proofs: AbsenceInventory[] = [];
  const applied: string[] = [];
  const finished: string[] = [];
  const logs: Array<Record<string, unknown>> = [];
  const repository = stubRepository({
    claimOrders: async () => options.orders ?? [unknownOrder],
    readOrderTimeline: async () => timeline,
    resolveAbsent: async (_id, proof) => (proofs.push(proof), { outcome: proof.complete ? "absent" : "insufficient_proof" }),
    applySession: async (payload, cause) => (applied.push(`${payload.id}:${cause}`), { outcome: "applied", paymentState: "open", grantState: "pending" }),
    claimEvents: async () => [],
    claimOrphans: async () => [],
    markUnknown: async () => ({ outcome: "unknown" }),
    finishEvent: async (id, _token, result) => (finished.push(`${id}:${result}`), { outcome: "finished" }),
    ...options.overrides,
  });
  const run = (limits: Partial<typeof DEFAULT_RECONCILE_LIMITS> = {}) =>
    runCommerceReconcile(
      { provider: fake, repository, environment, now: () => clockMs.value, log: (event) => logs.push(event), absenceProofTrusted: options.trusted },
      { ...DEFAULT_RECONCILE_LIMITS, ...limits },
    );
  const inventoryLog = () => logs.find((event) => event.event === "commerce_inventory");
  return { fake, repository, proofs, applied, finished, logs, run, clockMs, inventoryLog };
}
const inWindow = NOW - 3600;

describe("R2 — time budget of the reconciliation", () => {
  it("stops starting new operations before the deadline, keeping the write reserve", async () => {
    const clockMs = { value: NOW_MS };
    const orders = [1, 2, 3, 4].map((i) => ({ ...unknownOrder, orderId: `0000000${i}-3333-4333-8333-333333333333` }));
    const h = harness({ orders, clockMs });
    // Chaque page coûte 7 s d'horloge.
    for (let i = 0; i < 10; i += 1) h.fake.during("listCheckoutSessions", () => void (clockMs.value += 7_000));
    const summary = await h.run({ deadlineMs: 20_000, writeReserveMs: 4_000, minCallMs: 1_500 });
    expect(summary.stoppedBy).toBe("time_budget");
    expect(h.fake.calls.listCheckoutSessions).toBe(3);
    expect(summary.orders).toBeLessThan(4);
    // La première commande a eu ses deux parcours dans le budget ; la deuxième, interrompue, ne prouve rien.
    expect(summary.absenceProven).toBe(1);
    expect(h.proofs.filter((proof) => !proof.complete)).toHaveLength(1);
    expect(clockMs.value - NOW_MS).toBeLessThanOrEqual(21_000);
  });
  it("cuts a hanging provider call at its own deadline (ambiguous), proves nothing and returns in time", async () => {
    const h = harness({ clockMs: { value: Date.now() } });
    const run = () =>
      runCommerceReconcile(
        { provider: h.fake, repository: h.repository, environment: "test", now: Date.now },
        { ...DEFAULT_RECONCILE_LIMITS, deadlineMs: 600, writeReserveMs: 100, maxCallMs: 150, minCallMs: 50 },
      );
    h.fake.during("listCheckoutSessions", () => new Promise(() => {}));
    const started = Date.now();
    const summary = await run();
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(summary.absenceProven).toBe(0);
    expect(h.proofs.every((proof) => !proof.complete)).toBe(true);
  });
  it("claimed events cut by their deadline are finished as retry, never processed; the rest stays leased for recovery", async () => {
    const events = ["evt_A", "evt_B", "evt_C"].map((eventId) => ({ eventId, eventType: "refund.created", objectType: "refund", objectId: "re_X", claimToken: "t", attempts: 1 }));
    let lease = 0;
    const h = harness({ orders: [], overrides: { claimEvents: async (_limit, seconds) => ((lease = seconds), events) } });
    h.fake.addRefund({ id: "re_X", amount: 100, currency: "eur", status: "pending", paymentIntentId: "pi_X", chargeId: "ch_X" });
    for (let i = 0; i < 3; i += 1) h.fake.during("retrieveRefund", () => new Promise(() => {}));
    const summary = await runCommerceReconcile(
      { provider: h.fake, repository: h.repository, environment: "test", now: Date.now },
      { ...DEFAULT_RECONCILE_LIMITS, deadlineMs: 400, writeReserveMs: 100, maxCallMs: 150, minCallMs: 50 },
    );
    expect(h.finished).toEqual(["evt_A:retry", "evt_B:retry"]);
    expect(summary).toMatchObject({ events: 2, stoppedBy: "time_budget" });
    expect(lease).toBe(31); // durée de l’exécution (arrondie) + 30 s
  });
  it("the call budget and the time budget complement each other", async () => {
    const h = harness();
    for (let i = 0; i < 300; i += 1) h.fake.seedSession({ clientReferenceId: `other-${i}`, created: inWindow });
    expect((await h.run({ providerCalls: 2, inventoryPages: 100 })).stoppedBy).toBe("call_budget");
  });
});

describe("R3 — reliability of the absence proof", () => {
  it("test mode: two complete, identical passes prove absence", async () => {
    const h = harness();
    for (let i = 0; i < 150; i += 1) h.fake.seedSession({ clientReferenceId: `other-${i}`, created: inWindow });
    const summary = await h.run();
    expect(summary.absenceProven).toBe(1);
    expect(h.fake.calls.listCheckoutSessions).toBe(4);
  });
  it("live: a consistent inventory is NOT a proof while H-INV is not lifted (blocked, resumed, reported)", async () => {
    const h = harness({ environment: "live" });
    const summary = await h.run();
    expect(summary).toMatchObject({ absenceProven: 0, absenceUntrusted: 1 });
    expect(h.proofs).toEqual([expect.objectContaining({ complete: false })]);
    expect(h.inventoryLog()).toMatchObject({ reason: "provider_guarantee_unproven", outcome: "insufficient_proof" });
  });
  it("live with the explicit GO flag (H-INV lifted): the consistent inventory is submitted as complete", async () => {
    const h = harness({ environment: "live", trusted: true });
    expect((await h.run()).absenceProven).toBe(1);
  });
  it.each([
    ["repeated cursor (the page ends again on a seen session)", (s: ReturnType<typeof harness>) => s.fake.alterNextPage((page) => page), (s: ReturnType<typeof harness>) => s.fake.alterNextPage((page) => ({ sessions: [...page.sessions, ...page.sessions.slice(0, 1)], hasMore: true }))],
    ["empty page announcing more", (s: ReturnType<typeof harness>) => s.fake.alterNextPage(() => ({ sessions: [], hasMore: true })), null],
    ["object outside the window", (s: ReturnType<typeof harness>) => s.fake.alterNextPage((page) => ({ ...page, sessions: [...page.sessions, { ...page.sessions[0], id: "cs_test_Outside", created: NOW + 10_000 }] })), null],
    ["object of the other mode", (s: ReturnType<typeof harness>) => s.fake.alterNextPage((page) => ({ ...page, sessions: [{ ...page.sessions[0], id: "cs_test_Live", livemode: true }] })), null],
  ] as const)("an anomaly makes the pass incomplete: %s", async (_label, first, second) => {
    const h = harness();
    for (let i = 0; i < 150; i += 1) h.fake.seedSession({ clientReferenceId: `other-${i}`, created: inWindow });
    first(h);
    if (second) second(h);
    const summary = await h.run();
    expect(summary.absenceProven).toBe(0);
    expect(h.proofs.every((proof) => !proof.complete)).toBe(true);
    expect(h.inventoryLog()?.reason).not.toBe("none");
  });
  it("contradictory inventories (an object appears between the two passes): no proof", async () => {
    const h = harness();
    h.fake.seedSession({ clientReferenceId: "other", created: inWindow });
    h.fake.during("listCheckoutSessions", () => {});
    h.fake.during("listCheckoutSessions", () => void h.fake.seedSession({ clientReferenceId: "other-late", created: inWindow }));
    const summary = await h.run();
    expect(summary.absenceProven).toBe(0);
    expect(h.inventoryLog()).toMatchObject({ reason: "contradictory", outcome: "insufficient_proof" });
  });
  it("an object of the order appearing late (second pass) is applied, never an absence", async () => {
    const h = harness();
    h.fake.during("listCheckoutSessions", () => {});
    let late = "";
    h.fake.during("listCheckoutSessions", () => void (late = h.fake.seedSession({ clientReferenceId: ORDER, created: inWindow })));
    await h.run();
    expect(h.proofs).toEqual([]);
    expect(h.applied).toEqual([`${late}:inventory`]);
  });
  it("a session found after its expiry is applied (expired), never an absence", async () => {
    const h = harness();
    const expired = h.fake.seedSession({ clientReferenceId: ORDER, created: inWindow, status: "expired" });
    await h.run();
    expect(h.proofs).toEqual([]);
    expect(h.applied).toEqual([`${expired}:inventory`]);
  });
  it("never inventories the last 5 minutes (indexing lag)", async () => {
    const h = harness();
    h.fake.seedSession({ clientReferenceId: ORDER, created: NOW - 60 });
    await h.run();
    expect(h.applied).toEqual([]);
    expect(h.proofs[0].created_to).toBe(new Date(NOW_MS - 5 * 60_000).toISOString());
  });
});
