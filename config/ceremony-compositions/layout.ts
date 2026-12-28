import { baselineFromTop, marginBetween, marginFromEdge, marginToEdge, type EpureLine } from "@/config/epure-paper";
import type { CeremonyCardId, CeremonyCell } from "./types";

/**
 * 13-B.05 — what the five cultures share: the geometry of the cultural
 * Cérémonie, one set per collection and format, measured on the twenty
 * mock-ups brought back to the rubrique's canonical canvases (Intemporel
 * 941 × 1671 and 1670 × 941, Épure 941 × 1672 and 1671 × 941). Baselines are
 * given as measured and turned into box margins with the fonts' own metrics,
 * like the universal ceremonies. The heights are minimums: a cartouche grows
 * with its content, the paper follows, nothing is ever reduced to fit.
 */

type Format = "mobile" | "desktop";
type Collection = "intemporel" | "epure";

const PICTOS = ["dateTime", "place", "programme", "practical"] as const satisfies readonly CeremonyCardId[];

export const CEREMONY_CELLS: Readonly<Record<Collection, Readonly<Record<Format, readonly CeremonyCell[]>>>> = {
  intemporel: { mobile: [...PICTOS, "pin", "sprig", "symbol"], desktop: [...PICTOS, "sprig", "symbol"] },
  epure: { mobile: [...PICTOS, "sprig"], desktop: [...PICTOS, "sprig"] },
};

interface CardMeasures {
  /** Minimum height: the mock-up's own cartouche. */
  height: number;
  /** Centre of the picto cell: x from the left edge, y from the middle, or
   * from the top where the text runs under the picto. */
  picto: readonly [x: number, y: number, from: "middle" | "top"];
  /** x of the divider and of the text column; `null`: centred, no divider. */
  bar: number | null;
  text: number;
  /** Divider ends, from the top and bottom edges. */
  barEnds: readonly [number, number];
  /** Label baseline from the top edge. */
  label: number;
  underline: { gap: number; width: number };
}

interface Measures {
  canvasHeight: number;
  sizes: Readonly<Record<"kicker" | "title" | "intro" | "label" | "date" | "value" | "time" | "link" | "entry" | "note" | "practical" | "phrase", number>>;
  tracking: { kicker: number; label: number };
  leading: Readonly<Record<"intro" | "value" | "entry" | "note" | "practical" | "phrase", number>>;
  /** Baselines from the top of the canvas. */
  kicker: number;
  title: number;
  intro: number;
  introMax: number;
  kickerRule: { width: number; gap: number; y: number };
  /** Last introduction baseline → first cartouche. */
  toCards: number;
  cards: { left: number; width: number; gap: number; columnGap: number; radius: number; right: number };
  card: Readonly<Record<CeremonyCardId, CardMeasures>>;
  /** Underline → first baseline. */
  toDate: number;
  toValue: number;
  toEntry: number;
  toPractical: number;
  toTime: number;
  /** Time baseline → centre of the sprig. */
  toSprig: number;
  toLink: number;
  linkUnderline: number;
  linkIndent: number;
  entryGap: number;
  noteGap: number;
  /** Timeline, from the text column: dot, times, descriptions. */
  timeline: { dot: number; time: number; label: number; size: number };
  /** Space kept under the last line of a cartouche. */
  pads: { sprig: number; link: number; entry: number; practical: number };
  /** Last cartouche → centre of the separator → closing baseline. */
  toSeparator: number;
  toPhrase: number;
  separatorRule: { width: number; gap: number };
  cell: { width: number; height: number };
}

