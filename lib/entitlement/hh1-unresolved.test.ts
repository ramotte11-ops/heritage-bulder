import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "@/config/languages";
import {
  FAMILY_STATUS_TEXTS, familyStatus, PROPOSED_FAMILY_STATUS, type FamilyStatusFacts, type FamilyStatusKey,
} from "./hh1-family-status";
import type { Request } from "./hh1-proof";
import {
  applyUnresolved, classifyFailure, decideUnresolved, DEFAULT_UNRESOLVED_POLICY,
  type AuthorityState, type FailureClass, type PaymentState, type UnresolvedFacts,
} from "./hh1-unresolved";

// Vague 3, lot D — politique des opérations non résolues (logique pure) et
// contrat des messages aux familles. La course réelle annulation/acceptation
// sur l'autorité et la projection est dans hh1-unresolved.pg.test.ts.

const request = (kind: Request["kind"] = "issue", origin: Request["origin"] = "heritage_gift"): Request => ({
  operationId: randomUUID(), authorizationId: randomUUID(), actorId: randomUUID(), rightId: randomUUID(), kind,
  origin: kind === "issue" ? origin : null, provenanceRef: origin === "stripe_direct" || origin === "paid_gift" ? randomUUID() : null,
  offerId: kind === "issue" ? "intemporel" : null, policyVersion: null, extendUntil: null,
});
const facts = (over: Partial<UnresolvedFacts> = {}): UnresolvedFacts => ({ request: request(), authority: "none", payment: "none",
  lastFailure: null, ageMs: 60_000, ...over });
const stripe = () => request("issue", "stripe_direct");

const AUTHORITIES: AuthorityState[] = ["accepted", "refused", "none", "unreachable"];
const PAYMENTS: PaymentState[] = ["none", "confirmed", "pending", "unknown", "failed", "refunded", "partially_refunded",
  "refund_pending", "disputed"];
const FAILURES: (FailureClass | null)[] = [null, "transient", "impossible", "conflict", "frozen", "unknown"];
const AGES = [0, DEFAULT_UNRESOLVED_POLICY.escalateAfterMs];
const KINDS: Request[] = [request(), stripe(), request("issue", "paid_gift"), request("redeem", null), request("replace", null)];

/** Toutes les combinaisons de faits : 5 × 4 × 9 × 6 × 2 = 2 160 cas. */
const ALL = KINDS.flatMap((r) => AUTHORITIES.flatMap((authority) => PAYMENTS.flatMap((payment) =>
  FAILURES.flatMap((lastFailure) => AGES.map((ageMs) => ({ request: r, authority, payment, lastFailure, ageMs }))))));

