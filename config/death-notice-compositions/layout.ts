import type { DeathNoticePrecisionField } from "@/lib/memorial/death-notice";
import { baselineFromTop, baselineToBottom, marginBetween, marginFromEdge, marginToEdge, type EpureLine } from "@/config/epure-paper";
import type { DeathNoticeCell } from "./types";

/**
 * 13-B.04 — what the five cultures share: the geometry of the cultural Avis
 * de décès, one set per collection and format, measured on the twenty
 * mock-ups brought back to the rubrique's canonical canvases (Mobile
 * 941 × 1671, Desktop 1672 × 941). Baselines are given as measured and turned
 * into box margins with the fonts' own metrics, like the universal notices.
 */

/** Order of the rows and columns, and of the cells in every sprite. */
export const DEATH_NOTICE_CULTURAL_ORDER = [
  "generalLocation",
  "familyMessage",
  "thought",
  "other",
  "quote",
] as const satisfies readonly DeathNoticePrecisionField[];

export const DEATH_NOTICE_CELLS: Readonly<Record<"intemporel" | "epure", readonly DeathNoticeCell[]>> = {
  intemporel: [...DEATH_NOTICE_CULTURAL_ORDER, "symbol", "title"],
  // The Épure separator is the collection's own heart.
  epure: [...DEATH_NOTICE_CULTURAL_ORDER, "title"],
};

type Font = EpureLine["font"];

interface Measures {
  fonts: { name: Font; dates: Font };
  sizes: { title: number; name: number; dates: number; announcement: number; label: number; value: number };
  tracking: { title: number; dates: number; label: number };
  leading: { announcement: number; value: number };
  /** Baselines from the top of the canvas. */
  title: number;
  name: number;
  dates: number;
  /** Centre line of the separator. */
  separator: number;
  announcement: number;
  /** Last announcement baseline → first label baseline. */
  toLabel: number;
  underline: number;
  toValue: number;
  /** The last baseline may reach this line before the paper extends. */
  limit: number;
  titleRule: { width: number; gap: number; rise: number };
  separatorRule: { width: number; gap: number };
  /** A sprite cell, and its top above the label's baseline. */
  cell: { width: number; height: number; rise: number };
  maxWidth: { name: number; announcement: number; value: number };
}

interface MobileMeasures extends Measures {
  /** Centre of the title ornament. */
  titleOrnament: number;
  /** Last value baseline → rule → next label baseline. */
  toRule: number;
  fromRule: number;
  rows: { left: number; width: number; picto: number; bar: number; text: number };
}

interface DesktopMeasures extends Measures {
  pitch: Readonly<Record<1 | 2 | 3 | 4 | 5, number>>;
  /** Column rule: above the label baseline, below the last value baseline. */
  columnRule: { above: number; below: number };
}

const INTEMPOREL_MOBILE: MobileMeasures = {
  fonts: { name: "garamond", dates: "garamond" },
  sizes: { title: 38, name: 118, dates: 44, announcement: 49.5, label: 31, value: 43 },
  tracking: { title: 0.31, dates: 0.24, label: 0.14 },
  leading: { announcement: 50, value: 45 },
  title: 211,
  titleOrnament: 275,
  name: 404,
  dates: 466,
  separator: 511,
  announcement: 592,
  toLabel: 78,
  underline: 14.5,
  toValue: 53,
  toRule: 35,
  fromRule: 43,
  limit: 1400,
  titleRule: { width: 79, gap: 28, rise: 8 },
  separatorRule: { width: 198, gap: 86 },
  cell: { width: 184, height: 132, rise: 50 },
  maxWidth: { name: 690, announcement: 650, value: 470 },
  rows: { left: 97, width: 748, picto: 82, bar: 167, text: 203 },
};

const EPURE_MOBILE: MobileMeasures = {
  fonts: { name: "playfair", dates: "inter" },
  sizes: { title: 40, name: 103, dates: 39, announcement: 46, label: 29, value: 40.5 },
  tracking: { title: 0.23, dates: 0.23, label: 0.14 },
  leading: { announcement: 45, value: 41 },
  title: 302,
  titleOrnament: 342,
  name: 464,
  dates: 518,
  separator: 557,
  announcement: 626,
  toLabel: 76,
  underline: 13,
  toValue: 50,
  toRule: 34,
  fromRule: 42,
  limit: 1400,
  titleRule: { width: 46, gap: 20, rise: 9 },
  separatorRule: { width: 92, gap: 98 },
  cell: { width: 176, height: 156, rise: 58 },
  maxWidth: { name: 716, announcement: 752, value: 456 },
  rows: { left: 87, width: 768, picto: 79, bar: 189, text: 228 },
};

