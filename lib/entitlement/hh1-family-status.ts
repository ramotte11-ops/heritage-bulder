// T5-B2 — vague 3, arbitrage 3 : réassurance des familles. Contrat de
// textes, sans interface (aucun développement runtime dans cette vague) :
// à chaque ÉTAT RÉEL de l'opération correspond un message simple, chaleureux
// et sans jargon, en FR, EN et ES. Les dictionnaires runtime existants ne
// sont pas modifiés ; ces textes les rejoindront au raccordement.
//
// Règles (GO vague 3, arbitrage 3) :
// - « vous pouvez quitter cette page » et « retrouver le suivi » n'apparaissent
//   QUE si la demande est enregistrée durablement ET le suivi disponible ;
// - « activé » n'apparaît que lorsque la projection a appliqué la décision ;
// - une incertitude n'est jamais présentée comme un refus ;
// - aucun message n'invite à payer une seconde fois ;
// - un paiement confirmé est toujours reconnu comme tel.
//
// Préparation vague 4 — arbitrage D-V3-3 (messages relatifs au paiement) :
// - « Votre paiement n'a pas abouti / Aucun montant n'a été prélevé » : SEULEMENT
//   si l'échec est définitif ET l'absence de prélèvement vérifiée
//   (hh1-payment-facts : `noChargeVerified`), jamais déduite d'un échec
//   technique ;
// - autorisation bancaire temporaire : message distinct, PROPOSÉ et soumis à
//   la validation de la PO (`PROPOSED_FAMILY_STATUS`) ;
// - paiement non soldé, état incertain ou contradictoire : « Nous vérifions
//   votre paiement » ;
// - paiement confirmé : formulation de la PO, mot pour mot.
//
// Aucun runtime n'importe ce module (verrou no-runtime-import).
import type { Language } from "@/config/languages";
import type { PaymentState } from "./hh1-unresolved";

export type FamilyStatusKey =
  | "pending.durable"
  | "pending.recording"
  | "paid.pending.durable"
  | "paid.pending.recording"
  | "delayed"
  | "checking"
  | "activated"
  | "not_completed"
  | "payment.verifying"
  | "payment.failed"
  | "payment.failed.hold";

/** Formulations proposées, à faire valider par la PO avant tout raccordement. */
export const PROPOSED_FAMILY_STATUS: readonly FamilyStatusKey[] = ["payment.failed.hold"];

export type FamilyStatusFacts = {
  /** Demande enregistrée durablement (réservation présente dans la projection, relue). */
  recorded: boolean;
  /** Le suivi de l'activation est réellement consultable dans l'espace famille. */
  trackingAvailable: boolean;
  payment: PaymentState;
  /** Issue projetée, si elle existe. */
  outcome: "applied" | "cancelled" | null;
  /** Action de la politique des opérations non résolues au dernier passage. */
  policy?: "complete" | "wait" | "cancel" | "hold";
  /** Attente signalée (au-delà de 15 minutes, hh1-escalation). */
  escalated?: boolean;
  /** Absence de prélèvement VÉRIFIÉE (hh1-payment-facts). */
  noChargeVerified?: boolean;
  /** Autorisation bancaire temporaire présente (hh1-payment-facts). */
  authorizationHold?: boolean;
};

