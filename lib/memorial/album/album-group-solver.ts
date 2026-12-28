import type { A13Slot } from "@/config/gallery-a13-desktop-manifest";
import type { V2Slot } from "@/config/gallery-a13-v2-manifests";
import { A13_ALBUM_CANVAS, A13_ALBUM_HARD, A13_ALBUM_TOP_ZONE, type AlbumGrammar } from "@/config/album-a13-grammars";
import { A13_ALBUM_MASTER_PRINTS } from "@/config/album-a13-master-measurements";
import { layoutDynamicPolaroid, type PaperProfile, type PhotoSource, type PolaroidLayout } from "@/lib/memorial/gallery/dynamic-polaroid-layout";
import { convexIntersectionArea, slotRectToCanvas, type Point } from "@/lib/memorial/gallery/dynamic-polaroid-qa";
import { unionCoverArea } from "@/lib/memorial/gallery/manifest-calibration";
import { largestVisibleSquare, v2SlotToA13 } from "@/lib/memorial/gallery/gallery-v2";
import { MAX_COVERS, quadArea, quadOverlap, squareFits, visibleShare, writeQuad, type Coords } from "@/lib/memorial/gallery/convex-numeric";

/**
 * A13 Album — LOCAL group solver (Handoff §1, §6, JSON `localSolve`).
 *
 * One group = 2…5 media and one closed grammar. The solver never sees the
 * other media of the Album, their count, or the theme: its cost is bounded
 * by the group alone. The Polaroid is the GREEN DynamicPolaroid engine
 * (`layoutDynamicPolaroid`, unchanged): natural ratio, bounded format +
 * contain outside 0.67–1.78, no crop, no distortion.
 *
 * Variables per slot (the V2 architecture): a translation of the slot frame
 * inside its territory and a linear scale s (outer area = witness × s²).
 * Rotation, anchor, depth and the strict media → slot order are closed.
 *
 * HARD (reject): photo integrity (engine); slot territory and hard scale;
 * V1.1 canvas safe X 48…1622; first group only: page top and the Master top
 * ornament zone; identifiable — visible photo ≥ min(0.35, witness) and
 * visible paper ≥ min(0.30, witness); a 44 × 44 CSS px square in the
 * visible paper (connected hit target).
 * SOFT (rank only): witness drift (Master proximity) with one tier per slot
 * outside its preferred scale, then larger scale, then smaller
 * displacement. Captions are NOT an input: a caption never moves a tirage.
 *
 * Search: the V2 best-first on per-slot candidate streams (translation
 * step 2 px, scale step 0.005), candidates yielded in rank order, bounded
 * by `MAX_JOINT` joint evaluations per group. V1.1 scale 0.995 … 1.000:
 * the Master position first, then local translations, then scale.
 *
 * PROFILES (shared engine, one solver): the frame-dependent values — paper
 * tokens, canvas safe X, first-group top rules, hit target, minima and an
 * optional per-slot size rule — come from an `AlbumSolverProfile`. The
 * default is the Desktop Light profile, value for value the constants
 * used before profiles existed (Desktop geometry unchanged). A session may
 * also receive a CONTEXT: the already placed prints of the preceding group
 * (Mobile "local to the current group plus the preceding seam"), which
 * must stay identifiable and reachable under the incoming group.
 *
 * SHAPES (M4 Contributions des proches): a profile may also carry a SHAPE
 * FACTORY (`shapeFor`) — the Contributions text cards are not Polaroids —
 * and FORBIDDEN ZONES (`forbiddenZones`, every group, not only the first).
 * Both are optional: without them every line below runs exactly as before
 * (the Polaroid of `shapeAt`, no extra rejection), which
 * `a13-default-path-fingerprint.test.ts` pins to the bit on the Album, the
 * Album Mobile and the Gallery.
 *
 * COST (13-B.14): the search visits the same candidates, in the same order,
 * under the same rules and budgets; only its bookkeeping changed. (1) The
 * order of a slot's candidates depends on its territory and scale bounds
 * alone: it is written once (`CandidateLadder`) and shared by every slot that
 * has them. (2) Polygons are flat numbers and each measure is the numeric twin
 * of the original one (`convex-numeric.ts`, equal to the bit). (3) What one
 * print does to another at two given positions is measured once. (4) A repair
 * whose UNMOVED prints already break a rule is not walked through: moving the
 * others cannot uncover them.
 */

export const ALBUM_TRANSLATION_STEP = 2;
export const ALBUM_SCALE_STEP = 0.005;
export const ALBUM_MAX_JOINT = 20000;
const REPAIR_BUDGET = 30000;
const EPS = 1e-6;
const TIER = 1000;

export interface GroupShape<L = PolaroidLayout> {
  s: number;
  layout: L;
  slot: A13Slot;
  outer0: Point[];
  photo0: Point[];
  bbox: [number, number, number, number];
  area: number;
}

export interface GroupPlacement<L = PolaroidLayout> {
  slotIndex: number;
  shape: GroupShape<L>;
  d: Point;
  /** Polygons in the group frame (Master page frame, 1670). */
  outer: Point[];
  photo: Point[];
  tier: number;
  cost: number;
}

export interface GroupCandidate<L = PolaroidLayout> {
  rank: number;
  placements: GroupPlacement<L>[];
  cost: number;
  visualTop: number;
  visualBottom: number;
}

export interface GroupFailure {
  slotId: string;
  rule: "visible-photo" | "visible-outer" | "visible-area" | "hit-target";
  value: number;
  minimum: number;
}

export const add = (p: Point[], d: Point) => p.map((q) => ({ x: q.x + d.x, y: q.y + d.y }));

/**
 * M4 — builds the shape of slot `slotIndex` at linear scale `s`, in the slot
 * frame placed at its witness centre (the session translates it by `d`).
 * `photo0` is the region the slot's `minima.photo` protects: the photograph
 * for a Polaroid, the text block for a Contributions card.
 */
