/**
 * 10-C.1-C — types du parcours familial partagés avec le NAVIGATEUR.
 *
 * Module de types PUR : aucun import. Les composants clients l'importent à
 * la place de `family-commerce.ts`, dont les types dépendent des modules
 * serveur du commerce Stripe ; la frontière server-only
 * (lib/entitlement/server-only-boundary.test.ts) suit volontairement aussi
 * les `import type`.
 */

/** Ce que l'écran dit de l'état commercial d'un hommage. */
export type FamilyCommerceView =
  /** Hommage gratuit, aucune tentative en cours. */
  | "free"
  /** La dernière tentative a été payée et les droits accordés. */
  | "confirmed"
  /** Hommage complet par un autre moyen, ou déjà complet. */
  | "already_complete"
  /** Paiement ou attribution en cours de vérification. */
  | "verifying"
  /** Moyen de paiement différé (traitement en cours chez le fournisseur). */
  | "deferred"
  /** Paiement non finalisé : session ouverte, expirée ou abandonnée. */
  | "not_finalized"
  /** Le paiement a échoué. */
  | "failed"
  /** Paiement reçu nécessitant une intervention, ou incident bloquant. */
  | "review"
  /** Hommage définitivement fermé (ou suppression en cours). */
  | "closed";

/** Libellé de présentation complémentaire, sans changer l'état contractuel. */
export type FamilyCommercePresentation = FamilyCommerceView | "activation_pending";

export interface FamilyCommerceStatus {
  view: FamilyCommerceView;
  presentation?: "failed" | "activation_pending";
  /** Le serveur proposerait un départ vers le paiement (il re-décide toujours). */
  canStart: boolean;
  /** Un état qui peut encore évoluer seul : consultation bornée permise. */
  settling: boolean;
  /** Affichage seulement : langue et ambiance de l'hommage. */
  language: "fr" | "en" | "es" | null;
  ambiance: "light" | "dark";
  /** L'hommage n'a jamais été publié (aucune publication automatique). */
  neverPublished: boolean;
}

/**
 * 10-C.2 — le tarif que la famille a VU, rendu au serveur au moment du choix.
 * Ce n'est qu'une affirmation : le serveur la compare au tarif applicable
 * (commande engagée, sinon registre) et ne facture jamais un montant non montré.
 */
export interface PresentedQuote {
  version: string;
  amountMinor: number;
  /** INFLUENCE-01 — la remise partenaire MONTRÉE ; absente ou null : aucun code montré. */
  partner?: PresentedPartner | null;
}

/** INFLUENCE-01 — code et total affichés : une affirmation, recalculée par le serveur. */
export interface PresentedPartner {
  code: string;
  totalMinor: number;
  /** Rendus par le serveur pour l'affichage ; ignorés au retour. */
  displayName?: string;
  discountBasisPoints?: number;
}

/** INFLUENCE-01 — réponse à la saisie ou au retrait d'un code sur l'offre complète. */
export type PartnerCodeResult =
  | { kind: "applied"; partner: { code: string; displayName: string; discountBasisPoints: number } }
  | { kind: "removed" }
  | { kind: "unavailable" }
  | { kind: "failed" };

/** Les deux actions liées à l'hommage autorisé ; absentes : aucun champ de code. */
export interface PartnerCodeActions {
  apply: (code: string) => Promise<PartnerCodeResult>;
  remove: () => Promise<PartnerCodeResult>;
}

export type FamilyStartResult =
  | { kind: "redirect"; url: string }
  /** 10-C.2 — le tarif a changé depuis l'affichage : rien n'est engagé, nouvelle confirmation. */
  | { kind: "price_changed"; price: PresentedQuote }
  /** INFLUENCE-01 — la remise montrée ne s'applique plus : rien n'est engagé, le tarif sans remise est rendu. */
  | { kind: "code_unavailable" }
  | { kind: "pending" }
  | { kind: "verifying" }
  | { kind: "already_complete" }
  | { kind: "email_unverified" }
  | { kind: "review" }
  | { kind: "closed" }
  | { kind: "refused" }
  | { kind: "unavailable" };

export type FamilyReturnResult =
  | { kind: "state"; memorialId: string; status: FamilyCommerceStatus }
  /** Session inconnue, d'une autre famille ou mal formée : une seule réponse. */
  | { kind: "unknown" }
  | { kind: "unavailable" };

/** Relecture d'état renvoyée au navigateur (app/owner/commerce/actions.ts). */
export type CommerceStatusResult =
  | { kind: "status"; status: FamilyCommerceStatus }
  | { kind: "refused" }
  | { kind: "unavailable" };
