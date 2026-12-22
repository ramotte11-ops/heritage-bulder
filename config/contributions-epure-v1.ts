import type { Box, ContributionsSlotId } from "@/config/contributions-master-measurements";
import type { CardZones, ContributionTextFormat } from "@/lib/memorial/contributions/contribution-shapes";
import type { ContributionsGeometry } from "@/lib/memorial/contributions/contributions-scene";

/**
 * 13-L5 — Contributions des proches, collection ÉPURE : l'habit du moteur
 * existant (contrat 13-C09 `CONTRAT_CONTRIBUTIONS_EPURE_V1_0`, jetons
 * `TOKENS_CONTRIBUTIONS_EPURE_V1_0.json`).
 *
 * Un seul moteur : `solveContributionsScene`, l'Album, la lecture, le dépôt
 * et la modération sont ceux de l'Intemporel. Épure fournit ses ancrages,
 * ses formats de cartes et leurs zones (une géométrie), ses fonds, papiers,
 * ornements, encres et son en-tête. Valeurs en pixels source des Masters
 * Épure (Desktop 1672 × 941, Mobile 941 de large).
 *
 * Règle d'affichage (mission L5) : 4 contributions visibles, « Voir tous les
 * messages » à partir de la CINQUIÈME. L'Intemporel garde sa règle (dès 4).
 */

const V1 = "/assets/contributions/epure/v1";

export const CONTRIBUTIONS_EPURE_FILES = {
  backgroundDesktop: `${V1}/fonds/85298fcf1a4d9ded56ddd1ca35423fa1c0fca4a3f824c1aabad91ffc3edc890e-epure-contributions-desktop.webp`,
  mobileTop: `${V1}/fonds/d52fd1173768350d1c18b05172fcd80fba27416550de49d271872ef7b1646032-epure-contributions-mobile-haut.webp`,
  mobileMiddle: `${V1}/fonds/9479fc44c0a9e8c0653ccc56b805872aeca8dc47b0787b3ffadede9b4dc5764d-epure-contributions-mobile-milieu.webp`,
  mobileBottom: `${V1}/fonds/06fd763a5633c52ff1ae9e0b2576d152c63b1d0bc6d1836cb2293978bb1542c4-epure-contributions-mobile-bas.webp`,
  albumTop: `${V1}/album/ae964dcb9258a4b8e4ea6532ff8d81caa39f4800b654483768d6dde72a5f2306-epure-contributions-album-desktop-haut.webp`,
  albumMiddle: `${V1}/album/b3d4311f10e342de6e1934f66e97cc667edbbc656af1363a1b556adff8861f40-epure-contributions-album-desktop-milieu.webp`,
  albumBottom: `${V1}/album/8ccfc74d15f3482bb9d9e1b64fd896a79e4f75a7c243d925123fbd68905f26e5-epure-contributions-album-desktop-bas.webp`,
  paperIvory: `${V1}/matieres/58db22d32f7245dd8ebdd216148a818252fda8ef8a9f4b14464ce2adfd1e2f0e-epure-papier-ivoire.webp`,
  paperPeach: `${V1}/matieres/1a92b20a678cb5a2519aa17d2730badd3f2cbecb004dbb33fc54334fc9ec9bb5-epure-papier-peche.webp`,
  paperPetrol: `${V1}/matieres/9e71fc3a08757e6e19f47e2c2e7dd5ba5984cd899c70de3bd108ba7da141151d-epure-papier-bleu-petrole.webp`,
  paperPolaroid: `${V1}/matieres/0e4008edd1765ca12ba8d36af6ca1f9167328339bca27774636e49eeb11964dd-epure-papier-polaroid.webp`,
  paperIvoryTile: `${V1}/matieres/d2f5053de98913fc4bc2621beb9a55066fb5d8243f1ff98416815b8b658b8261-epure-papier-ivoire-tuile.webp`,
  emblem: `${V1}/ornements/0a197e6c43382eff31bf0ce8af145ed6ee25fc92ed4735b4156434dd5d9e3a17-epure-contributions-embleme.webp`,
  dividerSprig: `${V1}/ornements/2b39feb5f90c8a3a2592aff56883fad6abe4b308c1444498a8b1cf921bcaad30-epure-contributions-rameau-filet.webp`,
  quill: `${V1}/ornements/3cb356d09e86c3577dd2a39d226d87d43005be73460788581dbc4f41abefaa19-epure-contributions-plume.webp`,
  sprigIvory: `${V1}/ornements/28ea89d821db24aecacf229e01086bb5512f3f5a54e53e01601fff6d51dd7bc5-epure-contributions-rameau-ivoire.webp`,
  sprigPeach: `${V1}/ornements/845f6d391b23e7b4d59e44e143006ca5656f1e517804dc1a691cedb64dc0f1c7-epure-contributions-rameau-peche.webp`,
  sprigCondolence: `${V1}/ornements/0e09a2a2c1ea61fafcbfaa412a0f19613824f88f45e9bca50a9c03b105b87694-epure-contributions-rameau-ivoire-condoleance.webp`,
  sprigGold: `${V1}/ornements/b57ec80bd4391674899c3f04298094b41871ad8efad6cc03e7c807c55b33fd4c-epure-contributions-rameau-or.webp`,
} as const;