export type GroupShapeFactory<L> = (slot: V2Slot, source: PhotoSource, s: number, slotIndex: number) => GroupShape<L>;

/** Frame-dependent values of the shared local solver. */
export interface AlbumSolverProfile<L = PolaroidLayout> {
  id: string;
  /** DynamicPolaroid paper (frame px); undefined = the Desktop V2.1 paper. */
  paper?: PaperProfile;
  /** Every outer paper stays inside x ∈ [safeX[0], safeX[1]] (frame px). */
  safeX: readonly [number, number];
  /** First group only: lowest allowed paper y, and a protected zone (or null). */
  firstGroupMinY: number;
  firstGroupZone: Point[] | null;
  /** Side of the connected visible square required in every print (frame px). */
  hitTargetPx: number;
  /** Optional: minimum visible paper AREA of every covered print (frame px²). */
  minVisibleOuterArea?: number;
  /** Per-slot minima (visible photo / visible paper fraction). */
  minima(slots: readonly V2Slot[]): { photo: number; outer: number }[];
  /** Optional per-slot shape rule for a candidate alone (true = allowed). */
  shapeAllowed?: (slotIndex: number, shape: GroupShape<L>) => boolean;
  /** M4 — optional shape factory; absent = the A13 Polaroid (`shapeAt`). */
  shapeFor?: GroupShapeFactory<L>;
  /**
   * M4 — optional CONVEX zones no outer paper may enter, for every group
   * (titles, actions, canvas bands). Absent = no extra rule. Checked after
   * every A13 rule, so it never changes an A13 rejection count.
   */
  forbiddenZones?: readonly (readonly Point[])[];
  /** M4.1 — optional joint-evaluation budget; absent = `ALBUM_MAX_JOINT` (A13). */
  maxJoint?: number;
  /** M4.1 — optional local-repair budget; absent = the A13 repair budget. */
  repairBudget?: number;
}

/** The slot's shape: the profile's factory, else the A13 Polaroid (unchanged). */
function buildShape<L>(profile: AlbumSolverProfile<L>, v: V2Slot, source: PhotoSource, s: number, slotIndex: number): GroupShape<L> {
  if (profile.shapeFor) return profile.shapeFor(v, source, s, slotIndex);
  // Without a factory the layout IS a PolaroidLayout: L is its default.
  return shapeAt(v, source, s, profile.paper) as unknown as GroupShape<L>;
}

function polyArea(p: Point[]) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** Visible fraction of `target` under the union of `covers` (exact, convex). */
export function visibleFraction(target: Point[], covers: Point[][]) {
  const a = polyArea(target);
  if (a <= EPS) return 0;
  const rel = covers.filter((c) => convexIntersectionArea(target, c) > EPS);
  return Math.max(0, 1 - unionCoverArea(target, rel) / a);
}

export function shapeAt(v: V2Slot, source: PhotoSource, s: number, paper?: PaperProfile): GroupShape {
  const slot = v2SlotToA13(v);
  const layout = paper ? layoutDynamicPolaroid(slot, source, s * s, paper) : layoutDynamicPolaroid(slot, source, s * s);
  const outer0 = slotRectToCanvas(slot, layout.outer);
  const photo0 = slotRectToCanvas(slot, {
    x: layout.outer.x + layout.window.x + layout.photo.x,
    y: layout.outer.y + layout.window.y + layout.photo.y,
    width: layout.photo.width,
    height: layout.photo.height,
  });
  const xs = outer0.map((p) => p.x);
  const ys = outer0.map((p) => p.y);
  return { s, layout, slot, outer0, photo0, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], area: layout.outer.width * layout.outer.height };
}

/** Master media ratio of a slot = its measured photo-window ratio. */
export function witnessMediaRatio(v: V2Slot) {
  const id = v.slotId.split("-").pop();
  const p = A13_ALBUM_MASTER_PRINTS.find((x) => x.id === id);
  return p ? p.windowSize.width / p.windowSize.height : v.witness.outerSize.width / v.witness.outerSize.height;
}

/** Witness minima per slot: min(cap, witness visible fraction) in-group. */
export function groupMinima(g: Pick<AlbumGrammar, "slots">) {
  const shapes = g.slots.map((v) => shapeAt(v, { width: witnessMediaRatio(v) * 1000, height: 1000 }, 1));
  const coversOf = (i: number) => g.slots.map((v, j) => (v.zIndex > g.slots[i].zIndex ? shapes[j].outer0 : null)).filter((p): p is Point[] => !!p);
  return shapes.map((sh, i) => ({
    photo: Math.min(A13_ALBUM_HARD.hardMinimumVisiblePhotoFractionCap, visibleFraction(sh.photo0, coversOf(i))),
    outer: Math.min(A13_ALBUM_HARD.hardMinimumVisibleOuterFractionCap, visibleFraction(sh.outer0, coversOf(i))),
  }));
}

// ── Per-slot candidate stream (lazy merge of scale × translation lists) ──

interface Cand {
  si: number;
  d: Point;
  cost: number;
  tier: number;
}

function sideCost(v: number, lo: number, hi: number) {
  return v >= 0 ? (hi > 0 ? v / hi : 0) : lo < 0 ? v / -lo : 0;
}

function keyLess(a: Cand, b: Cand, scales: readonly number[]) {
  const ka = a.tier * TIER + a.cost;
  const kb = b.tier * TIER + b.cost;
  if (ka !== kb) return ka < kb;
  if (scales[a.si] !== scales[b.si]) return scales[a.si] > scales[b.si];
  const da = Math.abs(a.d.x) + Math.abs(a.d.y);
  const db = Math.abs(b.d.x) + Math.abs(b.d.y);
  if (da !== db) return da < db;
  return a.d.y !== b.d.y ? a.d.y < b.d.y : a.d.x < b.d.x;
}

