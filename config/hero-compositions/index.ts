import { HERO_EPURE_MUSULMAN, HERO_INTEMPOREL_MUSULMAN } from "./musulman";

export * from "./types";
export { HERO_COLLECTION_FONTS } from "./collection-fonts";

/**
 * 13-B.01 — every cultural Hero composition, by id. A new universe adds its
 * file and its line here, then points to it from `config/artistic-catalogue.ts`;
 * no renderer changes.
 */
export const HERO_COMPOSITIONS = {
  "intemporel-musulman": HERO_INTEMPOREL_MUSULMAN,
  "epure-musulman": HERO_EPURE_MUSULMAN,
} as const;

export type HeroCompositionId = keyof typeof HERO_COMPOSITIONS;
