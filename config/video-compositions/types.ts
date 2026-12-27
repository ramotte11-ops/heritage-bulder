import type { SkinVariant } from "@/config/skins";

/**
 * 13-B.11 — a cultural declination of « Des instants pour se souvenir », as
 * DATA only. The one video engine (`VideoHommageV1`: Mux playback, signed
 * addresses, states, « Voir plus ») accepts an optional composition and,
 * without one, draws exactly the universal rubrique.
 *
 * It never carries a photograph, a thumbnail, a duration, a title, a limit
 * or a typeface; the geometry is the collection's, in the style sheet.
 */
export interface VideoGround {
  avif: string;
  webp: string;
  width: number;
  height: number;
  /** The paper's tone at the foot of the scene: before the image, and under « Voir plus de vidéos ». */
  tone: string;
}

export interface VideoInk {
  /** Title, subtitle, selectors. */
  text: string;
  /** Selector frame and its play ring. */
  line: string;
  /** 13-B.12 — the same line on the Desktop ground, where that one needs a lighter tone to keep 3:1. */
  lineDesktop?: string;
  /** Upright rule between the thumbnail and the title. */
  rule: string;
  /** The player's fine metallic frame. */
  frame: string;
}

interface Base {
  id: string;
  mobile: VideoGround;
  desktop: VideoGround;
  ink: VideoInk;
}

export type VideoComposition =
  | (Base & { collection: "intemporel"; variant: Extract<SkinVariant, "dark"> })
  | (Base & { collection: "epure"; variant: Extract<SkinVariant, "light"> });
