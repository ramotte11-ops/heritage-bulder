import type { AccessLevel } from "@/config/access-levels";

/**
 * QG 008 Lot 3 — what the private preview tells the authenticated Builder
 * about the publication it shows. Plain data, safe for the browser: the
 * server computes every field from the SAVED draft and re-checks all of
 * them when the family confirms (lib/memorial/publish-memorial.ts).
 */

/** A gallery photo the family can choose for an `avis` publication. */
export interface PreviewGalleryChoice {
  mediaId: string;
  /** Owner-only signed URL; `null` when the photo cannot be read right now. */
  readUrl: string | null;
}

export interface PreviewGallery {
  /** Photos prepared in the draft (all kept, published or not). */
  total: number;
  /** `6` for an `avis` gallery, `null` when the level has no limit. */
  limit: number | null;
  /**
   * The ids that will be published, in the Builder's order. `undefined`
   * when there is nothing to choose (6 photos or fewer, or `complet`).
   */
  selection: readonly string[] | undefined;
  /** `true` when the selection is the default (the first six). */
  proposed: boolean;
  /** Every draft photo, in the Builder's order — only when there is a choice. */
  choices: readonly PreviewGalleryChoice[];
}

export type PublicationReadiness =
  /** A draft never published, with its main photo: « Publier » is offered. */
  | "publishable"
  /** A draft without a usable main photo: saving works, publishing does not. */
  | "hero_photo_required"
  /** The first-publication flow is closed. Republication has its own state. */
  | "published"
  /** Any other lifecycle state: nothing is offered. */
  | "unavailable";

export type RepublicationState = "unchanged" | "ready" | "waitingForVideo" | "videoUnavailable" | "mediaUnavailable" | "closed";

export interface PreviewPublication {
  /** The draft revision this preview was computed from. */
  revision: number;
  accessLevel: AccessLevel;
  /** Server-computed fingerprint of exactly what will be published. */
  digest: string;
  gallery: PreviewGallery;
  /** Filled sections reserved to the complete tribute, not published. */
  premiumSections: readonly string[];
  readiness: PublicationReadiness;
  republication?: RepublicationState;
  /** Other active free drafts on the same account. Display-only warning;
   * the publication guard remains unchanged and server-enforced. */
  otherActiveFreeDrafts: number;
  /**
   * T2-UX (UX-10) — the published tribute's public slug, for « Voir mon
   * hommage » / « Copier l'adresse » / « Partager ». Display only, present
   * only once the tribute is published with a well-formed stored slug.
   */
  publicSlug?: string;
  /**
   * 05-R2-B — the signed-in account's address, the one a verification code
   * would be sent to (display only; the server re-reads it when sending).
   * Absent or `null` when unknown.
   */
  accountEmail?: string | null;
  /**
   * 05-R2-B — whether the complete offer's term (06-F : ten years, three
   * months, twelve months) is in service in this database. Absent or
   * `"inactive"`: the confirmation says nothing about those durations.
   * Always absent for a free tribute.
   */
  premiumTerm?: "active" | "inactive";
  /**
   * Chef 10, 10-B1 — « E · Le choix de l'offre ». Present ONLY when the
   * interface is enabled (`HERITAGE_OFFER_CHOICE=enabled`) for the first
   * publication of a free tribute; absent, the historical A → C path is
   * unchanged. Display only: it grants no right (lib/memorial/offer/offer-choice.ts).
   */
  offerChoice?: PreviewOfferChoice;
  /**
   * UX-G — the account's free publication can no longer serve for this first
   * publication: said before anything is confirmed, whatever the commercial
   * gates. Absent when it can. Display only, from the account's official
   * status; the database decides when publishing, as before.
   */
  freeUnavailable?: "used" | "expired";
  /**
   * 07-MUSIQUE — the family's song: it will accompany the published complete
   * tribute (`published`), or stays prepared, unheard, for a free one
   * (`reserved`). Absent without a usable song.
   */
  music?: "published" | "reserved";
}

/** The complete offer's price, from the price registry (10-C.2) — never written in a component. */
export interface CompleteOfferPrice {
  /**
   * 10-C.2 — the registry version (or the engaged order's snapshot) this
   * amount belongs to. The browser presents it back when choosing; the server
   * compares it with what would apply and never charges a price not shown.
   */
  version: string;
  /** Amount in the currency's minor unit (cents), taxes included. */
  amountMinor: number;
  currency: "EUR";
  taxIncluded: true;
  payment: "one_time";
  /**
   * INFLUENCE-01 — programme de partenariats. Absent : fermé, aucun champ de
   * code. `null` : ouvert, aucun code retenu. Sinon la remise appliquée au départ.
   */
  partner?: { code: string; displayName: string; discountBasisPoints: number; totalMinor: number } | null;
}

export interface PreviewOfferChoice {
  free: {
    /** From the account's official status; the database decides again when publishing. */
    eligibility: "eligible" | "used" | "expired";
    /** Gallery photographs a free tribute publishes (the policy's own limit). */
    galleryLimit: number;
  };
  complete: {
    /** `null`: no price is configured, none is shown. */
    price: CompleteOfferPrice | null;
    /** PO target for the complete gallery (enforcement: lot 10-B3). */
    galleryTarget: number;
    maxVideos: number;
    maxVideoMinutes: number;
    /**
     * 10-B1: `unavailable` — no way to obtain the complete offer.
     * 10-C.1-C: `checkout` — the family can leave for Stripe Checkout; the
     * server re-decides everything when the button is pressed.
     */
    acquisition: "unavailable" | "checkout";
  };
}

/** What the confirmation returns to the Builder (no technical message). */
export type PublishFromPreviewOutcome =
  | "published"
  | "republished"
  | "republication_closed"
  | "already_published"
  | "hero_photo_required"
  | "preview_outdated"
  | "free_window_closed"
  | "free_quota_reached"
  | "signed_out"
  | "access_refused"
  /** QG 004-B — the address must be proven once before publishing. */
  | "email_unverified"
  | "failed";

export type PublishFromPreview = (
  revision: number,
  digest: string,
  gallerySelection?: string[],
  operation?: "republish",
) => Promise<PublishFromPreviewOutcome>;
