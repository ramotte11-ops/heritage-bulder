import { describe, expect, it } from "vitest";
import { fullAnnouncementWithTraditions, throughA02, throughA03 } from "@/lib/memorial/assembly/test-fixtures";
import type { MemorialContent } from "@/types/memorial";
import { commitA00 } from "./announcement-choice-step";
import { commitA04 } from "./ceremony-step";
import { readHero } from "@/lib/memorial/hero";
import { heroStepProgress } from "./hero-step";
import { PROGRESS_WEIGHTS, STEP_WEIGHTS } from "./progress-weights";
import { resolveTributeStage } from "./tribute-stage";

const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);
const progress = (content: MemorialContent) => heroStepProgress(content, readHero(content));
const withFlow = (content: MemorialContent, flow: Record<string, unknown>): MemorialContent => ({
  ...content,
  guidedFlow: { ...(content as unknown as { guidedFlow: Record<string, unknown> }).guidedFlow, ...flow },
} as unknown as MemorialContent);

describe("UX-B — weighted progress", () => {
  it("the coefficients add up to 100, and the person's rubrique weighs the most", () => {
    const sections = Object.values(PROGRESS_WEIGHTS).map((steps) => sum(Object.values(steps)));
    expect(sum(sections)).toBe(100);
    expect(sum(Object.values(STEP_WEIGHTS))).toBe(100);
    expect(Math.max(...sections)).toBe(sum(Object.values(PROGRESS_WEIGHTS.person)));
  });

  it("starts at 0, moves with the first answers, and a skipped step counts like an answered one", () => {
    expect(progress({} as MemorialContent)).toBe(0);
    const draft = throughA02();
    // The whole « Votre proche » rubrique, plus the notice's first two screens.
    expect(progress(draft)).toBeCloseTo(0.52, 5);
    const passed = progress(withFlow(draft, { A13: { status: "skipped" } }));
    expect(passed).toBe(progress(withFlow(draft, { A13: { status: "completed" } })));
    expect(passed).toBeGreaterThan(progress(draft));
  });

  it("answering A00 or A04, « Oui » or « Non », never makes the bar go back", () => {
    const base = withFlow(throughA02(), { A00: undefined, A01: undefined, A02: undefined });
    for (const answer of ["yes", "no", "later"] as const) {
      const next = commitA00(base, answer);
      if (!next.ok) throw new Error("fixture");
      expect(progress(next.content)).toBeGreaterThanOrEqual(progress(base));
    }
    const noticed = throughA03();
    for (const answer of ["yes", "no", "undecided"] as const) {
      const next = commitA04(noticed, answer);
      if (!next.ok) throw new Error("fixture");
      expect(progress(next.content)).toBeGreaterThan(progress(noticed));
    }
  });

  it("reaches exactly 100 % once every step is treated", () => {
    const done = withFlow(fullAnnouncementWithTraditions(), {
      A13: { status: "skipped" }, A15: { status: "skipped" }, A16: { status: "skipped" }, A17: { status: "skipped" },
    });
    expect(progress(fullAnnouncementWithTraditions())).toBeLessThan(1);
    expect(progress(done)).toBe(1);
  });
});

describe("UX-B — tribute stage", () => {
  it("tells preparation, finished, published and published with changes apart", () => {
    expect(resolveTributeStage("draft", "identity", false)).toBe("preparing");
    expect(resolveTributeStage("draft", null, false)).toBe("finished");
    expect(resolveTributeStage("published", null, false)).toBe("published");
    // A question left to answer never makes a published tribute « in preparation ».
    expect(resolveTributeStage("published", "video", true)).toBe("publishedWithChanges");
    expect(resolveTributeStage("archived", null, false)).toBeNull();
  });
});
