import {
  baselineFromTop,
  marginBetween,
  marginFromEdge,
  marginToEdge,
  type EpureLine,
  type EpurePaperTokens,
} from "./epure-paper";

/**
 * 13-L4 — Cérémonie Épure Light: Studio files and geometry of the 13-C08
 * package (CONTRAT_CEREMONIE_EPURE_V1_0, TOKENS_CEREMONIE_EPURE_V1_0
 * `engineTokens` / `style`). Same data and same functional rules as
 * CeremonyV2 (a cartouche exists only with its fields, the map link only
 * with an address); only the drawing changes. Every length is in canvas
 * px: Mobile 941 × 1672, Desktop 1671 × 941.
 */

const BASE = "/assets/ceremony/epure/v1";

export const CEREMONY_EPURE_PAPER: EpurePaperTokens = {
  mobile: {
    master: {
      avif: `${BASE}/mobile/24618c3275cb0de45c1106073d618b5c843e3d0fe75a4b9fcdf6b6c18890815f-epure-ceremonie-mobile-master.avif`,
      webp: `${BASE}/mobile/4cc302fc9f88c1f19482f04fb04404b90059679a090f7c88befd073dcb1fec71-epure-ceremonie-mobile-master.webp`,
    },
    tone: `${BASE}/mobile/6108b110ad3af55a29c7f5e3c55478dc105f1485a6e9efd0c9fa4455a313d87e-epure-ceremonie-mobile-tone.png`,
    grain: {
      src: `${BASE}/mobile/250c86cc0cc7ee2346ce511d83ec873a78bd0884798bde12abf2bc5e1edc8412-epure-ceremonie-mobile-grain.png`,
      tileWidth: 460,
    },
    canvas: { width: 941, height: 1672 },
    cutY: 560,
    fadePx: 40,
  },
  desktop: {
    master: {
      avif: `${BASE}/desktop/ef090647419d4008eaf245e9c067a51bd3b8f78372f7e18494494d70099ae405-epure-ceremonie-desktop-master.avif`,
      webp: `${BASE}/desktop/150f9bb76b9be6f00ab9ceba12740ad4e26dc5dc2b65c784aa9238b50625968f-epure-ceremonie-desktop-master.webp`,
    },
    tone: `${BASE}/desktop/fed24901dce39dd95d83c962542323e7c7a4c4aa8d6ffb0ae2de8abc82cf84a2-epure-ceremonie-desktop-tone.png`,
    grain: {
      src: `${BASE}/desktop/06cbb442560205eb1b31593ddc1a9389ef63293d89238f2c2b66bb285a3a62b0-epure-ceremonie-desktop-grain.png`,
      tileWidth: 520,
    },
    canvas: { width: 1671, height: 941 },
    cutY: 379,
    fadePx: 30,
  },
};

const PICTOS = `${BASE}/pictos`;

export type CeremonyEpureCard = "dateTime" | "place" | "programme" | "practical";

/** One generic picto per cartouche (Mobile × 0.84, Desktop × 1). Natural
 * size in canvas px. */
export const CEREMONY_EPURE_PICTOS: Readonly<Record<CeremonyEpureCard, { src: string; width: number; height: number }>> = {
  dateTime: {
    src: `${PICTOS}/35b819c4860c053033ad424ad4c61bef486e44a4fa051fd158606a5920d6db99-epure-ceremonie-picto-calendrier.webp`,
    width: 100,
    height: 100,
  },
  place: {
    src: `${PICTOS}/cfd9c7202ac05a88e33fec4418f4476875ef777dab346e8ed69b4da3bad10171-epure-ceremonie-picto-lieu.webp`,
    width: 94,
    height: 99,
  },
  programme: {
    src: `${PICTOS}/5da477fec7906fd96306decb7d6f68f072b093715b70e839398b5b7faed964a9-epure-ceremonie-picto-deroulement.webp`,
    width: 118,
    height: 91,
  },
  practical: {
    src: `${PICTOS}/1b27f5b287085648b246b969ca23dd6f26ae9983f7f41dcecdae01b8c5b62526-epure-ceremonie-picto-informations.webp`,
    width: 99,
    height: 99,
  },
};

