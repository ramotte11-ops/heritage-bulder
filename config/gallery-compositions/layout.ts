import { A13_DESKTOP_G6_SLOTS, type A13Slot } from "@/config/gallery-a13-desktop-manifest";
import { A13_MOBILE_CANVAS, A13_MOBILE_STATE_SLOTS, type A13MobileSlot, type A13MobileStateId } from "@/config/gallery-a13-mobile-manifest";
import { A13_V2_MANIFESTS, type V2Manifest, type V2StateId } from "@/config/gallery-a13-v2-manifests";
import type { DesktopGalleryGeometry, GalleryGeometry, MobileGalleryGeometry } from "@/config/gallery-geometry";
import { baselineFromTop } from "@/config/epure-paper";
import type { GalleryComposition } from "./types";

/**
 * 13-B.08 — the photographic geometry of the cultural Galleries: ONE per
 * collection and format, common to the five universes (their mock-ups agree
 * within ±5 px), in source px of the A13 canvases.
 *
 * Six photographs and more: the six frames of the mock-up. Two to five: the
 * universal witness sets, moved as a whole into the zone the mock-up leaves
 * under its own title. Same family order everywhere: `media[i] → slot[i]`.
 */

type Collection = GalleryComposition["collection"];
/** cx, cy, width, height, rotation of one frame. */
type Frame = readonly [number, number, number, number, number];
type Frames = readonly [Frame, Frame, Frame, Frame, Frame, Frame];

const FRAMES: Readonly<Record<Collection, { mobile: Frames; desktop: Frames }>> = {
  intemporel: {
    mobile: [
      [352, 588, 484, 514, -7.5],
      [725, 500, 319, 324, 7.3],
      [751, 886, 288, 428, 9.3],
      [253, 1033, 325, 384, -8.3],
      [668, 1282, 337, 318, 16.9],
      [273, 1369, 386, 313, 3.6],
    ],
    desktop: [
      [362, 552, 489, 570, -7.7],
      [781, 412, 293, 292, -4.7],
      [1103, 410, 256, 315, 7],
      [1418, 425, 279, 332, 10.3],
      [831, 731, 316, 281, 5.7],
      [1194, 727, 303, 279, -4.6],
    ],
  },
  epure: {
    mobile: [
      [314, 829, 509, 573, -6.3],
      [737, 671, 322, 280, 4],
      [732, 973, 298, 297, 8.1],
      [189, 1287, 283, 285, -5.7],
      [466, 1286, 273, 248, 4],
      [754, 1280, 287, 258, 5],
    ],
    desktop: [
      [385, 579, 511, 579, -6.5],
      [807, 442, 289, 279, -3.2],
      [1117, 451, 270, 297, 7.2],
      [1429, 463, 287, 308, 8.5],
      [843, 739, 293, 244, 6.2],
      [1193, 743, 304, 238, -4.1],
    ],
  },
};

export interface GalleryTitle {
  /** Centre of the title (and of the subtitle, unless it has its own): it
   * follows the baked symbol, not the canvas. */
  x: number;
  title: { size: number; tracking: number; baseline: number; maxWidth: number };
  subtitle: { size: number; baseline: number; maxWidth: number; x?: number };
  /** First free row under the title, its rule included. */
  bottom: number;
}

export const GALLERY_TITLE: Readonly<Record<Collection, { mobile: GalleryTitle; desktop: GalleryTitle }>> = {
  intemporel: {
    mobile: { x: 489, title: { size: 56, tracking: 0.04, baseline: 202, maxWidth: 690 }, subtitle: { size: 40, baseline: 264, maxWidth: 690, x: 478 }, bottom: 285 },
    desktop: { x: 842, title: { size: 74, tracking: 0.03, baseline: 150, maxWidth: 900 }, subtitle: { size: 50, baseline: 207, maxWidth: 900 }, bottom: 228 },
  },
  epure: {
    mobile: { x: 471, title: { size: 69, tracking: 0, baseline: 384, maxWidth: 820 }, subtitle: { size: 48, baseline: 477, maxWidth: 820 }, bottom: 500 },
    desktop: { x: 895, title: { size: 74, tracking: 0.02, baseline: 178, maxWidth: 900 }, subtitle: { size: 49, baseline: 234, maxWidth: 900 }, bottom: 272 },
  },
};