export class MinHeap<T> {
  private a: T[] = [];
  constructor(private less: (x: T, y: T) => boolean) {}
  get size() {
    return this.a.length;
  }
  push(v: T) {
    const a = this.a;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(a[i], a[p])) break;
      [a[i], a[p]] = [a[p], a[i]];
      i = p;
    }
  }
  pop(): T | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && this.less(a[l], a[m])) m = l;
        if (r < a.length && this.less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * The candidates of a slot in rank order, before any rule: a function of its
 * territory and scale bounds only — neither its position, nor its photograph,
 * nor its neighbours. Written on demand, once for all the slots alike.
 */
class CandidateLadder {
  readonly scales: number[] = [];
  readonly rungs: Cand[] = [];
  private readonly sOrder: { si: number; tier: number; cost: number }[];
  private readonly tList: { d: Point; cost: number }[] = [];
  private readonly heap: MinHeap<{ a: number; b: number; c: Cand }>;
  private readonly seen: Uint8Array;

  constructor(t: V2Slot["territory"], bounds: V2Slot["scaleBounds"]) {
    const [h0, h1] = bounds.hard;
    const [p0, p1] = bounds.preferred;
    for (let k = Math.round(h0 / ALBUM_SCALE_STEP); k * ALBUM_SCALE_STEP <= h1 + 1e-9; k++) this.scales.push(Math.round(k * ALBUM_SCALE_STEP * 1000) / 1000);
    this.sOrder = this.scales
      .map((s, si) => {
        const tier = s < p0 - 1e-9 || s > p1 + 1e-9 ? 1 : 0;
        // Distance to the preferred range, normalised by the hard span on
        // that side (V1.1: preferred = 1.000 only → 0.995 is tier 1).
        const c = s > p1 ? (s - p1) / (h1 - p1 || 1) : s < p0 ? (p0 - s) / (p0 - h0 || 1) : 0;
        return { si, tier, cost: c * c };
      })
      .sort((x, y) => x.tier * TIER + x.cost - (y.tier * TIER + y.cost) || this.scales[y.si] - this.scales[x.si]);
    const st = ALBUM_TRANSLATION_STEP;
    for (let kx = Math.ceil(t.xMin / st); kx * st <= t.xMax; kx++) {
      for (let ky = Math.ceil(t.yMin / st); ky * st <= t.yMax; ky++) {
        const d = { x: kx * st, y: ky * st };
        this.tList.push({ d, cost: sideCost(d.x, t.xMin, t.xMax) ** 2 + sideCost(d.y, t.yMin, t.yMax) ** 2 });
      }
    }
    this.tList.sort((a, b) => a.cost - b.cost || Math.abs(a.d.x) + Math.abs(a.d.y) - (Math.abs(b.d.x) + Math.abs(b.d.y)) || a.d.y - b.d.y || a.d.x - b.d.x);
    this.heap = new MinHeap((x, y) => keyLess(x.c, y.c, this.scales));
    this.seen = new Uint8Array(this.sOrder.length * this.tList.length);
    this.pushPair(0, 0);
  }

  private pushPair(a: number, b: number) {
    if (a >= this.sOrder.length || b >= this.tList.length) return;
    const key = a * this.tList.length + b;
    if (this.seen[key]) return;
    this.seen[key] = 1;
    const so = this.sOrder[a];
    const t = this.tList[b];
    this.heap.push({ a, b, c: { si: so.si, d: t.d, cost: so.cost + t.cost, tier: so.tier } });
  }

  /** Candidate #k, or null past the last one. */
  at(k: number): Cand | null {
    while (this.rungs.length <= k) {
      const top = this.heap.pop();
      if (!top) return null;
      this.pushPair(top.a + 1, top.b);
      this.pushPair(top.a, top.b + 1);
      this.rungs.push(top.c);
    }
    return this.rungs[k];
  }
}

const LADDER_LIMIT = 32;
const ladders = new Map<string, CandidateLadder>();

function ladderOf(v: V2Slot): CandidateLadder {
  const t = v.territory;
  const key = `${t.xMin},${t.xMax},${t.yMin},${t.yMax}|${v.scaleBounds.hard.join()}|${v.scaleBounds.preferred.join()}`;
  let l = ladders.get(key);
  if (l) ladders.delete(key);
  else l = new CandidateLadder(t, v.scaleBounds);
  ladders.set(key, l);
  if (ladders.size > LADDER_LIMIT) ladders.delete(ladders.keys().next().value!);
  return l;
}

const TOP_ZONE: Point[] = [
  { x: A13_ALBUM_TOP_ZONE.x0, y: A13_ALBUM_TOP_ZONE.y0 },
  { x: A13_ALBUM_TOP_ZONE.x1, y: A13_ALBUM_TOP_ZONE.y0 },
  { x: A13_ALBUM_TOP_ZONE.x1, y: A13_ALBUM_TOP_ZONE.y1 },
  { x: A13_ALBUM_TOP_ZONE.x0, y: A13_ALBUM_TOP_ZONE.y1 },
];

/** Desktop Light: the constants of the solver before profiles (unchanged). */
export const DESKTOP_ALBUM_SOLVER_PROFILE: AlbumSolverProfile = {
  id: "desktop-light",
  safeX: A13_ALBUM_CANVAS.safeX,
  firstGroupMinY: 0,
  firstGroupZone: TOP_ZONE,
  hitTargetPx: A13_ALBUM_HARD.minimumConnectedHitTargetCssPx,
  minima: (slots) => groupMinima({ slots }),
};

/** Flat polygons of the valid candidates: outer (8), photo (8) and the outer's bounding box (4). */
const STRIDE = 20;

class SlotStream<L = PolaroidLayout> {
  readonly scales: readonly number[];
  private readonly ladder: CandidateLadder;
  private next = 0;
  private readonly shapes: (GroupShape<L> | undefined)[] = [];
  private readonly allowed: (boolean | undefined)[] = [];
  private readonly zones: Coords | null;
  /** Per zone: its box, and 1 when the zone IS that box (sides on the axes). */
  private readonly zoneBoxes: Coords | null;
  private readonly topZone: Coords | null;
  private readonly quad: Coords = new Float64Array(8);
  readonly valid: Cand[] = [];
  /** `STRIDE` numbers per valid candidate. */
  polygons: Coords = new Float64Array(STRIDE * 64);
  exhausted = false;
  rejected = { canvas: 0, topZone: 0, size: 0, zone: 0 };

  constructor(
    readonly v: V2Slot,
    readonly source: PhotoSource,
    readonly first: boolean,
    readonly profile: AlbumSolverProfile<L> = DESKTOP_ALBUM_SOLVER_PROFILE as unknown as AlbumSolverProfile<L>,
    readonly index = 0,
  ) {
    this.ladder = ladderOf(v);
    this.scales = this.ladder.scales;
    this.zones = profile.forbiddenZones && profile.forbiddenZones.length ? flatQuads(profile.forbiddenZones) : null;
    this.zoneBoxes = this.zones && boxesOf(this.zones);
    this.topZone = first && profile.firstGroupZone ? flatQuads([profile.firstGroupZone]) : null;
  }

  shape(si: number) {
    return (this.shapes[si] ??= buildShape(this.profile, this.v, this.source, this.scales[si], this.index));
  }

  private aloneOk(c: Cand) {
    const sh = this.shape(c.si);
    const [x0, y0, x1, y1] = sh.bbox;
    const pr = this.profile;
    const [sx0, sx1] = pr.safeX;
    if (x0 + c.d.x < sx0 - 1e-9 || x1 + c.d.x > sx1 + 1e-9 || (this.first && y0 + c.d.y < pr.firstGroupMinY - 1e-9)) {
      this.rejected.canvas++;
      return false;
    }
    if (this.topZone || this.zones) placeQuad(this.quad, 0, sh.outer0, c.d);
    if (this.topZone && quadOverlap(this.quad, 0, this.topZone, 0) > EPS) {
      this.rejected.topZone++;
      return false;
    }
    if (pr.shapeAllowed && !(this.allowed[c.si] ??= pr.shapeAllowed(this.index, sh))) {
      this.rejected.size++;
      return false;
    }
    if (this.zones) {
      if (this.inZone(x0 + c.d.x, y0 + c.d.y, x1 + c.d.x, y1 + c.d.y)) {
        this.rejected.zone++;
        return false;
      }
    }
    return true;
  }

  /**
   * Does the paper `quad` (box given) overlap a forbidden zone? Boxes apart:
   * no. A corner one pixel inside a straight zone: yes, whatever the rounding.
   * In between, the common area is measured.
   */
  private inZone(x0: number, y0: number, x1: number, y1: number): boolean {
    const b = this.zoneBoxes!;
    const q = this.quad;
    for (let z = 0; z < b.length; z += 5) {
      if (x1 < b[z] || b[z + 2] < x0 || y1 < b[z + 1] || b[z + 3] < y0) continue;
      if (b[z + 4]) {
        const l = b[z] + 1, t = b[z + 1] + 1, r = b[z + 2] - 1, m = b[z + 3] - 1;
        for (let i = 0; i < 8; i += 2) if (q[i] >= l && q[i] <= r && q[i + 1] >= t && q[i + 1] <= m) return true;
      }
      if (quadOverlap(q, 0, this.zones!, (z / 5) * 8) > EPS) return true;
    }
    return false;
  }

  private keep(c: Cand) {
    const at = this.valid.length * STRIDE;
    if (at + STRIDE > this.polygons.length) {
      const bigger = new Float64Array(this.polygons.length * 2);
      bigger.set(this.polygons);
      this.polygons = bigger;
    }
    const sh = this.shape(c.si);
    placeQuad(this.polygons, at, sh.outer0, c.d);
    placeQuad(this.polygons, at + 8, sh.photo0, c.d);
    writeBox(this.polygons, at);
    this.valid.push(c);
  }

  at(k: number): Cand | null {
    while (this.valid.length <= k && !this.exhausted) {
      const c = this.ladder.at(this.next);
      if (!c) {
        this.exhausted = true;
        break;
      }
      this.next++;
      if (this.aloneOk(c)) this.keep(c);
    }
    return this.valid[k] ?? null;
  }
}

/** Zones as flat quads (every zone of the solver is a box or a paper). */
function flatQuads(zones: readonly (readonly Point[])[]): Coords {
  const out = new Float64Array(8 * zones.length);
  zones.forEach((z, i) => {
    if (z.length !== 4) throw new Error("album-group-solver: a zone has four corners");
    writeQuad(out, 8 * i, z);
  });
  return out;
}

/** Five numbers per zone: x0, y0, x1, y1, and whether its sides follow the axes. */
function boxesOf(zones: Coords): Coords {
  const out = new Float64Array((zones.length / 8) * 5);
  for (let z = 0, o = 0; z < zones.length; z += 8, o += 5) {
    const xs = [zones[z], zones[z + 2], zones[z + 4], zones[z + 6]];
    const ys = [zones[z + 1], zones[z + 3], zones[z + 5], zones[z + 7]];
    out[o] = Math.min(...xs);
    out[o + 1] = Math.min(...ys);
    out[o + 2] = Math.max(...xs);
    out[o + 3] = Math.max(...ys);
    const straight = [0, 1, 2, 3].every((i) => (xs[i] === xs[(i + 1) % 4]) !== (ys[i] === ys[(i + 1) % 4]));
    out[o + 4] = straight ? 1 : 0;
  }
  return out;
}

/** `add(p, d)`, written flat. */
function placeQuad(to: Coords, at: number, p: readonly Point[], d: Point) {
  for (let i = 0; i < 4; i++) {
    to[at + 2 * i] = p[i].x + d.x;
    to[at + 2 * i + 1] = p[i].y + d.y;
  }
}

/** Bounding box of the outer quad of a candidate record. */
function writeBox(p: Coords, at: number) {
  p[at + 16] = Math.min(p[at], p[at + 2], p[at + 4], p[at + 6]);
  p[at + 17] = Math.min(p[at + 1], p[at + 3], p[at + 5], p[at + 7]);
  p[at + 18] = Math.max(p[at], p[at + 2], p[at + 4], p[at + 6]);
  p[at + 19] = Math.max(p[at + 1], p[at + 3], p[at + 5], p[at + 7]);
}

// ── Hard rules on a set of placed prints ────────────────────────────────

export interface HardPrint {
  id: string;
  z: number;
  outer: Point[];
  photo: Point[];
  minima: { photo: number; outer: number };
}

/**
 * Hard failures of `targets` under every higher print of `all` (targets ⊆
 * all). `stopAtFirst`: stop at the first failure (search).
 */
export function hardFailures(
  targets: HardPrint[],
  all: HardPrint[],
  stopAtFirst: boolean,
  profile: Pick<AlbumSolverProfile, "hitTargetPx" | "minVisibleOuterArea"> = DESKTOP_ALBUM_SOLVER_PROFILE,
): GroupFailure[] {
  const out: GroupFailure[] = [];
  const need = profile.hitTargetPx;
  for (const t of targets) {
    const covers = all.filter((o) => o.z > t.z && convexIntersectionArea(t.outer, o.outer) > EPS).map((o) => o.outer);
    if (!covers.length) continue;
    const vp = visibleFraction(t.photo, covers);
    if (vp < t.minima.photo - EPS) out.push({ slotId: t.id, rule: "visible-photo", value: vp, minimum: t.minima.photo });
    const vo = visibleFraction(t.outer, covers);
    if (vo < t.minima.outer - EPS) out.push({ slotId: t.id, rule: "visible-outer", value: vo, minimum: t.minima.outer });
    if (profile.minVisibleOuterArea !== undefined) {
      const va = vo * polyArea(t.outer);
      if (va < profile.minVisibleOuterArea - EPS) out.push({ slotId: t.id, rule: "visible-area", value: va, minimum: profile.minVisibleOuterArea });
    }
    if (!out.length || !stopAtFirst) {
      const h = largestVisibleSquare(t.outer, covers, need);
      if (h.side < need) out.push({ slotId: t.id, rule: "hit-target", value: h.side, minimum: need });
    }
    if (out.length && stopAtFirst) break;
  }
  return out;
}

// ── The search's bookkeeping (13-B.14) ──────────────────────────────────

/**
 * Tuples of candidate indices by (key, tie, tuple), each entered once. The
 * order is total: it is the one of the zero-padded index strings it replaces.
 */
class TupleQueue {
  private readonly tuples: number[] = [];
  private readonly key: number[] = [];
  private readonly tie: number[] = [];
  private readonly heap: number[] = [];
  /** Open addressing over node numbers + 1 (0 = free). */
  private table = new Int32Array(1024);

  constructor(private readonly n: number) {}

  get size() {
    return this.heap.length;
  }

  private slotOf(ix: ArrayLike<number>, at: number): number {
    const mask = this.table.length - 1;
    let h = 0;
    for (let i = 0; i < this.n; i++) h = Math.imul(h ^ ix[at + i], 0x9e3779b1) ^ (h >>> 15);
    let s = h & mask;
    for (;;) {
      const node = this.table[s];
      if (!node) return s;
      const base = (node - 1) * this.n;
      let same = true;
      for (let i = 0; i < this.n && same; i++) same = this.tuples[base + i] === ix[at + i];
      if (same) return -1;
      s = (s + 1) & mask;
    }
  }

  has(ix: ArrayLike<number>): boolean {
    return this.slotOf(ix, 0) < 0;
  }

  /** Enters a tuple never entered before (`has` = false). */
  push(ix: ArrayLike<number>, key: number, tie: number) {
    const node = this.key.length;
    if (2 * (node + 1) > this.table.length) {
      this.table = new Int32Array(this.table.length * 2);
      for (let k = 0; k < node; k++) this.table[this.slotOf(this.tuples, k * this.n)] = k + 1;
    }
    this.table[this.slotOf(ix, 0)] = node + 1;
    for (let i = 0; i < this.n; i++) this.tuples.push(ix[i]);
    this.key.push(key);
    this.tie.push(tie);
    const h = this.heap;
    let i = h.length;
    h.push(node);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(node, h[p])) break;
      h[i] = h[p];
      i = p;
    }
    h[i] = node;
  }

  private less(a: number, b: number): boolean {
    if (this.key[a] !== this.key[b]) return this.key[a] < this.key[b];
    if (this.tie[a] !== this.tie[b]) return this.tie[a] < this.tie[b];
    for (let i = 0; i < this.n; i++) {
      const x = this.tuples[a * this.n + i];
      const y = this.tuples[b * this.n + i];
      if (x !== y) return x < y;
    }
    return false;
  }

  /** Removes the first tuple, written into `out`; returns its key, or NaN when empty. */
  pop(out: number[]): number {
    const h = this.heap;
    if (!h.length) return NaN;
    const top = h[0];
    const last = h.pop()!;
    if (h.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= h.length) break;
        if (c + 1 < h.length && this.less(h[c + 1], h[c])) c++;
        if (!this.less(h[c], last)) break;
        h[i] = h[c];
        i = c;
      }
      h[i] = last;
    }
    for (let i = 0; i < this.n; i++) out[i] = this.tuples[top * this.n + i];
    return this.key[top];
  }
}

