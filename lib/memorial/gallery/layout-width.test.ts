// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { layoutWidth } from "./layout-width";

/**
 * L5-E — the memorial deck scales a covered card down (`transform: scale()`).
 * The A13 family must be chosen on the layout width, never on the scaled
 * visual rectangle (1024 px scaled to 1002 px flipped Horizontal → Tablet).
 */
describe("layoutWidth", () => {
  afterEach(() => vi.restoreAllMocks());

  function el(computed: string, rectWidth: number): HTMLElement {
    const node = document.createElement("div");
    node.getBoundingClientRect = () => ({ width: rectWidth } as DOMRect);
    vi.spyOn(window, "getComputedStyle").mockReturnValue({ width: computed } as CSSStyleDeclaration);
    return node;
  }

  it("reads the untransformed layout width when the computed width is in px", () => {
    expect(layoutWidth(el("1024px", 1002.3))).toBe(1024);
  });

  it("falls back to the bounding rectangle when no px width is resolved", () => {
    expect(layoutWidth(el("100%", 640))).toBe(640);
    expect(layoutWidth(el("auto", 390))).toBe(390);
    expect(layoutWidth(el("0px", 412))).toBe(412);
  });
});