const INTEMPOREL_MOBILE: Measures = {
  canvasHeight: 1671,
  sizes: { kicker: 28.2, title: 119.5, intro: 42, label: 26.5, date: 43.6, value: 41, time: 59.5, link: 32.5, entry: 36, note: 30, practical: 37.6, phrase: 51 },
  tracking: { kicker: 0.27, label: 0.235 },
  leading: { intro: 41, value: 42, entry: 38, note: 33, practical: 40, phrase: 52 },
  kicker: 133,
  title: 238,
  intro: 292,
  introMax: 545,
  kickerRule: { width: 80, gap: 30, y: 124 },
  toCards: 39,
  cards: { left: 73, width: 794, gap: 18, columnGap: 0, radius: 32, right: 40 },
  card: {
    dateTime: { height: 297, picto: [415, 45.5, "top"], bar: null, text: 40, barEnds: [0, 0], label: 109.5, underline: { gap: 22, width: 82 } },
    place: { height: 235, picto: [120, 117, "top"], bar: 214, text: 251, barEnds: [129, 28], label: 101, underline: { gap: 18, width: 67 } },
    programme: { height: 188, picto: [110, -3.5, "middle"], bar: 197, text: 233, barEnds: [30, 28], label: 39.5, underline: { gap: 22, width: 61 } },
    practical: { height: 172, picto: [120, 7, "middle"], bar: 197, text: 233, barEnds: [29, 28], label: 39, underline: { gap: 22, width: 61 } },
  },
  toDate: 48,
  toValue: 43,
  toEntry: 39,
  toPractical: 37,
  toTime: 57,
  toSprig: 30,
  toLink: 40,
  linkUnderline: 10,
  linkIndent: 51,
  entryGap: 53,
  noteGap: 36,
  timeline: { dot: 26, time: 63, label: 199, size: 17 },
  pads: { sprig: 30, link: 23, entry: 34.5, practical: 34 },
  toSeparator: 52,
  toPhrase: 79,
  separatorRule: { width: 194, gap: 99 },
  cell: { width: 156, height: 196 },
};

const EPURE_MOBILE: Measures = {
  canvasHeight: 1672,
  sizes: { kicker: 33.4, title: 127.3, intro: 43.2, label: 29, date: 47.8, value: 45.5, time: 68.3, link: 41, entry: 39, note: 32, practical: 39.3, phrase: 56.2 },
  tracking: { kicker: 0.22, label: 0.235 },
  leading: { intro: 46, value: 46, entry: 41, note: 35, practical: 42, phrase: 57 },
  kicker: 246,
  title: 364,
  intro: 413,
  introMax: 755,
  kickerRule: { width: 69, gap: 28, y: 237 },
  toCards: 42.5,
  cards: { left: 57.5, width: 826, gap: 19, columnGap: 0, radius: 28, right: 34 },
  card: {
    dateTime: { height: 235, picto: [127.5, 10, "middle"], bar: 220.5, text: 262, barEnds: [28, 28], label: 46, underline: { gap: 20, width: 99 } },
    place: { height: 196, picto: [117.5, 3, "middle"], bar: 230, text: 271, barEnds: [23, 21], label: 44, underline: { gap: 20, width: 91 } },
    programme: { height: 194, picto: [122.5, 4, "middle"], bar: 220.5, text: 260, barEnds: [22, 22], label: 42.5, underline: { gap: 20, width: 61 } },
    practical: { height: 175, picto: [114.5, 3.5, "middle"], bar: 217, text: 255, barEnds: [22, 22], label: 43, underline: { gap: 19, width: 66 } },
  },
  toDate: 48,
  toValue: 46,
  toEntry: 39,
  toPractical: 40,
  toTime: 63,
  toSprig: 30,
  toLink: 46,
  linkUnderline: 14,
  linkIndent: 17,
  entryGap: 56,
  noteGap: 38,
  timeline: { dot: 18, time: 60, label: 203, size: 17 },
  pads: { sprig: 30, link: 26, entry: 37, practical: 30.5 },
  toSeparator: 57.5,
  toPhrase: 86,
  separatorRule: { width: 179, gap: 103 },
  cell: { width: 192, height: 176 },
};

