// T5-B2 — préparation vague 4. Correspondance formelle des états de paiement
// Stripe → SQL commerce (Chef 10) → HH1. Complément contractuel Chef 10, §4.
//
// Entrée : ce que le commerce a déjà établi et relu (aucun appel Stripe ici) :
//   - `commerce_orders.payment_state` et `financial_state` (migrations Chef 10,
//     main a5fbdf8) ;
//   - `amount_refund_pending` (remboursements créés, pas encore aboutis) ;
//   - pour une commande en échec, la liste des charges du PaymentIntent, relue
//     chez Stripe, et si cette liste est COMPLÈTE.
//
// Sortie : l'état HH1 du paiement (politique des opérations non résolues) et
// deux faits VÉRIFIÉS servant aux messages (arbitrage D-V3-3) :
//   - `noChargeVerified` : absence de prélèvement prouvée. Jamais déduite d'un
//     simple échec technique : il faut une commande terminée sans paiement ET
//     une liste de charges complète dont aucune n'est encaissée ou en cours ;
//   - `authorizationHold` : une autorisation bancaire temporaire existe
//     (charge autorisée, non capturée, non levée). Elle n'est pas un
//     prélèvement, mais la famille peut la voir sur son compte.
//
// Règle de prudence : toute contradiction (commande en échec mais charge
// encaissée ou en cours, liste incomplète) rend l'état « unknown », qui ne
// mène qu'à l'attente puis à l'alerte, jamais à un refus.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import type { PaymentState } from "./hh1-unresolved";

/** `commerce_orders.payment_state` (Chef 10). */
export type CommerceOrderPaymentState =
  | "creating" | "unknown" | "open" | "processing" | "paid" | "no_charge" | "failed" | "expired" | "create_failed";

/** `commerce_orders.financial_state` (Chef 10) ; "none" tant qu'aucun paiement n'est rattaché. */
export type CommerceFinancialState = "none" | "collected" | "partially_refunded" | "refunded" | "disputed" | "dispute_lost";

/** Charge Stripe relue (`charges.list({ payment_intent })`), réduite aux faits utiles. */
export type StripeChargeFact = {
  status: "succeeded" | "pending" | "failed";
  captured: boolean;
  /** Autorisation non capturée levée (PaymentIntent annulé, `refunded` sur une charge non capturée). */
  released: boolean;
};

export type CommercePaymentFacts = {
  paymentState: CommerceOrderPaymentState;
  financialState: CommerceFinancialState;
  /** `amount_refund_pending` en centimes. */
  amountRefundPending: number;
  /** Charges du PaymentIntent ; null si non relues. `complete` : pagination terminée (`has_more = false`). */
  charges: { complete: boolean; items: readonly StripeChargeFact[] } | null;
};

export type HH1PaymentFacts = { payment: PaymentState; noChargeVerified: boolean; authorizationHold: boolean };

export function paymentFacts(facts: CommercePaymentFacts): HH1PaymentFacts {
  const items = facts.charges?.items ?? [];
  const authorizationHold = items.some((c) => c.status === "succeeded" && !c.captured && !c.released);
  const none = (payment: PaymentState): HH1PaymentFacts => ({ payment, noChargeVerified: false, authorizationHold });

  switch (facts.paymentState) {
    case "creating":
    case "open":
    case "processing":
      return none("pending");
    case "unknown":
      return none("unknown");
    // Session « payée » sans montant (Chef 10, R4 : jamais de droit Stripe sans paiement légitime) :
    // pour une origine payante, HH1 voit une attribution sans paiement, donc le mode sûr.
    case "no_charge":
      return none("none");
    case "paid":
      if (facts.amountRefundPending > 0) return none("refund_pending");
      switch (facts.financialState) {
        case "collected": return none("confirmed");
        case "partially_refunded": return none("partially_refunded");
        // SQL Chef 10 : refunded ⇔ montant remboursé (abouti) ≥ montant encaissé ; avec aucun remboursement
        // en cours, c'est le « remboursement intégral définitivement confirmé » de l'arbitrage D-V3-1.
        case "refunded": return none("refunded");
        case "disputed":
        case "dispute_lost": return none("disputed");
        // Payée sans paiement rattaché : contradiction.
        default: return none("unknown");
      }
    case "failed":
    case "expired":
    case "create_failed": {
      // Contradiction : une charge encaissée ou en cours sur une commande « sans paiement ».
      if (items.some((c) => c.status === "pending" || (c.status === "succeeded" && c.captured))) return none("unknown");
      // Aucune session n'a existé : aucun prélèvement n'est possible.
      if (facts.paymentState === "create_failed") return { payment: "failed", noChargeVerified: true, authorizationHold: false };
      const verified = facts.charges !== null && facts.charges.complete && items.every((c) => c.status === "failed" || c.released);
      return { payment: "failed", noChargeVerified: verified && !authorizationHold, authorizationHold };
    }
  }
}