/** Teal sprig under the time (82 × 43 canvas px at × 1). */
export const CEREMONY_EPURE_SPRIG = {
  src: `${PICTOS}/d1b7e6142e4e0c86357ecdd00fb202093abb56ac37153688df4a6e2f005c370e-epure-ceremonie-rameau-heure.webp`,
  width: 82,
  height: 43,
};

// --- Lines (style.mobile / style.desktop) ----------------------------------

const M = {
  kicker: { font: "garamond", size: 30, lineHeight: 36 },
  title: { font: "garamond", size: 98, lineHeight: 98 },
  intro: { font: "garamond", size: 37, lineHeight: 37 },
  label: { font: "garamond", size: 25, lineHeight: 30 },
  value: { font: "garamond", size: 40, lineHeight: 40 },
  time: { font: "garamond", size: 54, lineHeight: 54 },
  link: { font: "garamond", size: 35, lineHeight: 42 },
  entry: { font: "garamond", size: 33, lineHeight: 37 },
  note: { font: "garamond", size: 30, lineHeight: 33 },
  practical: { font: "garamond", size: 36, lineHeight: 37 },
  phrase: { font: "garamond", size: 42, lineHeight: 50 },
} as const satisfies Record<string, EpureLine>;

const D = {
  kicker: { font: "garamond", size: 34, lineHeight: 40.8 },
  title: { font: "garamond", size: 122, lineHeight: 122 },
  intro: { font: "garamond", size: 42, lineHeight: 44 },
  label: { font: "garamond", size: 24.5, lineHeight: 29.4 },
  value: { font: "garamond", size: 40, lineHeight: 40 },
  time: { font: "garamond", size: 56, lineHeight: 56 },
  link: { font: "garamond", size: 36, lineHeight: 43.2 },
  entry: { font: "garamond", size: 33, lineHeight: 37 },
  note: { font: "garamond", size: 29.5, lineHeight: 32.5 },
  practical: { font: "garamond", size: 36, lineHeight: 40 },
  phrase: { font: "garamond", size: 50, lineHeight: 60 },
} as const satisfies Record<string, EpureLine>;

const r2 = (value: number) => Math.round(value * 100) / 100;

/** Footer heart: the Avis V1.0 Bézier (bbox 122 × 119), its top at
 * 0.44 × width above the rule. */
const HEART_RATIO = 119 / 122;

