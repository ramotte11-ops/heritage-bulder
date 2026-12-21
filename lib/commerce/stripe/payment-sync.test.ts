import { describe, expect, it } from "vitest";
import { FakeStripe } from "./fake-provider";
import { createPaymentSync } from "./payment-sync";
import { stubRepository } from "./test-repository";

/** 10-C.1-B-R1 (R4) — datation des observations financières et réponse « reread ». */
describe("financial observations (R4)", () => {
  function setup(outcome: string) {
    const fake = new FakeStripe();
    let clock = 1_000_000;
    const recorded: Array<{ status: string; at: string }> = [];
    const repository = stubRepository({
      recordRefund: async (payload, at) => (recorded.push({ status: payload.status, at }), { outcome }),
      recordDispute: async (payload, at) => (recorded.push({ status: payload.status, at }), { outcome }),
    });
    const sync = createPaymentSync({ provider: fake, repository, environment: "test", now: () => clock });
    const advance = (ms: number) => void (clock += ms);
    return { fake, recorded, sync, advance };
  }

  it("dates the observation when the read is ISSUED, not when its answer arrives", async () => {
    const { fake, recorded, sync, advance } = setup("applied");
    fake.addRefund({ id: "re_R4", amount: 100, currency: "eur", status: "pending", paymentIntentId: "pi_R4", chargeId: "ch_R4" });
    fake.during("retrieveRefund", () => advance(60_000));
    await sync.syncRefund("re_R4");
    expect(recorded).toEqual([{ status: "pending", at: new Date(1_000_000).toISOString() }]);
  });
  it("two concurrent reads answering in reverse order keep their issue order", async () => {
    const { fake, recorded, sync, advance } = setup("applied");
    fake.addRefund({ id: "re_R4", amount: 100, currency: "eur", status: "pending", paymentIntentId: "pi_R4", chargeId: "ch_R4" });
    let release!: () => void;
    fake.during("retrieveRefund", () => new Promise<void>((resolve) => (release = resolve)));
    const older = sync.syncRefund("re_R4");
    advance(1_000);
    fake.setRefundStatus("re_R4", "succeeded");
    await sync.syncRefund("re_R4");
    release();
    await older;
    expect(recorded).toEqual([
      { status: "succeeded", at: new Date(1_001_000).toISOString() },
      { status: "pending", at: new Date(1_000_000).toISOString() },
    ]);
  });
  it.each(["refund", "dispute"] as const)("a %s observation refused as a regression is a retry, never processed", async (kind) => {
    const { fake, sync } = setup("reread");
    if (kind === "refund") {
      fake.addRefund({ id: "re_R4", amount: 100, currency: "eur", status: "pending", paymentIntentId: "pi_R4", chargeId: "ch_R4" });
      expect(await sync.syncRefund("re_R4")).toEqual({ result: "retry", code: "observation_conflict" });
    } else {
      fake.addDispute({ id: "du_R4", amount: 100, currency: "eur", status: "under_review", paymentIntentId: "pi_R4", chargeId: "ch_R4", fundsMovements: [-100] });
      expect(await sync.syncDispute("du_R4", null)).toEqual({ result: "retry", code: "observation_conflict" });
    }
  });
});

/** S2 — preuve indépendante d'une attribution Stripe (journal Premium). */
describe("journal Premium après une session décidée granted", () => {
  function setup(grantState: string, journal: boolean[]) {
    const fake = new FakeStripe();
    const sessionId = fake.seedSession({ id: "cs_test_S2journal" });
    fake.pay(sessionId);
    const seen: string[] = [];
    const repository = stubRepository({
      applySession: async () => ({ outcome: "applied", paymentState: "paid", grantState }),
    });
    const sync = createPaymentSync({ provider: fake, repository, environment: "test", now: () => 1_000_000,
      afterGrant: async (id) => (seen.push(id), journal.shift() ?? true) });
    return { sync, sessionId, seen };
  }

  it("preuve non confirmée : l'événement est repris, jamais considéré comme traité ; confirmée : appliqué", async () => {
    const { sync, sessionId, seen } = setup("granted", [false, true]);
    expect(await sync.syncSession(sessionId, "webhook")).toEqual({ result: "retry", code: "journal_unconfirmed" });
    expect(await sync.syncSession(sessionId, "webhook")).toEqual({ result: "applied", code: null });
    expect(seen).toEqual([sessionId, sessionId]);
  });

  it("aucune attribution décidée : le journal n'est pas sollicité", async () => {
    const { sync, sessionId, seen } = setup("pending", [false]);
    expect(await sync.syncSession(sessionId, "webhook")).toEqual({ result: "applied", code: null });
    expect(seen).toEqual([]);
  });
});
