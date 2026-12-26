import { DECOR_FINGERPRINTS } from "@/config/decor-fingerprints";
import type { CulturalInscription, HeroEpureComposition, HeroIntemporelComposition } from "./types";

/**
 * 13-B.01 — pilot « musulman »: Intemporel Dark and Épure Light, Mobile and
 * Desktop. Geometry measured on the PO's reference mock-ups (mission 13-B).
 *
 * The mock-ups' own inscriptions carry vocalisation errors and are never
 * integrated. The layer below is the correct verse in Amiri: a provisional
 * technical base, to be replaced by the calligraphy the PO will validate
 * (new SVG + `validated: true`, nothing else changes).
 */
const YASIN_36_58 = {
  text: "سَلَامٌ قَوْلًا مِن رَّبٍّ رَّحِيمٍ",
  lang: "ar",
  source: "Coran, sourate Yâ-Sîn (36), verset 58",
  validated: false,
} as const;

const INTEMPOREL_INSCRIPTION: CulturalInscription = {
  ...YASIN_36_58,
  src: DECOR_FINGERPRINTS.musulmanIntemporelInscription.src,
};
const EPURE_INSCRIPTION: CulturalInscription = {
  ...YASIN_36_58,
  src: DECOR_FINGERPRINTS.musulmanEpureInscription.src,
};

