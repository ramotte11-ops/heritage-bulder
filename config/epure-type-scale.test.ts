import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CEREMONY_EPURE_GEOMETRY } from "./ceremony-epure-tokens";
import { DEATH_NOTICE_EPURE_GEOMETRY } from "./death-notice-epure-tokens";
import { HERO_EPURE_DATES_GAP_MIN } from "./hero-epure-tokens";
import { HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT } from "./hero-intemporel-tokens";
import { RECIT_EPURE_GEOMETRY } from "./recit-de-vie-epure-tokens";
import { TRADITIONS_EPURE_GEOMETRY } from "./traditions-epure-tokens";
import { VIDEO_EPURE_TYPE } from "./video-epure-tokens";

/**
 * L7-F R02 / R03 — the Épure type scale. The editorial rubrics hold each size
 * twice: in the style sheet (drawing) and in the tokens (margins computed
 * from baselines). A size changed on one side only shifts every margin.
 */
const css = (path: string) => readFileSync(`components/memorial/${path}`, "utf8");

/** Sizes of a selector, Mobile (before the container query) and Desktop. */
function sizeOf(sheet: string, selector: string, format: "mobile" | "desktop"): number | null {
  const cut = sheet.indexOf("@container (min-width: 1024px)");
  const part = format === "mobile" ? sheet.slice(0, cut) : sheet.slice(cut);
  const rules = part.matchAll(/([^{}]+)\{([^{}]*)\}/g);
  for (const [, selectors, body] of rules) {
    if (!selectors.replace(/\/\*[\s\S]*?\*\//g, "").split(",").some((s) => s.trim() === selector)) continue;
    const size = body.match(/font-size: max\(\d+px, calc\(var\(--u\) \* ([\d.]+)/);
    if (size) return Number(size[1]);
  }
  return null;
}

const RUBRICS = [
  {
    name: "Avis de décès",
    sheet: css("death-notice/epure/DeathNoticeEpure.module.css"),
    geometry: DEATH_NOTICE_EPURE_GEOMETRY,
    lines: { title: ".title", name: ".name", dates: ".dates", announcement: ".announcement", label: ".label", value: ".value" },
  },
  {
    name: "Cérémonie",
    sheet: css("ceremony/epure/CeremonyEpure.module.css"),
    geometry: CEREMONY_EPURE_GEOMETRY,
    lines: { kicker: ".kicker", title: ".title", intro: ".intro", label: ".label", value: ".value", time: ".time", link: ".mapLink", entry: ".timeline", note: ".momentNote", practical: ".practical", phrase: ".closing" },
  },
  {
    name: "Récit de vie",
    sheet: css("life-story/epure/RecitDeVieEpure.module.css"),
    geometry: RECIT_EPURE_GEOMETRY,
    lines: { title: ".title", intro: ".intro", number: ".number", chapterTitle: ".chapterTitle", body: ".body" },
  },
  {
    name: "Traditions & repères",
    sheet: css("traditions/epure/TraditionsEpure.module.css"),
    geometry: TRADITIONS_EPURE_GEOMETRY,
    lines: { kicker: ".kicker", title: ".title", intro: ".intro", label: ".entryTitle", body: ".entryBody", phrase: ".closing" },
  },
] as const;

describe("L7-F R02 — Épure sizes: style sheet and tokens agree", () => {
  for (const rubric of RUBRICS) {
    for (const format of ["mobile", "desktop"] as const) {
      it(`${rubric.name} — ${format}`, () => {
        const lines = rubric.geometry[format].lines as Record<string, { size: number }>;
        for (const [line, selector] of Object.entries(rubric.lines)) {
          expect(sizeOf(rubric.sheet, selector, format), `${line} (${selector})`).toBe(lines[line].size);
        }
      });
    }
  }

  it("Vidéo — title, subtitle, item and duration", () => {
    const sheet = css("video/VideoHommageV1.module.css");
    for (const sizes of Object.values(VIDEO_EPURE_TYPE)) {
      for (const size of Object.values(sizes)) expect(sheet).toContain(`font-size: calc(${size} * var(--u))`);
    }
  });
});

describe("L7-F R03 — the Hero's dates stay clear of the heart", () => {
  it("Intemporel mobile: the dates' line ends well above the separator, on one line", () => {
    const { typography, light, dark } = HERO_INTEMPOREL_MOBILE_TEXT_CONTRACT;
    for (const [variant, minGap] of [[light, 15], [dark, 8]] as const) {
      const lineHeight = (typography.dates.vw / 100) * variant.canvasPx[0] * typography.dates.lineHeight;
      const bottom = (variant.datesBox[1] + variant.datesBox[3]) / 2 + lineHeight / 2;
      expect(variant.separator.bbox[1] - bottom).toBeGreaterThanOrEqual(minGap);
      expect(variant.nameBox[3]).toBeLessThan(variant.datesBox[1]);
      expect((variant.datesBox[0] + variant.datesBox[2]) / 2).toBeCloseTo(variant.axisX, 0);
    }
    const sheet = css("hero/HeroIntemporel.module.css");
    expect(sheet).toMatch(/top: var\(--mt-dates-cy\);[^}]*white-space: nowrap;/);
  });

  it("Épure: the gaps around the dates never collapse", () => {
    expect(HERO_EPURE_DATES_GAP_MIN).toBeGreaterThanOrEqual(0.5);
  });
});
