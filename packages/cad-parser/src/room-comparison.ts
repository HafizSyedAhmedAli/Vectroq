// Stage 3c-2c S2b-1a: an independent, pure comparison of two sets of detected rooms.
//
// It exists for DIAGNOSTICS only (shadow mode). It never changes a room, never decides which
// result is used, and every threshold below is a PROVISIONAL diagnostic threshold, not a
// construction-accuracy guarantee.
//
// What a room is here. The room-grid detector returns `Room.shapes`: one axis-aligned
// rectangle (4 corner points) per grid cell of the room. Two results come from DIFFERENT grids
// (legacy 0.01 ft lines vs canonical lines), so their cells do not line up. Overlap is
// therefore computed exactly on the union of both grids' lines (coordinate compression): every
// compressed cell has at most one legacy owner and one canonical owner, so the intersection
// area of every (legacy room, canonical room) pair is a plain sum. Memory is bounded by the
// compressed cell count (`maxCompressedCells`); above it the comparison fails with
// COMPARISON_OVER_BUDGET instead of allocating.
//
// ONE-TO-ONE MATCHING is greedy: candidate pairs (IoU >= threshold) are taken best-first with a
// total, input-order-independent tie break. Greedy is NOT globally optimal in general (see the
// counterexample in room-comparison.test.ts), but when the IoU threshold is above 0.5 it IS
// exact: two disjoint rooms cannot both overlap one room with IoU > 0.5 (their intersections
// would sum to more than that room's area), so the candidate graph is already a matching and
// there is nothing to choose between. With the default 0.9 greedy is therefore sufficient; it
// stops being optimal only if a caller lowers the threshold to 0.5 or below.
//
// SPLIT / MERGE are read from the overlap graph, independently of the matching: an edge is
// "material" when the overlap is at least `materialOverlap` of BOTH rooms. A legacy room with
// two or more material edges is a split candidate; a canonical room with two or more is a
// merge candidate. Unmatched rooms are then classified (missing / new / split / merged /
// boundary change) from the same graph, never by "unmatched" alone.
import type { Room } from "@vectroq/shared-types";

/** Provisional diagnostic thresholds. Not construction-accuracy guarantees. */
export interface RoomComparisonOptions {
  /** Pair is a one-to-one match when IoU >= this. Default 0.9. Must be in (0, 1]. */
  iouThreshold?: number;
  /** Matched pair is "within tolerance" when centroid distance <= this (ft). Default 0.05. */
  centroidToleranceFt?: number;
  /** ... and area difference <= max(areaRelTolerance * legacy area, areaAbsToleranceSqFt). Default 0.005. */
  areaRelTolerance?: number;
  /** Default 0.1 sq ft. */
  areaAbsToleranceSqFt?: number;
  /** A room under this area is a sliver: counted, never matched. Default 1 sq ft. */
  sliverAreaSqFt?: number;
  /** Overlap fraction of BOTH rooms that makes a graph edge material. Default 0.1. */
  materialOverlap?: number;
  /** Upper bound on the compressed grid. Default 1,000,000 cells. */
  maxCompressedCells?: number;
}

export const ROOM_COMPARISON_DEFAULTS = Object.freeze({
  iouThreshold: 0.9,
  centroidToleranceFt: 0.05,
  areaRelTolerance: 0.005,
  areaAbsToleranceSqFt: 0.1,
  sliverAreaSqFt: 1,
  materialOverlap: 0.1,
  maxCompressedCells: 1_000_000,
});

/** Detail lists never hold more than this many entries; the matching count is still exact. */
export const MAX_COMPARISON_DETAILS = 20;
/** At most this many parts are listed for one split / merge candidate. */
const MAX_PARTS = 5;
/** Float slack so a value exactly AT a threshold is accepted (>=, <=). */
const SLACK = 1e-12;

export interface RoomBrief {
  name: string;
  area: number;
  centroid: { x: number; y: number };
  /** [minX, minY, maxX, maxY] */
  bbox: [number, number, number, number];
}

export type UnmatchedLegacyKind = "MISSING" | "SPLIT" | "MERGED" | "CHANGED";
export type UnmatchedCanonicalKind = "NEW" | "SPLIT" | "MERGED" | "CHANGED";

export interface UnmatchedRoom<K extends string> {
  kind: K;
  room: RoomBrief;
}
export interface OverlapGroup {
  /** The one room that overlaps several rooms of the other side. */
  room: RoomBrief;
  /** How many rooms of the other side it materially overlaps. */
  partCount: number;
  /** The first (up to 5) of them, in deterministic room order. */
  parts: RoomBrief[];
}
export interface MatchedOutsideTolerance {
  legacy: RoomBrief;
  canonical: RoomBrief;
  iou: number;
  centroidDistanceFt: number;
  areaDeltaSqFt: number;
}
export interface LabelDifference {
  legacyName: string;
  canonicalName: string;
}

