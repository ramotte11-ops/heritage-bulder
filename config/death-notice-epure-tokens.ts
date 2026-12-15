import type { DeathNoticePrecisionField } from "@/lib/memorial/death-notice";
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
 * 13-L4 — Avis de décès Épure Light (package 13-C06 « Avis de décès Épure
 * V1.0 », contract `CONTRAT_AVIS_EPURE_V1_0.json`, validated Masters).
 *
 * Same data and rules as the Intemporel V2 notice (name and dates from the
 * Hero, announcement, five optional precisions — an absent precision
 * leaves no room, no quotation marks added, rules only between rendered
 * rows/columns). Épure's own composition (contract § 7):
 *  - D-A1: Desktop is ONE row of 1 to 5 columns, location included;
 *  - D-A2: order location, family, thought, other, quote;
 *  - D-A3: Mobile is one full-width column at every width < 1024 px;
 *  - every value is italic.
 * All geometry is in canvas px (Mobile 941 × 1671, Desktop 1672 × 941),
 * baselines converted to box margins with the measured font metrics.
 */

const BASE = "/assets/death-notice/epure/v1";

export const DEATH_NOTICE_EPURE_PAPER: EpurePaperTokens = {
  mobile: {
    master: {
      avif: `${BASE}/mobile/f9886e8b8172e5707cf6167020c6b135ae290a334686e2e40de742ac955d0225-epure-avis-mobile-light-master.avif`,
      webp: `${BASE}/mobile/ba0e7cddc4bd78b32eb4a8c558d17b14343372bbe031031eddaece2e8543a496-epure-avis-mobile-light-master.webp`,
    },
    tone: `${BASE}/mobile/62ab4ec5637eec5fd199b9f0af7578f5438afdad7b0f08bf7c4113c48b4940fc-epure-avis-mobile-light-tone.png`,
    grain: {
      src: `${BASE}/mobile/b6bd54ea2c553d358ac534e4d27171503cf9ac9df29d254b7891688f9a1a7808-epure-avis-mobile-light-grain-a.png`,
      tileWidth: 460,
    },
    canvas: { width: 941, height: 1671 },
    cutY: 520,
    fadePx: 40,
  },
  desktop: {
    master: {
      avif: `${BASE}/desktop/1b53c702d62f671043e45551a06c3421dad87ac0e679282d775e811d07aa56cc-epure-avis-desktop-light-master.avif`,
      webp: `${BASE}/desktop/dbd5bbdc3cf0224f5d362c0d888ea1d58d5b1b5b4b8cba43234216d29e2f8903-epure-avis-desktop-light-master.webp`,
    },
    tone: `${BASE}/desktop/5c2952ae3315111f683358ce817b00d920d8829c9c376f1cc7d261bd0ad59b91-epure-avis-desktop-light-tone.png`,
    grain: {
      src: `${BASE}/desktop/b203fb9b997877333ed2b4726227cb22df85b9c4b0560669977b6348105e4b9e-epure-avis-desktop-light-grain-a.png`,
      tileWidth: 560,
    },
    canvas: { width: 1672, height: 941 },
    cutY: 480,
    fadePx: 40,
  },
};

export const DEATH_NOTICE_EPURE_SPRIG_SRC = `${BASE}/mobile/98c188e235430d3a37111f2416c7392e2fbc815f59693979bca1974853a77216-epure-avis-mobile-light-rameau.webp`;

/** D-A2 — the Épure order, each precision with its picto. */
export const DEATH_NOTICE_EPURE_PRECISIONS: readonly { field: DeathNoticePrecisionField; picto: string }[] = [
  { field: "generalLocation", picto: `${BASE}/pictos/709101c7066fac88cc7043c13e013efc1dbda7595534cc09e68872a103860f25-epure-avis-picto-lieu.webp` },
  { field: "familyMessage", picto: `${BASE}/pictos/eac59dcb90717262acb0063c053565e74d3979085bde42aab76cbdd53bdc84dd-epure-avis-picto-famille.webp` },
  { field: "thought", picto: `${BASE}/pictos/08ff8c90edc3f2559b3b4b3cfd93ff8e4303917401f07653b18b0ca31050c3b9-epure-avis-picto-pensee.webp` },
  { field: "other", picto: `${BASE}/pictos/b11336793a033c20e6ce17cec28537252a01e2ea1020e65305010b33090b738a-epure-avis-picto-precision.webp` },
  { field: "quote", picto: `${BASE}/pictos/9bc128ab28fc80fe06ea75c692ac5a32e6a9ff81693a0921301c8074fc333cc7-epure-avis-picto-citation.webp` },
];

/** D-A1 — column pitch by number of rendered columns (location included). */
export const DEATH_NOTICE_EPURE_COLUMN_PITCH: Readonly<Record<1 | 2 | 3 | 4 | 5, number>> = {
  1: 600,
  2: 420,
  3: 360,
  4: 320,
  5: 300,
};

/** Desktop column centre and half-width (contract § 6): centred on the
 * axis; half = min(pitch/2 − 21, centre − 86, 1566 − centre). */
export function deathNoticeEpureColumns(count: number): readonly { center: number; half: number }[] {
  if (count < 1) return [];
  const n = Math.min(count, 5) as 1 | 2 | 3 | 4 | 5;
  const pitch = DEATH_NOTICE_EPURE_COLUMN_PITCH[n];
  return Array.from({ length: n }, (_, i) => {
    const center = 836 + (i - (n - 1) / 2) * pitch;
    return { center, half: Math.min(pitch / 2 - 21, center - 86, 1566 - center) };
  });
}

