import type {
  IncidentStateFilter, IncidentType, OrderFinancialState, OrderGrantState, OrderPaymentState,
  PaymentReconciliation, PaymentRole,
} from "@/lib/commerce/admin/admin-reads";

export const paymentState = {
  creating: "Création en cours", unknown: "État inconnu", open: "En attente de paiement",
  processing: "Traitement en cours", paid: "Paiement confirmé", no_charge: "Sans montant dû",
  failed: "Paiement échoué", expired: "Expiré", create_failed: "Création échouée",
} satisfies Record<OrderPaymentState, string>;

export const grantState = {
  pending: "En attente", granted: "Premium accordé", held: "En attente d’arbitrage",
  refused_deleted: "Refusé · hommage supprimé", refused_duplicate: "Refusé · doublon",
  refused_mismatch: "Refusé · incohérence", not_applicable: "Sans objet",
} satisfies Record<OrderGrantState, string>;

export const financialState = {
  none: "Aucun encaissement", collected: "Encaissé", partially_refunded: "Remboursé en partie",
  refunded: "Remboursé", disputed: "Contesté", dispute_lost: "Contestation perdue",
} satisfies Record<OrderFinancialState, string>;

export const paymentRole = {
  primary: "Achat", excess: "Encaissement en trop", orphan: "Sans commande identifiée",
} satisfies Record<PaymentRole, string>;

export const reconciliationState = {
  attached: "Rattaché dès l’inscription", reconciled: "Rapproché après inscription",
  orphan_unreconciled: "Non rapproché",
} satisfies Record<PaymentReconciliation, string>;

export const incidentState = {
  active: "Tous les incidents actifs", open: "Ouvert", awaiting_po: "En attente de la PO",
  resolved: "Résolu", dismissed: "Classé",
} satisfies Record<IncidentStateFilter, string>;

export const incidentType = {
  deleted_memorial_payment: "Paiement sur un hommage supprimé",
  duplicate_payment: "Paiement en double",
  payment_mismatch: "Paiement incohérent",
  unauthorized_discount: "Remise non autorisée",
  no_payment_required: "Aucun paiement requis",
  upgrade_refused: "Attribution Premium refusée",
  late_payment_correction: "Correction d’un paiement tardif",
  session_conflict: "Sessions de paiement en conflit",
  orphan_session: "Session sans commande identifiée",
  creation_unresolved: "Création de session non aboutie",
  event_unprocessable: "Événement impossible à traiter",
  dispute_opened: "Contestation ouverte",
  refund_recorded: "Remboursement enregistré",
  financial_mismatch: "Écart financier",
  excess_payment: "Encaissement en trop",
  financial_incompatibility: "Incompatibilité financière",
} satisfies Record<IncidentType, string>;

export const objectState = {
  succeeded: "Acquis", pending: "En attente", requires_action: "Intervention requise",
  failed: "Échoué", canceled: "Annulé", warning_needs_response: "Alerte · réponse attendue",
  warning_under_review: "Alerte · en cours d’examen", needs_response: "Réponse attendue",
  under_review: "En cours d’examen", appeal_needs_response: "Recours · réponse attendue",
  appeal_under_review: "Recours en cours d’examen", won: "Gagnée", lost: "Perdue",
  prevented: "Évitée", warning_closed: "Alerte close",
};

export const recommendedAction = {
  refund_full_payment: "Examiner un remboursement intégral", verify_payment: "Vérifier le paiement",
  review_dispute: "Examiner la contestation", review_refund: "Examiner le remboursement",
  investigate: "Examiner l’incident", none: "Aucune suite recommandée",
};
