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

/**
 * 13-L2-Q — the contract's long-name order, measured with the real font
 * (contrat typographique V1.1 : « tailles et espacements à valider avec la
 * police réelle à l'intégration » — Playfair Display renders about 6 %
 * wider than the master's ink box). Scale factors of the nominal size:
 * 1 line at 1, continuous reduction down to `normalMin` while it does not
 * fit one line, 2 lines at `normalMin`, then reduction down to
 * `extremeMin` while more than 2 lines, the exceptional 3rd line at
 * `extremeMin`. Never truncates. `measureLinesAt` lays the name out at a
 * scale and answers its line count.
 */
export function fitEpureNameScale(measureLinesAt: (scale: number) => number): { scale: number; lines: number } {
  const step = 0.01;
  let scale = 1;
  let lines = measureLinesAt(scale);
  while (lines > 1 && scale > HERO_EPURE_NAME_NORMAL_MIN) {
    scale = Math.max(HERO_EPURE_NAME_NORMAL_MIN, Math.round((scale - step) * 100) / 100);
    lines = measureLinesAt(scale);
  }
  while (lines > 2 && scale > HERO_EPURE_NAME_EXTREME_MIN) {
    scale = Math.max(HERO_EPURE_NAME_EXTREME_MIN, Math.round((scale - step) * 100) / 100);
    lines = measureLinesAt(scale);
  }
  return { scale, lines };
}