export function familyStatus(facts: FamilyStatusFacts): FamilyStatusKey {
  if (facts.outcome === "applied") return "activated";
  const canLeave = facts.recorded && facts.trackingAvailable;
  const paid = facts.payment === "confirmed";
  // D-V3-3 : l'échec n'est affiché comme tel que s'il est définitif ET l'absence de prélèvement vérifiée.
  if (facts.payment === "failed") {
    if (facts.authorizationHold) return "payment.failed.hold";
    return facts.noChargeVerified ? "payment.failed" : "payment.verifying";
  }
  // Remboursement (intégral, partiel, en cours) ou litige : aucune promesse d'activation.
  if (facts.payment === "refunded" || facts.payment === "partially_refunded" || facts.payment === "refund_pending" ||
      facts.payment === "disputed") {
    if (facts.outcome === "cancelled") return "not_completed";
    return canLeave ? "checking" : "payment.verifying";
  }
  // Un refus projeté ne contredit jamais un paiement confirmé à l'écran : incident à examiner.
  if (facts.outcome === "cancelled") {
    if (paid) return canLeave ? "checking" : "paid.pending.recording";
    return facts.payment === "none" ? "not_completed" : "payment.verifying";
  }
  // Paiement non soldé ou incertain : on vérifie le paiement, on ne finalise rien encore.
  if (facts.payment === "pending" || facts.payment === "unknown") {
    return canLeave && facts.escalated ? "delayed" : "payment.verifying";
  }
  // Incident en cours d'examen (mode sûr, attente signalée) : jamais un refus, rien à refaire.
  if (canLeave && facts.policy === "hold") return "checking";
  if (canLeave && facts.escalated) return "delayed";
  if (paid) return canLeave ? "paid.pending.durable" : "paid.pending.recording";
  return canLeave ? "pending.durable" : "pending.recording";
}

export type FamilyStatusText = { title: string; body: string };