/** Bottom border of a print without caption; the engine's own band as soon as there is one. */
const BARE_BAND: Readonly<Record<Collection, { mobile: number; desktop: number }>> = {
  intemporel: { mobile: 64, desktop: 60 },
  epure: { mobile: 17, desktop: 17 },
};

/** Foot of the Mobile Master kept free: Épure carries its separator there. */
const MOBILE_FOOT: Readonly<Record<Collection, number>> = { intemporel: 111, epure: 205 };
const MOBILE_GAP = { top: 20, bottom: 24 } as const;

const rotatedHalfHeight = (w: number, h: number, deg: number) => {
  const a = (Math.abs(deg) * Math.PI) / 180;
  return (w * Math.sin(a) + h * Math.cos(a)) / 2;
};
const r1 = (v: number) => Math.round(v * 10) / 10;

// ── Desktop ────────────────────────────────────────────────────────────

/** The upper prints never grow into the title, the lower ones never into the CTA. */
const DESKTOP_ANCHORS = ["top-center", "top-center", "top-center", "top-center", "bottom-center", "bottom-center"] as const;

/** How the first photograph, the large one, is framed on Desktop. */
type FirstPrint = "upright" | "tall" | "wide";
const TALL_RATIO = 0.82;
const DESKTOP_TALL_FIRST = 0.93;

/** `scale` about a point: the whole composition, papers included. */
function desktopSlots(frames: Frames, prefix: string, scale: number, first: FirstPrint, captioned?: { lowerRowDy: number }): readonly A13Slot[] {
  const about = { x: 835, y: 240 };
  return frames.map(([cx, frameCy, frameW, frameH, rotationDeg], i) => {
    // A tall first photograph: a smaller frame under the same top edge, whole above the foot of the scene.
    const fit = i === 0 && first === "tall" ? DESKTOP_TALL_FIRST : 1;
    const [w, h] = [frameW * fit, frameH * fit];
    const cy = frameCy - (frameH - h) / 2;
    const u = A13_DESKTOP_G6_SLOTS[i];
    const lower = i >= 4;
    const width = r1(w * scale);
    const height = r1(h * scale);
    return {
      slotId: `${prefix}${u.slotId}`,
      mediaIndex: u.mediaIndex,
      center: { x: r1(about.x + (cx - about.x) * scale), y: r1(about.y + (cy - about.y) * scale + (lower && captioned ? captioned.lowerRowDy : 0)) },
      referenceSize: { width, height },
      targetOuterArea: Math.round(width * height),
      comfortableAreaFactor: u.comfortableAreaFactor,
      hardAreaFactor: u.hardAreaFactor,
      rotationDeg,
      // The large frame, alone in its column: a landscape sits at mid-height.
      anchor: i === 0 && first === "wide" ? "center" : DESKTOP_ANCHORS[i],
      expansion: ["horizontal-symmetric", "up", "down"],
      // With captions the upper row lies over the lower one: its words stay whole.
      zIndex: captioned ? (lower ? i - 3 : i + 3) : u.zIndex,
    };
  });
}