/** What an upper print does to a lower one, by candidate indices: measured once. */
class PairTable {
  private keys = new Int32Array(512).fill(-1);
  private values = new Float64Array(256);
  private count = 0;

  /** The stored value, or NaN. */
  get(a: number, b: number): number {
    const mask = this.values.length - 1;
    for (let s = hash2(a, b) & mask; ; s = (s + 1) & mask) {
      if (this.keys[2 * s] < 0) return NaN;
      if (this.keys[2 * s] === a && this.keys[2 * s + 1] === b) return this.values[s];
    }
  }

  set(a: number, b: number, v: number) {
    if (2 * ++this.count > this.values.length) {
      const { keys, values } = this;
      this.keys = new Int32Array(keys.length * 2).fill(-1);
      this.values = new Float64Array(values.length * 2);
      for (let s = 0; s < values.length; s++) if (keys[2 * s] >= 0) this.write(keys[2 * s], keys[2 * s + 1], values[s]);
    }
    this.write(a, b, v);
  }

  private write(a: number, b: number, v: number) {
    const mask = this.values.length - 1;
    let s = hash2(a, b) & mask;
    while (this.keys[2 * s] >= 0) s = (s + 1) & mask;
    this.keys[2 * s] = a;
    this.keys[2 * s + 1] = b;
    this.values[s] = v;
  }
}