export const FAMILY_STATUS_TEXTS: Readonly<Record<Language, Readonly<Record<FamilyStatusKey, FamilyStatusText>>>> = {
  fr: {
    "pending.durable": {
      title: "Encore un petit instant…",
      body: "Nous finalisons l’activation de votre hommage Premium. Vous pouvez quitter cette page et retrouver le suivi de votre activation dans votre espace famille. Vous n’avez rien à refaire.",
    },
    "pending.recording": {
      title: "Encore un petit instant…",
      body: "Nous finalisons l’activation de votre hommage Premium. Merci de rester sur cette page quelques instants.",
    },
    "paid.pending.durable": {
      title: "Votre paiement est bien confirmé",
      body: "Nous finalisons l’activation de votre hommage Premium. Vous pouvez quitter cette page et retrouver le suivi de votre activation dans votre espace famille. Vous n’avez rien à refaire.",
    },
    "paid.pending.recording": {
      title: "Votre paiement est bien confirmé",
      body: "Nous finalisons l’activation de votre hommage Premium. Vous n’avez rien à refaire.",
    },
    delayed: {
      title: "L’activation prend un peu plus de temps",
      body: "Votre demande est bien enregistrée et nous la suivons attentivement. Vous retrouverez le suivi de votre activation dans votre espace famille. Vous n’avez rien à refaire.",
    },
    checking: {
      title: "Nous veillons sur votre demande",
      body: "Votre demande est bien enregistrée. Nous vérifions encore quelques éléments avant de finaliser l’activation de votre hommage Premium. Vous retrouverez le suivi dans votre espace famille. Vous n’avez rien à refaire.",
    },
    activated: {
      title: "Votre hommage Premium est activé",
      body: "Merci pour votre confiance. Vous retrouvez votre hommage dans votre espace famille.",
    },
    not_completed: {
      title: "L’activation n’a pas pu aboutir",
      body: "Aucune modification n’a été apportée. Vous trouverez le détail de cette demande dans votre espace famille.",
    },
    "payment.verifying": {
      title: "Encore un petit instant…",
      body: "Nous vérifions votre paiement. Votre hommage est conservé. Pour le moment, vous n’avez aucune démarche supplémentaire à effectuer.",
    },
    "payment.failed": {
      title: "Votre paiement n’a pas abouti",
      body: "Aucun montant n’a été prélevé. Votre hommage est conservé. Vous pouvez réessayer lorsque vous le souhaitez.",
    },
    "payment.failed.hold": {
      title: "Votre paiement n’a pas abouti",
      body: "Votre banque peut afficher temporairement une réservation du montant : ce n’est pas un prélèvement, elle sera levée. Votre hommage est conservé.",
    },
  },
  en: {
    "pending.durable": {
      title: "Just a moment…",
      body: "We are completing the activation of your Premium tribute. You can leave this page and follow your activation from your family space. There is nothing more for you to do.",
    },
    "pending.recording": {
      title: "Just a moment…",
      body: "We are completing the activation of your Premium tribute. Please stay on this page for a few moments.",
    },
    "paid.pending.durable": {
      title: "Your payment is confirmed",
      body: "We are completing the activation of your Premium tribute. You can leave this page and follow your activation from your family space. There is nothing more for you to do.",
    },
    "paid.pending.recording": {
      title: "Your payment is confirmed",
      body: "We are completing the activation of your Premium tribute. There is nothing more for you to do.",
    },
    delayed: {
      title: "The activation is taking a little longer",
      body: "Your request is safely recorded and we are following it closely. You can follow your activation from your family space. There is nothing more for you to do.",
    },
    checking: {
      title: "We are looking after your request",
      body: "Your request is safely recorded. We are checking a few details before completing the activation of your Premium tribute. You can follow it from your family space. There is nothing more for you to do.",
    },
    activated: {
      title: "Your Premium tribute is active",
      body: "Thank you for your trust. You will find your tribute in your family space.",
    },
    not_completed: {
      title: "The activation could not be completed",
      body: "Nothing has been changed. You will find the details of this request in your family space.",
    },
    "payment.verifying": {
      title: "Just a moment…",
      body: "We are verifying your payment. Your tribute is kept safe. For now, there is nothing more for you to do.",
    },
    "payment.failed": {
      title: "Your payment did not go through",
      body: "No amount has been charged. Your tribute is kept safe. You can try again whenever you wish.",
    },
    "payment.failed.hold": {
      title: "Your payment did not go through",
      body: "Your bank may temporarily show a reservation of the amount: it is not a charge and it will be released. Your tribute is kept safe.",
    },
  },
  es: {
    "pending.durable": {
      title: "Un momento, por favor…",
      body: "Estamos finalizando la activación de su homenaje Premium. Pueden salir de esta página y seguir la activación desde su espacio familiar. No tienen que hacer nada más.",
    },
    "pending.recording": {
      title: "Un momento, por favor…",
      body: "Estamos finalizando la activación de su homenaje Premium. Les rogamos que permanezcan en esta página unos instantes.",
    },
    "paid.pending.durable": {
      title: "Su pago está confirmado",
      body: "Estamos finalizando la activación de su homenaje Premium. Pueden salir de esta página y seguir la activación desde su espacio familiar. No tienen que hacer nada más.",
    },
    "paid.pending.recording": {
      title: "Su pago está confirmado",
      body: "Estamos finalizando la activación de su homenaje Premium. No tienen que hacer nada más.",
    },
    delayed: {
      title: "La activación está tardando un poco más",
      body: "Su solicitud está bien registrada y la seguimos de cerca. Pueden seguir la activación desde su espacio familiar. No tienen que hacer nada más.",
    },
    checking: {
      title: "Cuidamos de su solicitud",
      body: "Su solicitud está bien registrada. Estamos comprobando algunos detalles antes de finalizar la activación de su homenaje Premium. Pueden seguirla desde su espacio familiar. No tienen que hacer nada más.",
    },
    activated: {
      title: "Su homenaje Premium está activado",
      body: "Gracias por su confianza. Encontrarán su homenaje en su espacio familiar.",
    },
    not_completed: {
      title: "La activación no ha podido completarse",
      body: "No se ha realizado ningún cambio. Encontrarán el detalle de esta solicitud en su espacio familiar.",
    },
    "payment.verifying": {
      title: "Un momento, por favor…",
      body: "Estamos verificando su pago. Su homenaje se conserva. Por el momento, no tienen que hacer ningún trámite adicional.",
    },
    "payment.failed": {
      title: "Su pago no se ha completado",
      body: "No se ha cobrado ningún importe. Su homenaje se conserva. Pueden volver a intentarlo cuando lo deseen.",
    },
    "payment.failed.hold": {
      title: "Su pago no se ha completado",
      body: "Su banco puede mostrar temporalmente una reserva del importe: no es un cobro y se liberará. Su homenaje se conserva.",
    },
  },
};

export function familyStatusText(language: Language, facts: FamilyStatusFacts): FamilyStatusText {
  return FAMILY_STATUS_TEXTS[language][familyStatus(facts)];
}
