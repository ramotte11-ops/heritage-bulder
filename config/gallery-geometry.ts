import type { A13Slot } from "@/config/gallery-a13-desktop-manifest";
import type { A13MobileGroupTranslation, A13MobileRect, A13MobileSlot, A13MobileStateId } from "@/config/gallery-a13-mobile-manifest";
import type { V2Manifest, V2StateId } from "@/config/gallery-a13-v2-manifests";

/**
 * 13-B.08 — a second set of witness positions for the SAME A13 engine
 * (solvers, family order, photo integrity, minima, Viewer): what a
 * collection's cultural mock-ups place differently. The runtimes take it as
 * an optional argument and, without one, read the universal manifests
 * exactly as before.
 *
 * One geometry per collection and format, shared by its five universes.
 */

interface PrintGeometry {
  /** Bottom border of a print whose memory has NO caption, source px; a
   * caption always gets the full written band. Absent: always the band. */
  bareBandPx?: number;
}

export interface DesktopGalleryGeometry extends PrintGeometry {
  manifests: Readonly<Record<V2StateId, V2Manifest>>;
  slots: Readonly<Record<"G6" | "G6_SIGNATURE_7PLUS", readonly A13Slot[]>>;
}

export interface MobileGalleryGeometry extends PrintGeometry {
  slots: Readonly<Record<A13MobileStateId, readonly A13MobileSlot[]>>;
  translation: Readonly<Record<A13MobileStateId, Pick<A13MobileGroupTranslation, "translateYSource" | "stageHeightSource">>>;
  /** Protected title block, stage frame, source px. */
  titleZone: A13MobileRect;
  /** Foot of the Master kept free under the prints and under the CTA. */
  footPx: number;
}

export interface GalleryGeometry {
  desktop: DesktopGalleryGeometry;
  mobile: MobileGalleryGeometry;
}
