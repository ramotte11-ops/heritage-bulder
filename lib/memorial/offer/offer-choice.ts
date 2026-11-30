import type { OwnerFreePublicationStatus } from "@/lib/adapters/owner-free-publication-status-repository";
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
 * Le tarif ne figure nulle part dans le code. La source provisoire est la
 * variable `HERITAGE_COMPLETE_OFFER_PRICE_CENTS` (montant TTC en centimes
 * d'euro, paiement unique) ; absente ou illisible : aucun tarif n'est
 * affiché. La source officielle, administrable par le fondateur et
 * synchronisée avec Stripe, relève du lot 10-C.
 */

export const OFFER_CHOICE_FLAG = "HERITAGE_OFFER_CHOICE";
export const COMPLETE_OFFER_PRICE_VARIABLE = "HERITAGE_COMPLETE_OFFER_PRICE_CENTS";

/**
 * Objectif PO de la galerie de l'hommage complet. ANNONCÉ par l'interface E
 * seulement ; son application technique (Builder et publication) relève du
 * lot 10-B3 — l'interface reste désactivée jusque-là.
 */
export const COMPLETE_OFFER_GALLERY_TARGET = 50;

type Env = Readonly<Record<string, string | undefined>>;

export function isOfferChoiceEnabled(env: Env = process.env): boolean {
  return env[OFFER_CHOICE_FLAG] === "enabled";
}

/** Le tarif provisoire de l'hommage complet ; `null` quand il n'est pas configuré ou pas lisible. */
export function readCompleteOfferPrice(env: Env = process.env): CompleteOfferPrice | null {
  const raw = env[COMPLETE_OFFER_PRICE_VARIABLE]?.trim();
  if (raw === undefined || !/^[1-9]\d{0,6}$/.test(raw)) return null;
  return { amountMinor: Number(raw), currency: "EUR", taxIncluded: true, payment: "one_time" };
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
    complete: {
      price: input.price,
      galleryTarget: COMPLETE_OFFER_GALLERY_TARGET,
      maxVideos: VIDEO_HOMMAGE_MAX_VIDEOS,
      maxVideoMinutes: VIDEO_HOMMAGE_MAX_TOTAL_SECONDS / 60,
      // 10-B1 : aucun moyen d'obtention n'est raccordé (Stripe 10-C, clés 10-D, conversion 10-E).
      acquisition: "unavailable",
    },
  };
}