// --- Lines (contract § 5 and § 6) ------------------------------------------

const M = {
  title: { font: "garamond", size: 36, lineHeight: 43.2 },
  name: { font: "playfair", size: 95, lineHeight: 95 },
  dates: { font: "inter", size: 37, lineHeight: 49.95 },
  announcement: { font: "garamond", size: 46, lineHeight: 48 },
  label: { font: "garamond", size: 26.5, lineHeight: 31.8 },
  value: { font: "garamond", size: 39.5, lineHeight: 39 },
} as const satisfies Record<string, EpureLine>;

const D = {
  title: { font: "garamond", size: 31.5, lineHeight: 37.8 },
  name: { font: "playfair", size: 104.5, lineHeight: 104.5 },
  dates: { font: "inter", size: 38.5, lineHeight: 51.98 },
  announcement: { font: "garamond", size: 49, lineHeight: 50 },
  label: { font: "garamond", size: 24, lineHeight: 28 },
  value: { font: "garamond", size: 38.5, lineHeight: 39.5 },
} as const satisfies Record<string, EpureLine>;

/** Cap height of EB Garamond (measured), for the Mobile bar and picto. */
const GARAMOND_CAP = 0.65625;

// Separator SVGs: rule row inside the viewBox, and its height.
const M_SEPARATOR = { ruleFromTop: 21, height: 44 };
const D_SEPARATOR = { ruleFromTop: 23.5, height: 48.9 };

/**
 * Every vertical distance of the composition, in canvas px, as box
 * margins. Exposed as numbers (CSS custom properties) so the tests can
 * assert them against the contract.
 */
export const DEATH_NOTICE_EPURE_GEOMETRY = {
  mobile: {
    lines: M,
    // Title baseline 225.
    textTop: Math.round((225 - baselineFromTop(M.title)) * 100) / 100,
    // Sprig box 357–568 × 249–347 (24 below the title baseline).
    sprigTop: marginToEdge(M.title, 249 - 225),
    // Name baseline 94 below the sprig.
    nameTop: marginFromEdge(94, M.name),
    datesTop: marginBetween(M.name, 61, M.dates),
    // Separator rule 48.5 below the dates baseline.
    separatorTop: marginToEdge(M.dates, 48.5 - M_SEPARATOR.ruleFromTop),
    announcementTop: marginFromEdge(79.5 - (M_SEPARATOR.height - M_SEPARATOR.ruleFromTop), M.announcement),
    rowsAfterAnnouncement: marginBetween(M.announcement, 90, M.label),
    rowsAfterSeparator: marginFromEdge(96 - (M_SEPARATOR.height - M_SEPARATOR.ruleFromTop), M.label),
    // Underline 2.5 px, 15 below the label baseline (centre line).
    underlineTop: marginToEdge(M.label, 15 - 1.25),
    valueTop: marginFromEdge(38 - 1.25, M.value),
    // Rule between rows: 37 below the last value baseline; next label 48 below it.
    ruleTop: marginToEdge(M.value, 37 - 1),
    labelAfterRule: marginFromEdge(48 - 1, M.label),
    // Bar x 257: from 5 above the label's cap top to 1 below the last baseline.
    barTop: Math.round((baselineFromTop(M.label) - GARAMOND_CAP * M.label.size - 5) * 100) / 100,
    barBottom: Math.round((baselineToBottom(M.value) - 1) * 100) / 100,
    // Picto centre: the text block's centre, or 57 below the cap top.
    pictoCenterMax: Math.round((baselineFromTop(M.label) - GARAMOND_CAP * M.label.size + 57) * 100) / 100,
    // Last baseline ≤ 1490 (beyond: extension).
    foot: Math.round((1671 - 1490 - baselineToBottom(M.value)) * 100) / 100,
    footHeaderOnly: Math.round((1671 - 1490 - baselineToBottom(M.announcement)) * 100) / 100,
  },
  desktop: {
    lines: D,
    textTop: Math.round((104 - baselineFromTop(D.title)) * 100) / 100,
    nameTop: marginBetween(D.title, 246 - 104, D.name),
    datesTop: marginBetween(D.name, 58, D.dates),
    separatorTop: marginToEdge(D.dates, 46 - D_SEPARATOR.ruleFromTop),
    announcementTop: marginFromEdge(74 - (D_SEPARATOR.height - D_SEPARATOR.ruleFromTop), D.announcement),
    // Picto top 35 below the last announcement baseline (51 below the rule without one).
    columnsAfterAnnouncement: marginToEdge(D.announcement, 35),
    columnsAfterSeparator: Math.round((51 - (D_SEPARATOR.height - D_SEPARATOR.ruleFromTop)) * 100) / 100,
    // Label baseline 140 below the picto top (picto 112 high).
    labelTop: marginFromEdge(140 - 112, D.label),
    underlineTop: marginToEdge(D.label, 25 - 1.25),
    valueTop: marginFromEdge(47 - 1.25, D.value),
    // Column rules: from 34 below the picto top to 12 below the last baseline, ≥ 291.
    ruleTop: 34,
    ruleBottom: Math.round((baselineToBottom(D.value) - 12) * 100) / 100,
    columnMinHeight: Math.round((291 + baselineToBottom(D.value) - 12) * 100) / 100,
    foot: Math.round((941 - 800 - baselineToBottom(D.value)) * 100) / 100,
    footHeaderOnly: Math.round((941 - 800 - baselineToBottom(D.announcement)) * 100) / 100,
  },
} as const;
