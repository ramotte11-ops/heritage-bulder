import { describe, expect, it } from "vitest";
import { choosePhotoSource } from "./PolaroidPhoto";

/**
 * 10-B3-B — the variant is used only where its NATIVE definition covers the
 * displayed box at the screen's density; otherwise the main photograph.
 */
const variant = { src: "v.webp", width: 960 };
describe("choosePhotoSource", () => {
  it.each([
    // [css width, dpr, expected]
    [300, 1, "v.webp"],
    [300, 2, "v.webp"],
    [300, 3, "v.webp"],
    [320, 3, "v.webp"],
    [321, 3, "main.webp"],
    [480, 2, "v.webp"],
    [481, 2, "main.webp"],
    [606, 1, "v.webp"],
    [606, 2, "main.webp"],
    [218, 3, "v.webp"],
    [330, 3, "main.webp"],
  ])("a %s px box at dpr %s → %s", (cssWidth, dpr, expected) => {
    expect(choosePhotoSource({ src: "main.webp", variant, cssWidth, dpr })).toBe(expected);
  });
  it("without a variant, or before layout, always the main photograph", () => {
    expect(choosePhotoSource({ src: "main.webp", variant: null, cssWidth: 100, dpr: 1 })).toBe("main.webp");
    expect(choosePhotoSource({ src: "main.webp", variant, cssWidth: 0, dpr: 2 })).toBe("main.webp");
  });
});