/** Tous les fichiers publics de l'habit Épure (contrôle d'existence et d'empreinte). */
export const CONTRIBUTIONS_EPURE_ASSETS: readonly string[] = Object.values(CONTRIBUTIONS_EPURE_FILES);

/** Rapport largeur / hauteur des ornements raster (pixels du fichier). */
export const CONTRIBUTIONS_EPURE_RATIOS = {
  emblem: 114 / 72,
  dividerSprig: 102 / 64,
  quill: 54 / 58,
  sprigIvory: 124 / 173,
  sprigPeach: 129 / 126,
  sprigCondolence: 80 / 101,
  sprigGold: 94 / 128,
} as const;

/** « Voir tous les messages » à partir de la cinquième contribution (mission L5). */
export const CONTRIBUTIONS_EPURE_VIEW_ALL_FROM = 5;

// ── Encres et papiers (jetons C09) ───────────────────────────────────────

export const CONTRIBUTIONS_EPURE_INK = {
  title: "#002B37",
  subtitle: "#011B30",
  rule: "#0A2634",
  ruleSoft: "#284D5C",
  buttonFill: "#01505A",
  buttonText: "#F8FAFA",
  outlineBorder: "#023443",
  outlineText: "#12394A",
  story: "#143140",
  storySignature: "#0C2839",
  storyRule: "#1C313E",
  expandGlyph: "#022735",
  condolence: "#F1F5F5",
  condolenceOverline: "#FCFDFD",
  condolenceAccent: { desktop: "#ECE9CE", mobile: "#F6D27E" },
  condolenceSignature: { desktop: "#EEE7C9", mobile: "#FBD87C" },
  polaroidCaption: "#193542",
  /** Cœur terre cuite de l'état vide. */
  emptyHeart: "#DF7148",
  focus: "#D3583B",
} as const;

export const CONTRIBUTIONS_EPURE_PAPER = {
  background: "#FAF7F7",
  ivory: "#FBF4ED",
  peach: "#FBE1D1",
  petrol: "#034852",
  polaroid: "#FBF4EA",
} as const;

/** Lecture agrandie : habillage Épure du dialogue existant. */
export const CONTRIBUTIONS_EPURE_READING = {
  veil: "rgba(1, 33, 48, 0.59)",
  border: "#01505A",
  radius: 6,
} as const;

// ── Cartes : zones et corps (fractions du papier, jetons C09) ────────────

type Frac4 = readonly [number, number, number, number];
const zone = ([x0, y0, x1, y1]: Frac4) => ({ x0, y0, x1, y1 });

export interface EpureCardDress {
  /** Corps du texte : fraction de la hauteur du papier ; interligne : multiple du corps. */
  bodySizeOfH: number;
  lineHeight: number;
  signatureSizeOfH: { desktop: number; mobile: number };
  /** Filet avant la signature (récits) : x en fractions, y en fraction. */
  rule: { x: readonly [number, number]; y: number } | null;
  /** Repère « agrandir » (Desktop / Mobile), ou null. */
  expandGlyph: { desktop: Frac4 | null; mobile: Frac4 | null };
  overline: { sizeOfH: number; tracking: number } | null;
}

