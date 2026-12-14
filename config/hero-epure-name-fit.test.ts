import { describe, expect, it } from "vitest";
import { HERO_EPURE_NAME_EXTREME_MIN, HERO_EPURE_NAME_NORMAL_MIN, fitEpureNameScale } from "./hero-epure-tokens";

/** 13-L2-Q — the contract's long-name order, against a simulated layout:
 * a name of `width` canvas units in a column of `column` units wraps into
 * ceil(width × scale / column) lines. */
const layout = (width: number, column = 660) => (scale: number) => Math.ceil((width * scale) / column);

describe("fitEpureNameScale", () => {
  it("keeps the nominal size when the name fits one line", () => {
    expect(fitEpureNameScale(layout(645))).toEqual({ scale: 1, lines: 1 });
  });

  it("reduces continuously to keep one line (the real-font calibration case: ~6 % wider)", () => {
    const fitted = fitEpureNameScale(layout(698));
    expect(fitted.lines).toBe(1);
    expect(fitted.scale).toBeGreaterThanOrEqual(0.94);
    expect(fitted.scale).toBeLessThan(1);
    expect(698 * fitted.scale).toBeLessThanOrEqual(660);
  });

  it("goes to 2 lines at the normal floor, never below it, when one line is out of reach", () => {
    expect(fitEpureNameScale(layout(1100))).toEqual({ scale: HERO_EPURE_NAME_NORMAL_MIN, lines: 2 });
  });

  it("reduces again down to the extreme floor for more than 2 lines, then allows the 3rd", () => {
    const fitted = fitEpureNameScale(layout(1900));
    expect(fitted.lines).toBeLessThanOrEqual(3);
    expect(fitted.scale).toBeGreaterThanOrEqual(HERO_EPURE_NAME_EXTREME_MIN);
    expect(fitted.scale).toBeLessThan(HERO_EPURE_NAME_NORMAL_MIN);
    expect(fitEpureNameScale(layout(4000))).toEqual({ scale: HERO_EPURE_NAME_EXTREME_MIN, lines: 5 });
  });
});