export interface RoomComparison {
  legacyRoomCount: number;
  canonicalRoomCount: number;
  roomCountDelta: number;
  legacyTotalArea: number;
  canonicalTotalArea: number;
  absoluteAreaDelta: number;
  /** null when the legacy total is 0 (a ratio is undefined). */
  relativeAreaDelta: number | null;
  matchedCount: number;
  matchedWithinTolerance: number;
  matchedOutsideTolerance: number;
  maxMatchedCentroidDistanceFt: number;
  maxMatchedAreaDeltaSqFt: number;
  /** Non-sliver rooms with no one-to-one partner. */
  unmatchedLegacyCount: number;
  unmatchedCanonicalCount: number;
  legacySliverCount: number;
  canonicalSliverCount: number;
  splitCandidateCount: number;
  mergeCandidateCount: number;
  missingCount: number;
  newCount: number;
  /** Unmatched rooms that overlap something but are neither split nor merge (boundary change). */
  changedLegacyCount: number;
  changedCanonicalCount: number;
  /** Matched pairs whose names differ. Auto-named ("Room 3") rooms are not compared. */
  labelDifferenceCount: number;
  // ---- bounded detail lists (at most MAX_COMPARISON_DETAILS entries each) ----
  unmatchedLegacy: UnmatchedRoom<UnmatchedLegacyKind>[];
  unmatchedCanonical: UnmatchedRoom<UnmatchedCanonicalKind>[];
  splitCandidates: OverlapGroup[];
  mergeCandidates: OverlapGroup[];
  slivers: { side: "LEGACY" | "CANONICAL"; room: RoomBrief }[];
  matchedOutsideToleranceDetails: MatchedOutsideTolerance[];
  labelDifferences: LabelDifference[];
  /** The thresholds actually used. */
  thresholds: Required<RoomComparisonOptions>;
}

export type RoomComparisonFailureReason =
  | "INVALID_OPTIONS"
  | "ROOMS_NOT_ARRAY"
  | "ROOM_MALFORMED"
  | "ROOM_SHAPES_MISSING"
  | "NON_FINITE_ROOM_GEOMETRY"
  | "SHAPE_NOT_RECTANGLE"
  | "COMPARISON_OVER_BUDGET";

export type RoomComparisonOutcome =
  | { ok: true; comparison: RoomComparison }
  | {
      ok: false;
      reason: RoomComparisonFailureReason;
      side: "LEGACY" | "CANONICAL" | null;
    };

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface PreparedRoom {
  name: string;
  area: number; // sum of rect areas (geometry), used for IoU
  reportedArea: number; // Room.area as supplied, used for totals
  cx: number;
  cy: number;
  bbox: [number, number, number, number];
  rects: Rect[];
}

class Bad extends Error {
  constructor(
    readonly reason: RoomComparisonFailureReason,
    readonly side: "LEGACY" | "CANONICAL" | null,
  ) {
    super(reason);
  }
}

const finite = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);
const le = (a: number, b: number) => a <= b + SLACK;
const ge = (a: number, b: number) => a >= b - SLACK;

function resolve(opts: RoomComparisonOptions | undefined) {
  const o = { ...ROOM_COMPARISON_DEFAULTS, ...(opts ?? {}) };
  const unit = (v: number) => finite(v) && v > 0 && v <= 1;
  const nonNeg = (v: number) => finite(v) && v >= 0;
  if (
    !unit(o.iouThreshold) ||
    !nonNeg(o.centroidToleranceFt) ||
    !nonNeg(o.areaRelTolerance) ||
    !nonNeg(o.areaAbsToleranceSqFt) ||
    !nonNeg(o.sliverAreaSqFt) ||
    !unit(o.materialOverlap) ||
    !Number.isSafeInteger(o.maxCompressedCells) ||
    o.maxCompressedCells < 1
  )
    throw new Bad("INVALID_OPTIONS", null);
  return o as Required<RoomComparisonOptions>;
}