export const CONTRIBUTIONS_EPURE_CARD_ZONES: Readonly<Record<ContributionTextFormat, CardZones>> = {
  condolence: {
    overline: zone([0.15, 0.255, 0.85, 0.315]),
    body: zone([0.17, 0.4, 0.87, 0.64]),
    signature: zone([0.22, 0.72, 0.87, 0.85]),
    // [0] cœur, [1] rameau (même ordre que l'Intemporel).
    ornaments: [zone([0.452, 0.14, 0.523, 0.209]), zone([0.06, 0.62, 0.27, 0.95])],
  },
  "story-tall": {
    overline: null,
    body: zone([0.17, 0.075, 0.86, 0.655]),
    signature: zone([0.4, 0.76, 0.84, 0.9]),
    ornaments: [zone([0.05, 0.56, 0.375, 0.955])],
  },
  "story-wide": {
    overline: null,
    body: zone([0.11, 0.155, 0.94, 0.58]),
    signature: zone([0.27, 0.76, 0.61, 0.89]),
    ornaments: [zone([0.628, 0.64, 0.965, 0.99])],
  },
};

export const CONTRIBUTIONS_EPURE_CARDS: Readonly<Record<ContributionTextFormat, EpureCardDress>> = {
  condolence: {
    bodySizeOfH: 0.092,
    /* L7-F R02 — 1.27 left room for two lines only on Desktop: a three-line
     * message was cut while it fits at the other cards' leading. */
    lineHeight: 1.14,
    signatureSizeOfH: { desktop: 0.13, mobile: 0.132 },
    rule: null,
    expandGlyph: { desktop: null, mobile: [0.845, 0.1, 0.933, 0.195] },
    overline: { sizeOfH: 0.067, tracking: 0.1 },
  },
  "story-tall": {
    bodySizeOfH: 0.0755,
    lineHeight: 1.14,
    signatureSizeOfH: { desktop: 0.115, mobile: 0.115 },
    rule: { x: [0.487, 0.636], y: 0.728 },
    expandGlyph: { desktop: [0.857, 0.048, 0.945, 0.126], mobile: [0.857, 0.048, 0.945, 0.126] },
    overline: null,
  },
  "story-wide": {
    bodySizeOfH: 0.092,
    lineHeight: 1.14,
    signatureSizeOfH: { desktop: 0.137, mobile: 0.137 },
    rule: { x: [0.404, 0.549], y: 0.706 },
    expandGlyph: { desktop: [0.874, 0.058, 0.956, 0.144], mobile: [0.874, 0.058, 0.956, 0.144] },
    overline: null,
  },
};

/** Cadre de la carte « Pour la famille » (fractions du papier). */
export const CONTRIBUTIONS_EPURE_CONDOLENCE_FRAME = {
  outer: [0.031, 0.04, 0.973, 0.971] as Frac4,
  inner: [0.047, 0.059, 0.956, 0.953] as Frac4,
  /** Retours d'angle : Master Desktop oui, Master Mobile non. */
  cornerReturns: { desktop: true, mobile: false },
} as const;

/**
 * 13-L6 R07 — lisibilité des cartes : le corps du Master (ci-dessus) est
 * conservé tant que le message tient dans sa zone ; un message plus long fait
 * d'abord RÉDUIRE le corps, jusqu'à ce plancher (fraction du corps du
 * Master), avant toute troncature. Au-delà seulement, « … » et lecture
 * intégrale par la carte. Aucune géométrie ne change.
 */
export const CONTRIBUTIONS_EPURE_BODY_MIN_SCALE = 0.76;

/** Polaroid : légende (Allura) et repère « agrandir » Mobile (fractions du papier). */
export const CONTRIBUTIONS_EPURE_POLAROID = {
  captionSizeOfH: 0.079,
  expandGlyph: { desktop: null, mobile: [0.827, 0.082, 0.916, 0.159] as Frac4 },
} as const;

// ── Ancrages et géométrie (même solveur) ─────────────────────────────────

type Anchor = { center: { x: number; y: number }; size: { width: number; height: number }; rotationDeg: number; zIndex: number };

