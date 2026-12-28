import type { SkinVariant } from "@/config/skins";
import type { BandPaperTokens } from "@/config/epure-paper";

/**
 * 13-B.05 — a cultural declination of the Cérémonie, as DATA only. The
 * collection's own renderer (`CeremonyV2`, `CeremonyEpure`) accepts an
 * optional composition and, without one, draws exactly the universal
 * ceremony.
 *
 * It never carries a family's text, a venue, a rite, a layout rule or a
 * typeface: those belong to the family, to the rubrique and to the
 * collection. The building of the « place » cell is an ornament of the
 * universe, never a statement about the family's venue.
 */

export type CeremonyCardId = "dateTime" | "place" | "programme" | "practical";

/** Cartouche pictos, then the ornaments: the pin above the place label
 * (Mobile Intemporel only), the sprig under the time, the separator's
 * cultural motif (Intemporel only: Épure keeps its heart). */
export type CeremonyCell = CeremonyCardId | "pin" | "sprig" | "symbol";

export interface CeremonyInk {
  title: string;
  text: string;
  label: string;
  /** Underlines, rules, dots, dividers and cartouche outlines. */
  accent: string;
  /** Inside of a cartouche; `transparent` leaves the bare paper. */
  card: string;
}

interface Base {
  id: string;
  paper: BandPaperTokens;
  /** One WebP with transparency per format, cells stacked in the order of
   * `CEREMONY_CELLS`. */
  sprites: { mobile: string; desktop: string };
  ink: CeremonyInk;
}

export interface CeremonyIntemporelComposition extends Base {
  collection: "intemporel";
  variant: Extract<SkinVariant, "dark">;
}

export interface CeremonyEpureComposition extends Base {
  collection: "epure";
  variant: Extract<SkinVariant, "light">;
}

export type CeremonyComposition = CeremonyIntemporelComposition | CeremonyEpureComposition;
