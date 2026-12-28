import { describe, expect, it } from "vitest";
import type { MemorialContent } from "@/types/memorial";
import { mergeHeroCropAdoptions, withAdoptedHeroCrops, type HeroCropAdoption } from "./hero-crop-adoption";

const A = { focalX: 0.5, focalY: 0.5, zoom: 1 };
const B = { focalX: 0.4, focalY: 0.3, zoom: 1.5 };
const C = { focalX: 0.2, focalY: 0.2, zoom: 2 };
const content = (crop: unknown, epure?: unknown, mediaId = "m") =>
  ({ text: "saisi", hero: { displayName: "Jeanne", photo: { mediaId, crop, ...(epure === undefined ? {} : { cropsBySkin: { epure } }) } } }) as unknown as MemorialContent;
const adoption: HeroCropAdoption = { mediaId: "m", before: { intemporel: A, epure: null }, after: { intemporel: B, epure: C } };

describe("UX-H05 — a framing confirmed over an open rubrique", () => {
  it("replaces the previous framings in what the rubrique saves, and nothing else", () => {
    expect(withAdoptedHeroCrops(content(A), adoption)).toEqual(content(B, C));
  });

  it("never touches a framing the screen changed itself, another photo, or a content without a photo", () => {
    const own = content(C, B);
    expect(withAdoptedHeroCrops(own, adoption)).toBe(own);
    const other = content(A, undefined, "another");
    expect(withAdoptedHeroCrops(other, adoption)).toBe(other);
    const none = { text: "x" } as unknown as MemorialContent;
    expect(withAdoptedHeroCrops(none, adoption)).toBe(none);
    const same = content(A);
    expect(withAdoptedHeroCrops(same, null)).toBe(same);
  });

  it("counts two confirmations over the same screen as one", () => {
    const second: HeroCropAdoption = { mediaId: "m", before: adoption.after, after: { intemporel: C, epure: C } };
    expect(withAdoptedHeroCrops(content(A), mergeHeroCropAdoptions(adoption, second))).toEqual(content(C, C));
  });
});
