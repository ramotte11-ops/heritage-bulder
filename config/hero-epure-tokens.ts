/**
 * 13-L2 — Hero Épure Light, V1.1 FINAL contracts (Studio package
 * HERITAGE_EPURE_HERO_MOBILE_DESKTOP_V1_1_FINAL, 05_CONTRATS), in each
 * canvas's own pixel space. Breakpoint 960 px, as Intemporel.
 */
export type HeroEpureFormat = "mobile" | "desktop";

export const HERO_EPURE_BREAKPOINT_DESKTOP_PX = 960;

export const HERO_EPURE_INK = "#012126";
export const HERO_EPURE_HEART = "#D3583B";

/** Épure's mobile photo field, the one crop window (941:1040). */
const MOBILE_FIELD_W = 941;
const MOBILE_FIELD_H = 1040;
/** Desktop field width (995 px): E2H draws the same field, scaled to that
 * width, from the top; the canvas (941 px high) shows its top part. */
const DESKTOP_FIELD_W = 995;

export const HERO_EPURE_LAYOUT = {
  mobile: {
    canvasPx: [941, 1672] as const,
    photoFieldPx: [0, 0, MOBILE_FIELD_W, MOBILE_FIELD_H] as const,
  },
  desktop: {
    canvasPx: [1672, 941] as const,
    photoFieldPx: [0, 0, DESKTOP_FIELD_W, (DESKTOP_FIELD_W * MOBILE_FIELD_H) / MOBILE_FIELD_W] as const,
  },
} as const;

/**
 * Long names (contrat typographique, `name.longName`): one line at nominal
 * size, continuous reduction down to 0,76, two lines at 0,76 (breaks at
 * spaces/hyphens only), reduction down to 0,68, an exceptional third line
 * at 0,68. Character budgets from the contract (≈ 12 / 16 / 18 per line).
 */
export const HERO_EPURE_NAME_NORMAL_MIN = 0.76;
export const HERO_EPURE_NAME_EXTREME_MIN = 0.68;

export function epureNameScale(name: string): number {
  const length = [...name.trim()].length;
  if (length <= 12) return 1;
  if (length <= 16) return Math.max(HERO_EPURE_NAME_NORMAL_MIN, 12 / length);
  if (length <= 32) return HERO_EPURE_NAME_NORMAL_MIN;
  if (length <= 36) return Math.max(HERO_EPURE_NAME_EXTREME_MIN, (HERO_EPURE_NAME_NORMAL_MIN * 32) / length);
  return HERO_EPURE_NAME_EXTREME_MIN;
}
