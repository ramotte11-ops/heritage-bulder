import type { SkinVariant } from "@/config/skins";
import type { BandPaperTokens } from "@/config/epure-paper";

/**
 * 13-B.08 — a cultural declination of the Gallery « Souvenirs de famille »,
 * as DATA only. The one A13 engine (`GalleryIntemporel`: composition,
 * Viewer, Album, rights) accepts an optional composition and, without one,
 * draws exactly the universal rubrique.
 *
 * It never carries a photograph, a caption, a position (the geometry is the
 * collection's, `layout.ts`), a limit or a typeface.
 */
export interface GalleryInk {
  title: string;
  subtitle: string;
}

interface Base {
  id: string;
  /** Master (with its baked symbol and rules, no text, frame or photograph)
   * and seamless band, per format. */
  paper: BandPaperTokens;
  /** The band's mean tone: before any image, and behind the Album. */
  ground: string;
  /** Read on the Mobile mock-up, then on the Desktop one. */
  ink: GalleryInk;
  desktopInk: GalleryInk;
}

export interface GalleryIntemporelComposition extends Base {
  collection: "intemporel";
  variant: Extract<SkinVariant, "dark">;
  /** The aged ivory print, cut in nine by the style sheet. */
  polaroid: string;
}

export interface GalleryEpureComposition extends Base {
  collection: "epure";
  variant: Extract<SkinVariant, "light">;
}

export type GalleryComposition = GalleryIntemporelComposition | GalleryEpureComposition;
