import { describe, expect, it, vi } from "vitest";
import { FakeStripe } from "@/lib/commerce/stripe/fake-provider";
import { PaymentProviderError } from "@/lib/commerce/stripe/provider";
import { createRefundManager } from "./refund-manager";
import type {
  BeginSubmission, PrepareRefundInput, RefundPreview, RefundRepository, RefundRequest,
} from "./refund-repository";

const PAYMENT = "11111111-1111-4111-8111-111111111111";
const ACTOR = "22222222-2222-4222-8222-222222222222";
const R1 = "33333333-3333-4333-8333-333333333333";
const R2 = "44444444-4444-4444-8444-444444444444";

class MemoryRefundRepository implements RefundRepository {
  readonly requests = new Map<string, RefundRequest>();
  refunded = 0;
  pending = 0;
  dispute = false;
  guard = true;
  now = new Date("2027-01-15T08:00:00Z");
  readonly observed = new Map<string, { status: string; amount: number; at: string }>();
  private revision = 1;

  constructor(readonly paymentIntentId: string, readonly chargeId: string, readonly amount = 11_900, readonly role: RefundPreview["role"] = "primary") {}
  private reserved(): number {
    return [...this.requests.values()].filter((r) => ["prepared", "submitting", "unknown", "provider_pending", "intervention"].includes(r.state)).reduce((s, r) => s + r.amountCents, 0);
  }
  async preview(paymentId: string): Promise<RefundPreview | null> {
    if (paymentId !== PAYMENT) return null;
    const reserved = this.reserved();
    return {
      paymentId, paymentIntentId: this.paymentIntentId, chargeId: this.chargeId, role: this.role,
      amountCents: this.amount, currency: "eur", refundedCents: this.refunded, pendingCents: this.pending,
      reservedCents: reserved, availableCents: Math.max(0, this.amount - this.refunded - this.pending - reserved),
      disputeBlocking: this.dispute, revision: `revision-financial-${this.revision}`,
    };
  }
  async prepare(input: PrepareRefundInput) {
    const existing = this.requests.get(input.requestId);
    if (existing) return { outcome: "duplicate" as const, request: existing };
    // Le vrai dépôt sérialise ici par FOR UPDATE sur commerce_payments. Cette
    // section synchrone reproduit ce point critique dans le double mémoire.
    const reserved = this.reserved();
    const view: RefundPreview = {
      paymentId: input.paymentId, paymentIntentId: this.paymentIntentId, chargeId: this.chargeId,
      role: this.role, amountCents: this.amount, currency: "eur", refundedCents: this.refunded,
      pendingCents: this.pending, reservedCents: reserved,
      availableCents: Math.max(0, this.amount - this.refunded - this.pending - reserved),
      disputeBlocking: this.dispute, revision: `revision-financial-${this.revision}`,
    };
    if (view.revision !== input.previewRevision) return { outcome: "stale" as const };
    if (this.dispute) return { outcome: "blocked" as const };
    if (input.amountCents > view.availableCents) return { outcome: "insufficient" as const };
    const request: RefundRequest = {
      id: input.requestId, paymentId: input.paymentId, paymentIntentId: view.paymentIntentId, chargeId: view.chargeId,
      amountCents: input.amountCents, currency: view.currency, reasonCode: input.reasonCode,
      providerReason: input.providerReason, state: "prepared", idempotencyKey: `heritage-refund:${input.requestId}`,
      replayUntil: new Date(this.now.getTime() + 23 * 3_600_000).toISOString(),
      submissionLeaseUntil: this.now.toISOString(), providerRefundId: null, attempts: 0, lastErrorCode: null,
    };
    this.requests.set(request.id, request); this.revision += 1;
    return { outcome: "prepared" as const, request };
  }
  async read(id: string) { return this.requests.get(id) ?? null; }
  async beginSubmission(id: string, actor: string, expectedAttempts: number): Promise<BeginSubmission> {
    if (!this.guard) return { outcome: "guard_closed" };
    const r = this.requests.get(id); if (!r) return { outcome: "not_found" };
    if (actor !== ACTOR || r.attempts !== expectedAttempts || r.providerRefundId ||
      this.now.getTime() >= Date.parse(r.replayUntil) ||
      !["prepared", "unknown", "provider_pending", "submitting"].includes(r.state) ||
      (r.state === "submitting" && this.now.getTime() < Date.parse(r.submissionLeaseUntil))) {
      return { outcome: "not_submittable" };
    }
    const otherReserved = [...this.requests.values()]
      .filter((other) => other.id !== id && ["prepared", "submitting", "unknown", "provider_pending"].includes(other.state))
      .reduce((sum, other) => sum + other.amountCents, 0);
    if (this.dispute || this.refunded + this.pending + otherReserved + r.amountCents > this.amount) {
      return { outcome: "not_submittable" };
    }
    const next = {
      ...r, state: "submitting" as const, attempts: r.attempts + 1,
      submissionLeaseUntil: new Date(this.now.getTime() + 300_000).toISOString(),
    };
    this.requests.set(id, next); return { outcome: "ready", request: next };
  }
  async recordProviderReference(snapshot: RefundRequest, providerRefundId: string, chargeId: string | null) {
    const current = this.requests.get(snapshot.id)!;
    if (current.attempts !== snapshot.attempts || current.providerRefundId || ["succeeded", "failed", "canceled"].includes(current.state)) {
      return { stored: false, request: current };
    }
    return { stored: true, request: this.update(snapshot.id, { providerRefundId, chargeId, state: "provider_pending" }) };
  }
  async completeObservation(id: string) {
    const status = this.observed.get(this.requests.get(id)!.providerRefundId!)?.status;
    const state = status === "succeeded" ? "succeeded" : status === "failed" ? "failed" : status === "canceled" ? "canceled" : "provider_pending";
    return this.update(id, { state });
  }
  async recordAttemptOutcome(snapshot: RefundRequest, state: "unknown" | "provider_pending" | "failed" | "intervention", errorCode: string) {
    const current = this.requests.get(snapshot.id)!;
    if (current.attempts !== snapshot.attempts || current.state !== snapshot.state || current.providerRefundId ||
      ["succeeded", "failed", "canceled"].includes(current.state)) return current;
    return this.update(snapshot.id, { state, lastErrorCode: errorCode });
  }
  private update(id: string, change: Partial<RefundRequest>) {
    const next = { ...this.requests.get(id)!, ...change }; this.requests.set(id, next); this.revision += 1; return next;
  }
}