function prepare(
  rooms: readonly Room[],
  side: "LEGACY" | "CANONICAL",
): PreparedRoom[] {
  if (!Array.isArray(rooms)) throw new Bad("ROOMS_NOT_ARRAY", side);
  const out: PreparedRoom[] = [];
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i] as Room | undefined;
    if (typeof r !== "object" || r === null)
      throw new Bad("ROOM_MALFORMED", side);
    if (!finite(r.area)) throw new Bad("NON_FINITE_ROOM_GEOMETRY", side);
    if (!Array.isArray(r.shapes) || r.shapes.length === 0)
      throw new Bad("ROOM_SHAPES_MISSING", side);
    const rects: Rect[] = [];
    let area = 0,
      mx = 0,
      my = 0;
    let bx0 = Infinity,
      by0 = Infinity,
      bx1 = -Infinity,
      by1 = -Infinity;
    for (const shape of r.shapes) {
      if (!Array.isArray(shape) || shape.length !== 4)
        throw new Bad("SHAPE_NOT_RECTANGLE", side);
      for (const p of shape)
        if (typeof p !== "object" || p === null || !finite(p.x) || !finite(p.y))
          throw new Bad("NON_FINITE_ROOM_GEOMETRY", side);
      const xs = shape.map((p) => p.x);
      const ys = shape.map((p) => p.y);
      const x0 = Math.min(...xs),
        x1 = Math.max(...xs),
        y0 = Math.min(...ys),
        y1 = Math.max(...ys);
      // a rectangle: every corner on a bounding-box corner, positive extent
      if (
        !(x1 > x0) ||
        !(y1 > y0) ||
        !shape.every(
          (p) => (p.x === x0 || p.x === x1) && (p.y === y0 || p.y === y1),
        )
      )
        throw new Bad("SHAPE_NOT_RECTANGLE", side);
      const a = (x1 - x0) * (y1 - y0);
      rects.push({ x0, y0, x1, y1 });
      area += a;
      mx += (a * (x0 + x1)) / 2;
      my += (a * (y0 + y1)) / 2;
      bx0 = Math.min(bx0, x0);
      by0 = Math.min(by0, y0);
      bx1 = Math.max(bx1, x1);
      by1 = Math.max(by1, y1);
    }
    out.push({
      name: typeof r.name === "string" ? r.name : "",
      area,
      reportedArea: r.area,
      cx: mx / area,
      cy: my / area,
      bbox: [bx0, by0, bx1, by1],
      rects,
    });
  }
  if (![...out].every((p) => finite(p.area) && finite(p.cx) && finite(p.cy)))
    throw new Bad("NON_FINITE_ROOM_GEOMETRY", side);
  // Input-order independent: sort by geometry, then name.
  return out.sort(
    (a, b) =>
      a.bbox[0] - b.bbox[0] ||
      a.bbox[1] - b.bbox[1] ||
      a.bbox[2] - b.bbox[2] ||
      a.bbox[3] - b.bbox[3] ||
      a.area - b.area ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}

const brief = (r: PreparedRoom): RoomBrief => ({
  name: r.name,
  area: r.area,
  centroid: { x: r.cx, y: r.cy },
  bbox: [...r.bbox],
});

const AUTO_NAME = /^Room \d+$/;

