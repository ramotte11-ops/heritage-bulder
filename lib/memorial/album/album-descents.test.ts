import { describe, expect, it } from "vitest";
import type { CaptionMeasurer } from "@/lib/memorial/gallery/caption-layout";
import { captionHiddenShare, photoHiddenShare } from "@/lib/memorial/gallery/print-stacking";
import { readableAlbum, readableAlbumMobile } from "./album-descents";
import { layoutAlbum } from "./album-layout";
import { layoutAlbumMobile } from "./album-mobile-layout";

const measurer: CaptionMeasurer = {
  measure: (t) => ({ width: t.length * 11.5, actualBoundingBoxLeft: 0, actualBoundingBoxRight: t.length * 11.5, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 8 }),
  fontAscent: 22,
  fontDescent: 8,
};
const SETS = { mêlées: [0.85, 1, 0.7, 0.8, 1.2, 1.5, 1.5, 1.78], portraits: [0.85, 0.7, 0.8], paysages: [1.2, 1.5, 1.5, 1.78] };
const family = (ratios: readonly number[], n: number, caption: string | null) => Array.from({ length: n }, (_, i) => ({ mediaId: `m${i}`, width: Math.round(1200 * ratios[i % ratios.length]), height: 1200, caption }));
const CASES = Object.entries(SETS).flatMap(([name, ratios]) => [7, 9, 14, 31].map((n) => [`${name} × ${n}`, ratios, n] as const));

describe("13-B.13 — légendes de l'Album", () => {
  it.each(CASES)("Mobile, %s : toutes lisibles, même ordre, page plus longue", (_, ratios, n) => {
    const media = family(ratios, n, "Un dimanche au jardin");
    const base = layoutAlbumMobile(media, measurer, 390);
    expect(base.status).toBe("PASS");
    const page = readableAlbumMobile(base);
    const drawn = page.prints.map((p) => ({ slot: p.slot, layout: p.drawn, caption: p.caption }));
    drawn.forEach((_, i) => {
      expect(captionHiddenShare(drawn, i), drawn[i].slot.slotId).toBeLessThanOrEqual(0.02);
      expect(photoHiddenShare(drawn, i), drawn[i].slot.slotId).toBeLessThanOrEqual(0.35);
    });
    page.prints.forEach((p, i) => {
      expect(p.slot.center.x).toBe(base.prints[i].slot.center.x);
      expect(p.slot.center.y).toBeGreaterThanOrEqual(base.prints[i].slot.center.y);
      expect([p.mediaId, p.slot.zIndex, p.slot.rotationDeg, p.drawn]).toEqual([base.prints[i].mediaId, base.prints[i].slot.zIndex, base.prints[i].slot.rotationDeg, base.prints[i].drawn]);
    });
    expect(page.height).toBeGreaterThanOrEqual(base.height);
    expect(page.height).toBeLessThan(base.height * 1.7);
  });

  it.each(CASES)("Desktop, %s : toutes lisibles", (_, ratios, n) => {
    const base = layoutAlbum(family(ratios, n, "Un dimanche au jardin"), measurer);
    expect(base.status).toBe("PASS");
    const page = readableAlbum(base);
    page.prints.forEach((p, i) => {
      expect(captionHiddenShare(page.prints, i), p.slot.slotId).toBeLessThanOrEqual(0.02);
      expect(photoHiddenShare(page.prints, i), p.slot.slotId).toBeLessThanOrEqual(0.35);
    });
    expect(page.height).toBeLessThan(base.height * 1.7);
  });

  it("une page sans défaut est rendue telle quelle", () => {
    const base = layoutAlbum(family([0.85], 2, null), measurer);
    if (base.status === "PASS") expect(readableAlbum(base)).toBe(base);
    const absent = layoutAlbum([], measurer);
    expect(readableAlbum(absent)).toBe(absent);
  });
});
