import { describe, expect, it } from "vitest";
import { HERO_INTEMPOREL_DESKTOP_BLOCK_STEPS, fitHeroIntemporelDesktopBlock, type HeroIntemporelBlockSizes } from "./hero-intemporel-tokens";

/** L7-F — near 960px the Intemporel text block never leaves its clipping zone. */
const NOMINAL: HeroIntemporelBlockSizes = { name: 86, dates: 30, phrase: 34 };
/** Two lines of each part, with the style sheet's line-heights. */
const height = (s: HeroIntemporelBlockSizes) => 2 * (s.name * 0.95 + s.dates * 1.1 + s.phrase * 1.15);

describe("fitHeroIntemporelDesktopBlock", () => {
  it("keeps every nominal size when the block fits", () => {
    expect(fitHeroIntemporelDesktopBlock(NOMINAL, () => false)).toEqual(NOMINAL);
  });

  it("the phrase yields first, and only as far as needed", () => {
    const fitted = fitHeroIntemporelDesktopBlock(NOMINAL, (s) => height(s) > height(NOMINAL) - 4);
    expect(fitted).toEqual({ ...NOMINAL, phrase: 32 });
  });

  it("then the name yields, before the phrase goes below its reading size", () => {
    const fitted = fitHeroIntemporelDesktopBlock(NOMINAL, (s) => height(s) > 260);
    expect(fitted.phrase).toBe(28);
    expect(fitted.dates).toBe(30);
    expect(fitted.name).toBeGreaterThan(40);
    expect(height(fitted)).toBeLessThanOrEqual(260);
  });

  it("never goes below the last safeguards, and leaves the last sizes laid out", () => {
    let last: HeroIntemporelBlockSizes | null = null;
    const fitted = fitHeroIntemporelDesktopBlock(NOMINAL, (s) => {
      last = { ...s };
      return true;
    });
    expect(fitted).toEqual({ name: 30, dates: 22, phrase: 20 });
    expect(last).toEqual(fitted);
    expect(HERO_INTEMPOREL_DESKTOP_BLOCK_STEPS[0].part).toBe("phrase");
  });

  it("an absent part (size 0) is skipped", () => {
    expect(fitHeroIntemporelDesktopBlock({ ...NOMINAL, phrase: 0 }, () => true).phrase).toBe(0);
  });
});
