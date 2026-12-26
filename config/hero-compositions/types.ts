import type { SkinVariant } from "@/config/skins";
import type { HERO_COLLECTION_FONTS } from "./collection-fonts";

/**
 * 13-B.01 — a cultural declination of one of the two universal Heroes, as
 * DATA only. `HeroIntemporel` and `HeroEpure` stay the only two renderers:
 * each accepts an optional composition and, without one, renders exactly the
 * universal Hero it always rendered.
 *
 * A composition never carries a photo, a name, a date or a phrase: those come
 * from the memorial. It never carries a crop either — the crop belongs to the
 * artistic family (`COLLECTIONS[...].family`).
 */

/** `[x0, y0, x1, y1]` in the format's own canvas pixels. */
export type HeroBoxPx = readonly [number, number, number, number];
type Row = readonly [number, number, number];

/**
 * The cultural inscription: one replaceable vector layer, never baked in the
 * decor. The SVG holds one path, id `inscription`, painted in
 * `currentColor`: the same file serves every composition of a culture, each
 * with its own `inscriptionInk`. `validated: false` = not yet accepted by the
 * PO; the catalogue refuses to open an identity that carries one.
 */
export interface CulturalInscription {
  src: string;
  /** The exact text drawn, for assistive technologies and proofreading. */
  text: string;
  lang: string;
  source: string;
  /** The drawing's own size: `viewBox="0 0 width height"`. */
  size: { width: number; height: number };
  validated: boolean;
}

/** Inscription box, in percent of the canvas (height follows the SVG). */
export interface InscriptionBox {
  leftPct: number;
  topPct: number;
  widthPct: number;
}

/** What the projected-photo layers consume (the universal Dark runtimes match). */
export interface HeroProjectedPhoto {
  canvasPx: { width: number; height: number };
  logicalRasterPx: { width: number; height: number };
  normalizedSourceSize: { width: number; height: number };
  normalizedCropRect: { x: number; y: number; width: number; height: number };
  destinationQuadPx: readonly (readonly [number, number])[];
  homographyNormalizedSourceToReference: readonly [Row, Row, Row];
  overlaySrc: string;
}

/** Highest free point under the art, per column band (see
 * `HERO_INTEMPOREL_MOBILE_DARK_NAME_TERRITORY`). */
export interface HeroNameTerritory {
  canvasPx: readonly [number, number];
  xStart: number;
  xStep: number;
  clearancePx: number;
  artLowestY: readonly number[];
}

/** One text line's style; sizes in `cqw` (percent of the Hero's width). */
export interface HeroLineStyle {
  sizeCqw: number;
  lineHeight: number;
  letterSpacingEm: number;
}

export interface HeroIntemporelComposition {
  id: string;
  collection: "intemporel";
  /** The one ambiance this composition ships (projected Dark layers). */
  variant: Extract<SkinVariant, "dark">;
  ink: { primary: string; secondary: string; accent: string };
  /** The collection's own typefaces, never a culture's. */
  fonts: (typeof HERO_COLLECTION_FONTS)["intemporel"];
  inscription: CulturalInscription | null;
  inscriptionInk: string;
  mobile: {
    photo: HeroProjectedPhoto;
    nameTerritory: HeroNameTerritory;
    nameNominalCqw: number;
    axisX: number;
    nameBox: HeroBoxPx;
    datesBox: HeroBoxPx;
    separatorBox: HeroBoxPx;
    phrase: HeroLineStyle & { leftPct: number; topPct: number; widthPct: number };
    dates: HeroLineStyle;
    separatorSrc: string;
    inscriptionBox: InscriptionBox;
  };
  desktop: {
    photo: HeroProjectedPhoto;
    /** `[x, y, width, height]`, fractions of the canvas. */
    textZoneNormalized: readonly [number, number, number, number];
    nameNominalCqw: number;
    /** Share of the nominal size the name keeps before a third line. */
    nameNormalMinRatio: number;
    dates: HeroLineStyle & { marginTopCqw: number };
    separator: { src: string; widthCqw: number; marginTopCqw: number };
    phrase: HeroLineStyle & { marginTopCqw: number };
    /** The phrase never prints over this corner ornament (fractions of the
     * Hero's WIDTH, as `HERO_INTEMPOREL_DESKTOP_SEAL`). */
    seal: { left: number; top: number };
    inscriptionBox: InscriptionBox;
  };
}

/** One format of an Épure composition; every length in canvas pixels. */
export interface HeroEpureFormatComposition {
  /** The family's one 941:1040 crop window, placed on this canvas. */
  photoFieldPx: readonly [number, number, number, number];
  assets: {
    paper: readonly [avif: string, fallback: string];
    lineart: readonly [avif: string, fallback: string];
    mask: string;
    separator: string;
  };
  text: { left: number; width: number; top: number };
  nameSize: number;
  dates: { size: number; marginTop: number; letterSpacingEm: number };
  separator: { width: number; height: number; marginTop: number };
  phrase: { size: number; marginTop: number };
  /** The block grows down from `text.top`. */
  verticalBudget: { edge: "bottom"; budgetPx: number; canvasLimitPx: number };
  inscriptionBox: InscriptionBox;
}

export interface HeroEpureComposition {
  id: string;
  collection: "epure";
  variant: Extract<SkinVariant, "light">;
  ink: string;
  /** The collection's own typefaces, never a culture's. */
  fonts: (typeof HERO_COLLECTION_FONTS)["epure"];
  nameLimits: { normalMin: number; extremeMin: number; safeguardMin: number };
  inscription: CulturalInscription | null;
  inscriptionInk: string;
  mobile: HeroEpureFormatComposition;
  desktop: HeroEpureFormatComposition;
}

export type HeroComposition = HeroIntemporelComposition | HeroEpureComposition;