/** Ancrages des Masters Épure (C09) ; profondeur ×10, comme l'Intemporel. */
export const CONTRIBUTIONS_EPURE_ANCHORS: Record<"desktop" | "mobile", Record<ContributionsSlotId, Anchor>> = {
  desktop: {
    R1: { center: { x: 273.5, y: 544.6 }, size: { width: 359, height: 369.5 }, rotationDeg: -5.1, zIndex: 10 },
    C1: { center: { x: 648.2, y: 541 }, size: { width: 384.2, height: 327 }, rotationDeg: -4.7, zIndex: 30 },
    R2: { center: { x: 1037.8, y: 533.6 }, size: { width: 390.6, height: 327.6 }, rotationDeg: -4.4, zIndex: 20 },
    P1: { center: { x: 1405.4, y: 533.6 }, size: { width: 335.6, height: 373.6 }, rotationDeg: 7.8, zIndex: 40 },
  },
  mobile: {
    R1: { center: { x: 242.3, y: 851.3 }, size: { width: 439.7, height: 509.4 }, rotationDeg: -3.9, zIndex: 20 },
    R2: { center: { x: 689.1, y: 835.9 }, size: { width: 447.7, height: 420.5 }, rotationDeg: -3.7, zIndex: 10 },
    C1: { center: { x: 255.1, y: 1352.2 }, size: { width: 447, height: 396.1 }, rotationDeg: -5, zIndex: 30 },
    P1: { center: { x: 692.1, y: 1347.8 }, size: { width: 407.5, height: 471.6 }, rotationDeg: 6.8, zIndex: 40 },
  },
};

const rounded = (s: { width: number; height: number }) => ({ width: Math.round(s.width), height: Math.round(s.height) });

/** Bande des contributions (C09) : aucune carte ne touche l'en-tête ni les boutons. */
const EPURE_BAND: Record<"desktop" | "mobile", Box> = {
  desktop: { x0: 40, y0: 330, x1: 1632, y1: 765 },
  mobile: { x0: 0, y0: 557.8, x1: 941, y1: 1634.6 },
};

/** Géométrie Épure d'un repère : le moteur des Contributions, tel quel. */
export function contributionsEpureGeometry(frame: "desktop" | "mobile"): ContributionsGeometry {
  const a = CONTRIBUTIONS_EPURE_ANCHORS[frame];
  const anchor = (id: ContributionsSlotId) => ({ center: a[id].center, rotationDeg: a[id].rotationDeg, zIndex: a[id].zIndex });
  const band = EPURE_BAND[frame];
  return {
    id: `${frame}-epure`,
    anchors: { R1: anchor("R1"), C1: anchor("C1"), R2: anchor("R2"), P1: anchor("P1") },
    order: frame === "desktop" ? ["R1", "C1", "R2", "P1"] : ["R1", "R2", "C1", "P1"],
    rows: frame === "desktop" ? [["R1", "C1", "R2", "P1"]] : [["R1", "R2"], ["C1", "P1"]],
    formats: {
      "story-tall": rounded(a.R1.size),
      condolence: rounded(a.C1.size),
      "story-wide": rounded(a.R2.size),
      polaroid: rounded(a.P1.size),
    },
    protectedZones: [],
    band,
    safeX: [band.x0, band.x1],
    // 44 px CSS : à 1200 px de large (Desktop), à 320 px (Mobile).
    hitTargetPx: frame === "desktop" ? Math.ceil(44 / (1200 / 1670)) : Math.ceil(44 / (320 / 941)),
    cardZones: CONTRIBUTIONS_EPURE_CARD_ZONES,
  };
}

// ── En-tête et actions (jetons C09) ──────────────────────────────────────

export interface EpureLine {
  /** Boîte du texte ; la ligne de base suit le corps et l'interligne. */
  box: Box;
  size: number;
  lineHeight: number;
  /** Corps minimal quand le texte est réduit à la largeur (une ligne). */
  minSize: number | null;
}

export interface EpureChrome {
  width: number;
  /** Hauteur de la scène, et sa hauteur quand « Voir tous » est présent. */
  height: number;
  heightWithViewAll: number;
  emblem: Box;
  emblemRules: { y: number; left: readonly [number, number]; right: readonly [number, number]; stroke: number };
  title: EpureLine;
  subtitle: EpureLine & { italic: boolean };
  divider: { box: Box; y: number; left: readonly [number, number]; right: readonly [number, number]; stroke: number };
  /** « Laisser un message » seul ; avec « Voir tous » (côte à côte en Desktop, empilés en Mobile). */
  leaveAlone: Box;
  leave: Box;
  viewAll: Box;
  buttonText: number;
}

/** Boîte d'une ligne dont on connaît la base : EB Garamond (ascendante 1,007, descendante 0,298). */
function lineBox(x0: number, x1: number, baseline: number, size: number, lineHeight: number, lines = 1): Box {
  const top = baseline - ((lineHeight - 1.305) / 2 + 1.007) * size;
  return { x0, y0: top, x1, y1: top + size * lineHeight * lines };
}

const D_BTN = { top: 778, h: 82 };
const M_LEAVE: Box = { x0: 160.1, y0: 1667.7, x1: 777.5, y1: 1793.6 };
const M_GAP = 30;
const M_EXTRA = 150;

