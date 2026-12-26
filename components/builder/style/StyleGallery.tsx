"use client";

import type { ArtisticIdentity, UniverseId } from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import { ArrivingImage } from "@/components/feedback/ArrivingImage";
import { COLLECTION_CARDS } from "@/components/builder/collection-cards";
import { translate } from "@/lib/i18n/translate";
import { availableUniverses } from "@/lib/memorial/artistic-choices";
import styles from "./style.module.css";

/** The catalogue's own light thumbnail (20–60 KB), never an HD Master. */
export function StyleThumbnail({ identity }: { identity: ArtisticIdentity }) {
  const { thumbnail } = identity;
  if (thumbnail === null) return null;
  return (
    <picture className={styles.thumbnail}>
      <source srcSet={thumbnail.avif} type="image/avif" />
      <ArrivingImage src={thumbnail.fallback} alt="" width={thumbnail.width} height={thumbnail.height} decoding="async" loading="lazy" />
    </picture>
  );
}

export function universeName(language: Language, universe: UniverseId): string {
  return translate(language, `style.universe.${universe}`);
}

export function collectionName(language: Language, identity: ArtisticIdentity): string {
  return translate(language, COLLECTION_CARDS[identity.collection].name);
}

/** « Musulman · Épure ». The universe is named only once there are several to
 * choose from: with one, the family never met that word. */
export function creationName(language: Language, identity: ArtisticIdentity, namesUniverse: boolean): string {
  const name = collectionName(language, identity);
  return namesUniverse ? `${universeName(language, identity.universe)} · ${name}` : name;
}

/**
 * UX-H02, first screen — the universes open to this family, in the
 * catalogue's order. It names creations; it asks nothing about the family.
 */
export function UniverseGallery({
  language,
  identities,
  onOpen,
}: {
  language: Language;
  identities: readonly ArtisticIdentity[];
  onOpen: (universe: UniverseId) => void;
}) {
  return (
    <div className={styles.gallery}>
      <p className={styles.intro}>{translate(language, "style.universesText")}</p>
      <ul className={styles.universes}>
        {availableUniverses(identities).map((universe) => (
          <li key={universe}>
            <button type="button" className={styles.card} onClick={() => onOpen(universe)} data-universe={universe}>
              <StyleThumbnail identity={identities.find((entry) => entry.universe === universe)!} />
              <span className={styles.cardName}>{universeName(language, universe)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** UX-H02, second screen — the creations of one universe, side by side. One
 * touch opens the trial. */
export function CollectionGallery({
  language,
  identities,
  universe,
  onTry,
}: {
  language: Language;
  identities: readonly ArtisticIdentity[];
  universe: UniverseId;
  onTry: (identity: ArtisticIdentity) => void;
}) {
  return (
    <div className={styles.gallery}>
      <p className={styles.intro}>{translate(language, "style.collectionsText")}</p>
      <ul className={styles.collections}>
        {identities
          .filter((entry) => entry.universe === universe)
          .map((identity) => (
            <li key={identity.id}>
              <button type="button" className={styles.card} onClick={() => onTry(identity)} data-identity={identity.id}>
                <StyleThumbnail identity={identity} />
                <span className={styles.cardName}>{collectionName(language, identity)}</span>
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