describe("D — invariants de l'annulation, sur les 2 160 combinaisons de faits", () => {
  it("une décision existante (acceptée ou refusée) n'est jamais annulée : elle est seulement re-projetée", () => {
    for (const f of ALL.filter((f) => f.authority === "accepted" || f.authority === "refused")) {
      expect(decideUnresolved(f)).toEqual({ action: "complete" });
    }
  });

  it("une incertitude technique n'est jamais un refus : autorité muette, échec transitoire, paiement non soldé", () => {
    // Seule exception examinée : un paiement définitivement ÉCHOUÉ (fait Stripe, déterministe), constaté
    // alors que l'autorité répond et ne détient aucune décision ; l'échec transitoire antérieur n'en est pas la cause.
    // Le remboursement intégral définitif (D-V3-1) est, de même, un fait financier déterministe.
    for (const f of ALL.filter((f) => f.authority === "unreachable" ||
        (f.lastFailure === "transient" && f.payment !== "failed" && f.payment !== "refunded") ||
        f.payment === "pending" || f.payment === "unknown" || f.payment === "refund_pending")) {
      expect(decideUnresolved(f).action, JSON.stringify(f)).not.toBe("cancel");
    }
  });

  it("un paiement confirmé n'est jamais contredit : aucune annulation, quel que soit l'échec", () => {
    for (const f of ALL.filter((f) => f.payment === "confirmed")) expect(decideUnresolved(f).action).not.toBe("cancel");
  });

  it("une annulation n'a lieu que sur autorité joignable SANS décision ET cause déterministe (paiement échoué, remboursement intégral, règle impossible)", () => {
    const cancels = ALL.filter((f) => decideUnresolved(f).action === "cancel");
    expect(cancels.length).toBeGreaterThan(0);
    for (const f of cancels) {
      expect(f.authority).toBe("none");
      expect(f.lastFailure === "impossible" || f.payment === "failed" || f.payment === "refunded").toBe(true);
      expect(f.lastFailure).not.toBe("conflict");
    }
  });

  it("une divergence met en mode sûr (hold), sans aucune action automatique", () => {
    for (const f of ALL.filter((f) => f.authority === "none" && f.lastFailure === "conflict")) {
      expect(decideUnresolved(f).action).toBe("hold");
    }
  });

  it("D-V3-1 : remboursement intégral définitif sans droit acquis → aucun nouveau droit ; partiel, en cours, litige ou droit acquis → aucune action automatique", () => {
    for (const f of ALL) {
      const action = decideUnresolved(f).action;
      if (f.payment === "refunded" || f.payment === "partially_refunded" || f.payment === "refund_pending" || f.payment === "disputed") {
        // Un droit déjà décidé n'est jamais révoqué : il est seulement re-projeté.
        if (f.authority === "accepted" || f.authority === "refused") { expect(action).toBe("complete"); continue; }
        // Aucun remboursement, partiel ou non, ne mène à une attribution automatique.
        expect(action, JSON.stringify(f)).not.toBe("complete");
      }
      if (f.payment === "partially_refunded" || f.payment === "disputed" || f.payment === "refund_pending") {
        expect(action, JSON.stringify(f)).not.toBe("cancel");
      }
    }
    expect(decideUnresolved(facts({ request: stripe(), payment: "refunded" }))).toEqual({ action: "cancel", reason: "fully refunded before attribution" });
  });

  it("D-V3-2 : l'attente au-delà d'une heure devient un incident signalé, jamais un refus", () => {
    expect(DEFAULT_UNRESOLVED_POLICY.escalateAfterMs).toBe(3_600_000);
    expect(decideUnresolved(facts({ authority: "unreachable", ageMs: 0 }))).toMatchObject({ action: "wait", escalate: false });
    expect(decideUnresolved(facts({ authority: "unreachable", ageMs: DEFAULT_UNRESOLVED_POLICY.escalateAfterMs })))
      .toMatchObject({ action: "wait", escalate: true });
  });
});

describe("D — décisions attendues", () => {
  it.each([
    ["paiement confirmé, rien de décidé → achever l'attribution", facts({ request: stripe(), payment: "confirmed" }), "complete"],
    ["paiement confirmé mais achèvement impossible → mode sûr (jamais annulé)",
      facts({ request: stripe(), payment: "confirmed", lastFailure: "impossible" }), "hold"],
    ["paiement échoué (jamais encaissé) → refus enregistré", facts({ request: stripe(), payment: "failed" }), "cancel"],
    ["remboursement intégral définitif avant attribution → refus enregistré (D-V3-1)", facts({ request: stripe(), payment: "refunded" }), "cancel"],
    ["remboursement partiel avant attribution → mode sûr, décision humaine (D-V3-1)", facts({ request: stripe(), payment: "partially_refunded" }), "hold"],
    ["remboursement en cours → attente (D-V3-1, incertitude)", facts({ request: stripe(), payment: "refund_pending" }), "wait"],
    ["litige avant attribution → mode sûr (D-V3-1)", facts({ request: stripe(), payment: "disputed" }), "hold"],
    ["remboursement rattaché à une opération non payante → mode sûr", facts({ payment: "refunded" }), "hold"],
    ["remboursement intégral, autorité muette → attente, jamais un refus", facts({ request: stripe(), payment: "refunded", authority: "unreachable" }), "wait"],
    ["origine payante sans paiement lisible → mode sûr", facts({ request: stripe(), payment: "none" }), "hold"],
    ["cadeau HERITAGE, échec transitoire → achever", facts({ lastFailure: "transient" }), "complete"],
    ["consommation expirée (règle) → refus enregistré, la clé n'est pas consommée",
      facts({ request: request("redeem", null), lastFailure: "impossible" }), "cancel"],
    ["époque gelée → attente signalée", facts({ lastFailure: "frozen" }), "wait"],
    ["échec inexpliqué récent → attente", facts({ lastFailure: "unknown" }), "wait"],
    ["échec inexpliqué au-delà d'une heure → mode sûr", facts({ lastFailure: "unknown", ageMs: DEFAULT_UNRESOLVED_POLICY.escalateAfterMs }), "hold"],
  ])("%s", (_, f, action) => {
    expect(decideUnresolved(f).action).toBe(action);
  });

  it("classification des motifs du réconciliateur", () => {
    expect(classifyFailure("unresolved")).toBe("transient");
    expect(classifyFailure("failed", "HH1 copy conflict at rank 3")).toBe("conflict");
    expect(classifyFailure("failed", "HH1 chain extends beyond a frozen head")).toBe("conflict");
    expect(classifyFailure("failed", "HH1 authority frozen")).toBe("frozen");
    expect(classifyFailure("failed", "HH1 redemption expired")).toBe("impossible");
    expect(classifyFailure("failed", "HH1 replacement expired")).toBe("impossible");
    expect(classifyFailure("failed", "erreur non HH1 masquée")).toBe("unknown");
    expect(classifyFailure("failed")).toBe("unknown");
  });

  it("exécution : achever = acceptation demandée ; annuler = refus demandé ; attendre et mode sûr n'appellent rien", async () => {
    const calls: boolean[] = [];
    const execute = async (_: Request, accepted: boolean) => { calls.push(accepted); return { outcome: accepted ? "applied" as const : "cancelled" as const }; };
    const r = request();
    expect(await applyUnresolved({ action: "complete" }, r, execute)).toBe("applied");
    expect(await applyUnresolved({ action: "cancel", reason: "x" }, r, execute)).toBe("cancelled");
    expect(await applyUnresolved({ action: "wait", escalate: false, reason: "x" }, r, execute)).toBe("waiting");
    expect(await applyUnresolved({ action: "hold", reason: "x" }, r, execute)).toBe("held");
    expect(calls).toEqual([true, false]);
  });
});

