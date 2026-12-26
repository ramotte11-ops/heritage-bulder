import {
  COLLECTION_IDS,
  COLLECTIONS,
  type ArtisticFamily,
  type CollectionId,
  type Skin,
  type SkinVariant,
} from "@/config/skins";
import { DECOR_FINGERPRINTS } from "@/config/decor-fingerprints";
import { resolveSectionRenderer, type RendererKey } from "@/config/memorial-section-renderers";
import { HERO_COMPOSITIONS, type HeroComposition, type HeroCompositionId } from "@/config/hero-compositions";

/**
 * 13-B.01 — the ONE artistic catalogue: collections × universes.
 *
 * It joins the existing registries and restates none of them: ambiances,
 * artistic family and opening come from `COLLECTIONS`, the renderer from
 * `SECTION_RENDERERS`, image URLs from `DECOR_FINGERPRINTS`. What it adds is
 * the second dimension (the cultural universe) and what a universe brings: a
 * Hero composition, a thumbnail, a qualification stage.
 *
 * It grants no right. Whether a family may choose a collection stays decided
 * by `lib/memorial/collection-access.ts`, server-side; whether an identity can
 * be stored at all is `persistedSkin` (null until a migration, not authorised
 * by this mission, gives it a `memorials.skin_id` value).
 *
 * Pure data: importing it downloads no image and loads no renderer.
 */

/** V1 target. The labels are working names for the teams, never family copy. */
export const UNIVERSE_IDS = ["universel", "musulman", "juif", "chretien", "indien", "africain"] as const;
export type UniverseId = (typeof UNIVERSE_IDS)[number];

export interface UniverseDefinition {
  workingName: string;
  /** The historical cultural offer/skin of the same culture, when one exists
   * (config/offers.ts). For information: those skins are unchanged and are
   * NOT the identities of this catalogue. */
  historicalSkin: Skin | null;
}

export const UNIVERSES: Readonly<Record<UniverseId, UniverseDefinition>> = {
  universel: { workingName: "Universel", historicalSkin: null },
  musulman: { workingName: "Musulman", historicalSkin: "musulman" },
  juif: { workingName: "Juif", historicalSkin: "juif" },
  chretien: { workingName: "Chrétien", historicalSkin: null },
  indien: { workingName: "Indien", historicalSkin: "hindou" },
  africain: { workingName: "Africain", historicalSkin: null },
};

/**
 * - `qualified`: validated by the PO; may be offered, subject to rights.
 * - `pilot`: renders for real, for teams and acceptance only.
 * - `planned`: reserved place; nothing to render, nothing to show.
 */
export type ArtisticStage = "qualified" | "pilot" | "planned";

export type ArtisticIdentityId = `${CollectionId}-${UniverseId}`;

/** Light card illustration (941 × 420, ≈ 20–60 KB): never an HD master. */
export interface ArtisticThumbnail {
  avif: string;
  fallback: string;
  width: number;
  height: number;
}

export interface ArtisticIdentity {
  id: ArtisticIdentityId;
  collection: CollectionId;
  universe: UniverseId;
  /** Decides the photo crop shared by every universe of the collection. */
  family: ArtisticFamily;
  stage: ArtisticStage;
  /** Ambiances actually renderable today; empty while `planned`. */
  ambiances: readonly SkinVariant[];
  /** The `memorials.skin_id` value that stores this identity, or null. */
  persistedSkin: Skin | null;
  thumbnail: ArtisticThumbnail | null;
  heroRenderer: RendererKey | null;
  /** Null for a universal Hero (the renderer's own look) and while planned. */
  heroComposition: HeroCompositionId | null;
}

const CARD_SIZE = { width: 941, height: 420 } as const;

/** What each non-planned (collection, universe) pair brings. */
const RESOURCES: Readonly<
  Partial<
    Record<
      ArtisticIdentityId,
      Pick<ArtisticIdentity, "stage" | "persistedSkin" | "thumbnail" | "heroComposition">
    >
  >
