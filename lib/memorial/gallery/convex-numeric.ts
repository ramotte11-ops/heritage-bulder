/**
 * 13-B.14 — the polygon measures of the local solver, without allocation.
 *
 * Each function below is the numeric twin of an existing one and performs the
 * SAME floating-point operations in the SAME order, on flat coordinates
 * `[x0, y0, x1, y1, …]` instead of `Point` objects:
 *
 *   quadOverlap        → `convexIntersectionArea` (dynamic-polaroid-qa)
 *   visibleShare       → `visibleFraction`        (album-group-solver)
 *   squareFits         → `largestVisibleSquare`   (gallery-v2), yes / no form
 *
 * A result is therefore equal to the bit, not merely close: the solver may use
 * either form without changing a placement (`convex-numeric.test.ts`).
 *
 * Every input polygon is a quad (a paper, a photograph, a text block, a zone).
 * The scratch buffers are module-level: these functions never call back out.
 */

const EPS = 1e-6;
/** A quad clipped by a few convex outlines never comes near this many vertices. */
const MAX_VERTICES = 64;

export type Coords = Float64Array;

/** Four corners written flat at `at`. */
export function writeQuad(to: Coords, at: number, p: readonly { x: number; y: number }[]): void {
  for (let i = 0; i < 4; i++) {
    to[at + 2 * i] = p[i].x;
    to[at + 2 * i + 1] = p[i].y;
  }
}

/** Signed area of `n` vertices starting at `at`. */
function signedArea(p: Coords, at: number, n: number): number {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const a = at + 2 * i;
    const b = at + 2 * (i + 1 === n ? 0 : i + 1);
    s += p[a] * p[b + 1] - p[b] * p[a + 1];
  }
  return s / 2;
}

let bufA: Coords = new Float64Array(2 * MAX_VERTICES);
let bufB: Coords = new Float64Array(2 * MAX_VERTICES);

/** Area common to two convex quads: `convexIntersectionArea`, to the bit. */
export function quadOverlap(s: Coords, sAt: number, c: Coords, cAt: number): number {
  // Bounding boxes strictly apart: nothing to clip.
  let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
  let qx0 = Infinity, qy0 = Infinity, qx1 = -Infinity, qy1 = -Infinity;
  for (let i = 0; i < 8; i += 2) {
    const px = s[sAt + i], py = s[sAt + i + 1], qx = c[cAt + i], qy = c[cAt + i + 1];
    if (px < px0) px0 = px;
    if (px > px1) px1 = px;
    if (py < py0) py0 = py;
    if (py > py1) py1 = py;
    if (qx < qx0) qx0 = qx;
    if (qx > qx1) qx1 = qx;
    if (qy < qy0) qy0 = qy;
    if (qy > qy1) qy1 = qy;
  }
  if (px1 < qx0 || qx1 < px0 || py1 < qy0 || qy1 < py0) return 0;

  let from = bufA;
  let to = bufB;
  for (let i = 0; i < 8; i++) from[i] = s[sAt + i];
  let n = 4;
  const orient = Math.sign(signedArea(c, cAt, 4)) || 1;
  for (let i = 0; i < 4 && n; i++) {
    const ax = c[cAt + 2 * i], ay = c[cAt + 2 * i + 1];
    const j = i === 3 ? 0 : i + 1;
    const bx = c[cAt + 2 * j], by = c[cAt + 2 * j + 1];
    const ex = bx - ax, ey = by - ay;
    let m = 0;
    let prevX = from[2 * n - 2], prevY = from[2 * n - 1];
    let prevIn = orient * (ex * (prevY - ay) - ey * (prevX - ax)) >= 0;
    for (let k = 0; k < n; k++) {
      const curX = from[2 * k], curY = from[2 * k + 1];
      const curIn = orient * (ex * (curY - ay) - ey * (curX - ax)) >= 0;
      if (curIn !== prevIn) {
        const d = (prevX - curX) * (ay - by) - (prevY - curY) * (ax - bx);
        const t = ((prevX - ax) * (ay - by) - (prevY - ay) * (ax - bx)) / d;
        to[m++] = prevX + t * (curX - prevX);
        to[m++] = prevY + t * (curY - prevY);
      }
      if (curIn) {
        to[m++] = curX;
        to[m++] = curY;
      }
      prevX = curX;
      prevY = curY;
      prevIn = curIn;
    }
    n = m >> 1;
    const swap = from;
    from = to;
    to = swap;
  }
  bufA = from;
  bufB = to;
  return n >= 3 ? Math.abs(signedArea(from, 0, n)) : 0;
}