const hash2 = (a: number, b: number) => {
  const h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b);
  return h ^ (h >>> 13);
};

/** Verdict on a lower print: apart from its covers, sound, or its deficit (> 0). */
const APART = -1;
const SOUND = 0;
/**
 * Margins past which a failure is CERTAIN whatever else lies above: more
 * paper only hides more, and no rounding of the union of covers reaches them.
 */
const CERTAIN = { share: 1e-9, area: 1e-3 };

// ── Group session: valid joint candidates in rank order ─────────────────

export interface GroupSessionOptions<L = PolaroidLayout> {
  profile?: AlbumSolverProfile<L>;
  /** Already placed prints of the preceding group (below the incoming one). */
  context?: HardPrint[];
  /**
   * 13-B.14: sessions whose slots are alike (same place, shape, photograph and
   * rules, whatever their depth) read the same candidate stream.
   */
  streams?: { shared: Map<string, unknown>; keys: readonly string[] };
}

export class GroupSession<G extends Pick<AlbumGrammar, "slots"> = AlbumGrammar, L = PolaroidLayout> {
  private readonly streams: SlotStream<L>[];
  readonly profile: AlbumSolverProfile<L>;
  readonly context: HardPrint[];
  readonly minima: { photo: number; outer: number }[];
  private readonly queue: TupleQueue;
  private readonly found: GroupCandidate<L>[] = [];
  evaluated = 0;
  repairEvaluated = 0;
  repaired = false;
  exhausted = false;
  bestFailure: GroupFailure[] | null = null;
  private bestDeficit = Infinity;
  structuralStop: string | null = null;
  /** The structural STOP is a canvas one (no position inside 48 … 1622). */
  structuralCanvas = false;

