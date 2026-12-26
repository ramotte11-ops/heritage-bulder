import {
  ARTISTIC_CATALOGUE,
  UNIVERSE_IDS,
  isOpenToFamilies,
  type ArtisticIdentity,
  type UniverseId,
} from "@/config/artistic-catalogue";
import { isCollectionId, type CollectionId } from "@/config/skins";
import { builderCollectionChoices, type CollectionActor } from "@/lib/memorial/collection-access";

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
