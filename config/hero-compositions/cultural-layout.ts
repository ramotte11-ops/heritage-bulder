import { DECOR_FINGERPRINTS } from "@/config/decor-fingerprints";
import { HERO_COLLECTION_FONTS } from "./collection-fonts";
import type { CulturalInscription, HeroEpureComposition, HeroIntemporelComposition } from "./types";

/**
 * 13-B.03 — what the cultural compositions of a collection have in common.
 * The PO's mock-ups share one text layout per collection (the « musulman »
 * pilot's); a culture brings only its decor, its inks, its photo window and
 * its inscription. Numbers only: the renderers are unchanged.
 */
type Culture = "chretien" | "juif" | "indien" | "africain";
type Box = HeroEpureComposition["mobile"]["inscriptionBox"];
type Photo = HeroIntemporelComposition["mobile"]["photo"];
/** What differs from one photo window to the next. */
type PhotoWindow = Pick<
  Photo,
  "normalizedCropRect" | "destinationQuadPx" | "homographyNormalizedSourceToReference"
>;

const MOBILE = { width: 941, height: 1672 } as const;
const DESKTOP = { width: 1672, height: 941 } as const;

/** An inscription's place, given in the canvas pixels of the mock-up. */
function boxOf(canvas: typeof MOBILE | typeof DESKTOP, [left, top, width]: readonly [number, number, number]): Box {
  return {
    leftPct: (left / canvas.width) * 100,
    topPct: (top / canvas.height) * 100,
    widthPct: (width / canvas.width) * 100,
  };
}

function photoOf(canvasPx: Photo["canvasPx"], window: PhotoWindow, overlaySrc: string): Photo {
  return {
    canvasPx,
    logicalRasterPx: { width: 400, height: 500 },
    normalizedSourceSize: { width: 4, height: 5 },
    ...window,
    overlaySrc,
  };
}

export function intemporelOf(
  culture: Culture,
  look: {
    ink: HeroIntemporelComposition["ink"];
    inscription: CulturalInscription;
    inscriptionInk: string;
    mobile: {
      photo: PhotoWindow;
      artLowestY: readonly number[];
      separatorBox: HeroIntemporelComposition["mobile"]["separatorBox"];
      inscriptionAt: readonly [number, number, number];
      /** Lower only under a taller emblem. */
      phraseTopPct?: number;
    };
    desktop: {
      photo: PhotoWindow;
      /** Space under the emblem: a taller emblem leaves less. */
      phraseMarginTopCqw: number;
      inscriptionAt: readonly [number, number, number];
    };
  },
): HeroIntemporelComposition {
  const { mobile, desktop } = look;
  return {
    id: `intemporel-${culture}`,
    collection: "intemporel",
    variant: "dark",
    ink: look.ink,
    fonts: HERO_COLLECTION_FONTS.intemporel,
    inscription: look.inscription,
    inscriptionInk: look.inscriptionInk,
    mobile: {
      photo: photoOf(MOBILE, mobile.photo, DECOR_FINGERPRINTS[`${culture}IntemporelMobileOverlay`].src),
      nameTerritory: { canvasPx: [941, 1672], xStart: 40, xStep: 2, clearancePx: 10, artLowestY: mobile.artLowestY },
      nameNominalCqw: 11.8,
      axisX: 470.5,
      nameBox: [120, 1030, 821, 1150],
      datesBox: [110, 1160, 831, 1190],
      separatorBox: mobile.separatorBox,
      dates: { sizeCqw: 4.65, lineHeight: 1.1, letterSpacingEm: 0.11 },
      phrase: { sizeCqw: 6.1, lineHeight: 1, letterSpacingEm: 0, leftPct: 11, topPct: mobile.phraseTopPct ?? 78, widthPct: 78 },
      separatorSrc: DECOR_FINGERPRINTS[`${culture}IntemporelMobileSeparator`].src,
      inscriptionBox: boxOf(MOBILE, mobile.inscriptionAt),
    },
    desktop: {
      photo: photoOf(DESKTOP, desktop.photo, DECOR_FINGERPRINTS[`${culture}IntemporelDesktopOverlay`].src),
      textZoneNormalized: [0.48, 0.304, 0.44, 0.503],
      nameNominalCqw: 7.05,
      nameNormalMinRatio: 0.6,
      dates: { sizeCqw: 2.75, lineHeight: 1.1, letterSpacingEm: 0.11, marginTopCqw: 0.75 },
      separator: {
        src: DECOR_FINGERPRINTS[`${culture}IntemporelDesktopSeparator`].src,
        widthCqw: 27.5,
        marginTopCqw: 0.15,
      },
      phrase: { sizeCqw: 3.45, lineHeight: 1.1, letterSpacingEm: 0, marginTopCqw: desktop.phraseMarginTopCqw },
      seal: { left: 0.8, top: 0.385 },
      inscriptionBox: boxOf(DESKTOP, desktop.inscriptionAt),
    },
  };
}

function epureAssets(culture: Culture, format: "Mobile" | "Desktop"): HeroEpureComposition["mobile"]["assets"] {
  const src = <K extends "PaperAvif" | "Paper" | "LineartAvif" | "Lineart" | "PhotoMask" | "Separator">(part: K) =>
    DECOR_FINGERPRINTS[`${culture}Epure${format}${part}`].src;
  return {
    paper: [src("PaperAvif"), src("Paper")],
    lineart: [src("LineartAvif"), src("Lineart")],
    mask: src("PhotoMask"),
    separator: src("Separator"),
  };
}

export function epureOf(
  culture: Culture,
  look: {
    ink: string;
    inscription: CulturalInscription;
    inscriptionInk: string;
    inscriptionAt: { mobile: readonly [number, number, number]; desktop: readonly [number, number, number] };
  },
): HeroEpureComposition {
  return {
    id: `epure-${culture}`,
    collection: "epure",
    variant: "light",
    ink: look.ink,
    fonts: HERO_COLLECTION_FONTS.epure,
    nameLimits: { normalMin: 0.66, extremeMin: 0.5, safeguardMin: 0.4 },
    inscription: look.inscription,
    inscriptionInk: look.inscriptionInk,
    mobile: {
      photoFieldPx: [0, 0, 941, 1040],
      assets: epureAssets(culture, "Mobile"),
      text: { left: 94, width: 753, top: 1165.5 },
      nameSize: 106,
      dates: { size: 40, marginTop: 34, letterSpacingEm: 0.163 },
      separator: { width: 435, height: 48, marginTop: 28 },
      phrase: { size: 78, marginTop: 1 },
      verticalBudget: { edge: "bottom", budgetPx: 1632, canvasLimitPx: 1672 },
      inscriptionBox: boxOf(MOBILE, look.inscriptionAt.mobile),
    },
    desktop: {
      photoFieldPx: [0, 0, 852, (852 * 1040) / 941],
      assets: epureAssets(culture, "Desktop"),
      text: { left: 800, width: 760, top: 476 },
      nameSize: 114,
      dates: { size: 42, marginTop: 26, letterSpacingEm: 0.163 },
      separator: { width: 528, height: 48, marginTop: 28 },
      phrase: { size: 82.5, marginTop: 1 },
      verticalBudget: { edge: "bottom", budgetPx: 905, canvasLimitPx: 941 },
      inscriptionBox: boxOf(DESKTOP, look.inscriptionAt.desktop),
    },
  };
}