export const CONTRIBUTIONS_EPURE_CHROME: Record<"desktop" | "mobile", EpureChrome> = {
  desktop: {
    width: 1672,
    height: 941,
    heightWithViewAll: 941,
    emblem: { x0: 776, y0: 34, x1: 881, y1: 97 },
    emblemRules: { y: 68.5, left: [609, 745], right: [922, 1061], stroke: 1.6 },
    title: { box: lineBox(216, 1456, 185, 74, 1), size: 74, lineHeight: 1, minSize: 40 },
    subtitle: { box: lineBox(186, 1486, 243, 27, 1.25), size: 27, lineHeight: 1.25, minSize: 23, italic: true },
    divider: { box: { x0: 784, y0: 276, x1: 876, y1: 331 }, y: 304.5, left: [610, 749], right: [920, 1061], stroke: 1.4 },
    leaveAlone: { x0: 601.5, y0: D_BTN.top, x1: 1070.5, y1: D_BTN.top + D_BTN.h },
    leave: { x0: 345, y0: D_BTN.top, x1: 814, y1: D_BTN.top + D_BTN.h },
    viewAll: { x0: 857, y0: D_BTN.top, x1: 1328, y1: D_BTN.top + D_BTN.h },
    buttonText: 34,
  },
  mobile: {
    width: 941,
    height: 2040,
    heightWithViewAll: 2040 + M_EXTRA,
    emblem: { x0: 420.8, y0: 98.3, x1: 536.8, y1: 165.7 },
    emblemRules: { y: 135.3, left: [302.6, 403.1], right: [553.3, 654.9], stroke: 1.8 },
    title: { box: lineBox(40.5, 900.5, 293.8, 68, 1), size: 68, lineHeight: 1, minSize: 40 },
    // Deux lignes (trois au plus), à la base du Master ; corps du Master, sans réduction.
    subtitle: { box: lineBox(40.5, 900.5, 384.4, 37, 47.5 / 37, 3), size: 37, lineHeight: 47.5 / 37, minSize: null, italic: false },
    divider: { box: { x0: 421.9, y0: 486, x1: 540.1, y1: 545.6 }, y: 516.3, left: [223.1, 404.2], right: [535.7, 715.7], stroke: 1.8 },
    leaveAlone: M_LEAVE,
    leave: M_LEAVE,
    viewAll: { x0: M_LEAVE.x0, y0: M_LEAVE.y1 + M_GAP, x1: M_LEAVE.x1, y1: M_LEAVE.y1 + M_GAP + 125.9 },
    buttonText: 42.5,
  },
};

/** Hauteurs des fonds Mobile prolongeables (941 de large). */
export const CONTRIBUTIONS_EPURE_MOBILE_BACKGROUND = {
  top: CONTRIBUTIONS_EPURE_FILES.mobileTop,
  middle: CONTRIBUTIONS_EPURE_FILES.mobileMiddle,
  bottom: CONTRIBUTIONS_EPURE_FILES.mobileBottom,
  topHeight: 620,
  middleHeight: 960,
  bottomHeight: 571,
} as const;

export const CONTRIBUTIONS_EPURE_ALBUM_BACKGROUND = {
  top: CONTRIBUTIONS_EPURE_FILES.albumTop,
  middle: CONTRIBUTIONS_EPURE_FILES.albumMiddle,
  bottom: CONTRIBUTIONS_EPURE_FILES.albumBottom,
  topHeight: 480,
  middleHeight: 240,
  bottomHeight: 341,
} as const;

// ── État vide (proposition C09, aucun Master) ───────────────────────────

export interface EpureEmptyCard {
  center: { x: number; y: number };
  width: number;
  height: number;
  rotationDeg: number;
  welcome: number;
  invitation: number;
  /** Première ligne d'accueil : fraction de la hauteur de la carte. */
  welcomeTop: number;
}

export const CONTRIBUTIONS_EPURE_EMPTY: Record<"desktop" | "mobile", EpureEmptyCard> = {
  desktop: { center: { x: 836, y: 555 }, width: 760, height: 330, rotationDeg: -1.5, welcome: 28, invitation: 25, welcomeTop: 0.2 },
  mobile: { center: { x: 470.5, y: 1104.5 }, width: 800, height: 640, rotationDeg: -1.5, welcome: 37, invitation: 35, welcomeTop: 0.18 },
};
