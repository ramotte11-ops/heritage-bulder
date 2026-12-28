import {
  COLLECTION_IDS,
  COLLECTIONS,
  type ArtisticFamily,
  isCollectionId,
  offersAmbianceChoice,
  type CollectionId,
  type Skin,
  type SkinVariant,
} from "@/config/skins";
import { DECOR_FINGERPRINTS } from "@/config/decor-fingerprints";
import { resolveSectionRenderer, type RendererKey } from "@/config/memorial-section-renderers";
import { CEREMONY_COMPOSITIONS, type CeremonyComposition } from "@/config/ceremony-compositions";
import { LIFE_STORY_COMPOSITIONS, type LifeStoryComposition } from "@/config/life-story-compositions";
import { GALLERY_COMPOSITIONS, type GalleryComposition } from "@/config/gallery-compositions";
import { SYMBOLIC_OFFERINGS_COMPOSITIONS, type OfferingsCulturalComposition } from "@/config/symbolic-offerings-compositions";
import { CONTRIBUTIONS_COMPOSITIONS, type ContributionsComposition } from "@/config/contributions-compositions";
import { VIDEO_COMPOSITIONS, type VideoComposition } from "@/config/video-compositions";
import { TRADITIONS_COMPOSITIONS, type TraditionsComposition } from "@/config/traditions-compositions";
import { HERO_COMPOSITIONS, type HeroComposition, type HeroCompositionId } from "@/config/hero-compositions";
import {
  DEATH_NOTICE_COMPOSITIONS,
  type DeathNoticeComposition,
} from "@/config/death-notice-compositions";
import { LOCAL_QUALIFICATION } from "@/config/artistic-qualification";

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
 * by `lib/memorial/collection-access.ts`, server-side.
 *
 * 13-B.02 — an identity is stored as TWO values (`storedArtisticIdentity`):
 * the collection in `memorials.skin_id`, unchanged, and the universe in
 * `memorials.artistic_universe`, null for the universal Hero. No offer, right
 * or duration ever reads the second one.
 *
 * Pure data: importing it downloads no image and loads no renderer.
 */

/** V1 target, in the PO's reference order (UX-H02), which every screen
 * follows. The labels below are working names for the teams, never family
 * copy (families read `style.universe.*`). */
export const UNIVERSE_IDS = ["universel", "chretien", "musulman", "juif", "indien", "africain"] as const;
export type UniverseId = (typeof UNIVERSE_IDS)[number];

/** What `artistic_universe` can hold; the universal Hero is stored as null. */
export type StoredUniverse = Exclude<UniverseId, "universel">;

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
      Pick<ArtisticIdentity, "stage" | "thumbnail" | "heroComposition">
    >
  >