let clipA: Coords = new Float64Array(2 * MAX_VERTICES);
let clipB: Coords = new Float64Array(2 * MAX_VERTICES);

/** `clipConvex` (manifest-calibration): writes the common polygon into `out`, returns its vertex count (0 = none). */
function clipInto(s: Coords, sAt: number, sN: number, c: Coords, cAt: number, cN: number, out: Coords): number {
  let from = clipA;
  let to = clipB;
  for (let i = 0; i < 2 * sN; i++) from[i] = s[sAt + i];
  let n = sN;
  const orient = Math.sign(signedArea(c, cAt, cN)) || 1;
  for (let i = 0; i < cN && n; i++) {
    const ax = c[cAt + 2 * i], ay = c[cAt + 2 * i + 1];
    const j = i + 1 === cN ? 0 : i + 1;
    const ex = c[cAt + 2 * j] - ax, ey = c[cAt + 2 * j + 1] - ay;
    let m = 0;
    let prevX = from[2 * n - 2], prevY = from[2 * n - 1];
    let sp = orient * (ex * (prevY - ay) - ey * (prevX - ax));
    for (let k = 0; k < n; k++) {
      const curX = from[2 * k], curY = from[2 * k + 1];
      const sc = orient * (ex * (curY - ay) - ey * (curX - ax));
      if (sc >= 0 !== sp >= 0) {
        const t = sp / (sp - sc);
        to[m++] = prevX + t * (curX - prevX);
        to[m++] = prevY + t * (curY - prevY);
      }
      if (sc >= 0) {
        to[m++] = curX;
        to[m++] = curY;
      }
      prevX = curX;
      prevY = curY;
      sp = sc;
    }
    n = m >> 1;
    const swap = from;
    from = to;
    to = swap;
  }
  clipA = from;
  clipB = to;
  if (n < 3) return 0;
  for (let i = 0; i < 2 * n; i++) out[i] = from[i];
  return n;
}

/** Papers above one paper: a group (≤ 5) and the preceding one (≤ 5). */
export const MAX_COVERS = 12;
const parts: Coords[] = Array.from({ length: MAX_COVERS }, () => new Float64Array(2 * MAX_VERTICES));
const partN = new Int32Array(MAX_COVERS);
const chain: Coords = new Float64Array(2 * MAX_VERTICES);

/** `unionCoverArea`: area of (∪ covers) ∩ target, `covers` = offsets of quads in `c`. */
function unionCover(t: Coords, tAt: number, c: readonly Coords[], cAt: ArrayLike<number>, count: number): number {
  let n = 0;
  for (let i = 0; i < count; i++) {
    const v = clipInto(t, tAt, 4, c[i], cAt[i], 4, parts[n]);
    if (v) partN[n++] = v;
  }
  let total = 0;
  for (let mask = 1; mask < 1 << n; mask++) {
    let bits = 0;
    let at: Coords | null = null;
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        bits++;
        if (at === null) {
          at = parts[i];
          v = partN[i];
        } else {
          v = clipInto(at, 0, v, parts[i], 0, partN[i], chain);
          at = chain;
        }
        if (!v) break;
      }
    }
    if (v) total += (bits % 2 ? 1 : -1) * Math.abs(signedArea(at!, 0, v));
  }
  return total;
}

const relC: Coords[] = [];
const relAt = new Int32Array(MAX_COVERS);

/** Visible fraction of a quad under the union of covering quads: `visibleFraction`, to the bit. */
export function visibleShare(t: Coords, tAt: number, c: readonly Coords[], cAt: ArrayLike<number>, count: number): number {
  const a = Math.abs(signedArea(t, tAt, 4));
  if (a <= EPS) return 0;
  let n = 0;
  for (let i = 0; i < count; i++) {
    if (quadOverlap(t, tAt, c[i], cAt[i]) > EPS) {
      relC[n] = c[i];
      relAt[n++] = cAt[i];
    }
  }
  return Math.max(0, 1 - unionCover(t, tAt, relC, relAt, n) / a);
}