export const HERO_INTEMPOREL_MUSULMAN: HeroIntemporelComposition = {
  id: "intemporel-musulman",
  collection: "intemporel",
  variant: "dark",
  ink: { primary: "#F6E6CC", secondary: "#C8B8A4", accent: "#F6E6CC" },
  fonts: {
    name: 'var(--font-heritage-hero-serif, "Cormorant Garamond", Georgia, serif)',
    dates: 'var(--font-heritage-hero-serif, "Cormorant Garamond", Georgia, serif)',
    phrase: 'var(--font-heritage-hero-script, "Brush Script MT", cursive)',
  },
  inscription: INTEMPOREL_INSCRIPTION,
  mobile: {
    photo: {
      canvasPx: { width: 941, height: 1672 },
      logicalRasterPx: { width: 400, height: 500 },
      normalizedSourceSize: { width: 4, height: 5 },
      normalizedCropRect: { x: 0, y: 0.13175893, width: 4, height: 4.736482 },
      destinationQuadPx: [
        [116.52, 265.13],
        [710.2, 176.1],
        [817.9, 875.45],
        [229.89, 963.23],
      ],
      homographyNormalizedSourceToReference: [
        [148.36006435883013, 24.415136459272727, 113.33468310729738],
        [-22.28837834944598, 149.4103477209722, 245.5157573370454],
        [-0.00014107162823361183, 0.002058203965956207, 1],
      ],
      overlaySrc: DECOR_FINGERPRINTS.musulmanIntemporelMobileOverlay.src,
    },
    /* Measured on the overlay above (luminance > 120 or alpha < 200) by
     * scripts/pilot/hero-mobile-dark-name-territory.py's own method. */
    nameTerritory: {
      canvasPx: [941, 1672],
      xStart: 40,
      xStep: 2,
      clearancePx: 10,
      artLowestY: [
        1026, 1024, 1021, 1018, 1015, 1013, 1011, 1009, 1008, 1006, 1004, 1002, 1000, 999, 997, 996,
        995, 993, 992, 991, 990, 989, 988, 987, 986, 985, 984, 983, 983, 982, 981, 980, 980, 963, 956,
        951, 947, 943, 940, 938, 935, 933, 931, 929, 927, 925, 923, 922, 920, 918, 917, 916, 914, 913,
        912, 911, 910, 909, 908, 907, 906, 905, 904, 904, 903, 902, 901, 901, 900, 900, 899, 899, 898,
        898, 897, 897, 896, 895, 895, 894, 886, 894, 906, 918, 931, 942, 955, 972, 978, 977, 977, 977,
        976, 976, 976, 976, 976, 975, 975, 975, 975, 974, 974, 973, 973, 973, 973, 973, 972, 972, 972,
        971, 971, 971, 971, 970, 970, 970, 970, 969, 969, 969, 969, 968, 968, 968, 968, 967, 967, 967,
        966, 966, 966, 965, 965, 965, 964, 964, 963, 963, 963, 962, 962, 962, 961, 961, 961, 960, 960,
        960, 959, 959, 959, 958, 958, 958, 958, 957, 957, 957, 956, 956, 956, 955, 955, 955, 955, 954,
        954, 954, 953, 953, 953, 953, 952, 952, 952, 951, 951, 951, 951, 950, 950, 950, 949, 949, 949,
        949, 948, 948, 948, 947, 947, 947, 946, 946, 946, 946, 945, 945, 945, 945, 944, 944, 944, 944,
        943, 943, 943, 942, 942, 942, 942, 942, 942, 942, 942, 941, 941, 940, 940, 940, 939, 939, 938,
        938, 937, 937, 937, 936, 936, 936, 935, 935, 935, 934, 934, 934, 934, 933, 933, 933, 932, 932,
        932, 932, 931, 931, 931, 930, 930, 930, 929, 929, 929, 929, 928, 928, 927, 927, 927, 927, 926,
        926, 926, 925, 925, 925, 924, 924, 924, 924, 923, 923, 923, 922, 922, 921, 921, 921, 920, 920,
        920, 919, 919, 919, 918, 918, 918, 917, 917, 917, 917, 916, 916, 915, 915, 915, 914, 914, 914,
        914, 913, 913, 913, 912, 912, 912, 911, 911, 911, 910, 910, 910, 910, 910, 909, 909, 909, 908,
        908, 907, 907, 907, 906, 906, 906, 905, 905, 905, 905, 904, 904, 904, 903, 903, 903, 903, 902,
        902, 902, 902, 901, 901, 901, 901, 900, 900, 900, 900, 899, 899, 899, 899, 898, 898, 897, 897,
        897, 896, 896, 896, 895, 895, 895, 894, 894, 894, 894, 893, 893, 893, 893, 903, 904, 904, 905,
        906, 907, 908, 909, 910, 911, 913, 914, 915, 917, 918, 920, 922, 923, 925, 928, 930, 932, 935,
        938, 942, 945, 949, 955, 962, 981, 982, 983, 983, 983, 984, 985, 986, 987, 1113, 1114, 1115,
        1115, 1116, 1116, 1115, 1124, 1125, 1125, 1123, 1124, 1123, 1008, 1010, 1012, 1015, 1018,
        1022, 1026,
      ],
    },
    nameNominalCqw: 11.8,
    axisX: 470.5,
    nameBox: [120, 1030, 821, 1150],
    datesBox: [110, 1160, 831, 1190],
    separatorBox: [268, 1203, 675, 1286],
    dates: { sizeCqw: 4.65, lineHeight: 1.1, letterSpacingEm: 0.11 },
    phrase: { sizeCqw: 6.1, lineHeight: 1, letterSpacingEm: 0, leftPct: 11, topPct: 78, widthPct: 78 },
    separatorSrc: DECOR_FINGERPRINTS.musulmanIntemporelMobileSeparator.src,
    inscriptionBox: { leftPct: 8.6, topPct: 2.35, widthPct: 34.5 },
  },
  desktop: {
    photo: {
      canvasPx: { width: 1672, height: 941 },
      logicalRasterPx: { width: 400, height: 500 },
      normalizedSourceSize: { width: 4, height: 5 },
      normalizedCropRect: { x: 0, y: 0.0053868294, width: 4, height: 4.9892263 },
      destinationQuadPx: [
        [118.89, 180.39],
        [629.71, 112.02],
        [722.45, 741.47],
        [220.78, 809.8],
      ],
      homographyNormalizedSourceToReference: [
        [127.75406591213547, 21.217473125039167, 119.27801530465302],
        [-17.039792497585356, 128.86370099835378, 180.19933378954235],
        [0.00047137415729152046, 0.003593067743774936, 1],
      ],
      overlaySrc: DECOR_FINGERPRINTS.musulmanIntemporelDesktopOverlay.src,
    },
    textZoneNormalized: [0.48, 0.304, 0.44, 0.503],
    nameNominalCqw: 7.05,
    nameNormalMinRatio: 0.6,
    dates: { sizeCqw: 2.75, lineHeight: 1.1, letterSpacingEm: 0.11, marginTopCqw: 0.75 },
    separator: { src: DECOR_FINGERPRINTS.musulmanIntemporelDesktopSeparator.src, widthCqw: 26.8, marginTopCqw: 0.15 },
    phrase: { sizeCqw: 3.45, lineHeight: 1.1, letterSpacingEm: 0, marginTopCqw: 0.9 },
    seal: { left: 0.8, top: 0.385 },
    inscriptionBox: { leftPct: 52.2, topPct: 7.2, widthPct: 24 },
  },
};

