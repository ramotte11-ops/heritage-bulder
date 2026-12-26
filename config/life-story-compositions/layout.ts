import { baselineFromTop, baselineToBottom, marginBetween, marginFromEdge, marginToEdge, type EpureLine } from "@/config/epure-paper";
import type { LifeStoryCell } from "./types";

/**
 * 13-B.06 — what the five cultures share: the geometry of the cultural Récit
 * de vie, one set per collection and format, measured on the mock-ups
 * brought back to the rubrique's canonical canvases (Mobile 941 × 1672,
 * Desktop 1671 × 941). Baselines are given as measured and turned into box
 * margins with the fonts' own metrics, like the universal Récit. Nothing is
 * ever reduced to fit: the paper follows the text.
 */

type Format = "mobile" | "desktop";
type Collection = "intemporel" | "epure";
type Size = "title" | "intro" | "number" | "chapter" | "body";

export const LIFE_STORY_CELLS: Readonly<Record<Collection, Readonly<Record<Format, readonly LifeStoryCell[]>>>> = {
  intemporel: { mobile: ["symbol", "swash"], desktop: ["symbol", "swash"] },
  epure: { mobile: ["symbol", "swash"], desktop: ["symbol"] },
};

interface Measures {
  sizes: Readonly<Record<Size, number>>;
  leading: Readonly<Record<"intro" | "chapter" | "body", number>>;
  tracking: { title: number; intro: number; body: number };
  /** Rules on both sides of the title (Épure); width 0: none. */
  titleRule: { width: number; gap: number; y: number };
  /** Baselines from the top of the canvas. */
  title: number;
  intro: number;
  introMax: number;
  /** Last introduction baseline → centre of the separator → first chapter. */
  toSeparator: number;
  separator: { rule: number; gap: number };
  toChapters: number;
  /** Left edge of the chapters, and what one column spans up to the next
   * (Desktop); Mobile stacks them over `columns[0]`. */
  left: number;
  columns: readonly [number, number, number];
  /** From the left edge of a chapter: centre of the number, vertical rule,
   * text column and its width, the last chapter apart. */
  numberX: number;
  rule: number;
  text: number;
  textMax: number;
  lastMax: number;
  /** Top of the vertical rule, then baselines, from the top of the chapter. */
  ruleStart?: number;
  number: number;
  chapter: number;
  /** Last title baseline → underline → first body baseline. */
  toAccent: number;
  accent: number;
  toBody: number;
  /** Below the last body baseline: end of the vertical rule, divider, and
   * from the divider to the next chapter (Mobile). */
  ruleEnd: number;
  toDivider: number;
  fromDivider: number;
  /** The divider never rises above this, from the top of the chapter: a
   * one-word text leaves the brushstroke its room. */
  minDivider?: number;
  /** Centre of the brushstroke cell, from the number's centre and baseline. */
  swash: readonly [number, number];
  /** Last body baseline → bottom of the canvas, on the mock-up. */
  foot: number;
  cell: { width: number; height: number };
}

const ACCENT_STROKE = 4;

export const LIFE_STORY_CULTURAL_MEASURES: Readonly<Record<Collection, Readonly<Record<Format, Measures>>>> = {
  intemporel: {
    mobile: {
      sizes: { title: 131, intro: 45, number: 136, chapter: 63.5, body: 36.8 },
      leading: { intro: 47.2, chapter: 54, body: 42.5 },
      tracking: { title: 0, intro: 0.02, body: 0.02 },
      titleRule: { width: 0, gap: 0, y: 0 },
      title: 264,
      intro: 346,
      introMax: 636,
      toSeparator: 62,
      separator: { rule: 216, gap: 106 },
      toChapters: 70,
      left: 65,
      columns: [812, 0, 0],
      numberX: 124,
      rule: 226.5,
      text: 280,
      textMax: 500,
      lastMax: 430,
      number: 114,
      chapter: 41,
      toAccent: 25,
      accent: 82,
      toBody: 38,
      ruleEnd: 11,
      toDivider: 46,
      fromDivider: 34,
      swash: [-11, -20],
      foot: 264,
      cell: { width: 200, height: 170 },
    },
    desktop: {
      sizes: { title: 131, intro: 34.5, number: 122, chapter: 50, body: 33 },
      leading: { intro: 38, chapter: 44, body: 33 },
      tracking: { title: 0, intro: 0, body: 0 },
      titleRule: { width: 0, gap: 0, y: 0 },
      title: 226,
      intro: 284,
      introMax: 1325,
      toSeparator: 59.5,
      separator: { rule: 289, gap: 86 },
      toChapters: 55.5,
      left: 60,
      columns: [533, 507, 537],
      numberX: 86,
      rule: 162.5,
      text: 199,
      textMax: 300,
      lastMax: 336,
      number: 93,
      chapter: 38,
      toAccent: 26.5,
      accent: 75,
      toBody: 42.5,
      ruleEnd: 7,
      toDivider: 0,
      fromDivider: 0,
      swash: [-12, 3],
      foot: 320,
      cell: { width: 170, height: 150 },
    },
  },
  epure: {
    mobile: {
      sizes: { title: 79.5, intro: 39, number: 124, chapter: 57, body: 39 },
      leading: { intro: 41, chapter: 50.5, body: 43.5 },
      tracking: { title: 0.05, intro: 0.02, body: 0.05 },
      titleRule: { width: 78, gap: 30, y: 284 },
      title: 310,
      intro: 371,
      introMax: 732,
      toSeparator: 53,
      separator: { rule: 217, gap: 100 },
      toChapters: 57,
      left: 90,
      columns: [761, 0, 0],
      numberX: 119,
      rule: 231,
      text: 280,
      textMax: 478,
      lastMax: 478,
      ruleStart: 12,
      number: 113,
      chapter: 36,
      toAccent: 25,
      accent: 84,
      toBody: 43,
      ruleEnd: 2,
      toDivider: 36,
      fromDivider: 18,
      minDivider: 199,
      swash: [13, 29],
      foot: 342,
      cell: { width: 180, height: 120 },
    },
    desktop: {
      sizes: { title: 82.5, intro: 34.4, number: 104, chapter: 49, body: 35 },
      leading: { intro: 39, chapter: 43, body: 34.5 },
      tracking: { title: 0.05, intro: 0, body: 0 },
      titleRule: { width: 138, gap: 38, y: 156 },
      title: 193,
      intro: 273,
      introMax: 1322,
      toSeparator: 58,
      separator: { rule: 207, gap: 92 },
      toChapters: 51,
      left: 60,
      columns: [543, 509, 537],
      numberX: 74,
      rule: 156,
      text: 188,
      textMax: 320,
      lastMax: 336,
      number: 98,
      chapter: 41,
      toAccent: 30,
      accent: 74,
      toBody: 52,
      ruleEnd: 3.5,
      toDivider: 0,
      fromDivider: 0,
      swash: [0, 0],
      foot: 319,
      cell: { width: 170, height: 110 },
    },
  },
};

