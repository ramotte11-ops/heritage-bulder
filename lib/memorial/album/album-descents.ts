import { albumDescents } from "@/lib/memorial/gallery/print-stacking";
import type { Point } from "@/lib/memorial/gallery/dynamic-polaroid-qa";
import type { AlbumLayout } from "./album-layout";
import { albumMobileMaterialPlan, type AlbumMobileLayout } from "./album-mobile-layout";

/**
 * 13-B.13 — the captions of the full Album, readable without opening the
 * photograph: the solved page, its prints gone down just enough
 * (`albumDescents`) and its paper that much longer. Applied after the
 * solvers, which are unchanged; a page that hides nothing is returned as is.
 */

const lower = (p: Point[], d: number): Point[] => p.map((q) => ({ x: q.x, y: q.y + d }));
const bottomOf = (outlines: Point[][]) => Math.max(...outlines.flatMap((o) => o.map((q) => q.y)));

export function readableAlbumMobile(layout: AlbumMobileLayout): AlbumMobileLayout {
  const down = layout.status === "PASS" ? albumDescents(layout.prints.map((p) => ({ slot: p.slot, layout: p.drawn, caption: p.caption }))) : null;
  if (!down) return layout;
  const prints = layout.prints.map((p, i) => ({
    ...p,
    slot: { ...p.slot, center: { x: p.slot.center.x, y: p.slot.center.y + down[i] } },
    outer: lower(p.outer, down[i]),
    photo: lower(p.photo, down[i]),
    drawnOuter: lower(p.drawnOuter, down[i]),
  }));
  const paperBottom = bottomOf(prints.map((p) => p.drawnOuter));
  const height = layout.height + paperBottom - layout.paperBottom;
  return { ...layout, prints, paperBottom, height, materials: albumMobileMaterialPlan(height) };
}

export function readableAlbum(layout: AlbumLayout): AlbumLayout {
  const down = layout.status === "PASS" ? albumDescents(layout.prints) : null;
  if (!down) return layout;
  const prints = layout.prints.map((p, i) => ({
    ...p,
    slot: { ...p.slot, center: { x: p.slot.center.x, y: p.slot.center.y + down[i] } },
    outer: lower(p.outer, down[i]),
    photo: lower(p.photo, down[i]),
  }));
  return { ...layout, prints, height: layout.height + bottomOf(prints.map((p) => p.outer)) - bottomOf(layout.prints.map((p) => p.outer)) };
}