/** The universal manifest seen through one scale about the foot of the scene. */
function desktopManifest(m: V2Manifest, scale: number): V2Manifest {
  const about = { x: 835, y: 915 };
  return {
    ...m,
    slots: m.slots.map((s) => ({
      ...s,
      witness: {
        center: { x: r1(about.x + (s.witness.center.x - about.x) * scale), y: r1(about.y + (s.witness.center.y - about.y) * scale) },
        outerSize: { width: r1(s.witness.outerSize.width * scale), height: r1(s.witness.outerSize.height * scale) },
        outerArea: Math.round(s.witness.outerArea * scale * scale),
        rotationDeg: s.witness.rotationDeg,
      },
      territory: { xMin: s.territory.xMin * scale, xMax: s.territory.xMax * scale, yMin: s.territory.yMin * scale, yMax: s.territory.yMax * scale },
    })),
    relations: m.relations.map((r) =>
      r.type === "near" && r.witnessCenterDistance !== undefined
        ? { ...r, witnessCenterDistance: r.witnessCenterDistance * scale, ...(r.preferredTolerancePx !== undefined ? { preferredTolerancePx: r.preferredTolerancePx * scale } : {}) }
        : r,
    ),
  };
}

const DESKTOP_FIT: Readonly<Record<Collection, number>> = { intemporel: 0.86, epure: 0.83 };
/** Room for the CTA (y 848–922) under the six prints of an album. */
const DESKTOP_WITH_CTA = 0.9;
/** Same frames as soon as one of the six memories carries a caption: a little
 * smaller, the two rows further apart. */
const DESKTOP_CAPTIONED = { G6: { scale: 0.93, lowerRowDy: 56 }, G7: { scale: 0.86, lowerRowDy: 18 } } as const;

function desktopGeometry(collection: Collection, captioned: boolean, first: FirstPrint): DesktopGalleryGeometry {
  const { desktop } = FRAMES[collection];
  const fit = (state: V2StateId) => desktopManifest(A13_V2_MANIFESTS[state], DESKTOP_FIT[collection]);
  return {
    manifests: { G2: fit("G2"), G3: fit("G3"), G4: fit("G4"), G5: fit("G5") },
    slots: captioned
      ? { G6: desktopSlots(desktop, "", DESKTOP_CAPTIONED.G6.scale, first, DESKTOP_CAPTIONED.G6), G6_SIGNATURE_7PLUS: desktopSlots(desktop, "G7-", DESKTOP_CAPTIONED.G7.scale, first, DESKTOP_CAPTIONED.G7) }
      : { G6: desktopSlots(desktop, "", 1, first), G6_SIGNATURE_7PLUS: desktopSlots(desktop, "G7-", DESKTOP_WITH_CTA, first) },
    bareBandPx: BARE_BAND[collection].desktop,
  };
}

// ── Mobile ─────────────────────────────────────────────────────────────

/** Point of each print that stays fixed when its photograph has another ratio. */
const PIVOTS: Readonly<Record<Collection, readonly (readonly [number, number])[]>> = {
  intemporel: [[0, 0], [1, 0], [1, 0.5], [0, 0.5], [1, 0.5], [0, 1]],
  epure: [[0, 0], [1, 0], [1, 0.5], [0, 0.5], [0.5, 0.5], [1, 0.5]],
};

/** Same frames with captions, further apart: how much lower each one lies (the
 * scene grows with its prints). */
const MOBILE_CAPTIONED_DY: Readonly<Record<Collection, readonly number[]>> = {
  intemporel: [0, 0, 66, 100, 96, 150],
  epure: [0, 0, 66, 90, 90, 130],
};

function mobileSlots(collection: Collection, captioned: boolean): readonly A13MobileSlot[] {
  return FRAMES[collection].mobile.map(([x, cy, width, height, rotationDeg], i) => {
    const y = cy + (captioned ? MOBILE_CAPTIONED_DY[collection][i] : 0);
    const u = A13_MOBILE_STATE_SLOTS.G6[i];
    const t = u.centerTerritory;
    return {
      ...u,
      referenceCenter: { x, y },
      outerReference: { width, height },
      rotationDeg,
      centerTerritory: { x: x - t.width / 2, y: y - t.height / 2, width: t.width, height: t.height },
      anchorPivot: PIVOTS[collection][i],
    };
  });
}

