import { describe, expect, it, vi } from "vitest";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "a", className: "" }),
  Cormorant_Garamond: () => ({ variable: "b", className: "" }),
  La_Belle_Aurore: () => ({ variable: "c", className: "" }),
  EB_Garamond: () => ({ variable: "d", className: "" }),
  Playfair_Display: () => ({ variable: "e", className: "" }),
  Inter: () => ({ variable: "f", className: "" }),
}));

const { dateRangeUnits, fitEpureEditorialNameScale, fitEpureLabelTracking } = await import("./epure-text");

describe("13-L4 — Épure text helpers", () => {
  it("label tracking: nominal when it fits, reduced by 0.01 em, null below the minimum", () => {
    expect(fitEpureLabelTracking(0.16, 0.03, () => true)).toBe(0.16);
    expect(fitEpureLabelTracking(0.16, 0.03, (t) => t <= 0.1)).toBe(0.1);
    expect(fitEpureLabelTracking(0.16, 0.03, (t) => t <= 0.03)).toBe(0.03);
    expect(fitEpureLabelTracking(0.16, 0.03, () => false)).toBeNull();
  });

  it("name scale: 1 when two lines hold, never below 0.68", () => {
    expect(fitEpureEditorialNameScale(() => 2)).toEqual({ scale: 1, lines: 2 });
    const extreme = fitEpureEditorialNameScale(() => 4);
    expect(extreme.scale).toBeCloseTo(0.68, 6);
  });

  it("date range breaks only after the dash", () => {
    expect(dateRangeUnits("1948 – 2023")).toEqual(["1948 –", "2023"]);
  });
});