const INTEMPOREL_DESKTOP: Measures = {
  canvasHeight: 941,
  sizes: { kicker: 34, title: 132.4, intro: 41, label: 24, date: 40.3, value: 41.8, time: 58.7, link: 37.5, entry: 33.8, note: 27, practical: 34.5, phrase: 57 },
  tracking: { kicker: 0.24, label: 0.235 },
  leading: { intro: 42, value: 41, entry: 35, note: 30, practical: 41, phrase: 58 },
  kicker: 71,
  title: 184,
  intro: 232,
  introMax: 1040,
  kickerRule: { width: 109, gap: 29, y: 63 },
  toCards: 49,
  cards: { left: 152, width: 669.5, gap: 20, columnGap: 27.5, radius: 28, right: 16 },
  card: {
    dateTime: { height: 215.5, picto: [103, 1.5, "middle"], bar: 172.5, text: 209, barEnds: [22, 24], label: 40, underline: { gap: 22, width: 79 } },
    place: { height: 215.5, picto: [105, -0.5, "middle"], bar: 183.5, text: 220.5, barEnds: [22, 24], label: 40, underline: { gap: 22, width: 78 } },
    programme: { height: 188, picto: [99, 7, "middle"], bar: 180, text: 217, barEnds: [20, 24], label: 36.5, underline: { gap: 21, width: 77 } },
    practical: { height: 188, picto: [89, 7, "middle"], bar: 154.5, text: 190, barEnds: [20, 24], label: 38, underline: { gap: 21, width: 75 } },
  },
  toDate: 43,
  toValue: 45,
  toEntry: 41,
  toPractical: 42,
  toTime: 58,
  toSprig: 26,
  toLink: 56,
  linkUnderline: 9,
  linkIndent: 4,
  entryGap: 49,
  noteGap: 33,
  timeline: { dot: 10, time: 43, label: 163, size: 15 },
  pads: { sprig: 25, link: 43, entry: 40, practical: 46 },
  toSeparator: 48.5,
  toPhrase: 76,
  separatorRule: { width: 251, gap: 101 },
  cell: { width: 160, height: 170 },
};

const EPURE_DESKTOP: Measures = {
  canvasHeight: 941,
  sizes: { kicker: 38.2, title: 132.2, intro: 40.3, label: 26.5, date: 41.2, value: 40, time: 60.4, link: 36, entry: 35, note: 28, practical: 35.8, phrase: 62 },
  tracking: { kicker: 0.24, label: 0.235 },
  leading: { intro: 42, value: 41, entry: 35, note: 31, practical: 41, phrase: 63 },
  kicker: 67,
  title: 194,
  intro: 250,
  introMax: 1040,
  kickerRule: { width: 94, gap: 32, y: 59.5 },
  toCards: 58,
  cards: { left: 99.5, width: 728, gap: 21, columnGap: 20, radius: 26, right: 26 },
  card: {
    dateTime: { height: 213.5, picto: [127.5, 14, "middle"], bar: 217.5, text: 251.5, barEnds: [23, 25], label: 40, underline: { gap: 19, width: 75 } },
    place: { height: 213.5, picto: [109.5, -2, "middle"], bar: 203.5, text: 238, barEnds: [23, 25], label: 42, underline: { gap: 21, width: 69 } },
    programme: { height: 193.5, picto: [120.5, 9, "middle"], bar: 218.5, text: 254.5, barEnds: [22, 23], label: 40, underline: { gap: 20, width: 63 } },
    practical: { height: 193.5, picto: [102.5, 8, "middle"], bar: 186, text: 218, barEnds: [22, 23], label: 42, underline: { gap: 20, width: 67 } },
  },
  toDate: 44,
  toValue: 48,
  toEntry: 43,
  toPractical: 44,
  toTime: 58,
  toSprig: 25,
  toLink: 49,
  linkUnderline: 12,
  linkIndent: 19,
  entryGap: 51,
  noteGap: 33,
  timeline: { dot: 15.5, time: 57, label: 184, size: 17 },
  pads: { sprig: 27, link: 40, entry: 37.5, practical: 45.5 },
  toSeparator: 57,
  toPhrase: 82.5,
  separatorRule: { width: 201, gap: 112 },
  cell: { width: 180, height: 182 },
};

