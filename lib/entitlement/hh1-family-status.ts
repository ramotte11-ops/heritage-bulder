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
  | "not_completed";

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
  /** Attente signalée comme incident exceptionnel (au-delà du délai de la politique). */
  escalated?: boolean;
};

export function familyStatus(facts: FamilyStatusFacts): FamilyStatusKey {
  if (facts.outcome === "applied") return "activated";
  const canLeave = facts.recorded && facts.trackingAvailable;
  const paid = facts.payment === "confirmed";
  // Un refus projeté ne contredit jamais un paiement confirmé à l'écran : incident à examiner.
  if (facts.outcome === "cancelled") return !paid ? "not_completed" : canLeave ? "checking" : "paid.pending.recording";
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
      body: "Nous finalisons l’activation de votre hommage Premium. Merci de rester sur cette page quelques instants. Vous n’avez rien à refaire.",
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
      body: "We are completing the activation of your Premium tribute. Please stay on this page for a few moments. There is nothing more for you to do.",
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
      body: "Estamos finalizando la activación de su homenaje Premium. Les rogamos que permanezcan en esta página unos instantes. No tienen que hacer nada más.",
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
  },
};

export function familyStatusText(language: Language, facts: FamilyStatusFacts): FamilyStatusText {
  return FAMILY_STATUS_TEXTS[language][familyStatus(facts)];
}