function harness(amount = 11_900, role: RefundPreview["role"] = "primary") {
  const fake = new FakeStripe({ nowSeconds: 1_800_000_000, idNamespace: "C4B" });
  const sessionId = fake.seedSession({ amountSubtotal: amount, amountTotal: amount });
  const pi = fake.pay(sessionId, { amount });
  const charge = fake.session(sessionId).paymentIntent!.latestCharge!.id;
  const repo = new MemoryRefundRepository(pi, charge, amount, role);
  const observed = repo.observed;
  let effects = true;
  let replay = false;
  const manager = createRefundManager({
    provider: fake, repository: repo, effectsAllowed: () => effects,
    replayAllowed: () => replay, now: () => repo.now,
    observeRefund: async (payload, at) => {
      const current = observed.get(payload.object_id);
      if (!current || at >= current.at) observed.set(payload.object_id, { status: payload.status, amount: payload.amount, at });
      repo.refunded = [...observed.values()].filter((r) => r.status === "succeeded").reduce((s, r) => s + r.amount, 0);
      repo.pending = [...observed.values()].filter((r) => r.status === "pending" || r.status === "requires_action").reduce((s, r) => s + r.amount, 0);
      return { outcome: "applied" };
    },
  });
  const prepare = async (id: string, cents: number) => {
    const preview = (await manager.preview(PAYMENT))!;
    return manager.prepare({ requestId: id, paymentId: PAYMENT, amountCents: cents, reasonCode: "support_approved", providerReason: "requested_by_customer", previewRevision: preview.revision, actorId: ACTOR });
  };
  return { fake, repo, manager, prepare, setEffects: (v: boolean) => { effects = v; }, setReplay: (v: boolean) => { replay = v; } };
}

