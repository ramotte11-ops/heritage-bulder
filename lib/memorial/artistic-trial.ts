import {
  artisticAmbiance,
  artisticIdentity,
  artisticIdentityOf,
  isOpenToFamilies,
  storedArtisticIdentity,
  type ArtisticIdentityId,
  type StoredArtisticIdentity,
  type StoredUniverse,
} from "@/config/artistic-catalogue";
import type { Skin, SkinVariant } from "@/config/skins";

/**
 * 13-B.01 — trying an artistic identity, for UX-H. Pure values: no I/O, no
 * storage, no Server Action is reachable from this module, so a trial cannot
 * write anything. The memorial's content is not even an input: photo, crops
 * and texts are untouched by construction, and cancelling loses nothing.
 *
 * Only `resolveArtisticConfirmation` answers what an explicit confirmation
 * would write; the screen then hands it to `saveArtisticIdentityAction` (or to
 * the guest draft), which re-checks rights and refuses a stale choice.
 */
export interface ArtisticStoredValues {
  readonly skin: Skin;
  /** 13-B.02 — null or absent: the universal Hero. */
  readonly artisticUniverse?: StoredUniverse | null;
  readonly skinVariant: SkinVariant;
}

export interface ArtisticTrial {
  /** What the memorial stores; never changed by a trial. */
  readonly stored: Required<ArtisticStoredValues>;
  readonly storedIdentity: ArtisticIdentityId;
  /** What is on screen. */
  readonly shownIdentity: ArtisticIdentityId;
  /** The family's wished ambiance; kept while visiting an identity that does
   * not ship it. The displayed one is `shownVariant`. */
  readonly wishedVariant: SkinVariant;
}

/** Null for a memorial outside this catalogue (historical cultural offer). */
export function startArtisticTrial(stored: ArtisticStoredValues): ArtisticTrial | null {
  const identity = artisticIdentityOf(stored.skin, stored.artisticUniverse);
  if (identity === null || identity.ambiances.length === 0) return null;
  return {
    stored: { skin: stored.skin, artisticUniverse: stored.artisticUniverse ?? null, skinVariant: stored.skinVariant },
    storedIdentity: identity.id,
    shownIdentity: identity.id,
    wishedVariant: stored.skinVariant,
  };
}

/** Shows another identity. One with nothing to render leaves the trial as is. */
export function tryArtisticIdentity(trial: ArtisticTrial, id: ArtisticIdentityId): ArtisticTrial {
  return artisticIdentity(id).ambiances.length === 0 ? trial : { ...trial, shownIdentity: id };
}

/** Shows another ambiance of the identity on screen, when it ships it. */
export function tryArtisticAmbiance(trial: ArtisticTrial, variant: SkinVariant): ArtisticTrial {
  return artisticIdentity(trial.shownIdentity).ambiances.includes(variant) ? { ...trial, wishedVariant: variant } : trial;
}

/** Back to exactly what is stored. */
export function cancelArtisticTrial(trial: ArtisticTrial): ArtisticTrial {
  return { ...trial, shownIdentity: trial.storedIdentity, wishedVariant: trial.stored.skinVariant };
}

export function shownVariant(trial: ArtisticTrial): SkinVariant {
  // Never null: a trial only ever shows an identity that renders.
  return artisticAmbiance(artisticIdentity(trial.shownIdentity), trial.wishedVariant)!;
}

export type ArtisticConfirmation =
  | { status: "unchanged" }
  /** The three values to hand to the write, together. */
  | ({ status: "confirmable"; skinVariant: SkinVariant } & StoredArtisticIdentity)
  /** A pilot, or any identity not open to families: nothing to write. */
  | { status: "unavailable" };

export function resolveArtisticConfirmation(trial: ArtisticTrial): ArtisticConfirmation {
  const identity = artisticIdentity(trial.shownIdentity);
  if (identity.id === trial.storedIdentity && identity.ambiances.length === 1) return { status: "unchanged" };
  if (!isOpenToFamilies(identity)) return { status: "unavailable" };
  // An identity with a single ambiance keeps the family's stored one (13-L2:
  // Épure never overwrites the Intemporel ambiance).
  const skinVariant = identity.ambiances.length > 1 ? trial.wishedVariant : trial.stored.skinVariant;
  if (identity.id === trial.storedIdentity && skinVariant === trial.stored.skinVariant) return { status: "unchanged" };
  return { status: "confirmable", ...storedArtisticIdentity(identity), skinVariant };
}
