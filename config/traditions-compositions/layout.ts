import { baselineFromTop, marginBetween, marginFromEdge, marginToEdge, type EpureLine } from "@/config/epure-paper";
import type { TraditionsCell } from "./types";

/**
 * 13-B.07 — what the five cultures share: the geometry of the cultural
 * Traditions & repères, one set per collection and format, measured on the
 * mock-ups brought back to the rubrique's canonical canvases. Baselines are
 * given as measured and turned into box margins with the font's own metrics.
 * Nothing is ever reduced to fit: a card, then the paper, follows its text.
 */

type Format = "mobile" | "desktop";
type Collection = "intemporel" | "epure";
type Size = "kicker" | "title" | "intro" | "label" | "body" | "closing";

export const TRADITIONS_CELLS: readonly TraditionsCell[] = ["symbol", "sprig", "leaf"];
export const TRADITIONS_CELL = { width: 160, height: 110 } as const;
/** Corner of the parchment card, in canvas px; and the same corner in the
 * pixels of its file. */
export const TRADITIONS_CARD_SLICE = { canvas: 56, file: 69 } as const;

interface Measures {
  sizes: Readonly<Record<Size, number>>;
  leading: Readonly<Record<"intro" | "label" | "body" | "closing", number>>;
  tracking: Readonly<Record<Size, number>>;
  /** Baselines from the top of the canvas. */
  kicker: number;
  title: number;
  /** The title's clear width between the ornaments: a longer one (English)
   * takes a second line, never a smaller type. */
  titleMax: number;
  intro: number;
  introMax: number;
  /** Rule under the kicker (Mobile) or on both sides of it (Desktop). */
  kickerRule: { y: number; width: number; gap: number };
  separator: { y: number; rule: number; gap: number };
  /** Last introduction baseline → top of the first card. */
  toCards: number;
  left: number;
  card: number;
  /** Width of a last odd card, centred on its row (Desktop). */
  lastCard: number;
  gap: number;
  columnGap: number;
  minHeight: number;
  radius: number;
  pad: { top: number; side: number; bottom: number };
  /** Last heading baseline → underline → first body baseline. */
  toUnderline: number;
  underline: number;
  toBody: number;
  /** Bottom of the last card → foot separator → closing → canvas bottom. */
  toFoot: number;
  foot: { rule: number; gap: number };
  toClosing: number;
  closingMax: number;
  bottom: number;
}

const STROKE = 4;

export const TRADITIONS_CULTURAL_MEASURES: Readonly<Record<Collection, Readonly<Record<Format, Measures>>>> = {
  intemporel: {
    mobile: {
      sizes: { kicker: 32, title: 91, intro: 46, label: 35, body: 45, closing: 49 },
      leading: { intro: 44, label: 40, body: 45, closing: 50 },
      tracking: { kicker: 0.16, title: 0, intro: 0.018, label: 0.13, body: 0, closing: 0.015 },
      kicker: 156,
      title: 290,
      titleMax: 830,
      intro: 415,
      introMax: 716,
      kickerRule: { y: 198, width: 187, gap: 0 },
      separator: { y: 346, rule: 105, gap: 160 },
      toCards: 44,
      left: 59,
      card: 822,
      lastCard: 822,
      gap: 17,
      columnGap: 0,
      minHeight: 204,
      radius: 0,
      pad: { top: 58, side: 62, bottom: 36 },
      toUnderline: 24,
      underline: 79,
      toBody: 43,
      toFoot: 50,
      foot: { rule: 166, gap: 83 },
      toClosing: 87,
      closingMax: 700,
      bottom: 197,
    },
    desktop: {
      sizes: { kicker: 31, title: 106, intro: 38.5, label: 32, body: 39, closing: 42 },
      leading: { intro: 37, label: 37, body: 39, closing: 46 },
      tracking: { kicker: 0.205, title: 0, intro: 0, label: 0.095, body: 0.005, closing: 0.007 },
      kicker: 70,
      title: 179,
      titleMax: 960,
      intro: 283,
      introMax: 1210,
      kickerRule: { y: 62.5, width: 94, gap: 32 },
      separator: { y: 223.5, rule: 151, gap: 155 },
      toCards: 40,
      left: 122,
      card: 708,
      lastCard: 820,
      gap: 20,
      columnGap: 14,
      minHeight: 187,
      radius: 0,
      pad: { top: 56, side: 58, bottom: 31 },
      toUnderline: 19,
      underline: 66,
      toBody: 43,
      toFoot: 50.5,
      foot: { rule: 250, gap: 107 },
      toClosing: 69.5,
      closingMax: 1110,
      bottom: 76,
    },
  },
  epure: {
    mobile: {
      sizes: { kicker: 33, title: 99.5, intro: 43.7, label: 36, body: 47, closing: 50 },
      leading: { intro: 43.7, label: 41, body: 45, closing: 49 },
      tracking: { kicker: 0.1, title: 0, intro: 0, label: 0.155, body: 0.01, closing: 0.014 },
      kicker: 273,
      title: 410,
      titleMax: 850,
      intro: 528,
      introMax: 800,
      kickerRule: { y: 306.5, width: 164, gap: 0 },
      separator: { y: 460, rule: 116, gap: 139 },
      toCards: 42.5,
      left: 46,
      card: 851,
      lastCard: 851,
      gap: 21,
      columnGap: 0,
      minHeight: 196,
      radius: 40,
      pad: { top: 54, side: 60, bottom: 33 },
      toUnderline: 24,
      underline: 83,
      toBody: 43,
      toFoot: 64.5,
      foot: { rule: 217, gap: 132 },
      toClosing: 89.5,
      closingMax: 720,
      bottom: 150,
    },
    desktop: {
      sizes: { kicker: 34, title: 111.5, intro: 38, label: 34, body: 43, closing: 43 },
      leading: { intro: 39, label: 39, body: 41, closing: 46 },
      tracking: { kicker: 0.195, title: 0, intro: 0, label: 0.145, body: 0.01, closing: 0.007 },
      kicker: 67,
      title: 196,
      titleMax: 960,
      intro: 298,
      introMax: 1190,
      kickerRule: { y: 58.5, width: 96, gap: 28 },
      separator: { y: 241.5, rule: 116, gap: 172 },
      toCards: 43.5,
      left: 90,
      card: 739,
      lastCard: 875,
      gap: 20,
      columnGap: 18.5,
      minHeight: 188,
      radius: 40,
      pad: { top: 57.5, side: 56, bottom: 30 },
      toUnderline: 21,
      underline: 82,
      toBody: 41,
      toFoot: 52.5,
      foot: { rule: 290, gap: 118 },
      toClosing: 74,
      closingMax: 1110,
      bottom: 62,
    },
  },
};

