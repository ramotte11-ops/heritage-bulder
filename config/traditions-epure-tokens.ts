import {
  baselineFromTop,
  marginFromEdge,
  marginToEdge,
  type EpureLine,
  type EpurePaperTokens,
} from "./epure-paper";

/**
 * 13-L4 — Traditions & repères Épure Light: Studio files and geometry of
 * the 13-C08 package (CONTRAT_TRADITIONS_EPURE_V1_0,
 * TOKENS_TRADITIONS_EPURE_V1_0). Same data and rules as TraditionsV2: one
 * card per repère written in the Builder, any number, a card as tall as
 * its text, the heading optional. One generic picto for every repère (no
 * category, no catalogue). Every length is in canvas px: Mobile 941 × 1672,
 * Desktop 1671 × 941.
 */

const BASE = "/assets/traditions/epure/v1";

export const TRADITIONS_EPURE_PAPER: EpurePaperTokens = {
  mobile: {
    master: {
      avif: `${BASE}/mobile/7b10eb7086209fd1632d9b6073aa66d9d29a3a9e953ed904ffcd32c70d7ff0ae-epure-traditions-mobile-master.avif`,
      webp: `${BASE}/mobile/8d1b1ec4049023aca6e4af8f1184ab634773264180b8380d243d1687622626b0-epure-traditions-mobile-master.webp`,
    },
    tone: `${BASE}/mobile/5788cf7d75f1e380f82be4ad56734e2bfc4dea7d1fc0f8caaba03134e34db076-epure-traditions-mobile-tone.png`,
    grain: {
      src: `${BASE}/mobile/bb10e0f65fce9997f601b534c2f5e05ceb7a0346a813231653b8e63144779feb-epure-traditions-mobile-grain.png`,
      tileWidth: 460,
    },
    canvas: { width: 941, height: 1672 },
    cutY: 560,
    fadePx: 40,
  },
  desktop: {
    master: {
      avif: `${BASE}/desktop/7d65cd07b8bf3ca95c92f025a8dc305829b620fe95149e81d4577da4fea87d9a-epure-traditions-desktop-master.avif`,
      webp: `${BASE}/desktop/da7dab3a5afc946e6ce7a43c0829b48322187e483ee44207d2749e0ad818475c-epure-traditions-desktop-master.webp`,
    },
    tone: `${BASE}/desktop/5f60763422bf46c812633bfb78060aea9c82e6fd9ceaa4752530aea38615add7-epure-traditions-desktop-tone.png`,
    grain: {
      src: `${BASE}/desktop/89ea2f4ef58ac98864ecee091d08cdbb22c2bf8d836eb1aced31c4ad9eb7d190-epure-traditions-desktop-grain.png`,
      tileWidth: 520,
    },
    canvas: { width: 1671, height: 941 },
    cutY: 413,
    fadePx: 30,
  },
};

const ORN = `${BASE}/ornaments`;

/** The generic medallion, for every repère (170 × 150 at × 1). */
export const TRADITIONS_EPURE_PICTO = {
  src: `${ORN}/9c423be6761401540b5f220c974ba7c6bbb26d9f7884af0c20193efce72dd2c9-epure-traditions-picto-generique.webp`,
  width: 170,
  height: 150,
};

/** Sprig under the title (105 × 58) and at the foot (104 × 64). */
export const TRADITIONS_EPURE_SPRIGS = {
  separator: {
    src: `${ORN}/5280e30b1fc41f7a0322994b4b3d4aa3d27374019207912a8e36ec7c0b8849fb-epure-traditions-rameau-separateur.webp`,
    width: 105,
    height: 58,
  },
  foot: {
    src: `${ORN}/b5625a7c45140579ddfbee702c0cdb082c14f8101fe95da531253fc9a73afd3e-epure-traditions-rameau-pied.webp`,
    width: 104,
    height: 64,
  },
};

const M = {
  kicker: { font: "garamond", size: 30.5, lineHeight: 36.6 },
  title: { font: "garamond", size: 81, lineHeight: 85.05 },
  intro: { font: "garamond", size: 43, lineHeight: 45 },
  label: { font: "garamond", size: 30.5, lineHeight: 36.6 },
  body: { font: "garamond", size: 43, lineHeight: 43 },
  phrase: { font: "garamond", size: 44, lineHeight: 50 },
} as const satisfies Record<string, EpureLine>;