describe("10-C.4-B refund core", () => {
  it("fences an old definitive refusal while a new attempt holds the reservation", async () => {
    const h = harness();
    await h.prepare(R1, 1_000);
    h.setReplay(true);
    const firstStarted = Promise.withResolvers<void>();
    const first = Promise.withResolvers<never>();
    const secondStarted = Promise.withResolvers<void>();
    const second = Promise.withResolvers<never>();
    vi.spyOn(h.fake, "createRefund")
      .mockImplementationOnce(() => { firstStarted.resolve(); return first.promise; })
      .mockImplementationOnce(() => { secondStarted.resolve(); return second.promise; });
    const original = h.manager.execute(R1, ACTOR, async () => true);
    await firstStarted.promise;
    h.repo.now = new Date(h.repo.now.getTime() + 300_001);
    const recovery = h.manager.reconcile(R1, ACTOR, async () => true);
    await secondStarted.promise;
    first.reject(new PaymentProviderError("definitive", "permission"));
    expect(await original).toMatchObject({
      status: "pending", request: { state: "submitting", attempts: 2 }, reason: "observation_superseded",
    });
    expect((await h.manager.preview(PAYMENT))?.reservedCents).toBe(1_000);
    second.reject(new PaymentProviderError("ambiguous", "network"));
    expect(await recovery).toMatchObject({ status: "pending", request: { state: "unknown", attempts: 2 } });
  });

  it.each(["error", "response"] as const)("preserves the verified success after a late %s", async (late) => {
    const h = harness();
    await h.prepare(R1, 1_000);
    h.setReplay(true);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const issue = h.fake.createRefund.bind(h.fake);
    const spy = vi.spyOn(h.fake, "createRefund").mockImplementationOnce(async (input, key) => {
      started.resolve();
      await release.promise;
      if (late === "error") throw new PaymentProviderError("definitive", "permission");
      return { ...await issue(input, key), status: "failed" };
    });
    const original = h.manager.execute(R1, ACTOR, async () => true);
    await started.promise;
    h.repo.now = new Date(h.repo.now.getTime() + 300_001);
    expect(await h.manager.reconcile(R1, ACTOR, async () => true)).toMatchObject({
      status: "ok", request: { state: "succeeded", attempts: 2 },
    });
    release.resolve();
    expect(await original).toMatchObject({ status: "ok", request: { state: "succeeded", attempts: 2 } });
    expect(spy.mock.calls[0][1]).toBe(spy.mock.calls[1][1]);
    expect(h.repo.observed.size).toBe(1);
    expect(h.repo.refunded).toBe(1_000);
  });

  it("does not emit when authorization completes at the end of the posting lease", async () => {
    const h = harness();
    await h.prepare(R1, 1_000);
    const result = await h.manager.execute(R1, ACTOR, async () => {
      const snapshot = await h.repo.read(R1);
      if (snapshot?.state === "submitting") h.repo.now = new Date(snapshot.submissionLeaseUntil);
      return true;
    });
    expect(result).toEqual({ status: "refused", reason: "not_submittable" });
    expect(h.fake.calls.createRefund ?? 0).toBe(0);
  });

  it("uses the verified read when the same attempt answers later at the same clock tick", async () => {
    const h = harness();
    await h.prepare(R1, 1_000);
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const issue = h.fake.createRefund.bind(h.fake);
    vi.spyOn(h.fake, "createRefund").mockImplementationOnce(async (input, key) => {
      const refund = await issue(input, key);
      started.resolve();
      await release.promise;
      return { ...refund, status: "failed" };
    });
    const original = h.manager.execute(R1, ACTOR, async () => true);
    await started.promise;
    expect(await h.manager.reconcile(R1, ACTOR, async () => true)).toMatchObject({
      status: "ok", request: { state: "succeeded", attempts: 1 },
    });
    release.resolve();
    expect(await original).toMatchObject({ status: "ok", request: { state: "succeeded", attempts: 1 } });
    expect(h.repo.refunded).toBe(1_000);
  });

  it("keeps an uncertain refund reserved once the idempotency window expires", async () => {
    const h = harness();
    await h.prepare(R1, 1_000);
    h.fake.inject("createRefund", new PaymentProviderError("ambiguous", "network"));
    await h.manager.execute(R1, ACTOR, async () => true);
    h.setReplay(true);
    h.repo.now = new Date((await h.repo.read(R1))!.replayUntil);
    expect(await h.manager.reconcile(R1, ACTOR, async () => true)).toMatchObject({
      status: "pending", request: { state: "intervention" }, reason: "provider_result_unproven",
    });
    expect(h.fake.calls.createRefund).toBe(1);
    expect((await h.manager.preview(PAYMENT))?.reservedCents).toBe(1_000);
  });
  it("uses the historical captured amount and supports cumulative partial then full refunds", async () => {
    const h = harness(9_700);
    await h.prepare(R1, 2_000);
    expect(await h.manager.execute(R1, ACTOR, async () => true)).toMatchObject({ status: "ok", request: { state: "succeeded" } });
    expect((await h.manager.preview(PAYMENT))?.availableCents).toBe(7_700);
    await h.prepare(R2, 7_700);
    expect(await h.manager.execute(R2, ACTOR, async () => true)).toMatchObject({ status: "ok", request: { state: "succeeded" } });
    expect((await h.manager.preview(PAYMENT))?.availableCents).toBe(0);
  });

  it.each(["excess", "orphan"] as const)("keeps %s payments inside the same financial core without any rights effect", async (role) => {
    const h = harness(11_900, role); await h.prepare(R1, 11_900);
    expect(await h.manager.execute(R1, ACTOR, async () => true)).toMatchObject({ status: "ok", request: { state: "succeeded" } });
  });

  it("reserves atomically and refuses two distinct requests above the balance", async () => {
    const h = harness();
    const preview = (await h.manager.preview(PAYMENT))!;
    const input = (id: string): PrepareRefundInput => ({ requestId: id, paymentId: PAYMENT, amountCents: 8_000, reasonCode: "support_approved", providerReason: null, previewRevision: preview.revision, actorId: ACTOR });
    const outcomes = await Promise.all([h.manager.prepare(input(R1)), h.manager.prepare(input(R2))]);
    expect(outcomes.map((o) => o.status).sort()).toEqual(["ok", "refused"]);
    expect(outcomes.find((o) => o.status === "refused")).toMatchObject({ reason: expect.stringMatching(/stale|insufficient/) });
  });

  it("makes double-click/replay of one request one provider refund", async () => {
    const h = harness(); await h.prepare(R1, 1_000);
    const execute = () => h.manager.execute(R1, ACTOR, async () => true);
    const results = await Promise.all([execute(), execute()]);
    expect(results.map((result) => result.status).sort()).toEqual(["ok", "refused"]);
    expect(await h.manager.execute(R1, ACTOR, async () => true)).toEqual({ status: "refused", reason: "not_submittable" });
    expect(h.fake.calls.createRefund).toBe(1);
  });

  it("keeps the reservation after a lost response and reconciles by exact metadata", async () => {
    const h = harness(); await h.prepare(R1, 4_000);
    h.fake.inject("createRefund", new PaymentProviderError("ambiguous", "network"), true);
    expect(await h.manager.execute(R1, ACTOR, async () => true)).toMatchObject({ status: "pending", request: { state: "unknown" } });
    expect((await h.manager.preview(PAYMENT))?.reservedCents).toBe(4_000);
    expect(await h.manager.reconcile(R1, ACTOR, async () => true)).toMatchObject({ status: "ok", request: { state: "succeeded" } });
    expect(h.fake.calls.createRefund).toBe(1);
  });

  it("replays only inside an explicitly qualified idempotence window", async () => {
    const h = harness(); await h.prepare(R1, 1_000);
    h.fake.inject("createRefund", new PaymentProviderError("temporary", "rate_limited"));
    await h.manager.execute(R1, ACTOR, async () => true);
    h.setReplay(true);
    expect(await h.manager.reconcile(R1, ACTOR, async () => true)).toMatchObject({ status: "ok" });
    expect(h.fake.calls.createRefund).toBe(2);
  });

  it("never re-emits after the guarantee is unavailable", async () => {
    const h = harness(); await h.prepare(R1, 1_000);
    h.fake.inject("createRefund", new PaymentProviderError("ambiguous", "network"));
    await h.manager.execute(R1, ACTOR, async () => true);
    expect(await h.manager.execute(R1, ACTOR, async () => true)).toEqual({ status: "refused", reason: "not_submittable" });
    expect(await h.manager.reconcile(R1, ACTOR, async () => true)).toMatchObject({ status: "pending", request: { state: "intervention" }, reason: "provider_result_unproven" });
    expect(h.fake.calls.createRefund).toBe(1);
  });

  it("keeps the reservation if a qualified replay is refused after an uncertain submission", async () => {
    const h = harness();
    await h.prepare(R1, 1_000);
    h.fake.inject("createRefund", new PaymentProviderError("ambiguous", "network"));
    await h.manager.execute(R1, ACTOR, async () => true);
    h.setReplay(true);
    h.fake.inject("createRefund", new PaymentProviderError("definitive", "permission"));
    expect(await h.manager.reconcile(R1, ACTOR, async () => true)).toMatchObject({
      status: "pending", request: { state: "unknown", attempts: 2 },
    });
    expect((await h.manager.preview(PAYMENT))?.reservedCents).toBe(1_000);
  });

  it("records an external concurrent refund and refuses an ambiguous match", async () => {
    const h = harness(); await h.prepare(R1, 2_000);
    const request = (await h.repo.read(R1))!;
    h.fake.addRefund({ amount: 1_500, currency: "eur", status: "succeeded", paymentIntentId: request.paymentIntentId, chargeId: request.chargeId });
    h.fake.addRefund({ amount: 2_000, currency: "eur", status: "succeeded", paymentIntentId: request.paymentIntentId, chargeId: request.chargeId, heritageRefundRequestId: R1 });
    h.fake.addRefund({ amount: 2_000, currency: "eur", status: "succeeded", paymentIntentId: request.paymentIntentId, chargeId: request.chargeId, heritageRefundRequestId: R1 });
    expect(await h.manager.reconcile(R1, ACTOR, async () => true)).toMatchObject({ status: "pending", request: { state: "intervention" }, reason: "refund_match_ambiguous" });
    expect(h.repo.refunded).toBe(5_500);
  });

  it("revalidates after observing an external refund and emits nothing above the remaining balance", async () => {
    const h = harness(); await h.prepare(R1, 11_000);
    const request = (await h.repo.read(R1))!;
    h.fake.addRefund({ amount: 2_000, currency: "eur", status: "succeeded", paymentIntentId: request.paymentIntentId, chargeId: request.chargeId });
    expect(await h.manager.execute(R1, ACTOR, async () => true)).toEqual({ status: "refused", reason: "not_submittable" });
    expect(h.repo.refunded).toBe(2_000);
    expect(h.fake.calls.createRefund ?? 0).toBe(0);
  });

  it("blocks disputes, closed guards and authorization loss", async () => {
    const h = harness(); h.repo.dispute = true;
    expect(await h.prepare(R1, 100)).toMatchObject({ status: "refused", reason: "blocked" });
    h.repo.dispute = false; await h.prepare(R1, 100);
    h.setEffects(false);
    expect(await h.manager.execute(R1, ACTOR, async () => true)).toEqual({ status: "refused", reason: "guard_closed" });
    h.setEffects(true);
    expect(await h.manager.execute(R1, ACTOR, async () => false)).toEqual({ status: "reauthorization_required" });
    let checks = 0;
    expect(await h.manager.execute(R1, ACTOR, async () => ++checks === 1)).toEqual({ status: "reauthorization_required" });
    expect(h.fake.calls.createRefund ?? 0).toBe(0);
  });
});