export const HERO_EPURE_MUSULMAN: HeroEpureComposition = {
  id: "epure-musulman",
  collection: "epure",
  variant: "light",
  ink: "#06281F",
  fonts: {
    name: 'var(--font-heritage-offerings-medium), "EB Garamond", serif',
    dates: 'var(--font-heritage-offerings-medium), "EB Garamond", serif',
    phrase: 'var(--font-heritage-recit-serif-italic), "EB Garamond", serif',
  },
  textWeight: 500,
  nameLimits: { normalMin: 0.66, extremeMin: 0.5, safeguardMin: 0.4 },
  inscription: EPURE_INSCRIPTION,
  mobile: {
    photoFieldPx: [0, 0, 941, 1040],
    assets: {
      paper: [DECOR_FINGERPRINTS.musulmanEpureMobilePaperAvif.src, DECOR_FINGERPRINTS.musulmanEpureMobilePaper.src],
      lineart: [DECOR_FINGERPRINTS.musulmanEpureMobileLineartAvif.src, DECOR_FINGERPRINTS.musulmanEpureMobileLineart.src],
      mask: DECOR_FINGERPRINTS.musulmanEpureMobilePhotoMask.src,
      separator: DECOR_FINGERPRINTS.musulmanEpureMobileSeparator.src,
    },
    text: { left: 94, width: 753, top: 1165.5 },
    nameSize: 119,
    dates: { size: 50, marginTop: 19.4, letterSpacingEm: 0.135 },
    separator: { width: 435, height: 48, marginTop: 23 },
    phrase: { size: 78, marginTop: 1 },
    verticalBudget: { edge: "bottom", budgetPx: 1632, canvasLimitPx: 1672 },
    inscriptionBox: { leftPct: (262 / 941) * 100, topPct: (1015 / 1672) * 100, widthPct: (425 / 941) * 100 },
  },
  desktop: {
    photoFieldPx: [-127, -21, 927, (927 * 1040) / 941],
    assets: {
      paper: [DECOR_FINGERPRINTS.musulmanEpureDesktopPaperAvif.src, DECOR_FINGERPRINTS.musulmanEpureDesktopPaper.src],
      lineart: [DECOR_FINGERPRINTS.musulmanEpureDesktopLineartAvif.src, DECOR_FINGERPRINTS.musulmanEpureDesktopLineart.src],
      mask: DECOR_FINGERPRINTS.musulmanEpureDesktopPhotoMask.src,
      separator: DECOR_FINGERPRINTS.musulmanEpureDesktopSeparator.src,
    },
    text: { left: 800, width: 760, top: 476 },
    nameSize: 127.5,
    dates: { size: 52, marginTop: 11, letterSpacingEm: 0.135 },
    separator: { width: 528, height: 48, marginTop: 24 },
    phrase: { size: 82.5, marginTop: 1 },
    verticalBudget: { edge: "bottom", budgetPx: 905, canvasLimitPx: 941 },
    inscriptionBox: { leftPct: (972 / 1672) * 100, topPct: (341 / 941) * 100, widthPct: (432 / 1672) * 100 },
  },
};
