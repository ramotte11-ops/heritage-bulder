// T5-B2 — vague 3, lot D. Politique des opérations non résolues (arbitrage 3).
//
// Une opération « non résolue » est une demande enregistrée (réservée dans la
// projection) dont l'issue n'est pas encore connue de la famille. Cette
// politique dit quoi faire à chaque passage du réconciliateur ; elle est pure
// et testée isolément, l'exécution passe par Hh1Durability.
//
// Invariants (GO vague 3, §D) — une annulation ne doit jamais :
//   1. effacer une décision confirmée : toute décision existante, acceptée
//      ou refusée, est seulement RE-PROJETÉE (« complete ») ;
//   2. libérer indûment une clé consommée : une annulation est un REFUS
//      enregistré par l'autorité, sous la même exclusion (CAS) qu'une
//      acceptation ; si une acceptation l'a précédée, c'est elle qui est
//      rendue et projetée ;
//   3. provoquer une double attribution : une seule décision par opération
//      (I1), quel que soit le nombre de passages concurrents ;
//   4. transformer une incertitude technique en refus : l'annulation exige
//      une autorité JOIGNABLE qui ne détient aucune décision ET une cause
//      DÉTERMINISTE d'impossibilité ; une panne, une échéance ou un paiement
//      dont l'état est inconnu ne mènent qu'à l'attente ;
//   5. contredire un paiement confirmé : un paiement confirmé n'est jamais
//      annulé, l'attribution est seulement achevée.
//
// Préparation vague 4 — arbitrages PO intégrés :
//   D-V3-1 Remboursement INTÉGRAL définitivement confirmé, aucun droit acquis
//          (l'autorité répond et ne détient aucune décision) : aucun nouveau
//          droit, refus enregistré. Le contenu de l'hommage n'est jamais
//          touché (HH1 ne porte que le droit). Remboursement en cours,
//          litige ou droit déjà attribué : aucune action automatique,
//          jamais de révocation.
//   Vague 4, arbitrage PO n° 3 : un remboursement PARTIEL n'entraîne aucune
//          réduction automatique des droits Premium ni de leur durée ; il est
//          traité comme un paiement confirmé (attribution achevée, jamais
//          annulée). Écart avec le commerce Chef 10 (`refund_recorded` retient
//          avant attribution) : à aligner, hh1-v4-transition-chef10.md. Course remboursement / attribution : la même
//          exclusion (CAS) tranche ; une acceptation antérieure l'emporte et
//          n'est jamais révoquée (incident `refund_recorded` côté Chef 10).
//   D-V3-2 Une attente ne devient incident qu'au-delà d'une heure ; l'alerte à
//          15 minutes et la confirmation différée à 10 secondes sont dans
//          hh1-escalation.ts.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import type { Request } from "./hh1-proof";

/**
 * État du paiement lié, lu dans le commerce (contrat Chef 10, correspondance :
 * hh1-payment-facts.ts), "none" si l'opération n'en a pas.
 * - "refunded" : remboursement INTÉGRAL définitivement confirmé (aucun en cours) ;
 * - "partially_refunded" : remboursement partiel abouti, aucun en cours (droits intacts) ;
 * - "refund_pending" : un remboursement est créé, pas encore abouti ;
 * - "disputed" : litige ouvert ou perdu.
 */
export type PaymentState =
  | "none" | "confirmed" | "pending" | "unknown" | "failed"
  | "refunded" | "partially_refunded" | "refund_pending" | "disputed";

/** Ce que l'autorité dit de l'opération ; "unreachable" : aucune réponse exploitable. */
export type AuthorityState = "accepted" | "refused" | "none" | "unreachable";

/** Dernier échec observé par le réconciliateur, classé par `classifyFailure`. */
export type FailureClass = "transient" | "impossible" | "conflict" | "frozen" | "unknown";

export type UnresolvedFacts = {
  request: Request;
  authority: AuthorityState;
  payment: PaymentState;
  lastFailure: FailureClass | null;
  /** Ancienneté de la demande (ms), depuis sa réservation. */
  ageMs: number;
};

export type UnresolvedAction =
  /** Rejeu identique, acceptation demandée : achève l'attribution ou re-projette la décision existante. */
  | { action: "complete" }
  /** Ne rien décider ; reprise au passage suivant. `escalate` : incident exceptionnel signalé. */
  | { action: "wait"; escalate: boolean; reason: string }
  /** Enregistrer un REFUS par l'autorité (jamais une suppression) ; une acceptation antérieure l'emporte. */
  | { action: "cancel"; reason: string }
  /** Mode sûr : aucune action automatique, alerte immédiate. */
  | { action: "hold"; reason: string };

export type UnresolvedPolicy = {
  /** Au-delà, une attente devient un incident exceptionnel signalé (jamais un refus). */
  escalateAfterMs: number;
};

/** D-V3-2 : au-delà d'une heure, une opération toujours en attente est un incident prioritaire. */
export const DEFAULT_UNRESOLVED_POLICY: UnresolvedPolicy = { escalateAfterMs: 3_600_000 };

