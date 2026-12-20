import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "@/config/languages";
import { FAMILY_STATUS_TEXTS, familyStatus, type FamilyStatusFacts, type FamilyStatusKey } from "./hh1-family-status";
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
const PAYMENTS: PaymentState[] = ["none", "confirmed", "pending", "unknown", "failed", "refunded"];
const FAILURES: (FailureClass | null)[] = [null, "transient", "impossible", "conflict", "frozen", "unknown"];
const AGES = [0, DEFAULT_UNRESOLVED_POLICY.escalateAfterMs];
const KINDS: Request[] = [request(), stripe(), request("issue", "paid_gift"), request("redeem", null), request("replace", null)];

/** Toutes les combinaisons de faits : 5 × 4 × 6 × 6 × 2 = 1 440 cas. */
const ALL = KINDS.flatMap((r) => AUTHORITIES.flatMap((authority) => PAYMENTS.flatMap((payment) =>
  FAILURES.flatMap((lastFailure) => AGES.map((ageMs) => ({ request: r, authority, payment, lastFailure, ageMs }))))));

describe("D — invariants de l'annulation, sur les 1 440 combinaisons de faits", () => {
  it("une décision existante (acceptée ou refusée) n'est jamais annulée : elle est seulement re-projetée", () => {
    for (const f of ALL.filter((f) => f.authority === "accepted" || f.authority === "refused")) {
      expect(decideUnresolved(f)).toEqual({ action: "complete" });
    }
  });

  it("une incertitude technique n'est jamais un refus : autorité muette, échec transitoire, paiement non soldé", () => {
    // Seule exception examinée : un paiement définitivement ÉCHOUÉ (fait Stripe, déterministe), constaté
    // alors que l'autorité répond et ne détient aucune décision ; l'échec transitoire antérieur n'en est pas la cause.
    for (const f of ALL.filter((f) => f.authority === "unreachable" || (f.lastFailure === "transient" && f.payment !== "failed") ||
        f.payment === "pending" || f.payment === "unknown")) {
      expect(decideUnresolved(f).action, JSON.stringify(f)).not.toBe("cancel");
    }
  });

  it("un paiement confirmé n'est jamais contredit : aucune annulation, quel que soit l'échec", () => {
    for (const f of ALL.filter((f) => f.payment === "confirmed")) expect(decideUnresolved(f).action).not.toBe("cancel");
  });

  it("une annulation n'a lieu que sur autorité joignable SANS décision ET cause déterministe (paiement échoué, règle impossible)", () => {
    const cancels = ALL.filter((f) => decideUnresolved(f).action === "cancel");
    expect(cancels.length).toBeGreaterThan(0);
    for (const f of cancels) {
      expect(f.authority).toBe("none");
      expect(f.lastFailure === "impossible" || f.payment === "failed").toBe(true);
      expect(f.lastFailure).not.toBe("conflict");
    }
  });

  it("une divergence met en mode sûr (hold), sans aucune action automatique", () => {
    for (const f of ALL.filter((f) => f.authority === "none" && f.lastFailure === "conflict")) {
      expect(decideUnresolved(f).action).toBe("hold");
    }
  });

  it("l'attente au-delà de 24 h devient un incident signalé, jamais un refus", () => {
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
    ["remboursé avant attribution → mode sûr, décision produit D-V3-1", facts({ request: stripe(), payment: "refunded" }), "hold"],
    ["origine payante sans paiement lisible → mode sûr", facts({ request: stripe(), payment: "none" }), "hold"],
    ["cadeau HERITAGE, échec transitoire → achever", facts({ lastFailure: "transient" }), "complete"],
    ["consommation expirée (règle) → refus enregistré, la clé n'est pas consommée",
      facts({ request: request("redeem", null), lastFailure: "impossible" }), "cancel"],
    ["époque gelée → attente signalée", facts({ lastFailure: "frozen" }), "wait"],
    ["échec inexpliqué récent → attente", facts({ lastFailure: "unknown" }), "wait"],
    ["échec inexpliqué au-delà de 24 h → mode sûr", facts({ lastFailure: "unknown", ageMs: DEFAULT_UNRESOLVED_POLICY.escalateAfterMs }), "hold"],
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
      ([undefined, "complete", "wait", "cancel", "hold"] as const).flatMap((policy) => [false, true].map((escalated) =>
        ({ recorded, trackingAvailable, payment, outcome, policy, escalated })))))));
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