function lowerBound(arr: number[], v: number): number {
  let lo = 0,
    hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Compares two room lists. Pure: never mutates its inputs, never throws for bad input (a
 * structured failure is returned), keeps no reference to the inputs in the result.
 */
export function compareRooms(
  legacyRooms: readonly Room[],
  canonicalRooms: readonly Room[],
  options?: RoomComparisonOptions,
): RoomComparisonOutcome {
  try {
    return {
      ok: true,
      comparison: compare(legacyRooms, canonicalRooms, options),
    };
  } catch (e) {
    if (e instanceof Bad) return { ok: false, reason: e.reason, side: e.side };
    throw e;
  }
}

function compare(
  legacyRooms: readonly Room[],
  canonicalRooms: readonly Room[],
  options?: RoomComparisonOptions,
): RoomComparison {
  const th = resolve(options);
  const L = prepare(legacyRooms, "LEGACY");
  const C = prepare(canonicalRooms, "CANONICAL");

  // ---- exact pairwise intersection areas on the compressed grid ----
  const xsSet = new Set<number>(),
    ysSet = new Set<number>();
  for (const r of [...L, ...C])
    for (const q of r.rects) {
      xsSet.add(q.x0);
      xsSet.add(q.x1);
      ysSet.add(q.y0);
      ysSet.add(q.y1);
    }
  const xs = [...xsSet].sort((a, b) => a - b);
  const ys = [...ysSet].sort((a, b) => a - b);
  const nx = Math.max(xs.length - 1, 0),
    ny = Math.max(ys.length - 1, 0);
  const inter = new Map<number, number>();
  if (L.length > 0 && C.length > 0 && nx > 0 && ny > 0) {
    if (nx * ny > th.maxCompressedCells)
      throw new Bad("COMPARISON_OVER_BUDGET", null);
    const ownL = new Int32Array(nx * ny).fill(-1);
    const ownC = new Int32Array(nx * ny).fill(-1);
    const fill = (own: Int32Array, rooms: PreparedRoom[]) =>
      rooms.forEach((r, id) => {
        for (const q of r.rects) {
          const i0 = lowerBound(xs, q.x0),
            i1 = lowerBound(xs, q.x1);
          const j0 = lowerBound(ys, q.y0),
            j1 = lowerBound(ys, q.y1);
          for (let j = j0; j < j1; j++)
            for (let i = i0; i < i1; i++) own[j * nx + i] = id;
        }
      });
    fill(ownL, L);
    fill(ownC, C);
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const l = ownL[j * nx + i],
          c = ownC[j * nx + i];
        if (l < 0 || c < 0) continue;
        const k = l * C.length + c;
        inter.set(
          k,
          (inter.get(k) ?? 0) + (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]),
        );
      }
  }

  const isSliver = (r: PreparedRoom) => r.area < th.sliverAreaSqFt - SLACK;
  const lSliver = L.map(isSliver),
    cSliver = C.map(isSliver);

  interface Edge {
    l: number;
    c: number;
    inter: number;
    iou: number;
    dist: number;
  }
  const edges: Edge[] = [];
  for (const [k, v] of inter) {
    const l = Math.floor(k / C.length),
      c = k - l * C.length;
    if (lSliver[l] || cSliver[c] || !(v > 0)) continue;
    edges.push({
      l,
      c,
      inter: v,
      iou: v / (L[l].area + C[c].area - v),
      dist: Math.hypot(L[l].cx - C[c].cx, L[l].cy - C[c].cy),
    });
  }
  edges.sort((a, b) => a.l - b.l || a.c - b.c); // deterministic base order

  // ---- greedy one-to-one matching, best IoU first ----
  const cand = edges
    .filter((e) => ge(e.iou, th.iouThreshold))
    .sort((a, b) => b.iou - a.iou || a.dist - b.dist || a.l - b.l || a.c - b.c);
  const lMate = new Array<number>(L.length).fill(-1);
  const cMate = new Array<number>(C.length).fill(-1);
  const pairs: Edge[] = [];
  for (const e of cand) {
    if (lMate[e.l] >= 0 || cMate[e.c] >= 0) continue;
    lMate[e.l] = e.c;
    cMate[e.c] = e.l;
    pairs.push(e);
  }
  pairs.sort((a, b) => a.l - b.l);

  // ---- overlap graph (independent of the matching) ----
  const material = edges.filter(
    (e) =>
      ge(e.inter / L[e.l].area, th.materialOverlap) &&
      ge(e.inter / C[e.c].area, th.materialOverlap),
  );
  const lEdges = new Map<number, number[]>(),
    cEdges = new Map<number, number[]>();
  for (const e of material) {
    (lEdges.get(e.l) ?? lEdges.set(e.l, []).get(e.l)!).push(e.c);
    (cEdges.get(e.c) ?? cEdges.set(e.c, []).get(e.c)!).push(e.l);
  }
  const group = (
    own: PreparedRoom[],
    other: PreparedRoom[],
    m: Map<number, number[]>,
  ): OverlapGroup[] =>
    [...m.entries()]
      .filter(([, v]) => v.length >= 2)
      .sort((a, b) => a[0] - b[0])
      .map(([i, v]) => ({
        room: brief(own[i]),
        partCount: v.length,
        parts: [...v]
          .sort((a, b) => a - b)
          .slice(0, MAX_PARTS)
          .map((k) => brief(other[k])),
      }));
  const splits = group(L, C, lEdges);
  const merges = group(C, L, cEdges);

  // ---- classify unmatched rooms from the graph ----
  const lDeg = (i: number) => lEdges.get(i)?.length ?? 0;
  const cDeg = (i: number) => cEdges.get(i)?.length ?? 0;
  const unmatchedLegacy: UnmatchedRoom<UnmatchedLegacyKind>[] = [];
  const unmatchedCanonical: UnmatchedRoom<UnmatchedCanonicalKind>[] = [];
  let missing = 0,
    added = 0,
    changedL = 0,
    changedC = 0,
    uL = 0,
    uC = 0;
  L.forEach((r, i) => {
    if (lSliver[i] || lMate[i] >= 0) return;
    uL++;
    let kind: UnmatchedLegacyKind;
    if (lDeg(i) >= 2) kind = "SPLIT";
    else if (lDeg(i) === 1 && cDeg(lEdges.get(i)![0]) >= 2) kind = "MERGED";
    else if (lDeg(i) === 1) kind = "CHANGED";
    else kind = "MISSING";
    if (kind === "MISSING") missing++;
    if (kind === "CHANGED") changedL++;
    if (unmatchedLegacy.length < MAX_COMPARISON_DETAILS)
      unmatchedLegacy.push({ kind, room: brief(r) });
  });
  C.forEach((r, i) => {
    if (cSliver[i] || cMate[i] >= 0) return;
    uC++;
    let kind: UnmatchedCanonicalKind;
    if (cDeg(i) >= 2) kind = "MERGED";
    else if (cDeg(i) === 1 && lDeg(cEdges.get(i)![0]) >= 2) kind = "SPLIT";
    else if (cDeg(i) === 1) kind = "CHANGED";
    else kind = "NEW";
    if (kind === "NEW") added++;
    if (kind === "CHANGED") changedC++;
    if (unmatchedCanonical.length < MAX_COMPARISON_DETAILS)
      unmatchedCanonical.push({ kind, room: brief(r) });
  });

  // ---- matched-pair quality and labels ----
  let within = 0,
    maxDist = 0,
    maxAreaDelta = 0,
    labelDiffs = 0;
  const outside: MatchedOutsideTolerance[] = [];
  const labelDifferences: LabelDifference[] = [];
  for (const p of pairs) {
    const lr = L[p.l],
      cr = C[p.c];
    const dArea = cr.area - lr.area;
    const areaTol = Math.max(
      th.areaRelTolerance * lr.area,
      th.areaAbsToleranceSqFt,
    );
    maxDist = Math.max(maxDist, p.dist);
    maxAreaDelta = Math.max(maxAreaDelta, Math.abs(dArea));
    if (le(p.dist, th.centroidToleranceFt) && le(Math.abs(dArea), areaTol))
      within++;
    else if (outside.length < MAX_COMPARISON_DETAILS)
      outside.push({
        legacy: brief(lr),
        canonical: brief(cr),
        iou: p.iou,
        centroidDistanceFt: p.dist,
        areaDeltaSqFt: dArea,
      });
    if (
      !AUTO_NAME.test(lr.name) &&
      !AUTO_NAME.test(cr.name) &&
      lr.name !== cr.name
    ) {
      labelDiffs++;
      if (labelDifferences.length < MAX_COMPARISON_DETAILS)
        labelDifferences.push({ legacyName: lr.name, canonicalName: cr.name });
    }
  }

  const slivers: RoomComparison["slivers"] = [];
  const addSlivers = (
    side: "LEGACY" | "CANONICAL",
    rs: PreparedRoom[],
    f: boolean[],
  ) =>
    rs.forEach((r, i) => {
      if (f[i] && slivers.length < MAX_COMPARISON_DETAILS)
        slivers.push({ side, room: brief(r) });
    });
  addSlivers("LEGACY", L, lSliver);
  addSlivers("CANONICAL", C, cSliver);

  const sum = (rs: PreparedRoom[]) =>
    rs.reduce((a, r) => a + r.reportedArea, 0);
  const lTot = sum(L),
    cTot = sum(C);
  const abs = Math.abs(cTot - lTot);
  return {
    legacyRoomCount: L.length,
    canonicalRoomCount: C.length,
    roomCountDelta: C.length - L.length,
    legacyTotalArea: lTot,
    canonicalTotalArea: cTot,
    absoluteAreaDelta: abs,
    relativeAreaDelta: lTot > 0 ? abs / lTot : null,
    matchedCount: pairs.length,
    matchedWithinTolerance: within,
    matchedOutsideTolerance: pairs.length - within,
    maxMatchedCentroidDistanceFt: maxDist,
    maxMatchedAreaDeltaSqFt: maxAreaDelta,
    unmatchedLegacyCount: uL,
    unmatchedCanonicalCount: uC,
    legacySliverCount: lSliver.filter(Boolean).length,
    canonicalSliverCount: cSliver.filter(Boolean).length,
    splitCandidateCount: splits.length,
    mergeCandidateCount: merges.length,
    missingCount: missing,
    newCount: added,
    changedLegacyCount: changedL,
    changedCanonicalCount: changedC,
    labelDifferenceCount: labelDiffs,
    unmatchedLegacy,
    unmatchedCanonical,
    splitCandidates: splits.slice(0, MAX_COMPARISON_DETAILS),
    mergeCandidates: merges.slice(0, MAX_COMPARISON_DETAILS),
    slivers,
    matchedOutsideToleranceDetails: outside,
    labelDifferences,
    thresholds: th,
  };
}