const INTEMPOREL_DESKTOP: DesktopMeasures = {
  fonts: { name: "garamond", dates: "garamond" },
  sizes: { title: 43, name: 134, dates: 43, announcement: 50, label: 23.5, value: 37.5 },
  tracking: { title: 0.33, dates: 0.28, label: 0.16 },
  leading: { announcement: 48, value: 38 },
  title: 175,
  name: 301,
  dates: 349,
  separator: 393,
  announcement: 454,
  toLabel: 142,
  underline: 23,
  toValue: 64,
  limit: 790,
  titleRule: { width: 98, gap: 32, rise: 9 },
  separatorRule: { width: 222, gap: 96 },
  cell: { width: 164, height: 116, rise: 139 },
  maxWidth: { name: 860, announcement: 1040, value: 232 },
  pitch: { 1: 600, 2: 420, 3: 360, 4: 320, 5: 284 },
  columnRule: { above: 95, below: 10 },
};

const EPURE_DESKTOP: DesktopMeasures = {
  fonts: { name: "playfair", dates: "inter" },
  sizes: { title: 45, name: 114, dates: 41, announcement: 51.5, label: 25, value: 41.5 },
  tracking: { title: 0.26, dates: 0.27, label: 0.16 },
  leading: { announcement: 48, value: 40 },
  title: 147,
  name: 279,
  dates: 331,
  separator: 374,
  announcement: 435,
  toLabel: 166,
  underline: 25,
  toValue: 75,
  limit: 806,
  titleRule: { width: 132, gap: 33, rise: 12 },
  separatorRule: { width: 201, gap: 85 },
  cell: { width: 190, height: 134, rise: 157 },
  maxWidth: { name: 830, announcement: 1056, value: 252 },
  pitch: { 1: 600, 2: 420, 3: 360, 4: 330, 5: 300 },
  columnRule: { above: 107, below: 14 },
};

export const DEATH_NOTICE_CULTURAL_MEASURES = {
  intemporel: { mobile: INTEMPOREL_MOBILE, desktop: INTEMPOREL_DESKTOP },
  epure: { mobile: EPURE_MOBILE, desktop: EPURE_DESKTOP },
} as const;

/** Desktop canvas axis of the row of columns. */
const AXIS = 836;

export function deathNoticeCulturalColumns(
  collection: keyof typeof DEATH_NOTICE_CULTURAL_MEASURES,
  count: number,
): readonly { center: number; half: number }[] {
  if (count < 1) return [];
  const n = Math.min(count, 5) as 1 | 2 | 3 | 4 | 5;
  const pitch = DEATH_NOTICE_CULTURAL_MEASURES[collection].desktop.pitch[n];
  return Array.from({ length: n }, (_, i) => ({ center: AXIS + (i - (n - 1) / 2) * pitch, half: pitch / 2 - 10 }));
}

/** Rendered heights of the ornaments boxes that sit in the text flow. */
const SEPARATOR_BOX = 48;
const TITLE_BOX = 70;

function lines(m: Measures) {
  const { sizes } = m;
  return {
    title: { font: "garamond", size: sizes.title, lineHeight: sizes.title * 1.2 },
    name: { font: m.fonts.name, size: sizes.name, lineHeight: sizes.name },
    dates: { font: m.fonts.dates, size: sizes.dates, lineHeight: sizes.dates * 1.35 },
    announcement: { font: "garamond", size: sizes.announcement, lineHeight: m.leading.announcement },
    label: { font: "garamond", size: sizes.label, lineHeight: sizes.label * 1.2 },
    value: { font: "garamond", size: sizes.value, lineHeight: m.leading.value },
  } as const satisfies Record<string, EpureLine>;
}

const CAP = 0.65625;
const round = (value: number) => Math.round(value * 100) / 100;

