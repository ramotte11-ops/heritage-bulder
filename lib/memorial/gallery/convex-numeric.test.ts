import { describe, expect, it } from "vitest";
import { visibleFraction } from "@/lib/memorial/album/album-group-solver";
import { MAX_COVERS, quadArea, quadOverlap, squareFits, visibleShare, writeQuad } from "./convex-numeric";
import { convexIntersectionArea, type Point } from "./dynamic-polaroid-qa";
import { largestVisibleSquare } from "./gallery-v2";

/** 13-B.14 — le noyau numérique rend les MÊMES nombres que les fonctions qu'il double (égalité stricte, au bit près). */
let seed = 20261227;
const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
const quad = (cx: number, cy: number, w: number, h: number, deg: number, flip = false): Point[] => {
  const a = (deg * Math.PI) / 180;
  const p = [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => ({ x: cx + (x * Math.cos(a) - y * Math.sin(a)) / 2, y: cy + (x * Math.sin(a) + y * Math.cos(a)) / 2 }));
  return flip ? p.reverse() : p;
};
const paper = (spread: number) => quad(500 + (rnd() - 0.5) * spread, 500 + (rnd() - 0.5) * spread, 80 + rnd() * 300, 80 + rnd() * 300, rnd() < 0.2 ? 0 : (rnd() - 0.5) * 30, rnd() < 0.2);
const flat = (...ps: Point[][]) => {
  const out = new Float64Array(8 * ps.length);
  ps.forEach((p, i) => writeQuad(out, 8 * i, p));
  return out;
};

describe("noyau numérique des polygones", () => {
  it("surface commune et surface d'un papier : mêmes nombres", () => {
    for (let k = 0; k < 6000; k++) {
      const [a, b] = [paper(500), k % 10 ? paper(500) : quad(0, 0, 200_000, 700, 0)];
      const f = flat(a, b);
      expect(quadOverlap(f, 0, f, 8)).toBe(convexIntersectionArea(a, b));
    }
    const p = quad(10, 10, 30, 40, 0);
    expect(quadArea(flat(p), 0)).toBe(1200);
  });

  it("part visible sous plusieurs papiers : mêmes nombres", () => {
    for (let k = 0; k < 4000; k++) {
      const target = paper(200);
      const covers = Array.from({ length: k % 6 }, () => paper(420));
      const f = flat(target, ...covers);
      const at = covers.map((_, i) => 8 * (i + 1));
      expect(visibleShare(f, 0, covers.map(() => f), at, covers.length)).toBe(visibleFraction(target, covers));
    }
  });

  it("cible tactile : même réponse", () => {
    const seen = new Set<boolean>();
    for (let k = 0; k < 900; k++) {
      const target = paper(100);
      const covers = Array.from({ length: k % 5 }, () => paper(260));
      const f = flat(target, ...covers);
      const at = covers.map((_, i) => 8 * (i + 1));
      const side = [44, 71, 98, 160][k % 4];
      const fits = squareFits(f, 0, covers.map(() => f), at, covers.length, side);
      expect(fits).toBe(largestVisibleSquare(target, covers, side).side >= side);
      seen.add(fits);
    }
    expect(seen.size).toBe(2);
    expect(MAX_COVERS).toBeGreaterThanOrEqual(10);
  });
});
