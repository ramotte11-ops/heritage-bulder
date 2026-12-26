"use client";

import {
  artisticAmbiance,
  artisticIdentity,
  heroCompositionOf,
  type ArtisticIdentityId,
} from "@/config/artistic-catalogue";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import type { HeroContent, HeroCrop, HeroCropsBySkin } from "@/types/hero";
import { HeroEpure } from "./HeroEpure";
import { HeroIntemporel } from "./HeroIntemporel";

export interface ArtisticHeroProps {
  identity: ArtisticIdentityId;
  /** The wished ambiance; an identity that does not ship it shows its own. */
  skinVariant: SkinVariant;
  hero: HeroContent;
  /** A resolved display URL. `crop` / `cropsBySkin` only for the guest draft's
   * local photo; an authenticated memorial's crops are read from `hero`. */
  photo: { readUrl: string; crop?: HeroCrop | null; cropsBySkin?: HeroCropsBySkin } | null;
  language: Language;
}

/**
 * 13-B.01 — any identity of the artistic catalogue with a memorial's real
 * photo, crops and texts, drawn by the very renderers of the Preview and of
 * the public page. It reads and writes nothing; an identity that is only
 * planned draws nothing. HD decors are requested only once this is mounted.
 */
export function ArtisticHero({ identity: id, skinVariant, hero, photo, language }: ArtisticHeroProps) {
  const identity = artisticIdentity(id);
  const ambiance = artisticAmbiance(identity, skinVariant);
  if (ambiance === null) return null;
  const composition = heroCompositionOf(identity);

  if (identity.heroRenderer === "HeroEpure") {
    return (
      <HeroEpure
        hero={hero}
        photo={photo === null ? null : { readUrl: photo.readUrl, crop: photo.cropsBySkin?.epure ?? null }}
        language={language}
        composition={composition?.collection === "epure" ? composition : null}
      />
    );
  }
  if (identity.heroRenderer === "HeroIntemporel") {
    return (
      <HeroIntemporel
        hero={hero}
        photo={photo === null ? null : { readUrl: photo.readUrl, crop: photo.crop }}
        skinVariant={ambiance}
        language={language}
        composition={composition?.collection === "intemporel" ? composition : null}
      />
    );
  }
  return null;
}