function common(m: Measures, height: number) {
  const L = lines(m);
  return {
    titleSize: m.sizes.title,
    nameSize: m.sizes.name,
    datesSize: m.sizes.dates,
    announcementSize: m.sizes.announcement,
    labelSize: m.sizes.label,
    valueSize: m.sizes.value,
    titleTracking: m.tracking.title,
    datesTracking: m.tracking.dates,
    labelTracking: m.tracking.label,
    announcementLeading: round(m.leading.announcement / m.sizes.announcement),
    valueLeading: round(m.leading.value / m.sizes.value),
    nameMax: m.maxWidth.name,
    announcementMax: m.maxWidth.announcement,
    valueMax: m.maxWidth.value,
    textTop: round(m.title - baselineFromTop(L.title)),
    titleRuleWidth: m.titleRule.width,
    titleRuleGap: m.titleRule.gap,
    titleRuleTop: round(baselineFromTop(L.title) - m.titleRule.rise - 1),
    datesTop: marginBetween(L.name, m.dates - m.name, L.dates),
    separatorBox: SEPARATOR_BOX,
    separatorTop: marginToEdge(L.dates, m.separator - m.dates - SEPARATOR_BOX / 2),
    separatorWidth: m.separatorRule.width,
    separatorGap: m.separatorRule.gap,
    announcementTop: marginFromEdge(m.announcement - m.separator - SEPARATOR_BOX / 2, L.announcement),
    rowsAfterAnnouncement: marginBetween(L.announcement, m.toLabel, L.label),
    // Without an announcement the first label keeps its distance to the
    // separator that an announcement line would have left.
    rowsAfterSeparator: marginFromEdge(m.toLabel + 22 - SEPARATOR_BOX / 2, L.label),
    underlineTop: marginToEdge(L.label, m.underline - 1.25),
    valueTop: marginFromEdge(m.toValue - m.underline - 1.25, L.value),
    cellWidth: m.cell.width,
    cellHeight: m.cell.height,
    foot: round(height - m.limit - baselineToBottom(L.value)),
    footHeaderOnly: round(height - m.limit - baselineToBottom(L.announcement)),
  };
}

function mobileVars(m: MobileMeasures) {
  const L = lines(m);
  return {
    ...common(m, 1671),
    titleBox: TITLE_BOX,
    titleOrnamentTop: marginToEdge(L.title, m.titleOrnament - m.title - TITLE_BOX / 2),
    nameTop: marginFromEdge(m.name - m.titleOrnament - TITLE_BOX / 2, L.name),
    rowsLeft: m.rows.left,
    rowsWidth: m.rows.width,
    rowPicto: m.rows.picto,
    rowBar: m.rows.bar,
    rowText: m.rows.text,
    pictoTop: round(baselineFromTop(L.label) - m.cell.rise),
    barTop: round(baselineFromTop(L.label) - CAP * L.label.size - 4),
    barBottom: round(baselineToBottom(L.value) - 10),
    ruleTop: marginToEdge(L.value, m.toRule - 1),
    labelAfterRule: marginFromEdge(m.fromRule - 1, L.label),
  };
}

function desktopVars(m: DesktopMeasures) {
  const L = lines(m);
  return {
    ...common(m, 941),
    nameTop: marginBetween(L.title, m.name - m.title, L.name),
    columnsAfterAnnouncement: marginToEdge(L.announcement, m.toLabel - m.cell.rise),
    columnsAfterSeparator: round(m.toLabel - m.cell.rise + 4),
    labelTop: marginFromEdge(m.cell.rise - m.cell.height, L.label),
    ruleTop: m.cell.rise - m.columnRule.above,
    ruleBottom: round(baselineToBottom(L.value) - m.columnRule.below),
    columnMinHeight: round(m.cell.rise + m.toValue + 2 * m.leading.value + baselineToBottom(L.value)),
  };
}

/** `--m-*` and `--d-*` custom properties read by the one style sheet. */
export function deathNoticeCulturalVars(collection: keyof typeof DEATH_NOTICE_CULTURAL_MEASURES): Record<string, number> {
  const { mobile, desktop } = DEATH_NOTICE_CULTURAL_MEASURES[collection];
  return Object.fromEntries([
    ...Object.entries(mobileVars(mobile)).map(([key, value]) => [`--m-${key}`, value]),
    ...Object.entries(desktopVars(desktop)).map(([key, value]) => [`--d-${key}`, value]),
  ]);
}