function mobileGeometry(collection: Collection, captioned: boolean): MobileGalleryGeometry {
  const six = mobileSlots(collection, captioned);
  const slots: Record<A13MobileStateId, readonly A13MobileSlot[]> = { ...A13_MOBILE_STATE_SLOTS, G6: six, G7PLUS: six };
  const footPx = MOBILE_FOOT[collection];
  const { bottom } = GALLERY_TITLE[collection].mobile;
  /** Two to five: the group starts under the title; the stage follows its foot. */
  const place = (state: A13MobileStateId) => {
    const half = (s: A13MobileSlot) => rotatedHalfHeight(s.outerReference.width, s.outerReference.height, s.rotationDeg);
    const top = Math.min(...slots[state].map((s) => s.referenceCenter.y - half(s)));
    const end = Math.max(...slots[state].map((s) => s.referenceCenter.y + half(s)));
    const translateYSource = slots[state] === six ? 0 : Math.round(bottom + MOBILE_GAP.top - top);
    return { translateYSource, stageHeightSource: Math.max(A13_MOBILE_CANVAS.height, Math.round(end + translateYSource + MOBILE_GAP.bottom + footPx)) };
  };
  return {
    slots,
    translation: { G2: place("G2"), G3: place("G3"), G4: place("G4"), G5: place("G5"), G6: place("G6"), G7PLUS: place("G7PLUS") },
    titleZone: { x: 60, y: 0, width: A13_MOBILE_CANVAS.width - 120, height: bottom },
    footPx,
    bareBandPx: BARE_BAND[collection].mobile,
  };
}

/** The six readings of one collection's geometry, built once. */
const variants = (collection: Collection) => {
  const of = (captioned: boolean) => {
    const mobile = mobileGeometry(collection, captioned);
    const at = (first: FirstPrint): GalleryGeometry => ({ desktop: desktopGeometry(collection, captioned, first), mobile });
    return { upright: at("upright"), tall: at("tall"), wide: at("wide") };
  };
  return { plain: of(false), captioned: of(true) };
};

export const GALLERY_GEOMETRY: Readonly<Record<Collection, Readonly<Record<"plain" | "captioned", Readonly<Record<FirstPrint, GalleryGeometry>>>>>> = {
  intemporel: variants("intemporel"),
  epure: variants("epure"),
};

/** The geometry of one family: spaced for writing as soon as one visible
 * memory is captioned, its large frame suited to the first photograph. */
export function galleryGeometryOf(collection: Collection, media: readonly { caption: string | null; width: number; height: number }[]): GalleryGeometry {
  const visible = media.slice(0, 6);
  const ratio = visible[0] ? visible[0].width / visible[0].height : 1;
  return GALLERY_GEOMETRY[collection][visible.some((m) => m.caption) ? "captioned" : "plain"][ratio > 1 ? "wide" : ratio < TALL_RATIO ? "tall" : "upright"];
}

/** Tops of the two line boxes (line-height 1), source px. */
export function galleryTitleTops({ title, subtitle }: GalleryTitle): { title: number; subtitle: number } {
  const top = ({ size, baseline }: { size: number; baseline: number }) => r1(baseline - baselineFromTop({ font: "garamond", size, lineHeight: size }));
  return { title: top(title), subtitle: top(subtitle) };
}

/** Foot of the Master kept free under the last prints of the Album. */
export const GALLERY_ALBUM_FOOT = { mobile: MOBILE_FOOT, desktop: { intemporel: 60, epure: 60 } } as const;

/** Title of the Album, source px of the same canvas: the scene's, centred
 * between symbol and rule where the subtitle is missed (Épure Desktop). */
export function galleryAlbumTitle(collection: Collection, format: "mobile" | "desktop"): GalleryTitle {
  const t = GALLERY_TITLE[collection][format];
  if (collection === "epure") return format === "desktop" ? { ...t, title: { ...t.title, baseline: 206 } } : { ...t, bottom: 430 };
  return { ...t, bottom: t.title.baseline + 14 };
}
