import { describe, expect, it } from "vitest";
import { galleryGeometryOf } from "@/config/gallery-compositions";
import { runMobileGallery } from "./gallery-mobile-runtime";
import type { CaptionMeasurer } from "./caption-layout";
import { captionHiddenShare, clearPrints, photoHiddenShare, type StackedPrint } from "./print-stacking";

const measurer: CaptionMeasurer = {
  measure: (t) => ({ width: t.length * 11.5, actualBoundingBoxLeft: 0, actualBoundingBoxRight: t.length * 11.5, actualBoundingBoxAscent: 20, actualBoundingBoxDescent: 8 }),
  fontAscent: 22,
  fontDescent: 8,
};
const RATIOS = { portraits: [0.8, 0.8, 0.98, 0.8, 0.8, 0.98], mêlées: [0.8, 1.5, 0.8, 0.98, 1.5, 1.33], paysages: [1.5, 1.33, 1.5, 1.5, 1.33, 1.5] };
const family = (ratios: readonly number[], n: number, caption: string | null) => ratios.slice(0, n).map((r, i) => ({ mediaId: `m${i}`, src: "", alt: "", width: Math.round(1200 * r), height: 1200, caption }));

const CASES = Object.entries(RATIOS).flatMap(([name, ratios]) => [2, 3, 4, 5, 6].flatMap((n) => ([null, "intemporel", "epure"] as const).map((collection) => ({ id: `${name} × ${n}, ${collection ?? "universel"}`, ratios, n, collection }))));

describe("13-B.13 — recouvrements de la Galerie", () => {
  it.each(CASES)("Mobile, $id : aucune légende cachée", ({ ratios, n, collection }) => {
    const media = family(ratios, n, "Un dimanche au jardin");
    const run = runMobileGallery({ media, captionOf: (m) => m.caption, measurer, stageWidth: 390, devicePixelRatio: 2, geometry: collection ? galleryGeometryOf(collection, media).mobile : undefined });
    expect(run.outcome).toBe("resolved");
    const cleared = clearPrints(run.entries);
    cleared.forEach((p, i) => {
      expect(captionHiddenShare(cleared, i), p.slot.slotId).toBeLessThanOrEqual(0.02);
      expect(photoHiddenShare(cleared, i), p.slot.slotId).toBeLessThanOrEqual(0.4);
    });
    // Même famille, même ordre de lecture, mêmes tirages : seuls la place et l'ordre de superposition bougent.
    expect(cleared.map((p) => p.slot.slotId)).toEqual(run.entries.map((p) => p.slot.slotId));
    expect(cleared.map((p) => [p.layout, p.slot.rotationDeg])).toEqual(run.entries.map((p) => [p.layout, p.slot.rotationDeg]));
    expect(cleared.map((p) => p.slot.zIndex).sort()).toEqual(run.entries.map((p) => p.slot.zIndex).sort());
  });

  it("une composition sans défaut est rendue telle quelle", () => {
    const print = (slotId: string, x: number, zIndex: number): StackedPrint => ({
      slot: { slotId, center: { x, y: 0 }, rotationDeg: 5, zIndex } as unknown as StackedPrint["slot"],
      layout: { outer: { x: -100, y: -100, width: 200, height: 240 }, window: { x: 10, y: 10, width: 180, height: 180 }, band: { x: 0, y: 190, width: 200, height: 50 } } as unknown as StackedPrint["layout"],
      caption: null,
    });
    const apart = [print("a", 0, 1), print("b", 190, 2)];
    expect(clearPrints(apart)).toBe(apart);
    const covered = [print("a", 0, 1), print("b", 20, 2), print("c", 700, 3)];
    const cleared = clearPrints(covered);
    expect(cleared).not.toBe(covered);
    expect(photoHiddenShare(cleared, 0)).toBeLessThan(0.35);
    expect(cleared[2]).toBe(covered[2]);
  });
});