const r2 = (value: number) => Math.round(value * 100) / 100;
const line = (size: number, lineHeight = size): EpureLine => ({ font: "garamond", size, lineHeight });

function sheetVars(m: Measures, cells: number) {
  const { sizes: s, leading: l } = m;
  const title = line(s.title);
  const intro = line(s.intro, l.intro);
  const chapter = line(s.chapter, l.chapter);
  const body = line(s.body, l.body);
  return {
    titleSize: s.title,
    introSize: s.intro,
    numberSize: s.number,
    chapterSize: s.chapter,
    bodySize: s.body,
    introLeading: r2(l.intro / s.intro),
    chapterLeading: r2(l.chapter / s.chapter),
    bodyLeading: r2(l.body / s.body),
    titleTracking: m.tracking.title,
    introTracking: m.tracking.intro,
    bodyTracking: m.tracking.body,
    top: r2(m.title - baselineFromTop(title)),
    titleRuleWidth: m.titleRule.width,
    titleRuleGap: m.titleRule.gap,
    titleRuleTop: m.titleRule.width === 0 ? 0 : r2(m.titleRule.y - m.title + baselineFromTop(title)),
    introTop: marginBetween(title, m.intro - m.title, intro),
    introMax: m.introMax,
    separatorTop: marginToEdge(intro, m.toSeparator - m.cell.height / 2),
    separatorRule: m.separator.rule,
    separatorGap: m.separator.gap,
    chaptersTop: r2(m.toChapters - m.cell.height / 2),
    left: m.left,
    column1: m.columns[0],
    column2: m.columns[1],
    column3: m.columns[2],
    numberX: m.numberX,
    numberTop: r2(m.number - baselineFromTop(line(s.number))),
    rule: m.rule,
    ruleStart: m.ruleStart ?? 0,
    text: m.text,
    textMax: m.textMax,
    lastMax: m.lastMax,
    chapterTop: marginFromEdge(m.chapter, chapter),
    accentTop: marginToEdge(chapter, m.toAccent - ACCENT_STROKE / 2),
    accentWidth: m.accent,
    bodyTop: marginFromEdge(m.toBody - ACCENT_STROKE / 2, body),
    ruleBottom: r2(baselineToBottom(body) - m.ruleEnd),
    dividerTop: marginToEdge(body, m.toDivider),
    dividerBottom: m.fromDivider,
    chapterMin: m.minDivider === undefined ? 0 : r2(m.minDivider - marginToEdge(body, m.toDivider)),
    swashX: m.numberX + m.swash[0],
    swashY: m.number + m.swash[1],
    foot: r2(m.foot - baselineToBottom(body)),
    cells,
    cellWidth: m.cell.width,
    cellHeight: m.cell.height,
  };
}

const prefixed = (prefix: "m" | "d", vars: Record<string, number>) =>
  Object.fromEntries(Object.entries(vars).map(([key, value]) => [`--${prefix}-${key}`, value]));

/** `--m-*` and `--d-*` custom properties read by the one style sheet. */
export function lifeStoryCulturalVars(collection: Collection): Record<string, number> {
  const { mobile, desktop } = LIFE_STORY_CULTURAL_MEASURES[collection];
  const cells = LIFE_STORY_CELLS[collection];
  return { ...prefixed("m", sheetVars(mobile, cells.mobile.length)), ...prefixed("d", sheetVars(desktop, cells.desktop.length)) };
}
