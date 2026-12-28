import type { A13Slot } from "@/config/gallery-a13-desktop-manifest";
import type { CaptionLayout } from "@/lib/memorial/gallery/caption-layout";
import type { PolaroidLayout, Rect } from "@/lib/memorial/gallery/dynamic-polaroid-layout";

/**
 * 13-B.13 — the last look at a composed Gallery, which acts ONLY when a
 * print hides what a family wrote or a good part of a photograph.
 *
 * The solvers place the prints for the photographs of the Masters; with
 * other ratios, or with captions, one print can cover the words or the face
 * of its neighbour. Such prints are laid in another order and slid apart by
 * the least that shows them: never resized nor turned, never outside the
 * place the composition already took, never closer to the title or to the
 * button. The family order and the focus order (DOM) do not change.
 *
 * A composition without such a defect is returned as is, to the pixel.
 */

export interface StackedPrint {
  slot: A13Slot;
  layout: PolaroidLayout;
  caption: CaptionLayout | null;
}

/** Share of a caption, its margin included, that may lie under another print. */
export const CAPTION_HIDDEN_MAX = 0.02;
/** Share of a photograph under other prints beyond which the composition is corrected… */
export const PHOTO_HIDDEN_MAX = 0.35;
/** …and the share the correction aims at. */
const PHOTO_HIDDEN_AIM = 0.26;

const CAPTION_GRID = [17, 4] as const;
const PHOTO_GRID = [8, 8] as const;
/** Faces are in the upper half of a photograph far more often than below. */
const UPPER_HALF_WEIGHT = 2;
/** Slides tried, source px, from the widest to the finest. */
const STEPS = [96, 48, 24, 12, 6] as const;
const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

type Spots = { x: Float64Array; y: Float64Array; w: Float64Array; total: number };
interface Body {
  cos: number;
  sin: number;
  /** Papers in the slot frame: the print, and its band when it is wider. */
  papers: readonly [number, number, number, number][];
  corners: readonly (readonly [number, number])[];
  /** Turned, relative to the slot centre. */
  words: Spots | null;
  photo: Spots;
}

const edges = (r: Rect, dx: number, dy: number): [number, number, number, number] => [r.x + dx, r.y + dy, r.x + r.width + dx, r.y + r.height + dy];

