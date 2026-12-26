import {
  artisticAmbiance,
  artisticIdentity,
  artisticIdentityOfSkin,
  isOpenToFamilies,
  type ArtisticIdentityId,
} from "@/config/artistic-catalogue";
import type { Skin, SkinVariant } from "@/config/skins";

/**
 * 13-B.01 — trying an artistic identity, for UX-H. Pure values: no I/O, no
 * storage, no Server Action is reachable from this module, so a trial cannot
 * write anything. The memorial's content is not even an input: photo, crops
 * and texts are untouched by construction, and cancelling loses nothing.
 *
 * Only `resolveArtisticConfirmation` answers what an explicit confirmation
 * would write; the screen then uses the EXISTING writes (`saveSkinAction`,
 * `saveSkinVariantAction`, or the guest draft), which re-check rights.
 */
export interface ArtisticTrial {
  /** What the memorial stores; never changed by a trial. */
  readonly stored: { readonly skin: Skin; readonly skinVariant: SkinVariant };
  readonly storedIdentity: ArtisticIdentityId;
  /** What is on screen. */
  readonly shownIdentity: ArtisticIdentityId;
  /** The family's wished ambiance; kept while visiting an identity that does
   * not ship it. The displayed one is `shownVariant`. */
  readonly wishedVariant: SkinVariant;
}

/** Null for a memorial outside this catalogue (historical cultural offer). */
export function startArtisticTrial(stored: { skin: Skin; skinVariant: SkinVariant }): ArtisticTrial | null {
  const identity = artisticIdentityOfSkin(stored.skin);
  if (identity === null) return null;
  return {
    stored: { skin: stored.skin, skinVariant: stored.skinVariant },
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
  /** The two values to hand to the existing writes. */
  | { status: "confirmable"; skin: Skin; skinVariant: SkinVariant }
  /** A pilot, or an identity the database cannot store yet: nothing to write. */
  | { status: "unavailable" };

export function resolveArtisticConfirmation(trial: ArtisticTrial): ArtisticConfirmation {
  const identity = artisticIdentity(trial.shownIdentity);
  if (!isOpenToFamilies(identity) || identity.persistedSkin === null) return { status: "unavailable" };
  // An identity with a single ambiance keeps the family's stored one (13-L2:
  // Épure never overwrites the Intemporel ambiance).
  const skinVariant = identity.ambiances.length > 1 ? trial.wishedVariant : trial.stored.skinVariant;
  if (identity.persistedSkin === trial.stored.skin && skinVariant === trial.stored.skinVariant) return { status: "unchanged" };
  return { status: "confirmable", skin: identity.persistedSkin, skinVariant };
}