  // Numeric view of the prints: the context's first, then the group's.
  private readonly contextPolygons: Coords;
  /** Per print: the prints above it, in the order of the prints. */
  private readonly above: number[][];
  private readonly printMinima: { photo: number; outer: number }[];
  private readonly pairs: (PairTable | undefined)[] = [];
  private readonly coverPolygons: Coords[] = [];
  private readonly coverAt = new Int32Array(MAX_COVERS);
  /** Set by `measure`: the last failure cannot be mended by moving another print. */
  private certain = false;

  constructor(
    readonly grammar: G,
    readonly sources: readonly PhotoSource[],
    readonly first: boolean,
    options: GroupSessionOptions<L> = {},
  ) {
    this.profile = options.profile ?? (DESKTOP_ALBUM_SOLVER_PROFILE as unknown as AlbumSolverProfile<L>);
    this.context = options.context ?? [];
    this.minima = this.profile.minima(grammar.slots);
    this.streams = grammar.slots.map((v, i) => {
      const key = options.streams?.keys[i];
      const known = key === undefined ? undefined : (options.streams!.shared.get(key) as SlotStream<L> | undefined);
      const stream = known ?? new SlotStream<L>(v, sources[i], first, this.profile, i);
      if (key !== undefined && !known) options.streams!.shared.set(key, stream);
      return stream;
    });
    this.queue = new TupleQueue(grammar.slots.length);
    this.contextPolygons = new Float64Array(STRIDE * this.context.length);
    this.context.forEach((p, i) => {
      writeQuad(this.contextPolygons, STRIDE * i, p.outer);
      writeQuad(this.contextPolygons, STRIDE * i + 8, p.photo);
      writeBox(this.contextPolygons, STRIDE * i);
    });
    const z = [...this.context.map((p) => p.z), ...grammar.slots.map((v) => v.zIndex)];
    if (z.length > MAX_COVERS) throw new Error("album-group-solver: too many prints in one group");
    this.above = z.map((zt) => z.flatMap((zo, o) => (zo > zt ? [o] : [])));
    this.printMinima = [...this.context.map((p) => p.minima), ...this.minima];
    for (let i = 0; i < this.streams.length; i++) {
      if (!this.streams[i].at(0)) {
        const r = this.streams[i].rejected;
        this.structuralStop = `${grammar.slots[i].slotId} : aucune position valide seule (canvas ${r.canvas}, zone haute ${r.topZone}${r.size ? `, taille ${r.size}` : ""}${r.zone ? `, zone interdite ${r.zone}` : ""})`;
        this.structuralCanvas = r.canvas > 0 && r.topZone === 0;
        this.exhausted = true;
        return;
      }
    }
    this.push(grammar.slots.map(() => 0));
  }