/** Absolute area of a quad (`polyArea`). */
export function quadArea(p: Coords, at: number): number {
  return Math.abs(signedArea(p, at, 4));
}

// ── The connected hit target ────────────────────────────────────────────

let spanLo = 0;
let spanHi = 0;
/** x-span of a quad on the line y (`spanAt`), into `spanLo` / `spanHi`; false = none. */
function spanOn(p: Coords, at: number, y: number): boolean {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < 4; i++) {
    const a = at + 2 * i;
    const b = at + 2 * (i === 3 ? 0 : i + 1);
    const ay = p[a + 1], by = p[b + 1];
    if ((ay <= y && by >= y) || (by <= y && ay >= y)) {
      if (ay === by) {
        lo = Math.min(lo, p[a], p[b]);
        hi = Math.max(hi, p[a], p[b]);
      } else {
        const x = p[a] + ((y - ay) / (by - ay)) * (p[b] - p[a]);
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
  }
  spanLo = lo;
  spanHi = hi;
  return lo <= hi;
}

/** Free spans per pixel row: at most covers + 1, kept as [lo, hi] pairs. */
const ROW = 2 * (MAX_COVERS + 1);
let rowSpans = new Float64Array(ROW * 1024);
let rowCount = new Int32Array(1024);
const rowTmp = new Float64Array(ROW);
let acc = new Float64Array(256);
let accNext = new Float64Array(256);

/** Does an axis-aligned `side` × `side` square fit in the quad minus its covers? `largestVisibleSquare(…, side).side > 0`. */
export function squareFits(p: Coords, at: number, c: readonly Coords[], cAt: ArrayLike<number>, count: number, side: number): boolean {
  const y0 = Math.ceil(Math.min(p[at + 1], p[at + 3], p[at + 5], p[at + 7]));
  const y1 = Math.floor(Math.max(p[at + 1], p[at + 3], p[at + 5], p[at + 7]));
  const height = Math.max(0, y1 - y0);
  if (rowCount.length < height) {
    rowSpans = new Float64Array(ROW * height);
    rowCount = new Int32Array(height);
  }
  rowCount.fill(-1, 0, height);
  const row = (r: number): number => {
    if (rowCount[r] >= 0) return rowCount[r];
    const yc = y0 + r + 0.5;
    const base = r * ROW;
    let n = 0;
    if (spanOn(p, at, yc)) {
      rowSpans[base] = spanLo;
      rowSpans[base + 1] = spanHi;
      n = 1;
    }
    for (let k = 0; k < count && n; k++) {
      if (!spanOn(c[k], cAt[k], yc)) continue;
      let m = 0;
      for (let i = 0; i < n; i++) {
        const a = rowSpans[base + 2 * i], b = rowSpans[base + 2 * i + 1];
        if (spanHi <= a || spanLo >= b) {
          rowTmp[m++] = a;
          rowTmp[m++] = b;
        } else {
          if (spanLo > a) {
            rowTmp[m++] = a;
            rowTmp[m++] = spanLo;
          }
          if (spanHi < b) {
            rowTmp[m++] = spanHi;
            rowTmp[m++] = b;
          }
        }
      }
      for (let i = 0; i < m; i++) rowSpans[base + i] = rowTmp[i];
      n = m >> 1;
    }
    return (rowCount[r] = n);
  };
  for (let r = 0; r + side <= height; r++) {
    let n = row(r);
    for (let i = 0; i < 2 * n; i++) acc[i] = rowSpans[r * ROW + i];
    for (let k = 1; k < side && n; k++) {
      const rn = row(r + k);
      const base = (r + k) * ROW;
      if (4 * n * rn > accNext.length) {
        const bigger = new Float64Array(8 * n * rn);
        bigger.set(acc);
        acc = bigger;
        accNext = new Float64Array(8 * n * rn);
      }
      let m = 0;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < rn; j++) {
          const u = Math.max(acc[2 * i], rowSpans[base + 2 * j]);
          const v = Math.min(acc[2 * i + 1], rowSpans[base + 2 * j + 1]);
          if (v - u >= side) {
            accNext[m++] = u;
            accNext[m++] = v;
          }
        }
      }
      const swap = acc;
      acc = accNext;
      accNext = swap;
      n = m >> 1;
    }
    for (let i = 0; i < n; i++) if (acc[2 * i + 1] - acc[2 * i] >= side) return true;
  }
  return false;
}
