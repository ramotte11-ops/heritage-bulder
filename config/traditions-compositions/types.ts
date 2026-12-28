import type { SkinVariant } from "@/config/skins";
import type { BandPaperTokens } from "@/config/epure-paper";

/**
 * 13-B.07 — a cultural declination of Traditions & repères, as DATA only.
 * The collection's own renderer (`TraditionsV2`, `TraditionsEpure`) accepts
 * an optional composition and, without one, draws exactly the universal
 * rubrique.
 *
 * It never carries a family's text, a repère, a practice or a pictogram of
 * one (PO decision: no hanger, children or headwear), a layout rule or a
 * typeface.
 */

/** The foot's cultural motif, the two leaves under the title, and the leafy
 * brushstroke of a card: ornaments of the universe, never a category. */
export type TraditionsCell = "symbol" | "sprig" | "leaf";

export interface TraditionsInk {
  kicker: string;
  title: string;
  text: string;
  /** Rules on the paper. */
  accent: string;
  /** Heading, text and underline inside a card. */
  label: string;
  cardText: string;
  cardAccent: string;
  /** Outline of an Épure card; an Intemporel one has its own frame. */
  outline: string;
  /** The paper's tone under an Épure card; an Intemporel one is a parchment. */
  card: string;
}

interface Base {
  id: string;
  paper: BandPaperTokens;
  /** One WebP with transparency per format, cells stacked in the order of
   * `TRADITIONS_CELLS`. */
  sprites: { mobile: string; desktop: string };
  /** The band's mean tone: under the reading sheet before any image. */
  ground: string;
  ink: TraditionsInk;
  /** Where the Mobile mock-up draws with other inks than the Desktop one. */
  mobileInk?: Partial<TraditionsInk>;
}

export interface TraditionsIntemporelComposition extends Base {
  collection: "intemporel";
  variant: Extract<SkinVariant, "dark">;
  /** The empty parchment card, cut in nine by the style sheet so that it
   * follows any height of text without deforming its corners. */
  cards: { mobile: string; desktop: string };
}

export interface TraditionsEpureComposition extends Base {
  collection: "epure";
  variant: Extract<SkinVariant, "light">;
}

export type TraditionsComposition = TraditionsIntemporelComposition | TraditionsEpureComposition;