/**
 * Classe un motif d'échec du réconciliateur (message HH1 sans valeur).
 * "impossible" ne couvre que les impossibilités de règle produit, prouvées
 * par la décision elle-même (délai de remplacement ou de consommation
 * dépassé, prolongation devenue sans objet).
 */
export function classifyFailure(result: "unresolved" | "failed", reason?: string): FailureClass {
  if (result === "unresolved") return "transient";
  if (reason === undefined) return "unknown";
  if (/^HH1 copy conflict|^HH1 chain extends beyond a frozen head|^HH1 candidate divergence|^HH1 operation parameters changed|^HH1 stale generation or scope/.test(reason)) {
    return "conflict";
  }
  if (/^HH1 authority frozen/.test(reason)) return "frozen";
  if (/^HH1 replacement expired$|^HH1 redemption expired$|^Invalid HH1 extension decision$/.test(reason)) return "impossible";
  return "unknown";
}

const paymentRelated = (request: Request) =>
  request.kind === "issue" && (request.origin === "stripe_direct" || request.origin === "paid_gift");

export function decideUnresolved(facts: UnresolvedFacts, policy: UnresolvedPolicy = DEFAULT_UNRESOLVED_POLICY): UnresolvedAction {
  const late = facts.ageMs >= policy.escalateAfterMs;
  const wait = (reason: string): UnresolvedAction => ({ action: "wait", escalate: late, reason });

  // 1. Une décision existe : elle est préservée et seulement re-projetée, jamais remplacée.
  if (facts.authority === "accepted" || facts.authority === "refused") return { action: "complete" };
  // 2. Incohérence (copie divergente, chaîne au-delà du gel, paramètres changés) : mode sûr.
  if (facts.lastFailure === "conflict") return { action: "hold", reason: "divergence detected" };
  // 3. Autorité muette ou époque gelée : on ne sait rien, on attend (gel : passage à une nouvelle époque).
  if (facts.authority === "unreachable") return wait("authority unreachable");
  if (facts.lastFailure === "frozen") return { action: "wait", escalate: true, reason: "epoch frozen" };

  // L'autorité répond et ne détient AUCUNE décision. L'état du PAIEMENT prime sur l'origine
  // déclarée : un paiement lisible, quel que soit le type d'opération, est toujours protégé.
  // 4. Paiement confirmé : l'attribution est due. Jamais d'annulation, même si l'achèvement échoue.
  // Arbitrage PO vague 4 n° 3 : un remboursement PARTIEL ne réduit aucun droit ni sa durée ;
  // le paiement reste dû pour sa part conservée, l'attribution s'achève à l'identique.
  if (facts.payment === "confirmed" || facts.payment === "partially_refunded") {
    return facts.lastFailure === "impossible" || facts.lastFailure === "unknown"
      ? { action: "hold", reason: "confirmed payment cannot be honoured automatically" }
      : { action: "complete" };
  }
  // 5. Paiement ou remboursement en cours, état inconnu : l'incertitude n'est jamais un refus.
  if (facts.payment === "pending" || facts.payment === "unknown" || facts.payment === "refund_pending") {
    return wait("payment not settled");
  }
  // 6. D-V3-1 : remboursement intégral définitif, aucun droit acquis → aucun nouveau droit (refus enregistré).
  if (facts.payment === "refunded") {
    return paymentRelated(facts.request) ? { action: "cancel", reason: "fully refunded before attribution" }
      : { action: "hold", reason: "payment attached to an unpaid operation" };
  }
  // D-V3-1 : litige → aucune action automatique, décision humaine.
  if (facts.payment === "disputed") return { action: "hold", reason: "disputed before attribution" };
  if (facts.payment === "failed") {
    // 7. Paiement définitivement échoué (jamais encaissé) d'une attribution payante : refus enregistré.
    return paymentRelated(facts.request) ? { action: "cancel", reason: "payment failed" }
      : { action: "hold", reason: "payment attached to an unpaid operation" };
  }
  if (paymentRelated(facts.request)) {
    // Une attribution payante sans paiement lisible : incohérence, jamais une annulation silencieuse.
    return { action: "hold", reason: "paid origin without payment" };
  }

  // 8. Sans paiement : impossibilité de règle prouvée → refus enregistré ; sinon on achève la demande.
  if (facts.lastFailure === "impossible") return { action: "cancel", reason: "request no longer possible" };
  if (facts.lastFailure === "unknown") return late ? { action: "hold", reason: "repeated unexplained failure" } : wait("unexplained failure");
  return { action: "complete" };
}

/**
 * Exécute l'action par Hh1Durability. Une annulation passe par l'autorité
 * (refus sous CAS) : si une acceptation existe déjà, `execute` la rend et la
 * projette, et le résultat est "applied" — la décision confirmée gagne.
 */
export async function applyUnresolved(action: UnresolvedAction, request: Request,
  execute: (request: Request, accepted: boolean) => Promise<{ outcome: "applied" | "cancelled" }>):
  Promise<"applied" | "cancelled" | "waiting" | "held"> {
  if (action.action === "complete") return (await execute(request, true)).outcome;
  if (action.action === "cancel") return (await execute(request, false)).outcome;
  return action.action === "wait" ? "waiting" : "held";
}
