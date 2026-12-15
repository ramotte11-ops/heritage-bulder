import {
  baselineFromTop,
  baselineToBottom,
  marginBetween,
  marginFromEdge,
  marginToEdge,
  type EpureLine,
  type EpurePaperTokens,
} from "./epure-paper";

/**
 * 13-L4 — Récit de vie Épure Light: Studio files and geometry of the 13-C08
 * package (CONTRAT_RECIT_DE_VIE_EPURE_V1_0, TOKENS_RECIT_EPURE_V1_0). A deep
 * petrol-blue paper inside Épure Light — a material of the collection, not
 * a Dark variant. Same data as RecitDeVieV2 (three fixed chapters, the
 * family's texts or HERITAGE's fallbacks); only the drawing changes.
 * Every length is in canvas px: Mobile 941 × 1672, Desktop 1671 × 941.
 */

const BASE = "/assets/life-story/epure/v1";

export const RECIT_EPURE_PAPER: EpurePaperTokens = {
  mobile: {
    master: {
      avif: `${BASE}/mobile/9bb8cd5520b842c53f3fa854524f9bd229b358671f15a367399cd95a5ee1a1e8-epure-recit-mobile-master.avif`,
      webp: `${BASE}/mobile/3bb211b840c2b1d8bd12bf3f3835ceea1f68b659d17f0de55268c10c12f86314-epure-recit-mobile-master.webp`,
    },
    tone: `${BASE}/mobile/f960f7bd423788295366ab5b92b333f1624d88f194df1adbec2c56780489d477-epure-recit-mobile-tone.png`,
    grain: {
      src: `${BASE}/mobile/38a739a0b5a8fb61ea1f32feea2698a7d61e4d6908c8798b81dd6f992fe4d8f8-epure-recit-mobile-grain.png`,
      tileWidth: 460,
    },
    canvas: { width: 941, height: 1672 },
    cutY: 680,
    fadePx: 40,
    noiseAlpha: 0,
  },
  desktop: {
    master: {
      avif: `${BASE}/desktop/e501d1955c78a06cdc824e4be13c37965380468d9f59e94767445a9315ae54f3-epure-recit-desktop-master.avif`,
      webp: `${BASE}/desktop/136184794f276c7381d8c2f280f5313f5da654cd6b45b52112d204c832f525e7-epure-recit-desktop-master.webp`,
    },
    tone: `${BASE}/desktop/cf33af9cdbd35e0112e6d0197609af31c8d2ea523fb962e9b74f2233cfd88893-epure-recit-desktop-tone.png`,
    grain: {
      src: `${BASE}/desktop/59bc15f5eae2d8230c324ed1d66481d762e9598b95eb71b70c6c95e3dc60457c-epure-recit-desktop-grain.png`,
      tileWidth: 520,
    },
    canvas: { width: 1671, height: 941 },
    cutY: 406,
    fadePx: 30,
    noiseAlpha: 0,
  },
};

const M = {
  title: { font: "garamond", size: 122, lineHeight: 122 },
  intro: { font: "garamond", size: 40, lineHeight: 47 },
  number: { font: "garamond", size: 134, lineHeight: 134 },
  chapterTitle: { font: "garamond", size: 63, lineHeight: 51 },
  body: { font: "garamond", size: 40, lineHeight: 42 },
} as const satisfies Record<string, EpureLine>;

const D = {
  title: { font: "garamond", size: 122, lineHeight: 122 },
  intro: { font: "garamond", size: 36, lineHeight: 39 },
  number: { font: "garamond", size: 106, lineHeight: 106 },
  chapterTitle: { font: "garamond", size: 50, lineHeight: 40 },
  body: { font: "garamond", size: 34, lineHeight: 33 },
} as const satisfies Record<string, EpureLine>;

const r2 = (value: number) => Math.round(value * 100) / 100;

/** Divider under the introduction: ivory rule (1.6) with a 4 px
 * terracotta segment, both centred on the same line. */
const DIVIDER_HEIGHT = 4;

function chapterGeometry(L: typeof M | typeof D, S: {
  numberBaseline: number;
  titleFirstBaseline: number;
  accentAfter: number;
  accentStroke: number;
  bodyAfterAccent: number;
  ruleBelowLastBaseline: number;
}) {
  return {
    numberTop: r2(S.numberBaseline - baselineFromTop(L.number)),
    chapterTitleTop: r2(S.titleFirstBaseline - baselineFromTop(L.chapterTitle)),
    accentTop: marginToEdge(L.chapterTitle, S.accentAfter - S.accentStroke / 2),
    bodyTop: marginFromEdge(S.bodyAfterAccent - S.accentStroke / 2, L.body),
    // The vertical rule stops `ruleBelowLastBaseline` below the last baseline.
    ruleBottom: r2(baselineToBottom(L.body) - S.ruleBelowLastBaseline),
  };
}

export const RECIT_EPURE_GEOMETRY = {
  mobile: {
    lines: M,
    textTop: r2(219 - baselineFromTop(M.title)),
    introTop: marginBetween(M.title, 290 - 219, M.intro),
    dividerTop: marginToEdge(M.intro, 52.5 - DIVIDER_HEIGHT / 2),
    chaptersTop: r2(48.5 - DIVIDER_HEIGHT / 2),
    ...chapterGeometry(M, {
      numberBaseline: 111,
      titleFirstBaseline: 43,
      accentAfter: 33,
      accentStroke: 2.5,
      bodyAfterAccent: 49,
      ruleBelowLastBaseline: 1,
    }),
    // Rule between chapters (x 150–839): 38 below the last body baseline,
    // the next chapter 32 below it.
    separatorTop: marginToEdge(M.body, 38 - 0.8),
    separatorBottom: r2(32 - 0.8),
    foot: r2(250 - baselineToBottom(M.body)),
  },
  desktop: {
    lines: D,
    textTop: r2(173 - baselineFromTop(D.title)),
    introTop: marginBetween(D.title, 229 - 173, D.intro),
    dividerTop: marginToEdge(D.intro, 51.5 - DIVIDER_HEIGHT / 2),
    chaptersTop: r2(56.5 - DIVIDER_HEIGHT / 2),
    ...chapterGeometry(D, {
      numberBaseline: 89,
      titleFirstBaseline: 34,
      accentAfter: 28,
      accentStroke: 3,
      bodyAfterAccent: 39,
      ruleBelowLastBaseline: 2,
    }),
    separatorTop: 0,
    separatorBottom: 0,
    foot: r2(386 - baselineToBottom(D.body)),
  },
} as const;
