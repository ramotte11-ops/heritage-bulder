import Stripe from "stripe";
import { describe, expect, it } from "vitest";
import { CommerceRepositoryError, type EventClaim } from "./commerce-repository";
import type { PaymentSync, SyncOutcome } from "./payment-sync";
import { stubRepository } from "./test-repository";
import { WEBHOOK_MAX_BODY_BYTES, handleStripeWebhook, verifyStripeSignature } from "./webhook";

const SECRET = "whsec_UnitCurrent0000000000000000";
const PREVIOUS = "whsec_UnitPrevious000000000000000";
const NOW = 1_796_000_000_000;

function event(over: Record<string, unknown> = {}, signing: { secret?: string; timestamp?: number } = {}) {
  const payload = JSON.stringify({ id: "evt_Unit1", object: "event", type: "checkout.session.completed", livemode: false, created: NOW / 1000, data: { object: { id: "cs_test_Unit", object: "checkout.session", customer_details: { email: "family@example.test" } } }, ...over });
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: signing.secret ?? SECRET, timestamp: signing.timestamp ?? NOW / 1000 });
  return { payload, header };
}

const claim: EventClaim = { eventId: "evt_Unit1", eventType: "checkout.session.completed", objectType: "checkout.session", objectId: "cs_test_Unit", claimToken: "t", attempts: 1 };