const r2 = (value: number) => Math.round(value * 100) / 100;
const line = (size: number, lineHeight = size): EpureLine => ({ font: "garamond", size, lineHeight });

function sheetVars(m: Measures) {
  const { sizes: s, leading: l, tracking: t } = m;
  const cell = TRADITIONS_CELL.height;
  const kicker = line(s.kicker);
  const title = line(s.title);
  const intro = line(s.intro, l.intro);
  const label = line(s.label, l.label);
  const body = line(s.body, l.body);
  const closing = line(s.closing, l.closing);
  return {
    kickerSize: s.kicker,
    titleSize: s.title,
    introSize: s.intro,
    labelSize: s.label,
    bodySize: s.body,
    closingSize: s.closing,
    introLeading: r2(l.intro / s.intro),
    labelLeading: r2(l.label / s.label),
    bodyLeading: r2(l.body / s.body),
    closingLeading: r2(l.closing / s.closing),
    kickerTracking: t.kicker,
    titleTracking: t.title,
    introTracking: t.intro,
    labelTracking: t.label,
    bodyTracking: t.body,
    closingTracking: t.closing,
    top: r2(m.kicker - baselineFromTop(kicker)),
    kickerRuleTop: r2(m.kickerRule.y - m.kicker + baselineFromTop(kicker)),
    kickerRule: m.kickerRule.width,
    kickerRuleGap: m.kickerRule.gap,
    titleTop: marginBetween(kicker, m.title - m.kicker, title),
    separatorTop: marginToEdge(title, m.separator.y - m.title - cell / 2),
    separatorRule: m.separator.rule,
    separatorGap: m.separator.gap,
    titleMax: m.titleMax,
    introTop: marginFromEdge(m.intro - m.separator.y - cell / 2, intro),
    introMax: m.introMax,
    cardsTop: marginToEdge(intro, m.toCards),
    left: m.left,
    card: m.card,
    lastCard: m.lastCard,
    gap: m.gap,
    columnGap: m.columnGap,
    minHeight: m.minHeight,
    radius: m.radius,
    padTop: marginFromEdge(m.pad.top, label),
    padSide: m.pad.side,
    padBottom: marginToEdge(body, m.pad.bottom),
    underlineTop: marginToEdge(label, m.toUnderline - STROKE / 2),
    underline: m.underline,
    bodyTop: marginFromEdge(m.toBody - STROKE / 2, body),
    footTop: r2(m.toFoot - cell / 2),
    footRule: m.foot.rule,
    footGap: m.foot.gap,
    closingTop: marginFromEdge(m.toClosing - cell / 2, closing),
    closingMax: m.closingMax,
    bottom: marginToEdge(closing, m.bottom),
  };
}

const prefixed = (prefix: "m" | "d", vars: Record<string, number>) =>
  Object.fromEntries(Object.entries(vars).map(([key, value]) => [`--${prefix}-${key}`, value]));

/** `--m-*` and `--d-*` custom properties read by the one style sheet. */
export function traditionsCulturalVars(collection: Collection): Record<string, number> {
  const { mobile, desktop } = TRADITIONS_CULTURAL_MEASURES[collection];
  return { ...prefixed("m", sheetVars(mobile)), ...prefixed("d", sheetVars(desktop)) };
}
