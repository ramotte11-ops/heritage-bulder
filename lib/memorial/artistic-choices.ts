import {
  ARTISTIC_CATALOGUE,
  UNIVERSE_IDS,
  artisticIdentityOf,
  isOpenToFamilies,
  type ArtisticIdentity,
  type UniverseId,
} from "@/config/artistic-catalogue";
import { isCollectionId, type CollectionId } from "@/config/skins";
import { builderCollectionChoices, canUseCollection, type CollectionActor } from "@/lib/memorial/collection-access";

/**
 * 13-B.01 — discovery for UX-H: what a gallery may show, for whom.
 *
 * `offeredArtisticIdentities` is the family's list. It narrows the existing
 * server-side answer (`builderCollectionChoices`: offer + collection rights)
 * and can never widen it; call it on the server, with the session's owner.
 */
export function offeredArtisticIdentities(
  skin: string | null | undefined,
  actor: CollectionActor,
): readonly ArtisticIdentity[] {
  // A memorial of a historical cultural offer has no choice in this catalogue.
  if (typeof skin === "string" && !isCollectionId(skin)) return [];
  const collections = builderCollectionChoices(skin, actor);
  return ARTISTIC_CATALOGUE.filter((entry) => isOpenToFamilies(entry) && collections.includes(entry.collection));
}

/** Everything that renders, pilots included: teams, benches and PO acceptance
 * only — never a family screen. */
export function reviewableArtisticIdentities(): readonly ArtisticIdentity[] {
  return ARTISTIC_CATALOGUE.filter((entry) => entry.stage !== "planned");
}

/** The universal identities, for the initial choice between collections. */
export function universalIdentities(identities: readonly ArtisticIdentity[]): readonly ArtisticIdentity[] {
  return identities.filter((entry) => entry.universe === "universel");
}

/** The universes present in a list, in catalogue order. */
export function availableUniverses(
  identities: readonly ArtisticIdentity[],
  collection?: CollectionId,
): readonly UniverseId[] {
  return UNIVERSE_IDS.filter((universe) =>
    identities.some((entry) => entry.universe === universe && (collection === undefined || entry.collection === collection)),
  );
}

/**
 * 13-B.02 — the ONE server-side control of a NEW identity choice, called
 * before every write (Builder, guest transfer, publication). It adds to
 * `canUseCollection`; it reads no offer and grants no right.
 */
export function canUseArtisticIdentity(skin: unknown, artisticUniverse: unknown, actor: CollectionActor): boolean {
  const identity = artisticIdentityOf(skin, artisticUniverse);
  return identity !== null && isOpenToFamilies(identity) && canUseCollection(identity.collection, actor);
}

/**
 * Publication-time recheck of the universe (the collection keeps its own,
 * `canPublishCollection`). `published` is null for a first publication.
 * Maintaining the published identity is never refused, even once closed.
 */
export function canPublishArtisticUniverse(
  chosen: { skin: unknown; artisticUniverse: unknown },
  published: { skin: unknown; artisticUniverse: unknown } | null,
  actor: CollectionActor,
): boolean {
  const universe = chosen.artisticUniverse ?? null;
  if (universe === null) return true;
  if (published !== null && published.skin === chosen.skin && published.artisticUniverse === universe) return true;
  return canUseArtisticIdentity(chosen.skin, universe, actor);
}

/**
 * The collections the current Builder offers a memorial. Changing collection
 * keeps the universe, so a collection where that universe is not open is left
 * out. Without a universe: exactly `builderCollectionChoices`.
 */
export function collectionChoicesKeepingUniverse(
  skin: string | null | undefined,
  artisticUniverse: unknown,
  actor: CollectionActor,
): readonly CollectionId[] {
  const choices = builderCollectionChoices(skin, actor);
  if (artisticUniverse === null || artisticUniverse === undefined) return choices;
  return choices.filter((id) => id === skin || canUseArtisticIdentity(id, artisticUniverse, actor));
}