> = {
  "intemporel-universel": {
    stage: "qualified",
    persistedSkin: "intemporel",
    heroComposition: null,
    thumbnail: {
      avif: DECOR_FINGERPRINTS.collectionCardIntemporelAvif.src,
      fallback: DECOR_FINGERPRINTS.collectionCardIntemporel.src,
      ...CARD_SIZE,
    },
  },
  "epure-universel": {
    stage: "qualified",
    persistedSkin: "epure",
    heroComposition: null,
    thumbnail: {
      avif: DECOR_FINGERPRINTS.collectionCardEpureAvif.src,
      fallback: DECOR_FINGERPRINTS.collectionCardEpure.src,
      ...CARD_SIZE,
    },
  },
  "intemporel-musulman": {
    stage: "pilot",
    persistedSkin: null,
    heroComposition: "intemporel-musulman",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.musulmanIntemporelCardAvif.src,
      fallback: DECOR_FINGERPRINTS.musulmanIntemporelCard.src,
      ...CARD_SIZE,
    },
  },
  "epure-musulman": {
    stage: "pilot",
    persistedSkin: null,
    heroComposition: "epure-musulman",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.musulmanEpureCardAvif.src,
      fallback: DECOR_FINGERPRINTS.musulmanEpureCard.src,
      ...CARD_SIZE,
    },
  },
};

function buildIdentity(collection: CollectionId, universe: UniverseId): ArtisticIdentity {
  const id: ArtisticIdentityId = `${collection}-${universe}`;
  const definition = COLLECTIONS[collection];
  const resources = RESOURCES[id];
  const base = { id, collection, universe, family: definition.family };
  if (resources === undefined) {
    return {
      ...base,
      stage: "planned",
      ambiances: [],
      persistedSkin: null,
      thumbnail: null,
      heroRenderer: null,
      heroComposition: null,
    };
  }
  return {
    ...base,
    ...resources,
    ambiances:
      resources.heroComposition === null
        ? definition.variants
        : [HERO_COMPOSITIONS[resources.heroComposition].variant],
    heroRenderer: resolveSectionRenderer("hero", collection),
  };
}

/** Every identity of the V1 target, in display order. */
export const ARTISTIC_CATALOGUE: readonly ArtisticIdentity[] = COLLECTION_IDS.flatMap((collection) =>
  UNIVERSE_IDS.map((universe) => buildIdentity(collection, universe)),
);

const BY_ID: ReadonlyMap<string, ArtisticIdentity> = new Map(ARTISTIC_CATALOGUE.map((entry) => [entry.id, entry]));

export function isArtisticIdentityId(value: unknown): value is ArtisticIdentityId {
  return typeof value === "string" && BY_ID.has(value);
}

export function artisticIdentity(id: ArtisticIdentityId): ArtisticIdentity {
  return BY_ID.get(id)!;
}

/** The identity a stored skin displays, or null for a skin outside this
 * catalogue (the historical cultural offers): never a default. */
export function artisticIdentityOfSkin(skin: string | null | undefined): ArtisticIdentity | null {
  if (skin === null || skin === undefined) return null;
  return ARTISTIC_CATALOGUE.find((entry) => entry.persistedSkin === skin) ?? null;
}

/** The ambiance shown for a wished one: the wish when shipped, otherwise the
 * identity's first ambiance; null when there is nothing to render. */
export function artisticAmbiance(identity: ArtisticIdentity, wished: SkinVariant): SkinVariant | null {
  return identity.ambiances.includes(wished) ? wished : identity.ambiances[0] ?? null;
}

export function heroCompositionOf(identity: ArtisticIdentity): HeroComposition | null {
  return identity.heroComposition === null ? null : HERO_COMPOSITIONS[identity.heroComposition];
}

/**
 * May this identity be offered to a family at all? Qualified, storable, its
 * collection open, and no provisional inscription. Rights come on top
 * (`offeredArtisticIdentities`).
 */
export function isOpenToFamilies(identity: ArtisticIdentity): boolean {
  const inscription = heroCompositionOf(identity)?.inscription ?? null;
  return (
    identity.stage === "qualified" &&
    identity.persistedSkin !== null &&
    COLLECTIONS[identity.collection].openToFamilies &&
    (inscription === null || inscription.validated)
  );
}