  private push(ix: number[]) {
    if (ix.some((k, i) => !this.streams[i].at(k))) return;
    if (this.queue.has(ix)) return;
    let tie = 0;
    for (let i = 0; i < ix.length; i++) tie -= this.streams[i].scales[this.streams[i].valid[ix[i]].si];
    this.queue.push(ix, this.costOf(ix), tie);
  }

  /** Rank key of valid candidates: tier first, then the summed witness distance. */
  private costOf(ix: number[]) {
    let s = 0;
    for (let i = 0; i < ix.length; i++) {
      const c = this.streams[i].valid[ix[i]];
      s = s + c.tier * TIER + c.cost;
    }
    return s;
  }

  private placements(ix: number[]): GroupPlacement<L>[] {
    return ix.map((k, i) => {
      const c = this.streams[i].at(k)!;
      const shape = this.streams[i].shape(c.si);
      return { slotIndex: i, shape, d: c.d, outer: add(shape.outer0, c.d), photo: add(shape.photo0, c.d), tier: c.tier, cost: c.cost };
    });
  }

  hardPrints(pl: GroupPlacement<L>[]): HardPrint[] {
    return pl.map((p, i) => ({ id: this.grammar.slots[i].slotId, z: this.grammar.slots[i].zIndex, outer: p.outer, photo: p.photo, minima: this.minima[i] }));
  }

  /** The preceding group's prints first (targets too), then the group's. */
  private withContext(hp: HardPrint[]) {
    return this.context.length ? [...this.context, ...hp] : hp;
  }

  private accept(pl: GroupPlacement<L>[]) {
    const ys = pl.flatMap((p) => p.outer.map((q) => q.y));
    this.found.push({ rank: this.found.length, placements: pl, cost: pl.reduce((s, p) => s + p.cost, 0), visualTop: Math.min(...ys), visualBottom: Math.max(...ys) });
  }

  private polygonsOf(print: number) {
    const c = this.context.length;
    return print < c ? this.contextPolygons : this.streams[print - c].polygons;
  }

  /** Candidate index of a print in a joint candidate (a context print has one position). */
  private indexOf(print: number, ix: number[]) {
    const c = this.context.length;
    return print < c ? print : ix[print - c];
  }

  /** The hard rules of `hardFailures` on one lower print: `SOUND`, or its deficit. */
  private measure(t: number, kt: number, covers: number): number {
    const p = this.polygonsOf(t);
    const at = kt * STRIDE;
    const min = this.printMinima[t];
    const { hitTargetPx: need, minVisibleOuterArea } = this.profile;
    let deficit = 0;
    this.certain = false;
    const vp = visibleShare(p, at + 8, this.coverPolygons, this.coverAt, covers);
    if (vp < min.photo - EPS) {
      deficit += Math.max(0, (min.photo - vp) / (min.photo || 1));
      this.certain ||= vp < min.photo - EPS - CERTAIN.share;
    }
    const vo = visibleShare(p, at, this.coverPolygons, this.coverAt, covers);
    if (vo < min.outer - EPS) {
      deficit += Math.max(0, (min.outer - vo) / (min.outer || 1));
      this.certain ||= vo < min.outer - EPS - CERTAIN.share;
    }
    if (minVisibleOuterArea !== undefined) {
      const va = vo * quadArea(p, at);
      if (va < minVisibleOuterArea - EPS) {
        deficit += Math.max(0, (minVisibleOuterArea - va) / (minVisibleOuterArea || 1));
        this.certain ||= va < minVisibleOuterArea - EPS - CERTAIN.area;
      }
    }
    if (deficit === SOUND && !squareFits(p, at, this.coverPolygons, this.coverAt, covers, need)) {
      deficit = 1;
      this.certain = true;
    }
    return deficit;
  }

  /** Verdict on print `t` under print `o` alone (`APART`, `SOUND`, deficit; a certain failure is stored + 1000). */
  private under(t: number, kt: number, o: number, ko: number): number {
    const p = this.polygonsOf(t);
    const q = this.polygonsOf(o);
    const a = kt * STRIDE;
    const b = ko * STRIDE;
    if (p[a + 18] < q[b + 16] || q[b + 18] < p[a + 16] || p[a + 19] < q[b + 17] || q[b + 19] < p[a + 17]) return APART;
    const table = (this.pairs[t * MAX_COVERS + o] ??= new PairTable());
    let v = table.get(kt, ko);
    if (Number.isNaN(v)) {
      if (quadOverlap(p, a, q, b) <= EPS) v = APART;
      else {
        this.coverPolygons[0] = q;
        this.coverAt[0] = b;
        v = this.measure(t, kt, 1);
        if (v > SOUND && this.certain) v += TIER;
      }
      table.set(kt, ko, v);
    }
    return v;
  }

  /**
   * `hardFailures(all, all, stopAtFirst)` on a joint candidate, as a number:
   * `SOUND`, or the deficit of the first failing print.
   */
  private verdict(ix: number[]): number {
    for (let t = 0; t < this.above.length; t++) {
      const kt = this.indexOf(t, ix);
      let alone = SOUND;
      let covers = 0;
      let firstCover = -1;
      for (const o of this.above[t]) {
        const v = this.under(t, kt, o, this.indexOf(o, ix));
        if (v === APART) continue;
        alone = v;
        if (covers++ === 0) firstCover = o;
      }
      if (!covers) continue;
      if (covers > 1) {
        // Several covers at once: the union is measured, exactly as before.
        let n = 0;
        for (const o of this.above[t]) {
          if (o < firstCover) continue;
          const ko = this.indexOf(o, ix);
          if (this.under(t, kt, o, ko) === APART) continue;
          multiCovers[n] = this.polygonsOf(o);
          multiAt[n++] = ko * STRIDE;
        }
        for (let i = 0; i < n; i++) {
          this.coverPolygons[i] = multiCovers[i];
          this.coverAt[i] = multiAt[i];
        }
        alone = this.measure(t, kt, n);
      }
      if (alone > SOUND) return alone >= TIER ? alone - TIER : alone;
    }
    return SOUND;
  }

