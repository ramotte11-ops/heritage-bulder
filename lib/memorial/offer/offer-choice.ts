import type { OwnerFreePublicationStatus } from "@/lib/adapters/owner-free-publication-status-repository";
import { GALLERY_COMPOSITION_CAP } from "@/config/media";
import { FREE_PUBLICATION_GALLERY_LIMIT } from "@/lib/memorial/publication-policy";
import { VIDEO_HOMMAGE_MAX_TOTAL_SECONDS, VIDEO_HOMMAGE_MAX_VIDEOS } from "@/lib/memorial/video/video-hommage";
import type { CompleteOfferPrice, PreviewOfferChoice } from "@/lib/memorial/publication-preview-types";

/**
 * Chef 10, lot 10-B1 — « E · Le choix de l'offre » : ce que le serveur dit à
 * l'aperçu du Builder pour présenter les deux offres. Pur, sans réseau.
 *
 * Protection de la production : l'interface E n'existe que si
 * `HERITAGE_OFFER_CHOICE=enabled`. Absente ou toute autre valeur : le
 * parcours historique A → C est inchangé. Elle reste désactivée tant que
 * l'hommage complet ne peut pas être réellement obtenu sur l'hommage existant
 * (lots 10-C, 10-D, 10-E) : la phrase validée sous l'offre gratuite est une
 * promesse qui doit pouvoir être tenue avant d'être montrée.
 *
 * Ce module ne donne AUCUN droit. Le choix fait dans E reste un état de
 * l'écran : la publication relit toujours le niveau en base
 * (`publish-from-preview.ts`) et la base le refait sous verrou.
 *
 * Le tarif ne figure nulle part dans le code. 10-C.2 : sa seule source est
 * le registre tarifaire, lu côté serveur (`completeOfferAvailability`,
 * lib/commerce/family/runtime.ts) ; indisponible : aucun tarif n'est
 * affiché. L'ancienne variable provisoire `HERITAGE_COMPLETE_OFFER_PRICE_CENTS`
 * est retirée (sa présence rend la configuration Checkout incomplète).
 */

export const OFFER_CHOICE_FLAG = "HERITAGE_OFFER_CHOICE";

/**
 * Galerie de l'hommage complet, hors Hero, annoncée par l'interface E.
 * 10-C.1-C : alignée sur le contrat commercial acquis (500 photographies) et
 * sur la règle réellement appliquée depuis 10-B3-A (`GALLERY_COMPOSITION_CAP`,
 * miroir de `memorial_access_settings.complete_gallery_items_cap`, HD414) :
 * une seule valeur, jamais une seconde source. (10-B1 annonçait 50.)
 */
export const COMPLETE_OFFER_GALLERY_TARGET = GALLERY_COMPOSITION_CAP;

type Env = Readonly<Record<string, string | undefined>>;

export function isOfferChoiceEnabled(env: Env = process.env): boolean {
  return env[OFFER_CHOICE_FLAG] === "enabled";
}

/**
 * L'offre gratuite vue depuis le statut OFFICIEL du compte (QG 017 A2), déjà
 * lu par l'aperçu. Affichage seulement : la base reste l'autorité au moment
 * de publier (HD410, HD409), et un refus y est déjà expliqué à la famille.
 * `unknown` ne se présente jamais ici : l'aperçu échoue fermé avant.
 */
export function freeOfferEligibility(status: OwnerFreePublicationStatus, now: number): PreviewOfferChoice["free"]["eligibility"] {
  switch (status.status) {
    case "window_open": {
      const until = Date.parse(status.windowUntil);
      return Number.isFinite(until) && now < until ? "eligible" : "expired";
    }
    case "opens_on_next_save":
      return "eligible";
    case "used":
      return "used";
    case "expired":
      return "expired";
    default:
      return "expired";
  }
}

export interface OfferChoiceInput {
  enabled: boolean;
  /** `memorials.access_level` as stored. */
  accessLevel: unknown;
  /** The draft has never been published and « Publier » is offered. */
  firstPublicationOffered: boolean;
  /** The account's official free-publication status. */
  freeStatus: OwnerFreePublicationStatus;
  price: CompleteOfferPrice | null;
  now: number;
  /**
   * 10-C.1-C — « checkout » seulement quand le parcours de paiement est
   * réellement raccordé et ouvert (lib/commerce/family/runtime.ts). Absent :
   * « unavailable », comme en 10-B1.
   */
  acquisition?: "checkout" | "unavailable";
}

/**
 * E n'est présentée qu'à une PREMIÈRE publication d'un hommage gratuit. Une
 * famille déjà Premium (`complet`) ne choisit pas de nouveau ; un hommage
 * publié suit la republication 08-C ; sans photo principale, l'invitation A
 * reste bloquée comme aujourd'hui.
 */
export function describeOfferChoice(input: OfferChoiceInput): PreviewOfferChoice | undefined {
  if (!input.enabled || input.accessLevel !== "avis" || !input.firstPublicationOffered) return undefined;
  if (input.freeStatus.status === "unknown") return undefined;
  return {
    free: {
      eligibility: freeOfferEligibility(input.freeStatus, input.now),
      galleryLimit: FREE_PUBLICATION_GALLERY_LIMIT,
    },
    complete: describeCompleteOffer(input.price, input.acquisition),
  };
}

/**
 * UX-G — le droit de publication gratuite ne peut plus servir à cette première
 * publication : l'aperçu le dit AVANT la confirmation. Indépendant des portes
 * commerciales, et sans effet sur l'éligibilité : même lecture du statut
 * officiel que l'interface E, la base décide toujours au moment de publier.
 */
export function describeFreeUnavailable(
  input: Pick<OfferChoiceInput, "accessLevel" | "firstPublicationOffered" | "freeStatus" | "now">,
): "used" | "expired" | undefined {
  if (input.accessLevel !== "avis" || !input.firstPublicationOffered || input.freeStatus.status === "unknown") return undefined;
  const eligibility = freeOfferEligibility(input.freeStatus, input.now);
  return eligibility === "eligible" ? undefined : eligibility;
}

/**
 * 10-C.1-C — ce que l'interface dit de l'hommage complet, partout où il est
 * présenté (E, et la page « hommage complet » de l'espace familial) : une
 * seule description. Tant qu'un tarif n'est pas connu, aucun achat.
 */
export function describeCompleteOffer(
  price: CompleteOfferPrice | null,
  acquisition: "checkout" | "unavailable" = "unavailable",
): PreviewOfferChoice["complete"] {
  return {
    price,
    galleryTarget: COMPLETE_OFFER_GALLERY_TARGET,
    maxVideos: VIDEO_HOMMAGE_MAX_VIDEOS,
    maxVideoMinutes: VIDEO_HOMMAGE_MAX_TOTAL_SECONDS / 60,
    // 10-B1 : aucun moyen d'obtention. 10-C.1-C : Stripe Checkout, quand il est ouvert.
    acquisition: acquisition === "checkout" && price !== null ? "checkout" : "unavailable",
  };
}
