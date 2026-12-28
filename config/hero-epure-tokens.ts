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

/**
 * L7-F R03 — last safeguards of the name/dates/heart block, once the phrase
 * has given all its room: the gaps around the dates keep at least this share
 * of the master's, so the dates never touch the heart; the name then shrinks
 * just as far as needed, never below its own safeguard.
 */
export const HERO_EPURE_DATES_GAP_MIN = 0.6;
export const HERO_EPURE_NAME_SAFEGUARD_MIN = 0.5;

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
export function fitEpureNameScale(
  measureLinesAt: (scale: number) => number,
  limits: { normalMin: number; extremeMin: number } = {
    normalMin: HERO_EPURE_NAME_NORMAL_MIN,
    extremeMin: HERO_EPURE_NAME_EXTREME_MIN,
  },
): { scale: number; lines: number } {
  const step = 0.01;
  let scale = 1;
  let lines = measureLinesAt(scale);
  while (lines > 1 && scale > limits.normalMin) {
    scale = Math.max(limits.normalMin, Math.round((scale - step) * 100) / 100);
    lines = measureLinesAt(scale);
  }
  while (lines > 2 && scale > limits.extremeMin) {
    scale = Math.max(limits.extremeMin, Math.round((scale - step) * 100) / 100);
    lines = measureLinesAt(scale);
  }
  return { scale, lines };
}

/**
 * 13-L3 — vertical budget (contrats typographiques V1.1, `verticalBudget`
 * et `phrase.shrinkIfBudgetExceeded`), in canvas pixels: Mobile grows down
 * (block bottom ≤ 1632), Desktop grows up (block top ≥ 48). Once the name
 * rules are exhausted, the phrase shrinks down to 0,85 × nominal.
 *
 * Beyond the contract, one safeguard only: text is never clipped by the
 * canvas. If the block still leaves the canvas at 0,85 (a three-line name
 * and a two-line phrase — exceptional), the phrase keeps shrinking just as
 * far as needed, never below 0,6. Inside the canvas, the safety margin is
 * consumed rather than shrinking further.
 */
export const HERO_EPURE_VERTICAL_BUDGET = {
  mobile: { edge: "bottom", budgetPx: 1632, canvasLimitPx: 1672 },
  desktop: { edge: "top", budgetPx: 48, canvasLimitPx: 0 },
} as const satisfies Record<HeroEpureFormat, { edge: "bottom" | "top"; budgetPx: number; canvasLimitPx: number }>;

export const HERO_EPURE_PHRASE_MIN = 0.85;
export const HERO_EPURE_PHRASE_SAFEGUARD_MIN = 0.6;

/** Desktop without a phrase: the block keeps the master's positions — the
 * separator's bottom stays at y 473 (contrat, `separator.viewBoxCanvas`). */
export const HERO_EPURE_DESKTOP_SEPARATOR_BOTTOM_PX = 473;

/**
 * Dates letter-spacing, calibrated with the real Inter 400 to the master's
 * ink width of « 1948 – 2023 » (contrats : 338 px Mobile, 374 px Desktop;
 * `letterSpacingEmStart` 0,22 was the starting point to calibrate).
 */
export const HERO_EPURE_DATES_LETTER_SPACING_EM = { mobile: 0.163, desktop: 0.22 } as const;

/**
 * `overshootAt(scale)` lays the phrase out at a scale and answers by how
 * many canvas pixels the block passes the given limit (≤ 0 = inside).
 * Shrinks by 0,01 steps: first to the budget down to 0,85, then — only if
 * the block still leaves the canvas — to the canvas down to 0,6.
 */
export function fitEpurePhraseScale(
  overshootAt: (scale: number, limit: "budget" | "canvas") => number,
): { scale: number; safeguard: boolean } {
  const step = 0.01;
  let scale = 1;
  while (overshootAt(scale, "budget") > 0 && scale > HERO_EPURE_PHRASE_MIN) {
    scale = Math.max(HERO_EPURE_PHRASE_MIN, Math.round((scale - step) * 100) / 100);
  }
  let safeguard = false;
  while (overshootAt(scale, "canvas") > 0 && scale > HERO_EPURE_PHRASE_SAFEGUARD_MIN) {
    safeguard = true;
    scale = Math.max(HERO_EPURE_PHRASE_SAFEGUARD_MIN, Math.round((scale - step) * 100) / 100);
  }
  return { scale, safeguard };
}