  /** Do two prints that do not move already break a rule for certain? Then nothing the others do can mend it. */
  private brokenWithout(movers: readonly number[]): boolean {
    const c = this.context.length;
    const moves = (print: number) => print >= c && movers.includes(print - c);
    return this.above.some((covers, t) => !moves(t) && covers.some((o) => !moves(o) && this.under(t, t < c ? t : 0, o, o < c ? o : 0) >= TIER));
  }

  /**
   * The V2 local repair, after the joint budget and only if no candidate was
   * found: every other slot stays at its closest valid candidate; the
   * failing slot and the slots above it move — one at a time, then two at a
   * time — in increasing witness distance. Same hard rules, same ranking
   * (V1.1: the seam never asks for another local solution — README §4.4-6).
   */
  private localRepair() {
    const repairBudget = this.profile.repairBudget ?? REPAIR_BUDGET;
    if (!this.bestFailure) return;
    const slots = this.grammar.slots;
    const failing = [...new Set(this.bestFailure.map((f) => slots.findIndex((s) => s.slotId === f.slotId)))].filter((i) => i >= 0);
    const movers = new Set<number>();
    // A context print (preceding group) failing: any incoming print may be the cover.
    if (this.bestFailure.some((f) => !slots.some((s) => s.slotId === f.slotId))) slots.forEach((_, j) => movers.add(j));
    for (const i of failing) {
      movers.add(i);
      slots.forEach((s, j) => {
        if (s.zIndex > slots[i].zIndex) movers.add(j);
      });
    }
    const list = [...movers].sort((a, b) => a - b);
    const valid = (ix: number[]) => {
      this.repairEvaluated++;
      return this.verdict(ix) === SOUND;
    };
    // The V2 repair, verbatim: first valid per mover (cheapest), pruned by
    // the best cost found so far; the single cheapest composition wins.
    let best: { cost: number; ix: number[] } | null = null;
    const ix = slots.map(() => 0);
    for (const i of list) {
      if (this.brokenWithout([i])) continue;
      for (let k = 1; k < repairBudget && this.streams[i].at(k); k++) {
        ix[i] = k;
        const c = this.costOf(ix);
        if (best && c >= best.cost - 1e-12) break;
        if (valid(ix)) {
          best = { cost: c, ix: [...ix] };
          break;
        }
      }
      ix[i] = 0;
    }
    const pair = [0, 0];
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const [i, j] = [list[a], list[b]];
        if (this.brokenWithout([i, j])) continue;
        const queue = new TupleQueue(2);
        const push = (ki: number, kj: number) => {
          if (!this.streams[i].at(ki) || !this.streams[j].at(kj)) return;
          pair[0] = ki;
          pair[1] = kj;
          if (queue.has(pair)) return;
          ix[i] = ki;
          ix[j] = kj;
          queue.push(pair, this.costOf(ix), 0);
        };
        push(0, 0);
        const at = [0, 0];
        for (let n = 0; n < repairBudget && queue.size; n++) {
          const c = queue.pop(at);
          if (best && c >= best.cost - 1e-12) break;
          const [ki, kj] = at;
          ix[i] = ki;
          ix[j] = kj;
          if (valid(ix)) {
            best = { cost: c, ix: [...ix] };
            break;
          }
          push(ki + 1, kj);
          push(ki, kj + 1);
        }
        ix[i] = 0;
        ix[j] = 0;
      }
    }
    if (best) {
      this.repaired = true;
      this.accept(this.placements(best.ix));
    }
  }

  /** Valid candidate #k in rank order (computed lazily), or null. */
  candidate(k: number): GroupCandidate<L> | null {
    const ix = this.grammar.slots.map(() => 0);
    while (this.found.length <= k && !this.exhausted) {
      const top = !Number.isNaN(this.queue.pop(ix));
      if (!top || this.evaluated >= (this.profile.maxJoint ?? ALBUM_MAX_JOINT)) {
        this.exhausted = true;
        if (top && !this.found.length) this.localRepair();
        break;
      }
      this.evaluated++;
      for (let i = 0; i < ix.length; i++) {
        ix[i]++;
        this.push(ix);
        ix[i]--;
      }
      const deficit = this.verdict(ix);
      if (deficit > SOUND) {
        if (!this.bestFailure || deficit < this.bestDeficit) {
          const hp = this.withContext(this.hardPrints(this.placements(ix)));
          this.bestFailure = hardFailures(hp, hp, true, this.profile);
          this.bestDeficit = deficit;
        }
        continue;
      }
      this.accept(this.placements(ix));
    }
    return this.found[k] ?? null;
  }

  /** Witness-order fallback for QA rendering of a STOP (never a solution). */
  fallback(): GroupCandidate<L> {
    const pl = this.grammar.slots.map((v, i): GroupPlacement<L> => {
      const shape = buildShape(this.profile, v, this.sources[i], 1, i);
      return { slotIndex: i, shape, d: { x: 0, y: 0 }, outer: shape.outer0, photo: shape.photo0, tier: 0, cost: 0 };
    });
    const ys = pl.flatMap((p) => p.outer.map((q) => q.y));
    return { rank: -1, placements: pl, cost: pl.reduce((s, p) => s + p.cost, 0), visualTop: Math.min(...ys), visualBottom: Math.max(...ys) };
  }
}

const multiCovers: Coords[] = [];
const multiAt = new Int32Array(MAX_COVERS);