export const CEREMONY_CULTURAL_MEASURES: Readonly<Record<Collection, Readonly<Record<Format, Measures>>>> = {
  intemporel: { mobile: INTEMPOREL_MOBILE, desktop: INTEMPOREL_DESKTOP },
  epure: { mobile: EPURE_MOBILE, desktop: EPURE_DESKTOP },
};

/** Heights of the ornaments' boxes that sit in the text flow. */
const SEPARATOR_BOX = 64;
const SPRIG_BOX = 40;
const UNDERLINE = 3;

const round = (value: number) => Math.round(value * 100) / 100;

function sheetVars(m: Measures) {
  const { sizes, leading } = m;
  const line = (size: number, lineHeight: number): EpureLine => ({ font: "garamond", size, lineHeight });
  const L = {
    kicker: line(sizes.kicker, sizes.kicker * 1.2),
    title: line(sizes.title, sizes.title),
    intro: line(sizes.intro, leading.intro),
    label: line(sizes.label, sizes.label * 1.2),
    date: line(sizes.date, leading.value),
    value: line(sizes.value, leading.value),
    time: line(sizes.time, sizes.time),
    link: line(sizes.link, sizes.link * 1.2),
    entry: line(sizes.entry, leading.entry),
    note: line(sizes.note, leading.note),
    practical: line(sizes.practical, leading.practical),
    phrase: line(sizes.phrase, leading.phrase),
  };
  return {
    ...Object.fromEntries(Object.entries(sizes).map(([key, value]) => [`${key}Size`, value])),
    ...Object.fromEntries(Object.entries(leading).map(([key, value]) => [`${key}Leading`, round(value / sizes[key as keyof typeof leading])])),
    kickerTracking: m.tracking.kicker,
    labelTracking: m.tracking.label,
    top: round(m.kicker - baselineFromTop(L.kicker)),
    kickerRuleWidth: m.kickerRule.width,
    kickerRuleGap: m.kickerRule.gap,
    kickerRuleTop: round(m.kickerRule.y - m.kicker + baselineFromTop(L.kicker) - 1),
    titleTop: marginBetween(L.kicker, m.title - m.kicker, L.title),
    introTop: marginBetween(L.title, m.intro - m.title, L.intro),
    introMax: m.introMax,
    cardsTop: marginToEdge(L.intro, m.toCards),
    cardsLeft: m.cards.left,
    cardWidth: m.cards.width,
    cardGap: m.cards.gap,
    columnGap: m.cards.columnGap,
    radius: m.cards.radius,
    padRight: m.cards.right,
    dateTop: marginFromEdge(m.toDate - UNDERLINE / 2, L.date),
    valueTop: marginFromEdge(m.toValue - UNDERLINE / 2, L.value),
    entryTop: marginFromEdge(m.toEntry - UNDERLINE / 2, L.entry),
    practicalTop: marginFromEdge(m.toPractical - UNDERLINE / 2, L.practical),
    timeTop: marginBetween(L.date, m.toTime, L.time),
    timeAlone: marginFromEdge(m.toDate + 10 - UNDERLINE / 2, L.time),
    sprigBox: SPRIG_BOX,
    sprigAfterTime: marginToEdge(L.time, m.toSprig - SPRIG_BOX / 2),
    sprigAfterDate: marginToEdge(L.date, m.toSprig - SPRIG_BOX / 2),
    sprigBottom: m.pads.sprig - SPRIG_BOX / 2,
    linkTop: marginBetween(L.value, m.toLink, L.link),
    linkUnderline: m.linkUnderline,
    linkIndent: m.linkIndent,
    linkBottom: marginToEdge(L.link, m.linkUnderline + m.pads.link),
    placeBottom: marginToEdge(L.value, m.pads.link + 6),
    entryAfterEntry: marginBetween(L.entry, m.entryGap, L.entry),
    entryAfterNote: marginBetween(L.note, m.entryGap, L.entry),
    entryBottom: marginToEdge(L.entry, m.pads.entry),
    noteTop: marginBetween(L.entry, m.noteGap, L.note),
    noteBottom: marginToEdge(L.note, m.pads.entry),
    dotX: m.timeline.dot,
    dotSize: m.timeline.size,
    timeX: m.timeline.time,
    momentX: m.timeline.label,
    practicalBottom: marginToEdge(L.practical, m.pads.practical),
    separatorBox: SEPARATOR_BOX,
    separatorTop: round(m.toSeparator - SEPARATOR_BOX / 2),
    separatorWidth: m.separatorRule.width,
    separatorGap: m.separatorRule.gap,
    phraseTop: marginFromEdge(m.toPhrase - SEPARATOR_BOX / 2, L.phrase),
    // A few pixels are left to the cartouches' own rounding.
    foot: round(m.canvasHeight - 6 - closingBaseline(m) - (L.phrase.lineHeight - baselineFromTop(L.phrase))),
    cellWidth: m.cell.width,
    cellHeight: m.cell.height,
  };
}