const D = {
  kicker: { font: "garamond", size: 28, lineHeight: 33.6 },
  title: { font: "garamond", size: 92, lineHeight: 96.6 },
  intro: { font: "garamond", size: 35, lineHeight: 38 },
  label: { font: "garamond", size: 27.5, lineHeight: 33 },
  body: { font: "garamond", size: 38, lineHeight: 42 },
  phrase: { font: "garamond", size: 38, lineHeight: 44 },
} as const satisfies Record<string, EpureLine>;

const r2 = (value: number) => Math.round(value * 100) / 100;

function geometry(
  L: typeof M | typeof D,
  S: {
    kickerBaseline: number;
    accentY: number;
    accentStroke: number;
    titleBaseline: number;
    separatorY: number;
    sprigCenterY: number;
    sprigHeight: number;
    introFirstBaseline: number;
    cardsAfterIntro: number;
    labelBaseline: number;
    underlineOffset: number;
    underlineStroke: number;
    bodyAfterUnderline: number;
    untitledFirstBaseline: number;
    bottomPad: number;
    ruleAfterCards: number;
    footSprigHeight: number;
    phraseAfter: number;
    footCanvas: number;
  },
) {
  const sprigTop = S.sprigCenterY - S.sprigHeight / 2;
  const footSprigTop = -2 - S.footSprigHeight / 2;
  return {
    textTop: r2(S.kickerBaseline - baselineFromTop(L.kicker)),
    accentTop: marginToEdge(L.kicker, S.accentY - S.kickerBaseline - S.accentStroke / 2),
    titleTop: marginFromEdge(S.titleBaseline - S.accentY - S.accentStroke / 2, L.title),
    // Separator row: the sprig's box; its rules sit (ruleY − sprig centre) below the centre.
    separatorTop: marginToEdge(L.title, sprigTop - S.titleBaseline),
    separatorRuleOffset: r2(S.separatorY - sprigTop),
    introTop: marginFromEdge(S.introFirstBaseline - (sprigTop + S.sprigHeight), L.intro),
    cardsTop: marginToEdge(L.intro, S.cardsAfterIntro),
    labelPad: marginFromEdge(S.labelBaseline, L.label),
    underlineTop: marginToEdge(L.label, S.underlineOffset - S.underlineStroke / 2),
    bodyTop: marginFromEdge(S.bodyAfterUnderline - S.underlineStroke / 2, L.body),
    untitledPad: marginFromEdge(S.untitledFirstBaseline, L.body),
    bodyPad: marginToEdge(L.body, S.bottomPad),
    // Foot: the sprig's box, its centre 2 above the rules' line.
    footerTop: r2(S.ruleAfterCards + footSprigTop),
    footRuleOffset: r2(-footSprigTop),
    phraseTop: marginFromEdge(S.phraseAfter - (footSprigTop + S.footSprigHeight), L.phrase),
    foot: marginToEdge(L.phrase, L.phrase.size * 0.12 + S.footCanvas),
  };
}


export const TRADITIONS_EPURE_GEOMETRY = {
  mobile: {
    lines: M,
    ...geometry(M, {
      kickerBaseline: 148,
      accentY: 188.5,
      accentStroke: 2,
      titleBaseline: 276,
      separatorY: 343,
      sprigCenterY: 341,
      sprigHeight: 58 * 0.98,
      introFirstBaseline: 423,
      cardsAfterIntro: 52,
      labelBaseline: 54,
      underlineOffset: 26,
      underlineStroke: 2.5,
      bodyAfterUnderline: 48,
      untitledFirstBaseline: 72,
      bottomPad: 41,
      ruleAfterCards: 71,
      footSprigHeight: 64 * 0.92,
      phraseAfter: 84,
      footCanvas: 120,
    }),
  },
  desktop: {
    lines: D,
    ...geometry(D, {
      kickerBaseline: 60,
      accentY: 89.5,
      accentStroke: 2,
      titleBaseline: 175,
      separatorY: 232,
      sprigCenterY: 229,
      sprigHeight: 58 * 0.92,
      introFirstBaseline: 291,
      cardsAfterIntro: 45,
      labelBaseline: 48,
      underlineOffset: 25,
      underlineStroke: 3,
      bodyAfterUnderline: 44,
      untitledFirstBaseline: 66,
      bottomPad: 22,
      ruleAfterCards: 54,
      footSprigHeight: 64 * 0.82,
      phraseAfter: 61,
      footCanvas: 60,
    }),
    // Kicker flanked by two rules (y 55), Desktop only.
    kickerRuleTop: r2(55 - 0.75 - (60 - baselineFromTop(D.kicker))),
  },
} as const;
