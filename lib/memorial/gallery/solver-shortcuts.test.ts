import { describe, expect, it } from "vitest";
import { convexIntersectionArea, type Point } from "./dynamic-polaroid-qa";
import { largestVisibleSquare } from "./gallery-v2";

/** 13-B.13 — les raccourcis du calcul ne changent aucune réponse. */
const paper = (cx: number, cy: number, w: number, h: number, deg: number): Point[] => {
  const [c, s] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
  return [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => ({ x: cx + (x * c - y * s) / 2, y: cy + (x * s + y * c) / 2 }));
};
const card = paper(200, 150, 240, 180, 3);

describe("raccourcis du calcul des recouvrements", () => {
  it("papiers séparés : aucune surface commune ; papiers superposés ou qui se touchent : inchangé", () => {
    expect(convexIntersectionArea(card, paper(700, 150, 240, 180, -4))).toBe(0);
    expect(convexIntersectionArea(card, paper(200, 900, 240, 180, -4))).toBe(0);
    expect(convexIntersectionArea(paper(100, 100, 100, 100, 0), paper(150, 100, 100, 100, 0))).toBeCloseTo(5000, 6);
    expect(convexIntersectionArea(paper(100, 100, 100, 100, 0), paper(200, 100, 100, 100, 0))).toBe(0);
    expect(convexIntersectionArea(paper(100, 100, 300, 300, 0), paper(100, 100, 40, 40, 0))).toBeCloseTo(1600, 6);
  });

  it("« la zone tient-elle ? » donne la même réponse que la recherche complète", () => {
    for (const covers of [[], [paper(200, 100, 260, 110, 2)], [paper(150, 150, 160, 220, 5)], [paper(200, 150, 400, 400, 0)], [paper(130, 150, 150, 200, 0), paper(280, 150, 110, 200, 0)]]) {
      const largest = largestVisibleSquare(card, covers).side;
      for (const need of [10, 44, 71, 120]) expect(largestVisibleSquare(card, covers, need).side, `${covers.length} ${need}`).toBe(largest >= need ? need : 0);
    }
  });
});