function bodyOf({ slot, layout, caption }: StackedPrint): Body {
  const a = (slot.rotationDeg * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const { x: ox, y: oy, width, height } = layout.outer;
  const papers = [edges({ x: 0, y: 0, width, height }, ox, oy)];
  if (layout.band.x < 0 || layout.band.x + layout.band.width > width) papers.push(edges(layout.band, ox, oy));
  /** `edge`: the spots reach the border of the box, instead of standing at the centre of its cells. */
  const spots = (r: Rect, [nx, ny]: readonly [number, number], upper: number, edge = false): Spots => {
    const part = (k: number, of: number) => (edge ? k / (of - 1) : (k + 0.5) / of);
    const n = nx * ny;
    const s: Spots = { x: new Float64Array(n), y: new Float64Array(n), w: new Float64Array(n), total: 0 };
    for (let i = 0; i < n; i++) {
      const gy = i % ny;
      const x = ox + r.x + r.width * part(Math.floor(i / ny), nx);
      const y = oy + r.y + r.height * part(gy, ny);
      s.x[i] = x * cos - y * sin;
      s.y[i] = x * sin + y * cos;
      s.w[i] = gy < ny / 2 ? upper : 1;
      s.total += s.w[i];
    }
    return s;
  };
  return {
    cos,
    sin,
    papers,
    corners: papers.flatMap(([x0, y0, x1, y1]) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as const).map(([x, y]) => [x * cos - y * sin, x * sin + y * cos] as const),
    words: caption ? spots(caption.protectedBox, CAPTION_GRID, 1, true) : null,
    photo: spots(layout.window, PHOTO_GRID, UPPER_HALF_WEIGHT),
  };
}

type Points = readonly (readonly [number, number])[];

/** Whether a point lies under the papers of print `j`. */
function under(b: Body, [cx, cy]: readonly [number, number], px: number, py: number): boolean {
  const dx = px - cx;
  const dy = py - cy;
  const x = dx * b.cos + dy * b.sin;
  const y = dy * b.cos - dx * b.sin;
  for (const p of b.papers) if (x >= p[0] && x <= p[2] && y >= p[1] && y <= p[3]) return true;
  return false;
}

/** Share of these spots, on print `i`, lying under the papers painted later. */
function hidden(bodies: readonly Body[], at: Points, i: number, spots: Spots, above: readonly number[]): number {
  let n = 0;
  for (let s = 0; s < spots.x.length; s++)
    for (const j of above)
      if (under(bodies[j], at[j], at[i][0] + spots.x[s], at[i][1] + spots.y[s])) {
        n += spots.w[s];
        break;
      }
  return n / spots.total;
}

/** For each spot of print `i`, the prints whose paper reaches it (one bit each). */
const coverOf = (bodies: readonly Body[], at: Points, i: number, spots: Spots) =>
  Uint8Array.from(spots.x, (x, s) => bodies.reduce((m, b, j) => (j !== i && under(b, at[j], at[i][0] + x, at[i][1] + spots.y[s]) ? m | (1 << j) : m), 0));

function* permutations(items: readonly number[]): Generator<number[]> {
  if (items.length <= 1) {
    yield [...items];
    return;
  }
  for (let i = 0; i < items.length; i++) for (const rest of permutations([...items.slice(0, i), ...items.slice(i + 1)])) yield [items[i], ...rest];
}

type Box = readonly [number, number, number, number];
const boxAt = (b: Body, [cx, cy]: readonly [number, number]): Box => {
  const xs = b.corners.map(([x]) => x + cx);
  const ys = b.corners.map(([, y]) => y + cy);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

/**
 * The prints as they are drawn. `keepOut`: the title and the button, in the
 * frame of the prints. Returns the very same array when nothing was hidden.
 */
export function clearPrints<T extends StackedPrint>(prints: readonly T[], keepOut: readonly Rect[] = []): readonly T[] {
  // Two to six visible prints (the Gallery states); an Album page has its own solver.
  if (prints.length < 2 || prints.length > 6) return prints;
  const bodies = prints.map(bodyOf);
  const home: Points = prints.map((p) => [p.slot.center.x, p.slot.center.y] as const);
  const own = prints.map((_, i) => i).sort((a, b) => prints[a].slot.zIndex - prints[b].slot.zIndex || a - b);
  const words = (at: Points, i: number, above: readonly number[]) => (bodies[i].words ? hidden(bodies, at, i, bodies[i].words!, above) : 0);
  const photo = (at: Points, i: number, above: readonly number[]) => hidden(bodies, at, i, bodies[i].photo, above);
  const aboveOf = (order: readonly number[], i: number) => order.slice(order.indexOf(i) + 1);
  if (own.every((i) => words(home, i, aboveOf(own, i)) <= CAPTION_HIDDEN_MAX && photo(home, i, aboveOf(own, i)) <= PHOTO_HIDDEN_MAX)) return prints;

  const rank = new Map(own.map((i, k) => [i, k]));
  /** The price of a table: `share(i, above, words)` tells how much of print `i` those prints hide. */
  const price = (order: readonly number[], share: (i: number, above: readonly number[], ofWords: boolean) => number) => {
    let cost = 0;
    for (let k = 0; k < order.length; k++) {
      const above = order.slice(k + 1);
      const w = bodies[order[k]].words ? share(order[k], above, true) : 0;
      if (w > CAPTION_HIDDEN_MAX) cost += 4 + 60 * w;
      const h = share(order[k], above, false);
      if (h > PHOTO_HIDDEN_AIM) cost += 30 * (h - PHOTO_HIDDEN_AIM);
      for (const j of above) if (rank.get(order[k])! > rank.get(j)!) cost += 0.05;
    }
    return cost;
  };
  const defects = (at: Points, order: readonly number[]) => price(order, (i, above, ofWords) => (ofWords ? words(at, i, above) : photo(at, i, above)));
  /** Every order of the same table: what covers each spot is looked up once. */
  const bestOrder = (at: Points, from: readonly number[]) => {
    const covers = bodies.map((b, i) => [b.photo, b.words].map((spots) => spots && coverOf(bodies, at, i, spots)));
    const share = (i: number, above: readonly number[], ofWords: boolean) => {
      const spots = ofWords ? bodies[i].words! : bodies[i].photo;
      const cover = covers[i][ofWords ? 1 : 0]!;
      const mask = above.reduce((m, j) => m | (1 << j), 0);
      let n = 0;
      for (let s = 0; s < cover.length; s++) if (cover[s] & mask) n += spots.w[s];
      return n / spots.total;
    };
    let best = from;
    let least = price(from, share);
    for (const order of permutations(own)) {
      const cost = price(order, share);
      if (cost < least - 1e-9) [best, least] = [order, cost];
    }
    return best;
  };

  const start = bodies.map((b, i) => boxAt(b, home[i]));
  const place: Box = [Math.min(...start.map((b) => b[0])), Math.min(...start.map((b) => b[1])), Math.max(...start.map((b) => b[2])), Math.max(...start.map((b) => b[3]))];
  const guards = keepOut.map((r) => edges(r, 0, 0));
  const allowed = guards.map((g) => start.map((b) => overlap(b, g)));
  const fits = (i: number, p: readonly [number, number]) => {
    const b = boxAt(bodies[i], p);
    return b[0] >= place[0] - 0.01 && b[1] >= place[1] - 0.01 && b[2] <= place[2] + 0.01 && b[3] <= place[3] + 0.01 && guards.every((g, k) => overlap(b, g) <= allowed[k][i] + 0.01);
  };
  const total = (at: Points, order: readonly number[]) => defects(at, order) + at.reduce((n, p, i) => n + Math.hypot(p[0] - home[i][0], p[1] - home[i][1]) * 0.004, 0);
  /** Slides one print at a time, as long as the table reads better. */
  const slide = (from: Points, order: readonly number[]) => {
    let at = from;
    let cost = total(at, order);
    for (const step of STEPS)
      for (let again = true; again; ) {
        again = false;
        for (let i = 0; i < prints.length; i++)
          for (const [wx, wy] of WAYS) {
            const p = [at[i][0] + wx * step, at[i][1] + wy * step] as const;
            if (!fits(i, p)) continue;
            const next = at.map((q, j) => (j === i ? p : q));
            const c = total(next, order);
            if (c < cost - 1e-6) [at, cost, again] = [next, c, true];
          }
      }
    return { at, order, cost };
  };
  const tries = [own, bestOrder(home, own)].map((order) => {
    const first = slide(home, order);
    const order2 = bestOrder(first.at, order);
    return order2 === order ? first : slide(first.at, order2);
  });
  const best = tries[1].cost < tries[0].cost - 1e-6 ? tries[1] : tries[0];

  const levels = own.map((i) => prints[i].slot.zIndex);
  const zOf = new Map(best.order.map((i, k) => [i, levels[k]]));
  return prints.map((p, i) => {
    const [x, y] = best.at[i];
    const zIndex = zOf.get(i)!;
    if (zIndex === p.slot.zIndex && x === home[i][0] && y === home[i][1]) return p;
    return { ...p, slot: { ...p.slot, center: { x, y }, zIndex } };
  });
}

/** Whether print `a` is painted over print `b`: at the same depth, the later one in the page. */
const paintedOver = (prints: readonly StackedPrint[], a: number, b: number) => prints[a].slot.zIndex > prints[b].slot.zIndex || (prints[a].slot.zIndex === prints[b].slot.zIndex && a > b);

const shareOf = (prints: readonly StackedPrint[], i: number, spots: (b: Body) => Spots | null) => {
  const bodies = prints.map(bodyOf);
  const s = spots(bodies[i]);
  const above = prints.flatMap((_, j) => (paintedOver(prints, j, i) ? [j] : []));
  return s ? hidden(bodies, prints.map((p) => [p.slot.center.x, p.slot.center.y] as const), i, s, above) : 0;
};
/** Share of the caption of print `i` lying under the others, as drawn. */
export const captionHiddenShare = (prints: readonly StackedPrint[], i: number) => shareOf(prints, i, (b) => b.words);
/** Share of the photograph of print `i` lying under the others, as drawn. */
export const photoHiddenShare = (prints: readonly StackedPrint[], i: number) => shareOf(prints, i, (b) => b.photo);

/** An Album page: how far a print looks back, source px of a step, and the farthest descent tried. */
const LOOK_BACK = 14;
const DESCENT_STEP = 6;
const DESCENT_MAX = 900;

/**
 * 13-B.13 — the Album page is a table that grows: instead of sliding prints
 * apart, each one goes down just enough for the captions (and most of the
 * photographs) around it to show. Same column, same angle, same size, same
 * paint order, and never above a print it was below: the reading order holds.
 * Returns the descent of each print, or null when nothing was hidden.
 */
export function albumDescents(prints: readonly StackedPrint[]): number[] | null {
  const bodies = prints.map(bodyOf);
  const home: Points = prints.map((p) => [p.slot.center.x, p.slot.center.y] as const);
  const over = (a: number, b: number) => paintedOver(prints, a, b);
  const at = home.map((p) => [p[0], p[1]] as [number, number]);
  const down = prints.map(() => 0);
  const boxes = bodies.map((b, i) => boxAt(b, home[i]));
  const near = (a: number, b: number) => overlap([boxes[a][0], boxes[a][1] + down[a], boxes[a][2], boxes[a][3] + down[a]], [boxes[b][0], boxes[b][1] + down[b], boxes[b][2], boxes[b][3] + down[b]]) > 0;
  /** What of print `i` the prints `from … last` hide. */
  const seen = (i: number, from: number, last: number) => {
    const above: number[] = [];
    for (let j = from; j <= last; j++) if (over(j, i) && near(i, j)) above.push(j);
    if (!above.length) return { words: 0, photo: 0 };
    return { words: bodies[i].words ? hidden(bodies, at, i, bodies[i].words!, above) : 0, photo: hidden(bodies, at, i, bodies[i].photo, above) };
  };
  const clear = (s: { words: number; photo: number }) => s.words <= CAPTION_HIDDEN_MAX && s.photo <= PHOTO_HIDDEN_MAX;
  const all = (i: number) => seen(i, Math.max(0, i - LOOK_BACK), Math.min(prints.length - 1, i + LOOK_BACK));
  if (prints.every((_, i) => clear(all(i)))) return null;

  for (let j = 1; j < prints.length; j++) {
    const from = Math.max(0, j - LOOK_BACK);
    let least = 0;
    for (let i = 0; i < j; i++) if (home[j][1] >= home[i][1]) least = Math.max(least, at[i][1] - home[j][1]);
    const put = (d: number) => {
      down[j] = d;
      at[j][1] = home[j][1] + d;
    };
    const fits = () => {
      if (!clear(seen(j, from, j))) return false;
      for (let i = from; i < j; i++) if (over(j, i) && near(i, j) && !clear(seen(i, from, j))) return false;
      return true;
    };
    let d = least;
    for (put(d); !fits() && d < least + DESCENT_MAX; put(d)) d += DESCENT_STEP;
  }
  return down;
}