/** Rows of the four-cartouche sheet, as the mock-ups stack them. */
function rowHeights({ card, cards }: Measures): readonly number[] {
  return cards.columnGap > 0
    ? [Math.max(card.dateTime.height, card.place.height), Math.max(card.programme.height, card.practical.height)]
    : [card.dateTime.height, card.place.height, card.programme.height, card.practical.height];
}

/** Closing baseline of the reference sheet (header, four cartouches at their
 * own height, footer), from the top of the canvas. */
export function closingBaseline(m: Measures): number {
  const lines = m.introMax < 900 ? 2 : 1;
  const rows = rowHeights(m);
  return (
    m.intro + (lines - 1) * m.leading.intro + m.toCards +
    rows.reduce((sum, height) => sum + height, 0) + (rows.length - 1) * m.cards.gap +
    m.toSeparator + m.toPhrase
  );
}

const prefixed = (prefix: "m" | "d", vars: Record<string, number>) =>
  Object.fromEntries(Object.entries(vars).map(([key, value]) => [`--${prefix}-${key}`, value]));

/** `--m-*` and `--d-*` custom properties read by the one style sheet. */
export function ceremonyCulturalVars(collection: Collection): Record<string, number> {
  const { mobile, desktop } = CEREMONY_CULTURAL_MEASURES[collection];
  return { ...prefixed("m", sheetVars(mobile)), ...prefixed("d", sheetVars(desktop)) };
}

/** The same, for one cartouche. Lengths in canvas px; `anchor` in %. */
export function ceremonyCulturalCardVars(collection: Collection, card: CeremonyCardId): Record<string, number | string> {
  const of = (m: Measures) => {
    const c = m.card[card];
    const label: EpureLine = { font: "garamond", size: m.sizes.label, lineHeight: m.sizes.label * 1.2 };
    return {
      minHeight: c.height,
      pictoX: c.picto[0],
      pictoY: c.picto[1],
      bar: c.bar ?? 0,
      barTop: c.barEnds[0],
      barBottom: c.barEnds[1],
      text: c.text,
      labelTop: marginFromEdge(c.label, label),
      underlineTop: marginToEdge(label, c.underline.gap - UNDERLINE / 2),
      underlineWidth: c.underline.width,
    };
  };
  const { mobile, desktop } = CEREMONY_CULTURAL_MEASURES[collection];
  const anchor = (m: Measures) => (m.card[card].picto[2] === "top" ? "0%" : "50%");
  return {
    ...prefixed("m", of(mobile)),
    ...prefixed("d", of(desktop)),
    "--m-anchor": anchor(mobile),
    "--d-anchor": anchor(desktop),
  };
}
