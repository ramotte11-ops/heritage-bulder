import { HERO_EPURE_AFRICAIN, HERO_INTEMPOREL_AFRICAIN } from "./africain";
import { HERO_EPURE_CHRETIEN, HERO_INTEMPOREL_CHRETIEN } from "./chretien";
import { HERO_EPURE_INDIEN, HERO_INTEMPOREL_INDIEN } from "./indien";
import { HERO_EPURE_JUIF, HERO_INTEMPOREL_JUIF } from "./juif";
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
  "intemporel-chretien": HERO_INTEMPOREL_CHRETIEN,
  "epure-chretien": HERO_EPURE_CHRETIEN,
  "intemporel-juif": HERO_INTEMPOREL_JUIF,
  "epure-juif": HERO_EPURE_JUIF,
  "intemporel-indien": HERO_INTEMPOREL_INDIEN,
  "epure-indien": HERO_EPURE_INDIEN,
  "intemporel-africain": HERO_INTEMPOREL_AFRICAIN,
  "epure-africain": HERO_EPURE_AFRICAIN,
} as const;

export type HeroCompositionId = keyof typeof HERO_COMPOSITIONS;
