import type { SkinVariant } from "@/config/skins";
import type { BandPaperTokens } from "@/config/epure-paper";

/**
 * 13-B.06 — a cultural declination of the Récit de vie, as DATA only. The
 * collection's own renderer (`RecitDeVieV2`, `RecitDeVieEpure`) accepts an
 * optional composition and, without one, draws exactly the universal Récit.
 *
 * It never carries a family's text, a chapter title, a layout rule or a
 * typeface: those belong to the family, to the rubrique and to the
 * collection.
 */

/** The separator's cultural motif, then the brushstroke under the numbers
 * (Intemporel only: Épure draws its numbers bare). */
export type LifeStoryCell = "symbol" | "swash";

export interface LifeStoryInk {
  title: string;
  text: string;
  number: string;
  /** Underlines, separator, vertical rules and dividers. */
  accent: string;
}

interface Base {
  id: string;
  paper: BandPaperTokens;
  /** One WebP with transparency per format, cells stacked in the order of
   * `LIFE_STORY_CELLS`. */
  sprites: { mobile: string; desktop: string };
  /** The band's mean tone: under the reading sheet before any image. */
  ground: string;
  ink: LifeStoryInk;
  /** A format whose mock-up has not been received: the composition is not
   * served (`lifeStoryCompositionOf`), the universal Récit stays. */
  awaiting?: "mobile";
}

export interface LifeStoryIntemporelComposition extends Base {
  collection: "intemporel";
  variant: Extract<SkinVariant, "light">;
}

export interface LifeStoryEpureComposition extends Base {
  collection: "epure";
  variant: Extract<SkinVariant, "dark">;
}

export type LifeStoryComposition = LifeStoryIntemporelComposition | LifeStoryEpureComposition;