describe("Arbitrage 3 — messages aux familles (FR, EN, ES)", () => {
  const ALL_FACTS: FamilyStatusFacts[] = [true, false].flatMap((recorded) => [true, false].flatMap((trackingAvailable) =>
    PAYMENTS.flatMap((payment) => (["applied", "cancelled", null] as const).flatMap((outcome) =>
      ([undefined, "complete", "wait", "cancel", "hold"] as const).flatMap((policy) => [false, true].flatMap((escalated) =>
        [false, true].flatMap((noChargeVerified) => [false, true].map((authorizationHold) =>
          ({ recorded, trackingAvailable, payment, outcome, policy, escalated, noChargeVerified, authorizationHold })))))))));
  const keys = Object.keys(FAMILY_STATUS_TEXTS.fr) as FamilyStatusKey[];

  it("les trois langues ont exactement les mêmes messages, tous non vides", () => {
    for (const language of LANGUAGES) {
      expect(Object.keys(FAMILY_STATUS_TEXTS[language]).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(FAMILY_STATUS_TEXTS[language][key].title.length).toBeGreaterThan(0);
        expect(FAMILY_STATUS_TEXTS[language][key].body.length).toBeGreaterThan(0);
      }
    }
  });

  it("la formulation de la PO est reprise mot pour mot pour la demande enregistrée", () => {
    expect(FAMILY_STATUS_TEXTS.fr["pending.durable"]).toEqual({ title: "Encore un petit instant…", body:
      "Nous finalisons l’activation de votre hommage Premium. Vous pouvez quitter cette page et retrouver le suivi de votre activation dans votre espace famille. Vous n’avez rien à refaire." });
  });

  it("D-V3-3 : les trois formulations de la PO sont reprises mot pour mot", () => {
    expect(FAMILY_STATUS_TEXTS.fr["payment.failed"]).toEqual({ title: "Votre paiement n’a pas abouti", body:
      "Aucun montant n’a été prélevé. Votre hommage est conservé. Vous pouvez réessayer lorsque vous le souhaitez." });
    expect(FAMILY_STATUS_TEXTS.fr["payment.verifying"]).toEqual({ title: "Encore un petit instant…", body:
      "Nous vérifions votre paiement. Votre hommage est conservé. Pour le moment, vous n’avez aucune démarche supplémentaire à effectuer." });
    expect(FAMILY_STATUS_TEXTS.fr["paid.pending.recording"]).toEqual({ title: "Votre paiement est bien confirmé", body:
      "Nous finalisons l’activation de votre hommage Premium. Vous n’avez rien à refaire." });
    // Le message d'autorisation temporaire est une PROPOSITION, à faire valider par la PO.
    expect(PROPOSED_FAMILY_STATUS).toEqual(["payment.failed.hold"]);
  });

  it("D-V3-3 : chaque affirmation sur le paiement est soutenue par un état vérifié", () => {
    const noCharge = { fr: /Aucun montant n’a été prélevé/, en: /No amount has been charged/, es: /No se ha cobrado ningún importe/ };
    const confirmed = { fr: /paiement est bien confirmé/, en: /payment is confirmed/, es: /pago está confirmado/ };
    const failed = { fr: /paiement n’a pas abouti/, en: /payment did not go through/, es: /pago no se ha completado/ };
    for (const f of ALL_FACTS) {
      const key = familyStatus(f);
      for (const language of LANGUAGES) {
        const { title, body } = FAMILY_STATUS_TEXTS[language][key];
        const text = `${title} ${body}`;
        // « Aucun montant prélevé » : échec définitif, absence de prélèvement vérifiée, aucune autorisation en cours.
        if (noCharge[language].test(text)) {
          expect(f.payment === "failed" && f.noChargeVerified && !f.authorizationHold, `${language} ${key} ${JSON.stringify(f)}`).toBe(true);
        }
        if (confirmed[language].test(text)) expect(f.payment, `${language} ${key}`).toBe("confirmed");
        if (failed[language].test(text)) expect(f.payment, `${language} ${key}`).toBe("failed");
      }
      // Un échec technique ou non vérifié n'est jamais présenté comme un échec de paiement.
      if (f.payment === "failed" && !f.noChargeVerified && !f.authorizationHold && f.outcome !== "applied") expect(key).toBe("payment.verifying");
      // Une autorisation temporaire n'est jamais masquée par « aucun montant prélevé ».
      if (f.payment === "failed" && f.authorizationHold && f.outcome !== "applied") expect(key).toBe("payment.failed.hold");
      // Paiement non soldé : jamais « nous finalisons l'activation ».
      if ((f.payment === "pending" || f.payment === "unknown") && f.outcome === null) {
        expect(["payment.verifying", "delayed"]).toContain(key);
      }
      // Remboursement ou litige : aucune promesse d'activation.
      if (["refunded", "partially_refunded", "refund_pending", "disputed"].includes(f.payment) && f.outcome === null) {
        expect(["checking", "payment.verifying"]).toContain(key);
      }
    }
  });

  it("« quitter la page » et « suivi » seulement si la demande est enregistrée ET le suivi disponible", () => {
    const leave = { fr: /quitter cette page|retrouver le suivi|retrouverez le suivi/, en: /leave this page|follow/, es: /salir de esta página|seguir/ };
    for (const f of ALL_FACTS) {
      const key = familyStatus(f);
      for (const language of LANGUAGES) {
        const text = FAMILY_STATUS_TEXTS[language][key].body;
        if (!(f.recorded && f.trackingAvailable) && f.outcome !== "applied" && f.outcome !== "cancelled") {
          expect(text, `${language} ${key}`).not.toMatch(leave[language]);
        }
      }
    }
  });

  it("« activé » seulement après application ; un paiement confirmé n'est jamais suivi d'un message d'échec", () => {
    for (const f of ALL_FACTS) {
      const key = familyStatus(f);
      expect(key === "activated").toBe(f.outcome === "applied");
      if (f.payment === "confirmed") expect(key).not.toBe("not_completed");
      if (f.outcome === null) expect(key).not.toBe("not_completed");
    }
    for (const language of LANGUAGES) {
      for (const key of keys.filter((k) => k !== "activated")) {
        expect(FAMILY_STATUS_TEXTS[language][key].title + FAMILY_STATUS_TEXTS[language][key].body)
          .not.toMatch(/\b(est activé|is active|está activado)\b/);
      }
    }
  });

  it("aucun jargon technique, aucune invitation à payer de nouveau", () => {
    const forbidden = /HH1|erreur|error|serveur|server|servidor|blob|base de données|database|base de datos|rang|rank|signature|autorité|authority|réconcil|reconcil|timeout|délai d'attente|bug|incident|technique|technical|técnic|payer à nouveau|payer de nouveau|repayer|pay again|pagar de nuevo|volver a pagar|nouveau paiement|new payment|nuevo pago/i;
    for (const language of LANGUAGES) {
      for (const key of keys) {
        const { title, body } = FAMILY_STATUS_TEXTS[language][key];
        expect(`${title} ${body}`, `${language} ${key}`).not.toMatch(forbidden);
      }
    }
  });
});
