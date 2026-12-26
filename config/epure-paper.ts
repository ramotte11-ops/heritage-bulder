/**
 * 13-L4 — the extensible paper shared by the Épure editorial rubriques
 * (Avis de décès, Cérémonie, Récit de vie, Traditions & repères).
 *
 * Same engine as the Intemporel V2 rubriques (`DeathNoticeV2`,
 * `RecitDeVieV2`…): the Master is never cut or edited; its top [0 : cut]
 * and its authentic bottom [cut : H] are the same file positioned by CSS.
 * When the family's content needs more height than the Master, a CSS
 * paper surface opens at the cut line: tone = horizontal profile image
 * (W × 2), grain = one seamless tile in `multiply`, plus the engine's
 * coarse noise, with a fade at both seams. Every value below comes from
 * the validated Épure packages (13-C06 Avis, 13-C08 Cérémonie, Récit,
 * Traditions), `engineTokens`.
 *
 * Asset URLs are content-addressed: each file name starts with the full
 * SHA-256 of its bytes (checked by `epure-assets.test.ts`), so a changed
 * image always gets a new URL.
 */

/** Below this real container width the Mobile composition applies; at
 * and above it, the Desktop one (rule of every V2 rubrique). */
export const EPURE_DESKTOP_MIN_PX = 1024;
/** Desktop cap (PO decision, V2 rubriques). */
export const EPURE_DESKTOP_MAX_PX = 1448;

export interface EpurePaperFormat {
  /** The Master, AVIF first, lossless WebP fallback (same pixels). */
  master: { avif: string; webp: string };
  /** Surface tone: W × 2 image (row above the top seam, row below the
   * bottom seam), stretched over the whole surface. */
  tone: string;
  grain: { src: string; tileWidth: number };
  canvas: { width: number; height: number };
  /** Cut line: last row of the top part = cutY − 1. */
  cutY: number;
  fadePx: number;
  /** Opacity of the engine's coarse noise (soft-light). Default
   * `EPURE_NOISE_ALPHA`; a dark paper takes less, since soft-light lightens
   * a dark surface far more than a light one. */
  noiseAlpha?: number;
}

export const EPURE_NOISE_ALPHA = 0.22;

export interface EpurePaperTokens {
  mobile: EpurePaperFormat;
  desktop: EpurePaperFormat;
}

/**
 * 13-B.04 — a Master whose paper is an illustrated texture: the surface is
 * one full-width band of that very paper, seamless vertically, in place of
 * the tone + grain + noise recipe. Same cut line, same fades, same engine.
 */
export interface BandPaperFormat {
  master: { avif: string; webp: string };
  band: { avif: string; webp: string };
  canvas: { width: number; height: number };
  cutY: number;
  fadePx: number;
}

export interface BandPaperTokens {
  mobile: BandPaperFormat;
  desktop: BandPaperFormat;
}

/**
 * Font metrics measured in Chromium on the exact files `next/font`
 * serves (fontBoundingBox ascent/descent, em units). They place each text
 * line on the baselines of the contracts: in a line box of height LH, the
 * baseline sits LH/2 + k·size below the top of the box, with
 * k = (ascent − descent) / 2.
 */
export const EPURE_FONT_K = {
  garamond: (1.007 - 0.298) / 2,
  playfair: (1.082 - 0.251) / 2,
  inter: (0.969 - 0.241) / 2,
} as const;

export type EpureFont = keyof typeof EPURE_FONT_K;

/** A line of text as the contracts describe it, in canvas px. */
export interface EpureLine {
  font: EpureFont;
  size: number;
  lineHeight: number;
}

/** Distance from the top of the line box to the baseline. */
export function baselineFromTop(line: EpureLine): number {
  return line.lineHeight / 2 + EPURE_FONT_K[line.font] * line.size;
}

/** Distance from the baseline to the bottom of the line box. */
export function baselineToBottom(line: EpureLine): number {
  return line.lineHeight / 2 - EPURE_FONT_K[line.font] * line.size;
}

/**
 * The margin (canvas px) between two stacked text blocks so that the first
 * baseline of `next` sits `gap` below the last baseline of `previous`.
 */
export function marginBetween(previous: EpureLine, gap: number, next: EpureLine): number {
  return round(gap - baselineToBottom(previous) - baselineFromTop(next));
}

/** The margin (canvas px) from a hard edge (a rule, a picture's bottom)
 * to the first baseline of `next`, `gap` below that edge. */
export function marginFromEdge(gap: number, next: EpureLine): number {
  return round(gap - baselineFromTop(next));
}

/** The margin (canvas px) from the last baseline of `previous` to a hard
 * edge `gap` below it. */
export function marginToEdge(previous: EpureLine, gap: number): number {
  return round(gap - baselineToBottom(previous));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