> = {
  "intemporel-universel": {
    stage: "qualified",
    heroComposition: null,
    thumbnail: {
      avif: DECOR_FINGERPRINTS.collectionCardIntemporelAvif.src,
      fallback: DECOR_FINGERPRINTS.collectionCardIntemporel.src,
      ...CARD_SIZE,
    },
  },
  "epure-universel": {
    stage: "qualified",
    heroComposition: null,
    thumbnail: {
      avif: DECOR_FINGERPRINTS.collectionCardEpureAvif.src,
      fallback: DECOR_FINGERPRINTS.collectionCardEpure.src,
      ...CARD_SIZE,
    },
  },
  "intemporel-musulman": {
    stage: "qualified",
    heroComposition: "intemporel-musulman",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.musulmanIntemporelCardAvif.src,
      fallback: DECOR_FINGERPRINTS.musulmanIntemporelCard.src,
      ...CARD_SIZE,
    },
  },
  "epure-musulman": {
    stage: "qualified",
    heroComposition: "epure-musulman",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.musulmanEpureCardAvif.src,
      fallback: DECOR_FINGERPRINTS.musulmanEpureCard.src,
      ...CARD_SIZE,
    },
  },
  "intemporel-chretien": {
    stage: "qualified",
    heroComposition: "intemporel-chretien",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.chretienIntemporelCardAvif.src,
      fallback: DECOR_FINGERPRINTS.chretienIntemporelCard.src,
      ...CARD_SIZE,
    },
  },
  "epure-chretien": {
    stage: "qualified",
    heroComposition: "epure-chretien",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.chretienEpureCardAvif.src,
      fallback: DECOR_FINGERPRINTS.chretienEpureCard.src,
      ...CARD_SIZE,
    },
  },
  "intemporel-juif": {
    stage: "qualified",
    heroComposition: "intemporel-juif",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.juifIntemporelCardAvif.src,
      fallback: DECOR_FINGERPRINTS.juifIntemporelCard.src,
      ...CARD_SIZE,
    },
  },
  "epure-juif": {
    stage: "qualified",
    heroComposition: "epure-juif",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.juifEpureCardAvif.src,
      fallback: DECOR_FINGERPRINTS.juifEpureCard.src,
      ...CARD_SIZE,
    },
  },
  "intemporel-indien": {
    stage: "qualified",
    heroComposition: "intemporel-indien",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.indienIntemporelCardAvif.src,
      fallback: DECOR_FINGERPRINTS.indienIntemporelCard.src,
      ...CARD_SIZE,
    },
  },
  "epure-indien": {
    stage: "qualified",
    heroComposition: "epure-indien",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.indienEpureCardAvif.src,
      fallback: DECOR_FINGERPRINTS.indienEpureCard.src,
      ...CARD_SIZE,
    },
  },
  "intemporel-africain": {
    stage: "qualified",
    heroComposition: "intemporel-africain",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.africainIntemporelCardAvif.src,
      fallback: DECOR_FINGERPRINTS.africainIntemporelCard.src,
      ...CARD_SIZE,
    },
  },
  "epure-africain": {
    stage: "qualified",
    heroComposition: "epure-africain",
    thumbnail: {
      avif: DECOR_FINGERPRINTS.africainEpureCardAvif.src,
      fallback: DECOR_FINGERPRINTS.africainEpureCard.src,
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

/** The two stored values of an identity. */
export interface StoredArtisticIdentity {
  skin: CollectionId;
  artisticUniverse: StoredUniverse | null;
}

export function storedArtisticIdentity({ collection, universe }: ArtisticIdentity): StoredArtisticIdentity {
  return { skin: collection, artisticUniverse: universe === "universel" ? null : universe };
}

export function isStoredUniverse(value: unknown): value is StoredUniverse {
  return typeof value === "string" && value !== "universel" && (UNIVERSE_IDS as readonly string[]).includes(value);
}

/**
 * The identity two stored values display. An absent universe is the universal
 * Hero (every tribute stored before 13-B.02). Null for a skin outside this
 * catalogue (the historical cultural offers) or an unknown universe: never a
 * default. Rendering never asks whether the identity is still offered.
 */
export function artisticIdentityOf(skin: unknown, artisticUniverse: unknown): ArtisticIdentity | null {
  if (!isCollectionId(skin)) return null;
  if (artisticUniverse === null || artisticUniverse === undefined) return artisticIdentity(`${skin}-universel`);
  return isStoredUniverse(artisticUniverse) ? artisticIdentity(`${skin}-${artisticUniverse}`) : null;
}

/** The ambiance shown for a wished one: the wish when shipped, otherwise the
 * identity's first ambiance; null when there is nothing to render. */
export function artisticAmbiance(identity: ArtisticIdentity, wished: SkinVariant): SkinVariant | null {
  return identity.ambiances.includes(wished) ? wished : identity.ambiances[0] ?? null;
}

export function heroCompositionOf(identity: ArtisticIdentity): HeroComposition | null {
  return identity.heroComposition === null ? null : HERO_COMPOSITIONS[identity.heroComposition];
}

/** 13-B.04 — the Avis de décès the same identity brings: no second choice,
 * no other registry key. Null for a universal identity. */
export function deathNoticeCompositionOf(identity: ArtisticIdentity): DeathNoticeComposition | null {
  return identity.heroComposition === null ? null : DEATH_NOTICE_COMPOSITIONS[identity.heroComposition];
}

/** 13-B.05 — the Cérémonie the same identity brings, on the same terms. */
export function ceremonyCompositionOf(identity: ArtisticIdentity): CeremonyComposition | null {
  return identity.heroComposition === null ? null : CEREMONY_COMPOSITIONS[identity.heroComposition];
}

/** 13-B.06 — the Récit de vie the same identity brings, on the same terms. */
export function lifeStoryCompositionOf(identity: ArtisticIdentity): LifeStoryComposition | null {
  return identity.heroComposition === null ? null : LIFE_STORY_COMPOSITIONS[identity.heroComposition];
}

/** 13-B.07 — the Traditions & repères the same identity brings, same terms. */
export function traditionsCompositionOf(identity: ArtisticIdentity): TraditionsComposition | null {
  return identity.heroComposition === null ? null : TRADITIONS_COMPOSITIONS[identity.heroComposition];
}

/** 13-B.08 — the Gallery the same identity brings, same terms. */
export function galleryCompositionOf(identity: ArtisticIdentity): GalleryComposition | null {
  return identity.heroComposition === null ? null : GALLERY_COMPOSITIONS[identity.heroComposition];
}

/** 13-B.10 — the Symbolic gestures the same identity brings, same terms. */
export function symbolicOfferingsCompositionOf(identity: ArtisticIdentity): OfferingsCulturalComposition | null {
  return identity.heroComposition === null ? null : SYMBOLIC_OFFERINGS_COMPOSITIONS[identity.heroComposition];
}

/** 13-B.11 — the video rubrique of an identity, on the same terms. */
export function videoCompositionOf(identity: ArtisticIdentity): VideoComposition | null {
  return identity.heroComposition === null ? null : VIDEO_COMPOSITIONS[identity.heroComposition];
}

/** 13-B.12 — the Contributions rubrique of an identity, on the same terms. */
export function contributionsCompositionOf(identity: ArtisticIdentity): ContributionsComposition | null {
  return identity.heroComposition === null ? null : CONTRIBUTIONS_COMPOSITIONS[identity.heroComposition];
}

/**
 * May this identity be offered to a family at all? Qualified, its
 * collection open, and no provisional inscription. Rights come on top
 * (`offeredArtisticIdentities`). UX-H — `LOCAL_QUALIFICATION` is false in every
 * build: only `next dev`, asked explicitly, replaces it on a workstation.
 */
export function isOpenToFamilies(identity: ArtisticIdentity): boolean {
  if (LOCAL_QUALIFICATION) return identity.stage !== "planned" && COLLECTIONS[identity.collection].openToFamilies;
  const inscription = heroCompositionOf(identity)?.inscription ?? null;
  return (
    identity.stage === "qualified" &&
    COLLECTIONS[identity.collection].openToFamilies &&
    (inscription === null || inscription.validated)
  );
}

/** 13-B.02 — the ambiance a memorial's stored values show. A universal
 * memorial keeps its own rules (`effectiveVariant`), exactly as before. */
export function shownAmbiance(skin: unknown, artisticUniverse: unknown, stored: SkinVariant): SkinVariant {
  if (artisticUniverse === null || artisticUniverse === undefined) return stored;
  const identity = artisticIdentityOf(skin, artisticUniverse);
  return (identity && artisticAmbiance(identity, stored)) ?? stored;
}

/** Is there an ambiance to choose for these stored values? */
export function offersStoredAmbianceChoice(skin: string, artisticUniverse: unknown): boolean {
  if (artisticUniverse === null || artisticUniverse === undefined) return offersAmbianceChoice(skin);
  return (artisticIdentityOf(skin, artisticUniverse)?.ambiances.length ?? 0) > 1;
}
