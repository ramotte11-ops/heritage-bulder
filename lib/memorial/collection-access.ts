import { OFFER_IDS, OFFERS, type OfferId } from "@/config/offers";
import { COLLECTIONS, DEFAULT_COLLECTION, isCollectionId, type CollectionId, type Skin } from "@/config/skins";

/**
 * 13-L1 — the ONE server-side control of a collection's availability to new
 * choices (contrat multicollection V1.1 § 3.9, validation Chef 11 L0 § 7,
 * avenant V1.2 art. 6).
 *
 * Every application entry that WRITES a collection calls it: free creation,
 * guest-draft transfer, activation (HH1 key, trusted entitlement, Etsy
 * claim), the `skin` configuration target, and first publication or
 * republication towards a newly chosen collection. The SQL functions behind
 * those entries are executable by `service_role` only, so this server layer
 * is the gate; nothing a browser sends can open a closed collection on its
 * own: the actor is the session-resolved owner, never a request parameter.
 *
 * It distinguishes (Chef 11 § 7):
 *   1. the right to SELECT a collection for a new choice  → this function;
 *   2. the right to CONSULT an already-published memorial → never gated here
 *      (renderers never read availability);
 *   3. the right to MAINTAIN or republish without changing collection
 *      → never gated here (`isCollectionChange` below is false).
 *
 * Pure on purpose (like `lib/entitlement/offer-skin.ts`): it is called by
 * server code only, but holds no secret today. When the QG fixes the R1
 * list, that list moves to a `server-only` module passed in as
 * `acceptanceOwnerIds`.
 *
 * Épure is open to every family (`COLLECTIONS.epure.openToFamilies` is
 * `true`, PO decision of 2026-12-15: no lock anywhere on the Builder path).
 * The acceptance-account list only matters for a collection that is closed;
 * none is today. Opening or closing is a reviewed code change, never a
 * runtime switch.
 */

/** Owner ids allowed to choose a closed collection for acceptance (R1).
 * Empty on purpose until the QG fixes the nominative list. */
const COLLECTION_ACCEPTANCE_OWNER_IDS: readonly string[] = [];

export interface CollectionActor {
  /** Session-resolved owner id, or null for an anonymous visitor. */
  ownerId: string | null;
}

export function canUseCollection(
  skin: Skin,
  actor: CollectionActor,
  acceptanceOwnerIds: readonly string[] = COLLECTION_ACCEPTANCE_OWNER_IDS,
): boolean {
  // Cultural skins are not collections: their availability is the offer's.
  if (!isCollectionId(skin)) return true;
  if (COLLECTIONS[skin].openToFamilies) return true;
  return actor.ownerId !== null && acceptanceOwnerIds.includes(actor.ownerId);
}

/** The collections of an offer this actor may pick for a new choice, in the
 * offer's order. Never empty for a valid offer: `defaultSkin` is always
 * usable (an open collection or a cultural skin). */
export function usableSkinsForOffer(offerId: OfferId, actor: CollectionActor): readonly Skin[] {
  return OFFERS[offerId].allowedSkins.filter((skin) => canUseCollection(skin, actor));
}

/**
 * 13-L2 — the collections the Builder offers in T07's double crop and T08's
 * selection: the collections of the SAME offer as the memorial's own, usable
 * by this actor (the SQL `skin` target re-checks the offer). A family never
 * sees the collections of another offer, nor one that is not open yet. Only
 * the Intemporel offer carries several today. A skin that is not a
 * collection gives the default one alone: the single tool.
 */
export function builderCollectionChoices(
  skin: string | null | undefined,
  actor: CollectionActor,
  acceptanceOwnerIds: readonly string[] = COLLECTION_ACCEPTANCE_OWNER_IDS,
): readonly CollectionId[] {
  if (typeof skin !== "string" || !isCollectionId(skin)) return [DEFAULT_COLLECTION];
  const offerId = OFFER_IDS.find((id) => OFFERS[id].allowedSkins.includes(skin));
  const usable = (offerId === undefined ? [] : OFFERS[offerId].allowedSkins)
    .filter((candidate) => canUseCollection(candidate, actor, acceptanceOwnerIds))
    .filter(isCollectionId);
  return usable.length === 0 ? [skin] : usable;
}

/** True when a publication would make public a collection different from
 * the one currently published (first publication counts as a change). */
export function isCollectionChange(privateSkin: Skin, publishedSkin: Skin | null | undefined): boolean {
  return publishedSkin === null || publishedSkin === undefined || publishedSkin !== privateSkin;
}

/**
 * Publication-time recheck (Chef 11 § 7): a draft prepared while a collection
 * was open cannot bypass a later closure. Maintenance or republication of an
 * already published collection is never refused here.
 */
export function canPublishCollection(
  privateSkin: Skin,
  publishedSkin: Skin | null | undefined,
  actor: CollectionActor,
  acceptanceOwnerIds: readonly string[] = COLLECTION_ACCEPTANCE_OWNER_IDS,
): boolean {
  return !isCollectionChange(privateSkin, publishedSkin) || canUseCollection(privateSkin, actor, acceptanceOwnerIds);
}
