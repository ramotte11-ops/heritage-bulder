/**
 * Chef 14, 14-T2 — états d'écran de la conversion Premium par clé.
 * Module pur, sans dépendance serveur : partagé par l'action serveur (qui
 * le calcule) et par le composant client (qui l'affiche). Les phrases
 * décrivent uniquement l'état RELU en base ; rien n'est promis au-delà.
 */

export type KeyConversionStage = "draft" | "online" | "private_after_expiry" | "withdrawn" | "offline_editing";

/** L'état de l'hommage tel que la base l'a relu (sous-ensemble utile à l'écran). */
export interface TributeStageInput {
  everPublished: boolean;
  publiclyVisible: boolean;
  withdrawn: boolean;
  status: string;
}

export type KeyConversionNotice =
  | "missing_key"
  | "invalid_key"
  | "key_refused"
  | "key_expired"
  | "key_pending"
  | "already_premium"
  | "not_recoverable"
  | "memorial_closed"
  | "deletion_pending"
  | "email_unverified"
  | "payment_in_progress"
  | "confirmation_required"
  | "rate_limited"
  | "refused"
  | "unavailable";

export type KeyConversionView =
  | { step: "enter"; notice: KeyConversionNotice | null }
  | { step: "confirm"; stage: KeyConversionStage; keyExpiresAt: string | null; notice: KeyConversionNotice | null }
  | { step: "done"; stage: KeyConversionStage; completeUntil: string | null }
  | { step: "stopped"; notice: KeyConversionNotice };

export const INITIAL_KEY_CONVERSION_VIEW: KeyConversionView = { step: "enter", notice: null };

/** Où en est l'hommage, AVANT (prévisualisation) ou APRÈS (résultat) la conversion. */
export function tributeStage(state: TributeStageInput): KeyConversionStage {
  if (!state.everPublished) return "draft";
  if (state.publiclyVisible) return "online";
  if (state.withdrawn) return "withdrawn";
  if (state.status === "published") return "private_after_expiry";
  return "offline_editing";
}

/** Prix public de l'hommage Premium (contrat A3), montré à titre de référence. */
export const PREMIUM_PRICE_LABEL = "119 € TTC";

export const PREMIUM_BENEFITS: readonly string[] = [
  "Dix années calendaires de présence, en un paiement unique.",
  "Jusqu’à 500 photographies dans la galerie, en plus de la photographie principale.",
  "Jusqu’à six vidéos, vingt minutes au total.",
  "La même adresse, le même QR code, la même collection et la même ambiance.",
  "Vos contenus, médias et contributions déjà présents sont conservés.",
];

/** Ce que la conversion fera, dit avant confirmation. */
export const STAGE_BEFORE: Readonly<Record<KeyConversionStage, string>> = {
  draft:
    "Votre hommage n’a pas encore été publié : il reste un brouillon. Les dix années Premium commenceront le jour de sa première publication.",
  online:
    "Votre hommage reste en ligne, à la même adresse. Les dix années Premium commencent le jour de la conversion.",
  private_after_expiry:
    "La période de visibilité gratuite de votre hommage est terminée : il restera privé après la conversion. Vous seuls déciderez de le remettre en ligne, depuis votre espace familial. Les dix années Premium commencent le jour de la conversion.",
  withdrawn:
    "Vous avez retiré votre hommage de la consultation publique : il restera retiré. Les dix années Premium commencent le jour de la conversion.",
  offline_editing:
    "Votre hommage, déjà publié, est en cours de modification. Les dix années Premium commencent le jour de la conversion.",
};

/** Le résultat réel, relu en base après la conversion. */
export const STAGE_AFTER: Readonly<Record<KeyConversionStage, string>> = {
  draft:
    "Votre hommage est désormais Premium. Il reste un brouillon : les dix années commenceront à sa première publication.",
  online: "Votre hommage est désormais Premium et reste en ligne, à la même adresse.",
  private_after_expiry:
    "Votre hommage est désormais Premium. Il est privé : vous pouvez le remettre en ligne depuis votre espace familial, quand vous le souhaitez.",
  withdrawn:
    "Votre hommage est désormais Premium. Il est privé : vous pouvez le remettre en ligne depuis votre espace familial, quand vous le souhaitez.",
  offline_editing: "Votre hommage est désormais Premium. Il redeviendra visible lorsque vous publierez vos modifications.",
};

export const NOTICES: Readonly<Record<KeyConversionNotice, string>> = {
  missing_key: "Merci de saisir votre clé HERITAGE.",
  invalid_key: "Cette saisie ne correspond pas à une clé HERITAGE. Vérifiez chaque caractère et réessayez.",
  key_refused: "Nous n’avons pas pu utiliser cette clé. Vérifiez-la et réessayez, ou contactez-nous.",
  key_expired: "La validité de cette clé est dépassée. Contactez-nous si vous pensez qu’il s’agit d’une erreur.",
  key_pending: "Cette clé fait l’objet d’une vérification en cours. Merci de réessayer un peu plus tard.",
  already_premium: "Cet hommage est déjà Premium. Votre clé n’a pas été utilisée : vous pouvez la conserver.",
  not_recoverable: "Cet hommage n’est plus récupérable. Votre clé n’a pas été utilisée.",
  memorial_closed: "Cet hommage a été supprimé. Votre clé n’a pas été utilisée.",
  deletion_pending: "Une suppression de cet hommage est en cours. Votre clé n’a pas été utilisée.",
  email_unverified: "Confirmez d’abord votre adresse email depuis votre espace familial. Votre clé n’a pas été utilisée.",
  payment_in_progress: "Un paiement est en cours de vérification pour cet hommage. Votre clé n’a pas été utilisée.",
  confirmation_required: "Merci de cocher la confirmation avant de continuer.",
  rate_limited: "Trop de tentatives. Merci de réessayer dans quelques minutes.",
  refused: "Cette opération n’est pas possible pour cet hommage.",
  unavailable:
    "Le service n’a pas pu répondre. Vous pouvez réessayer : si la conversion avait déjà eu lieu, elle vous sera confirmée sans nouvelle utilisation de la clé.",
};

/** Les refus qui ne laissent rien à corriger dans la saisie de la clé. */
export const TERMINAL_NOTICES: ReadonlySet<KeyConversionNotice> = new Set([
  "already_premium",
  "not_recoverable",
  "memorial_closed",
  "deletion_pending",
  "email_unverified",
  "payment_in_progress",
]);

export function formatFrenchDate(iso: string | null): string | null {
  if (iso === null) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
}