function common(L: typeof M | typeof D, S: {
  kickerBaseline: number;
  kickerRuleY: number;
  titleBaseline: number;
  introFirstBaseline: number;
  cardsAfterIntro: number;
  labelBaseline: number;
  underlineOffset: number;
  valueAfterUnderline: number;
  timeAfter: number;
  sprigAfter: number;
  linkAfter: number;
  linkUnderline: number;
  linkBottomPad: number;
  noteAfter: number;
  entryGap: number;
  programmeBottomPad: number;
  practicalAfterUnderline: number;
  practicalBottomPad: number;
  ruleAfterCards: number;
  heartWidth: number;
  phraseAfter: number;
  footCanvas: number;
}) {
  const heartHeight = S.heartWidth * HEART_RATIO;
  const heartAboveRule = S.heartWidth * 0.44;
  const kickerTop = r2(S.kickerBaseline - baselineFromTop(L.kicker));
  return {
    kickerTop,
    // Kicker rules (1.5 stroke) centred on y, from the kicker line top.
    kickerRuleTop: r2(S.kickerRuleY - 0.75 - kickerTop),
    titleTop: marginBetween(L.kicker, S.titleBaseline - S.kickerBaseline, L.title),
    introTop: marginBetween(L.title, S.introFirstBaseline - S.titleBaseline, L.intro),
    cardsTop: marginToEdge(L.intro, S.cardsAfterIntro),
    // Label baseline from the card top (the picto is out of flow).
    labelPad: marginFromEdge(S.labelBaseline, L.label),
    underlineTop: marginToEdge(L.label, S.underlineOffset - 1.5),
    valueTop: marginFromEdge(S.valueAfterUnderline - 1.5, L.value),
    timeAfterDate: marginBetween(L.value, S.timeAfter, L.time),
    timeAlone: marginFromEdge(S.valueAfterUnderline + 10 - 1.5, L.time),
    sprigAfterTime: marginToEdge(L.time, S.sprigAfter),
    sprigAfterDate: marginToEdge(L.value, S.sprigAfter),
    linkTop: marginBetween(L.value, S.linkAfter, L.link),
    linkUnderline: S.linkUnderline,
    padAfterLink: marginToEdge(L.link, S.linkUnderline + 0.75 + S.linkBottomPad),
    padAfterPlace: marginToEdge(L.value, S.linkBottomPad + 6),
    entryTop: marginFromEdge(S.valueAfterUnderline - 1.5, L.entry),
    noteTop: marginBetween(L.entry, S.noteAfter, L.note),
    entryAfterEntry: marginBetween(L.entry, S.entryGap, L.entry),
    entryAfterNote: marginBetween(L.note, S.entryGap, L.entry),
    padAfterEntry: marginToEdge(L.entry, S.programmeBottomPad),
    padAfterNote: marginToEdge(L.note, S.programmeBottomPad),
    // Dot centre 8 above the entry baseline.
    dotCenter: r2(baselineFromTop(L.entry) - 8),
    practicalTop: marginFromEdge(S.practicalAfterUnderline - 1.5, L.practical),
    padAfterPractical: marginToEdge(L.practical, S.practicalBottomPad),
    heartHeight: r2(heartHeight),
    heartAboveRule: r2(heartAboveRule),
    footerTop: r2(S.ruleAfterCards - heartAboveRule),
    phraseTop: marginFromEdge(S.phraseAfter - (heartHeight - heartAboveRule), L.phrase),
    foot: marginToEdge(L.phrase, L.phrase.size * 0.12 + S.footCanvas),
  };
}

/** Every vertical distance, as box margins in canvas px (numbers, so the
 * tests can hold them against the package). */
export const CEREMONY_EPURE_GEOMETRY = {
  mobile: {
    lines: M,
    ...common(M, {
      kickerBaseline: 84,
      kickerRuleY: 75,
      titleBaseline: 190,
      introFirstBaseline: 262,
      cardsAfterIntro: 39,
      labelBaseline: 118,
      underlineOffset: 22,
      valueAfterUnderline: 46,
      timeAfter: 59,
      sprigAfter: 19,
      linkAfter: 48,
      linkUnderline: 10,
      linkBottomPad: 28,
      noteAfter: 36,
      entryGap: 56,
      programmeBottomPad: 41,
      practicalAfterUnderline: 44,
      practicalBottomPad: 32,
      ruleAfterCards: 59.5,
      heartWidth: 34,
      phraseAfter: 62.5,
      footCanvas: 106,
    }),
    // Icon-left cartouches (programme, practical): label baseline 46.
    rowLabelPad: marginFromEdge(46, M.label),
  },
  desktop: {
    lines: D,
    ...common(D, {
      kickerBaseline: 59,
      kickerRuleY: 48,
      titleBaseline: 177,
      introFirstBaseline: 226,
      cardsAfterIntro: 54,
      labelBaseline: 40,
      underlineOffset: 22,
      valueAfterUnderline: 46,
      timeAfter: 59,
      sprigAfter: 15,
      linkAfter: 45,
      linkUnderline: 13,
      linkBottomPad: 36,
      noteAfter: 37,
      entryGap: 41,
      programmeBottomPad: 40,
      practicalAfterUnderline: 42,
      practicalBottomPad: 40,
      ruleAfterCards: 48.5,
      heartWidth: 40,
      phraseAfter: 70.5,
      footCanvas: 46,
    }),
    rowLabelPad: marginFromEdge(40, D.label),
  },
} as const;

