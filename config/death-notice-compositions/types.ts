import type { SkinVariant } from "@/config/skins";
import type { BandPaperTokens } from "@/config/epure-paper";
import type { CulturalInscription } from "@/config/hero-compositions";
import type { DeathNoticePrecisionField } from "@/lib/memorial/death-notice";

/**
 * 13-B.04 — a cultural declination of the Avis de décès, as DATA only. The
 * collection's own renderer (`DeathNoticeV2`, `DeathNoticeEpure`) accepts an
 * optional composition and, without one, draws exactly the universal notice.
 *
 * It never carries a family's text, a layout rule or a typeface: those belong
 * to the rubrique and to the collection.
 */

/** One WebP with transparency, cells stacked in the order of
 * `DEATH_NOTICE_CELLS`; a format without an ornament simply ends earlier. */
export interface DeathNoticeSprite {
  src: string;
  cells: number;
}

/** `symbol` and `title` are not precisions: the separator's cultural motif
 * and the ornament under the title. */
export type DeathNoticeCell = DeathNoticePrecisionField | "symbol" | "title";

export interface DeathNoticeInk {
  name: string;
  text: string;
  label: string;
  /** Underlines, separator and title rules. */
  accent: string;
  /** Rules between rows or columns. */
  rule: string;
}

interface Base {
  id: string;
  paper: BandPaperTokens;
  sprites: { mobile: DeathNoticeSprite; desktop: DeathNoticeSprite };
  ink: DeathNoticeInk;
}

export interface DeathNoticeIntemporelComposition extends Base {
  collection: "intemporel";
  variant: Extract<SkinVariant, "dark">;
  /** The Hero's own drawing (one file per culture), above the title on
   * Desktop only: the Mobile art direction has none. */
  inscription: CulturalInscription | null;
  inscriptionInk: string;
  /** `[left, top, width]` in Desktop canvas pixels. */
  inscriptionAt: readonly [number, number, number];
}

export interface DeathNoticeEpureComposition extends Base {
  collection: "epure";
  variant: Extract<SkinVariant, "light">;
}

export type DeathNoticeComposition = DeathNoticeIntemporelComposition | DeathNoticeEpureComposition;