function deps(outcome: SyncOutcome | Error = { result: "applied", code: null }, repo: Parameters<typeof stubRepository>[0] = {}) {
  const finished: unknown[][] = [];
  const recorded: unknown[] = [];
  const repository = stubRepository({
    recordEvent: async (input) => {
      recorded.push(input);
      return { action: "process" };
    },
    claimEvent: async () => claim,
    finishEvent: async (...args) => {
      finished.push(args);
      return { outcome: "finished" };
    },
    ...repo,
  });
  const processed: unknown[] = [];
  const sync = {
    processEvent: async (input: unknown) => {
      processed.push(input);
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  } as unknown as PaymentSync;
  return { deps: { environment: "test" as const, secrets: [SECRET, PREVIOUS], repository, sync, nowMs: () => NOW }, finished, recorded, processed, repository };
}

describe("signature (B3)", () => {
  it("accepts the current and the previous secret (rotation)", () => {
    const current = event();
    expect(verifyStripeSignature({ rawBody: current.payload, header: current.header, secrets: [SECRET, PREVIOUS], nowMs: NOW }).ok).toBe(true);
    const rolled = event({}, { secret: PREVIOUS });
    expect(verifyStripeSignature({ rawBody: rolled.payload, header: rolled.header, secrets: [SECRET, PREVIOUS], nowMs: NOW }).ok).toBe(true);
    expect(verifyStripeSignature({ rawBody: rolled.payload, header: rolled.header, secrets: [SECRET], nowMs: NOW })).toEqual({ ok: false, reason: "mismatch" });
  });
  it.each([
    ["stale", -301, "stale"],
    ["future", 301, "stale"],
  ] as const)("refuses a %s timestamp beyond 300 s", (_label, offset, reason) => {
    const signed = event({}, { timestamp: NOW / 1000 + offset });
    expect(verifyStripeSignature({ rawBody: signed.payload, header: signed.header, secrets: [SECRET], nowMs: NOW })).toEqual({ ok: false, reason });
  });
  it("accepts the edge of the tolerance", () => {
    const signed = event({}, { timestamp: NOW / 1000 - 300 });
    expect(verifyStripeSignature({ rawBody: signed.payload, header: signed.header, secrets: [SECRET], nowMs: NOW }).ok).toBe(true);
  });
  it("refuses ambiguous timestamps even when the SDK would validate the last signature", () => {
    const signed = event({}, { timestamp: NOW / 1000 + 301 });
    const header = `t=${NOW / 1000},${signed.header}`;
    expect(verifyStripeSignature({ rawBody: signed.payload, header, secrets: [SECRET], nowMs: NOW })).toEqual({ ok: false, reason: "malformed" });
    const h = event();
    expect(verifyStripeSignature({ rawBody: h.payload, header: `t=${NOW / 1000},${h.header}`, secrets: [SECRET], nowMs: NOW })).toEqual({ ok: false, reason: "malformed" });
  });
  it("refuses an altered body, a missing or malformed header", () => {
    const signed = event();
    expect(verifyStripeSignature({ rawBody: `${signed.payload} `, header: signed.header, secrets: [SECRET], nowMs: NOW }).ok).toBe(false);
    expect(verifyStripeSignature({ rawBody: signed.payload, header: null, secrets: [SECRET], nowMs: NOW })).toEqual({ ok: false, reason: "missing" });
    expect(verifyStripeSignature({ rawBody: signed.payload, header: "t=1,v0=abc", secrets: [SECRET], nowMs: NOW })).toEqual({ ok: false, reason: "malformed" });
  });
});

describe("webhook handling (B3)", () => {
  it("journals before processing, processes once, closes the event", async () => {
    const h = deps();
    const signed = event();
    expect(await handleStripeWebhook(h.deps, signed.payload, signed.header)).toEqual({ status: 200 });
    expect(h.repository.calls).toEqual(["recordEvent", "claimEvent", "finishEvent"]);
    expect(h.recorded[0]).toEqual({ eventId: "evt_Unit1", eventType: "checkout.session.completed", objectType: "checkout.session", objectId: "cs_test_Unit", stripeCreatedAt: new Date(NOW).toISOString(), livemode: false });
    expect(JSON.stringify(h.recorded)).not.toContain("example.test");
    expect(h.finished[0]).toEqual(["evt_Unit1", "t", "applied", null]);
  });
  it("refuses without any write: bad signature, wrong environment, oversized, malformed envelope", async () => {
    const h = deps();
    const signed = event();
    expect((await handleStripeWebhook(h.deps, signed.payload, event({}, { secret: "whsec_Other00000000000000000" }).header)).status).toBe(401);
    const live = event({ livemode: true });
    expect((await handleStripeWebhook(h.deps, live.payload, live.header)).status).toBe(400);
    expect((await handleStripeWebhook(h.deps, " ".repeat(WEBHOOK_MAX_BODY_BYTES + 1), signed.header)).status).toBe(413);
    const odd = event({ id: "not-an-event" });
    expect((await handleStripeWebhook(h.deps, odd.payload, odd.header)).status).toBe(400);
    expect(h.repository.calls).toEqual([]);
  });
  it("acknowledges a duplicate already processed without reprocessing", async () => {
    const h = deps(undefined, { recordEvent: async () => ({ action: "done" }) });
    const signed = event();
    expect((await handleStripeWebhook(h.deps, signed.payload, signed.header)).status).toBe(200);
    expect(h.processed).toHaveLength(0);
  });
  it("acknowledges an event leased by another worker (journaled, it will be concluded)", async () => {
    const h = deps(undefined, { claimEvent: async () => null });
    const signed = event();
    expect((await handleStripeWebhook(h.deps, signed.payload, signed.header)).status).toBe(200);
    expect(h.processed).toHaveLength(0);
  });
  it.each(["deferred", "retry"] as const)("answers 500 when the outcome is %s, and records it as such (never processed)", async (result) => {
    const h = deps({ result, code: "x" });
    const signed = event();
    expect((await handleStripeWebhook(h.deps, signed.payload, signed.header)).status).toBe(500);
    expect(h.finished[0]).toEqual(["evt_Unit1", "t", result, "x"]);
  });
  it("answers 500 when the database is unavailable, 400 on a contract refusal", async () => {
    const down = deps(undefined, { recordEvent: async () => Promise.reject(new CommerceRepositoryError("unavailable", "record_event")) });
    const signed = event();
    expect((await handleStripeWebhook(down.deps, signed.payload, signed.header)).status).toBe(500);
    const refused = deps(undefined, { recordEvent: async () => Promise.reject(new CommerceRepositoryError("environment", "record_event")) });
    expect((await handleStripeWebhook(refused.deps, signed.payload, signed.header)).status).toBe(400);
  });
});
