import { describe, expect, it } from "vitest";
import {
  paymentFacts, type CommerceFinancialState, type CommerceOrderPaymentState, type CommercePaymentFacts, type StripeChargeFact,
} from "./hh1-payment-facts";
import { decideUnresolved } from "./hh1-unresolved";
import type { Request } from "./hh1-proof";

// Préparation vague 4 — correspondance formelle Stripe → SQL commerce → HH1
// (complément contractuel Chef 10, §4), testée sur toutes les combinaisons.

const ORDER_STATES: CommerceOrderPaymentState[] = ["creating", "unknown", "open", "processing", "paid", "no_charge", "failed", "expired", "create_failed"];
const FINANCIAL: CommerceFinancialState[] = ["none", "collected", "partially_refunded", "refunded", "disputed", "dispute_lost"];
const charge = (status: StripeChargeFact["status"], captured: boolean, released = false): StripeChargeFact => ({ status, captured, released });
const CHARGE_SETS: CommercePaymentFacts["charges"][] = [
  null,
  { complete: true, items: [] },
  { complete: false, items: [] },
  { complete: true, items: [charge("failed", false)] },
  { complete: true, items: [charge("succeeded", false)] },
  { complete: true, items: [charge("succeeded", false, true)] },
  { complete: true, items: [charge("pending", false)] },
  { complete: true, items: [charge("succeeded", true)] },
];
const ALL: CommercePaymentFacts[] = ORDER_STATES.flatMap((paymentState) => FINANCIAL.flatMap((financialState) =>
  [0, 500].flatMap((amountRefundPending) => CHARGE_SETS.map((charges) => ({ paymentState, financialState, amountRefundPending, charges })))));

const stripeRequest: Request = { operationId: "11111111-1111-4111-8111-111111111111", authorizationId: "22222222-2222-4222-8222-222222222222",
  actorId: "33333333-3333-4333-8333-333333333333", rightId: "44444444-4444-4444-8444-444444444444", kind: "issue",
  origin: "stripe_direct", provenanceRef: "55555555-5555-4555-8555-555555555555", offerId: "intemporel", policyVersion: 1, extendUntil: null };

describe("Correspondance Stripe → SQL → HH1 (toutes les combinaisons)", () => {
  it("table formelle des cas nominaux", () => {
    const base = { financialState: "none" as const, amountRefundPending: 0, charges: null };
    expect(paymentFacts({ ...base, paymentState: "processing" }).payment).toBe("pending");
    expect(paymentFacts({ ...base, paymentState: "unknown" }).payment).toBe("unknown");
    expect(paymentFacts({ ...base, paymentState: "no_charge" }).payment).toBe("none");
    expect(paymentFacts({ ...base, paymentState: "paid", financialState: "collected" }).payment).toBe("confirmed");
    expect(paymentFacts({ ...base, paymentState: "paid", financialState: "refunded" }).payment).toBe("refunded");
    expect(paymentFacts({ ...base, paymentState: "paid", financialState: "partially_refunded" }).payment).toBe("partially_refunded");
    expect(paymentFacts({ ...base, paymentState: "paid", financialState: "dispute_lost" }).payment).toBe("disputed");
    expect(paymentFacts({ ...base, paymentState: "paid", financialState: "collected", amountRefundPending: 100 }).payment).toBe("refund_pending");
    expect(paymentFacts({ ...base, paymentState: "paid" }).payment).toBe("unknown");
    expect(paymentFacts({ ...base, paymentState: "create_failed" })).toEqual({ payment: "failed", noChargeVerified: true, authorizationHold: false });
  });

  it("l'absence de prélèvement n'est jamais déduite d'un simple échec : commande terminée ET liste de charges complète sans encaissement", () => {
    for (const f of ALL) {
      const out = paymentFacts(f);
      if (!out.noChargeVerified) continue;
      expect(out.payment).toBe("failed");
      expect(out.authorizationHold).toBe(false);
      if (f.paymentState !== "create_failed") {
        expect(["failed", "expired"]).toContain(f.paymentState);
        expect(f.charges?.complete).toBe(true);
        expect(f.charges!.items.every((c) => c.status === "failed" || c.released)).toBe(true);
      }
    }
    expect(paymentFacts({ paymentState: "expired", financialState: "none", amountRefundPending: 0, charges: null }).noChargeVerified).toBe(false);
    expect(paymentFacts({ paymentState: "expired", financialState: "none", amountRefundPending: 0, charges: { complete: false, items: [] } }).noChargeVerified).toBe(false);
  });

  it("une autorisation bancaire temporaire est toujours signalée, jamais masquée par « aucun prélèvement »", () => {
    const hold = paymentFacts({ paymentState: "failed", financialState: "none", amountRefundPending: 0,
      charges: { complete: true, items: [charge("succeeded", false)] } });
    expect(hold).toEqual({ payment: "failed", noChargeVerified: false, authorizationHold: true });
    const released = paymentFacts({ paymentState: "failed", financialState: "none", amountRefundPending: 0,
      charges: { complete: true, items: [charge("succeeded", false, true)] } });
    expect(released).toEqual({ payment: "failed", noChargeVerified: true, authorizationHold: false });
  });

  it("une contradiction (commande en échec mais charge encaissée ou en cours) devient « unknown » : attente, jamais un refus", () => {
    for (const f of ALL.filter((f) => ["failed", "expired", "create_failed"].includes(f.paymentState) &&
        f.charges?.items.some((c) => c.status === "pending" || (c.status === "succeeded" && c.captured)))) {
      expect(paymentFacts(f).payment).toBe("unknown");
    }
  });

  it("de bout en bout : seul un fait financier DÉFINITIF mène à un refus, et un paiement encaissé jamais", () => {
    for (const f of ALL) {
      const { payment } = paymentFacts(f);
      const action = decideUnresolved({ request: stripeRequest, authority: "none", payment, lastFailure: null, ageMs: 0 }).action;
      if (action === "cancel") {
        const definitiveFailure = ["failed", "expired", "create_failed"].includes(f.paymentState);
        const fullRefund = f.paymentState === "paid" && f.financialState === "refunded" && f.amountRefundPending === 0;
        expect(definitiveFailure || fullRefund, JSON.stringify(f)).toBe(true);
      }
      if (f.paymentState === "paid" && f.financialState === "collected" && f.amountRefundPending === 0) expect(action).toBe("complete");
      // Arbitrage PO vague 4 n° 3 : un remboursement partiel abouti ne réduit aucun droit, l'attribution s'achève.
      if (f.paymentState === "paid" && f.financialState === "partially_refunded" && f.amountRefundPending === 0) expect(action).toBe("complete");
      if (f.paymentState === "paid" && !["collected", "refunded", "partially_refunded"].includes(f.financialState)) expect(action).not.toBe("complete");
    }
  });
});
