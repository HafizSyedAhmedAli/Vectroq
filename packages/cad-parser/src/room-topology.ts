// packages/cad-parser/src/room-topology.ts
//
// Phase 2 Stage 3c-1: opt-in junction snapping for Mode B ROOM DETECTION ONLY.
//
// The planner takes the legacy segments (never mutated), the Stage 3c-0 topology
// ledger and the labels, and returns the rooms. It builds a separate candidate
// copy of the segments in which eligible endpoints are extended onto the wall
// they nearly touch, detects rooms on that copy, and returns them only when no
// NEWLY created room is "thin". Otherwise the decisions responsible are rolled
// back and the result is verified again. Whenever it cannot reach a verified
// result it returns the complete as-drawn rooms. Physical walls, opening hosts
// and the segments themselves are never touched here.
//
// Two resource limits stay conceptually separate:
//   * the Stage 3c-1a HARD guard (MAX_ROOM_GRID_CELLS): enforced by the as-drawn
//     room detection that always runs first; exceeding it throws, as before.
//   * the SNAPPING budget (10,000 cells): above it snapping is skipped (as-drawn
//     plan) or the candidate is rejected; the as-drawn rooms are kept. It never
//     produces an empty room list.
//
// PROVISIONAL values (T = 1.25 ft, 4 rollback iterations, 10,000 cells) are
// calibration points, not validated on a real-plan corpus. The thin-room test
// cannot tell a wall cavity from a legitimate narrow room of identical shape.

import type { Room } from "@vectroq/shared-types";
import {
  roomsFromWallSegments,
  isAxisAligned,
  type Label,
  type Seg,
} from "./line-plan";
import { key, legacyQuantizer, roomGridSize } from "./room-grid";

// Stage 3c-2c S2b-0 -- QUANTIZER SEAM (junction snapping stays on the legacy lattice).
// Every coordinate comparison in this file uses the legacy 0.01 ft `key`: straddle and
// extension checks (keyed extension, isH/isV), the room-shape / coverage helpers that match
// a wall to a grid line, and the ledger matching. They are NOT parameterised, because a
// snap decision made on one lattice and verified on another could accept a snap the grid
// does not honour. So the two grid calls the planner makes (room detection and
// roomGridSize) are pinned to `legacyQuantizer` EXPLICITLY below: the planner and the grid
// cannot differ within one snapping operation, and a future caller-supplied quantizer on
// RoomDetectionOptions cannot reach this path by accident.
// S2b-3 will need to thread ONE quantizer through: keyedExtension / straddle helpers
// (key at the "NO_KEYED_EXTENSION" check and isH/isV), the room-rect coverage helpers
// that call key() on span ends, and these four grid calls. Until then: legacy only.
import type { EndpointDecision, TopologyLedger } from "./topology";

export const ROOM_TOPOLOGY_DEFAULTS = {
  /** ft. A newly created room that cannot hold a square of this side is thin. */
  thinRoomFt: 1.25,
  /** Cells. Separate from, and far below, the Stage 3c-1a hard guard. */
  snapGridBudgetCells: 10_000,
  /** Maximum rollback rounds before falling back to the as-drawn rooms. */
  maxRollbackIterations: 4,
} as const;

export interface RoomTopologyConfig {
  thinRoomFt?: number;
  snapGridBudgetCells?: number;
  maxRollbackIterations?: number;
  /** Stage 3c-1a hard guard, forwarded to every room detection. */
  maxRoomGridCells?: number;
}

export type RoomTopologyStatus =
  /** Candidate verified (possibly after rollbacks) and returned. */
  | "APPLIED"
  | "UNTRUSTED_UNIT"
  | "NO_TOPOLOGY"
  | "LEDGER_MISMATCH"
  | "NOT_AXIS_ALIGNED"
  | "NO_ELIGIBLE_SNAPS"
  | "AS_DRAWN_OVER_BUDGET"
  | "CANDIDATE_OVER_BUDGET"
  /** Every snap was rolled back; the rooms are the as-drawn rooms. */
  | "ALL_ROLLED_BACK"
  | "FALLBACK_ITERATION_CAP"
  | "FALLBACK_ATTRIBUTION"
  | "FALLBACK_SHAPE";

export type SnapRejectReason =
  | "NOT_JUNCTION_NODE"
  | "NOT_AXIS_ALIGNED"
  | "KEY_STRADDLE"
  | "AMBIGUOUS_TARGET"
  | "COLLINEAR_PRESENT"
  | "TARGET_NOT_PERPENDICULAR"
  | "SHORT_TARGET"
  | "OVERSHOOT_NOT_TRIMMED"
  | "NO_KEYED_EXTENSION"
  | "ALIAS_AMBIGUOUS";

export interface SnapDecisionRef {
  /** Index into ledger.decisions (= seg * 2 + end). */
  decision: number;
  seg: number;
  end: 0 | 1;
}

export interface AppliedSnap extends SnapDecisionRef {
  nodeId: number;
  kind: "L" | "T";
  /** Topology segment index of the wall the end is extended onto. */
  target: number;
  /** Gap closed (ft). */
  gapFt: number;
  /** The coordinate of the moved end along its own axis: from -> to. */
  from: number;
  to: number;
  /** Where this decision traces back to. */
  provenance: {
    rawIndices: number[];
    entityIndices: number[];
    wallIndices: number[];
    wallIds: string[];
  };
}

export interface RolledBackSnap extends SnapDecisionRef {
  /** 1-based rollback round that removed it. */
  round: number;
  /**
   * THIN_ROOM: its extension borders a newly created thin room.
   * MUTUAL_PARTNER: it was not blamed itself but is the mutual L partner of a
   * decision that was, and the two are rolled back together (all or none).
   */
  reason: "THIN_ROOM" | "MUTUAL_PARTNER";
}

export interface RoomTopologyResult {
  rooms: Room[];
  status: RoomTopologyStatus;
  /** Snaps whose extension is part of the returned rooms. Empty unless APPLIED. */
  applied: AppliedSnap[];
  /** Eligible unique decisions that were not snapped, with the reason. */
  skipped: (SnapDecisionRef & { reason: SnapRejectReason })[];
  rolledBack: RolledBackSnap[];
  /** Rollback rounds performed. */
  rounds: number;
  budget: {
    limit: number;
    asDrawnCells: number;
    candidateCells?: number;
  };
}

export interface RoomTopologyInput {
  unitTrusted: boolean;
}

// ---------------------------------------------------------------- helpers

const AXIS_TOL = 0.01; // same as topology.ts / the room grid's EPS
const isH = (s: Seg) =>
  Math.abs(s.y2 - s.y1) <= AXIS_TOL && Math.abs(s.x2 - s.x1) > AXIS_TOL;
const isV = (s: Seg) =>
  Math.abs(s.x2 - s.x1) <= AXIS_TOL && Math.abs(s.y2 - s.y1) > AXIS_TOL;
/** Both ends of the wall's cross-axis coordinate round to the same grid line. */
const straddles = (s: Seg) =>
  isH(s) ? key(s.y1) !== key(s.y2) : key(s.x1) !== key(s.x2);
const lenOf = (s: Seg) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

function resolveConfig(cfg: RoomTopologyConfig) {
  const thin = cfg.thinRoomFt ?? ROOM_TOPOLOGY_DEFAULTS.thinRoomFt;
  const budget =
    cfg.snapGridBudgetCells ?? ROOM_TOPOLOGY_DEFAULTS.snapGridBudgetCells;
  const iters =
    cfg.maxRollbackIterations ?? ROOM_TOPOLOGY_DEFAULTS.maxRollbackIterations;
  if (!Number.isFinite(thin) || thin <= 0)
    throw new RangeError(`thinRoomFt must be a positive number, got ${thin}`);
  if (!Number.isSafeInteger(budget) || budget < 1)
    throw new RangeError(
      `snapGridBudgetCells must be a positive safe integer, got ${budget}`,
    );
  if (!Number.isSafeInteger(iters) || iters < 0)
    throw new RangeError(
      `maxRollbackIterations must be a non-negative integer, got ${iters}`,
    );
  return {
    thin,
    budget,
    iters,
    hardLimit: cfg.maxRoomGridCells,
  };
}

// --------------------------------------------------------- eligibility

interface Snap extends SnapDecisionRef {
  nodeId: number;
  kind: "L" | "T";
  target: number;
  gapFt: number;
  horizontal: boolean;
  /** Raw coordinate of the moved end along its axis, and where it goes. */
  from: number;
  to: number;
  /** Cross-axis line of the moved segment (raw). */
  line: number;
}

function maxAliasOffset(ledger: TopologyLedger, seg: number): number {
  let m = 0;
  for (const a of ledger.provenance.legacy[seg]?.aliasOffsets ?? [])
    if (Number.isFinite(a.offsetFt)) m = Math.max(m, a.offsetFt);
    else return Number.POSITIVE_INFINITY;
  return m;
}

/**
 * Decides which unique decisions may be snapped. Pure; never mutates its inputs.
 *
 * ALIAS STABILITY. dedupeWithAliases keeps the FIRST of several near-duplicate
 * lines (same 0.01 ft rounding buckets) as the representative, so which one
 * represents the group depends on input order. A representative that differs
 * from another member by up to `m` (the largest recorded alias offset) can move
 * a gap by up to m on each of the two segments involved. When a gap is that
 * close to the snapping tolerance its eligibility is decided by input order, so
 * the decision is rejected rather than taken from whichever alias came first.
 * The same margin guards the other tolerance-dependent facts of a decision (the
 * sign of the extension, "a second wall is also in tolerance", the short-target
 * length). Because one decision's state can drive its mutual partner's, the
 * rejection is propagated across partner pairs.
 */
function selectSnaps(
  legacy: readonly Seg[],
  ledger: TopologyLedger,
): {
  snaps: Snap[];
  skipped: RoomTopologyResult["skipped"];
  /** decision -> the decisions it is a mutual L partner of (direct pairs only). */
  partners: Map<number, Set<number>>;
} {
  const D = ledger.decisions;
  const tol = ledger.config.connectionToleranceFt;
  const e = ledger.config.epsilon;
  const shortFt = ledger.config.shortSegmentFt;
  const off = legacy.map((_, i) => maxAliasOffset(ledger, i));
  const idx = (seg: number, end: 0 | 1) => seg * 2 + end;

  const usable = (k: number) => {
    const d = D[k];
    return d.state === "unique";
  };

  // ---- alias-unsafe decisions, then closure over mutual-partner pairs.
  const unsafe = new Set<number>();
  const links: [number, number][] = [];
  D.forEach((d, k) => {
    if (!usable(k)) return;
    for (const c of d.candidates) {
      const unc = off[d.seg] + off[c.target];
      if (!(unc > 0)) continue;
      if (!Number.isFinite(unc)) {
        unsafe.add(k);
        break;
      }
      const t = legacy[c.target];
      const near =
        Math.abs(c.total - tol) <= unc + e ||
        (c.kind !== "COLLINEAR" && c.extension <= unc + e) ||
        (c.total <= tol + unc + e &&
          Math.abs(lenOf(t) - shortFt) <= 2 * unc + e);
      if (near) {
        unsafe.add(k);
        break;
      }
    }
    const used = d.candidates.filter(
      (c) => c.inTolerance && c.kind !== "COLLINEAR",
    );
    for (const c of used) {
      if (c.kind !== "L" || c.slack <= e) continue;
      const t = legacy[c.target];
      const d0 = Math.hypot(t.x1 - c.point.x, t.y1 - c.point.y);
      const d1 = Math.hypot(t.x2 - c.point.x, t.y2 - c.point.y);
      links.push([k, idx(c.target, d0 <= d1 ? 0 : 1)]);
    }
  });
  for (let changed = true; changed;) {
    changed = false;
    for (const [a, b] of links) {
      if (unsafe.has(a) !== unsafe.has(b)) {
        unsafe.add(a);
        unsafe.add(b);
        changed = true;
      }
    }
  }

  const snaps: Snap[] = [];
  const skipped: RoomTopologyResult["skipped"] = [];
  const skip = (k: number, reason: SnapRejectReason) =>
    skipped.push({
      decision: k,
      seg: D[k].seg,
      end: D[k].end,
      reason,
    });

  D.forEach((d: EndpointDecision, k) => {
    if (!usable(k)) return; // not unique: ambiguous, report-only, isolated, satisfied
    const node = d.nodeId === undefined ? undefined : ledger.nodes[d.nodeId];
    if (!node || node.kind !== "junction") return skip(k, "NOT_JUNCTION_NODE");
    const src = legacy[d.seg];
    if (!(isH(src) || isV(src))) return skip(k, "NOT_AXIS_ALIGNED");
    if (straddles(src)) return skip(k, "KEY_STRADDLE");

    const inTol = d.candidates.filter((c) => c.inTolerance);
    if (inTol.some((c) => c.kind === "COLLINEAR"))
      return skip(k, "COLLINEAR_PRESENT");
    const junction = inTol.filter((c) => c.kind !== "COLLINEAR");
    if (junction.length !== 1) return skip(k, "AMBIGUOUS_TARGET");
    if (
      d.candidates.some(
        (c) => c.reasons.includes("SHORT_TARGET") && c.total <= tol + e,
      )
    )
      return skip(k, "SHORT_TARGET");
    const c = junction[0];
    const tgt = legacy[c.target];
    if (!(isH(src) ? isV(tgt) : isH(tgt)))
      return skip(k, "TARGET_NOT_PERPENDICULAR");
    if (straddles(tgt)) return skip(k, "KEY_STRADDLE");
    if (lenOf(tgt) <= shortFt) return skip(k, "SHORT_TARGET");
    if (c.overshoot) return skip(k, "OVERSHOOT_NOT_TRIMMED");
    if (unsafe.has(k)) return skip(k, "ALIAS_AMBIGUOUS");

    const horizontal = isH(src);
    const from = horizontal
      ? d.end === 0
        ? src.x1
        : src.x2
      : d.end === 0
        ? src.y1
        : src.y2;
    // The wall's blocking line on the room grid is key(x1) (vertical) / key(y1) (horizontal).
    const to = horizontal ? tgt.x1 : tgt.y1;
    if (key(from) === key(to)) return skip(k, "NO_KEYED_EXTENSION");
    snaps.push({
      decision: k,
      seg: d.seg,
      end: d.end,
      nodeId: d.nodeId!,
      kind: c.kind as "L" | "T",
      target: c.target,
      gapFt: c.total,
      horizontal,
      from,
      to,
      line: horizontal ? src.y1 : src.x1,
    });
  });
  const partners = new Map<number, Set<number>>();
  const pair = (a: number, b: number) => {
    if (a === b) return;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ])
      (partners.get(x) ?? partners.set(x, new Set()).get(x)!).add(y);
  };
  for (const [a, b] of links) pair(a, b);
  return { snaps, skipped, partners };
}

function applySnaps(legacy: readonly Seg[], snaps: readonly Snap[]): Seg[] {
  const out = legacy.map((s) => ({ ...s }));
  for (const s of snaps) {
    const t = out[s.seg];
    if (s.horizontal) {
      if (s.end === 0) t.x1 = s.to;
      else t.x2 = s.to;
    } else if (s.end === 0) t.y1 = s.to;
    else t.y2 = s.to;
  }
  return out;
}

// ------------------------------------------------------- room geometry

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
const roomRects = (r: Room): Rect[] =>
  (r.shapes ?? []).map((s) => ({
    x0: s[0].x,
    y0: s[0].y,
    x1: s[2].x,
    y1: s[2].y,
  }));
const rectArea = (q: Rect) => (q.x1 - q.x0) * (q.y1 - q.y0);
const overlap = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
  Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

interface RoomInfo {
  room: Room;
  rects: Rect[];
  area: number;
  sig: string;
}
function info(room: Room): RoomInfo {
  const rects = roomRects(room);
  return {
    room,
    rects,
    area: rects.reduce((s, q) => s + rectArea(q), 0),
    sig: rects
      .map((q) => `${q.x0},${q.y0},${q.x1},${q.y1}`)
      .sort()
      .join(";"),
  };
}

/** Same region as a room that was already there (subdivision does not matter). */
function sameRegion(a: RoomInfo, b: RoomInfo): boolean {
  if (a.sig === b.sig) return true;
  if (Math.abs(a.area - b.area) > 1e-6 * Math.max(a.area, b.area, 1))
    return false;
  let inter = 0;
  for (const p of a.rects) for (const q of b.rects) inter += overlap(p, q);
  const union = a.area + b.area - inter;
  return union > 0 && inter / union >= 1 - 1e-6;
}

/**
 * True when an axis-aligned square of side T fits inside the room. Exact for
 * rectilinear regions: a fitting square can be slid left and down until it
 * touches the boundary, so only squares whose left and bottom edges lie on grid
 * lines need to be tested. Uses a 2-D prefix sum, no per-cell allocation beyond
 * the room's own grid.
 */
export function fitsSquare(room: Room, T: number): boolean {
  const E = 1e-9;
  const rects = roomRects(room);
  if (rects.some((q) => q.x1 - q.x0 >= T - E && q.y1 - q.y0 >= T - E))
    return true;
  const xs = [...new Set(rects.flatMap((q) => [q.x0, q.x1]))].sort(
    (a, b) => a - b,
  );
  const ys = [...new Set(rects.flatMap((q) => [q.y0, q.y1]))].sort(
    (a, b) => a - b,
  );
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx < 1 || ny < 1) return false;
  const xi = new Map(xs.map((v, i) => [v, i]));
  const yi = new Map(ys.map((v, i) => [v, i]));
  const occ = new Uint8Array(nx * ny);
  for (const q of rects)
    for (let j = yi.get(q.y0)!; j < yi.get(q.y1)!; j++)
      for (let i = xi.get(q.x0)!; i < xi.get(q.x1)!; i++) occ[j * nx + i] = 1;
  const W = nx + 1;
  const P = new Int32Array(W * (ny + 1));
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++)
      P[(j + 1) * W + i + 1] =
        occ[j * nx + i] + P[j * W + i + 1] + P[(j + 1) * W + i] - P[j * W + i];
  const span = (v: number[], i0: number) => {
    // first line index at or beyond v[i0] + T; -1 when the square leaves the room
    for (let i = i0 + 1; i < v.length; i++) if (v[i] >= v[i0] + T - E) return i;
    return -1;
  };
  for (let j0 = 0; j0 < ny; j0++) {
    const j1 = span(ys, j0);
    if (j1 < 0) break;
    for (let i0 = 0; i0 < nx; i0++) {
      const i1 = span(xs, i0);
      if (i1 < 0) break;
      const filled =
        P[j1 * W + i1] - P[j0 * W + i1] - P[j1 * W + i0] + P[j0 * W + i0];
      if (filled === (i1 - i0) * (j1 - j0)) return true;
    }
  }
  return false;
}

/** Rooms of `candidate` that are thin and did not exist, as that region, in `drawn`. */
function newThinRooms(
  drawn: readonly RoomInfo[],
  candidate: readonly Room[],
  T: number,
): RoomInfo[] {
  const out: RoomInfo[] = [];
  for (const r of candidate) {
    const ri = info(r);
    if (drawn.some((d) => sameRegion(ri, d))) continue; // pre-existing: preserved
    if (!fitsSquare(r, T)) out.push(ri);
  }
  return out;
}

/**
 * Snapping only adds blocked edges, so (a) every candidate room must lie inside
 * ONE as-drawn room or entirely outside all of them, and (b) every as-drawn room
 * must still be fully covered by candidate rooms (it may be subdivided, never
 * lost or shrunk). Both are checked explicitly, cell by cell on the combined grid
 * of both room sets, not inferred from areas. Anything else means the topology
 * step produced a shape this planner does not understand.
 */
export function refinementViolation(
  drawn: readonly Room[],
  candidate: readonly Room[],
): boolean {
  const xs = new Set<number>();
  const ys = new Set<number>();
  const all = [...drawn, ...candidate].flatMap(roomRects);
  for (const q of all) {
    xs.add(q.x0);
    xs.add(q.x1);
    ys.add(q.y0);
    ys.add(q.y1);
  }
  const X = [...xs].sort((a, b) => a - b);
  const Y = [...ys].sort((a, b) => a - b);
  const xi = new Map(X.map((v, i) => [v, i]));
  const yi = new Map(Y.map((v, i) => [v, i]));
  const nx = Math.max(0, X.length - 1);
  const owner = new Int32Array(nx * Math.max(0, Y.length - 1)).fill(-1);
  const each = (q: Rect, f: (cell: number) => void) => {
    for (let j = yi.get(q.y0)!; j < yi.get(q.y1)!; j++)
      for (let i = xi.get(q.x0)!; i < xi.get(q.x1)!; i++) f(j * nx + i);
  };
  drawn.forEach((r, n) =>
    roomRects(r).forEach((q) => each(q, (c) => (owner[c] = n))),
  );
  const covered = new Uint8Array(owner.length);
  for (const r of candidate) {
    const seen = new Set<number>();
    for (const q of roomRects(r))
      each(q, (c) => {
        seen.add(owner[c]);
        covered[c] = 1;
      });
    // spans two as-drawn rooms, or an as-drawn room and outside space
    if (seen.size > 1) return true;
  }
  // every as-drawn room must still be covered by candidate rooms (cell by cell)
  for (let c = 0; c < owner.length; c++)
    if (owner[c] >= 0 && !covered[c]) return true;
  return false;
}

/** Is an extension [lo, hi] of keyed line `c` already covered by other walls? */
function extensionCovered(
  legacy: readonly Seg[],
  s: Snap,
  lo: number,
  hi: number,
): boolean {
  const c = key(s.line);
  const iv: [number, number][] = [];
  legacy.forEach((q, i) => {
    if (i === s.seg) return;
    if (s.horizontal ? !isH(q) : !isV(q)) return;
    if (key(s.horizontal ? q.y1 : q.x1) !== c) return;
    const a = key(s.horizontal ? q.x1 : q.y1);
    const b = key(s.horizontal ? q.x2 : q.y2);
    iv.push([Math.min(a, b), Math.max(a, b)]);
  });
  iv.sort((p, q) => p[0] - q[0]);
  let reach = lo;
  for (const [a, b] of iv) if (a <= reach + 1e-9) reach = Math.max(reach, b);
  return reach >= hi - 1e-9;
}

/** Does `room` have a boundary edge along the keyed extension of `s` (not already covered)? */
function borders(room: RoomInfo, legacy: readonly Seg[], s: Snap): boolean {
  const c = key(s.line);
  const a = key(s.from);
  const b = key(s.to);
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  if (hi - lo < 1e-9) return false;
  if (extensionCovered(legacy, s, lo, hi)) return false; // adds nothing: cannot be responsible
  return room.rects.some((q) =>
    s.horizontal
      ? (Math.abs(q.y0 - c) < 1e-6 || Math.abs(q.y1 - c) < 1e-6) &&
        Math.min(hi, q.x1) - Math.max(lo, q.x0) > 1e-6
      : (Math.abs(q.x0 - c) < 1e-6 || Math.abs(q.x1 - c) < 1e-6) &&
        Math.min(hi, q.y1) - Math.max(lo, q.y0) > 1e-6,
  );
}

/**
 * Structural check that `ledger` was built from exactly these segments. The
 * ledger contract is positional: decisions are indexed seg * 2 + end and
 * `ledger.segments[i]` is a clone of the analysed segment i, so a ledger is only
 * meaningful for the array it was computed from, in that order. Compares the
 * coordinates of every segment exactly (clones carry identical numbers; no
 * fingerprint, no identity) plus the index scheme and the provenance table size.
 * A reordered array needs a ledger recomputed from that order.
 */
export function ledgerMatchesSegments(
  legacy: readonly Seg[],
  ledger: TopologyLedger,
): boolean {
  const n = legacy.length;
  if (ledger.segments.length !== n) return false;
  for (let i = 0; i < n; i++) {
    const a = legacy[i];
    const b = ledger.segments[i];
    if (
      !Object.is(a.x1, b.x1) ||
      !Object.is(a.y1, b.y1) ||
      !Object.is(a.x2, b.x2) ||
      !Object.is(a.y2, b.y2)
    )
      return false;
  }
  if (ledger.provenance.legacy.length !== n) return false;
  if (ledger.decisions.length !== 2 * n) return false;
  for (let k = 0; k < ledger.decisions.length; k++) {
    const d = ledger.decisions[k];
    if (d.seg !== k >> 1 || d.end !== (k & 1)) return false;
    if (d.nodeId !== undefined && !ledger.nodes[d.nodeId]) return false;
    for (const c of d.candidates)
      if (!Number.isInteger(c.target) || c.target < 0 || c.target >= n)
        return false;
  }
  return true;
}

/**
 * All-or-none rollback for mutually dependent L partners. Returns `blamed` plus
 * every ACCEPTED direct partner of a blamed decision. One hop only: partners of
 * partners are not pulled in, and decisions outside any pair are untouched.
 */
export function withMutualPartners(
  blamed: ReadonlySet<number>,
  accepted: readonly number[],
  partners: ReadonlyMap<number, ReadonlySet<number>>,
): Set<number> {
  const live = new Set(accepted);
  const out = new Set(blamed);
  for (const d of blamed)
    for (const p of partners.get(d) ?? []) if (live.has(p)) out.add(p);
  return out;
}

function provenanceOf(ledger: TopologyLedger, seg: number) {
  const p = ledger.provenance;
  const l = p.legacy[seg];
  if (!l)
    return { rawIndices: [], entityIndices: [], wallIndices: [], wallIds: [] };
  const rawIndices = [l.rawRep, ...l.rawAliases];
  return {
    rawIndices,
    entityIndices: rawIndices.map((r) => p.entityOfRaw[r] ?? -1),
    wallIndices: [...l.walls],
    wallIds: l.walls.map((w) => p.wallIds[w]),
  };
}

// ------------------------------------------------------------- planner

/**
 * Pure room-topology planner. Never mutates `legacySegs`, `labels` or `ledger`.
 * Always runs the as-drawn room detection first, so the Stage 3c-1a hard guard
 * (RoomGridTooLargeError) applies exactly as it does without snapping.
 */
export function planRoomTopology(
  legacySegs: readonly Seg[],
  labels: Label[],
  ledger: TopologyLedger | undefined,
  input: RoomTopologyInput,
  config: RoomTopologyConfig = {},
): RoomTopologyResult {
  const cfg = resolveConfig(config);
  // The as-drawn baseline must equal what the default (snapping-off) path detects,
  // so it uses the same gate: near-axis walls are accepted only for trusted units.
  // The snapping rules below stay strict (isAxisAligned): no snap is planned on a
  // plan that contains a near-axis wall, and the baseline rooms are returned as is.
  const asDrawn = roomsFromWallSegments(legacySegs as Seg[], labels, {
    maxCells: cfg.hardLimit,
    nearAxis: input.unitTrusted === true,
    quantizer: legacyQuantizer,
  });
  const drawnCells = roomGridSize(legacySegs, legacyQuantizer).cells;
  const base = (
    status: RoomTopologyStatus,
    extra: Partial<RoomTopologyResult> = {},
  ): RoomTopologyResult => ({
    rooms: asDrawn,
    status,
    applied: [],
    skipped: [],
    rolledBack: [],
    rounds: 0,
    budget: { limit: cfg.budget, asDrawnCells: drawnCells },
    ...extra,
  });

  if (!input.unitTrusted) return base("UNTRUSTED_UNIT");
  if (!ledger) return base("NO_TOPOLOGY");
  if (!ledgerMatchesSegments(legacySegs, ledger))
    return base("LEDGER_MISMATCH");
  if (legacySegs.length === 0 || !legacySegs.every(isAxisAligned))
    return base("NOT_AXIS_ALIGNED");

  const { snaps, skipped, partners } = selectSnaps(legacySegs, ledger);
  if (snaps.length === 0) return base("NO_ELIGIBLE_SNAPS", { skipped });
  if (drawnCells > cfg.budget) return base("AS_DRAWN_OVER_BUDGET", { skipped });

  const drawnInfo = asDrawn.map(info);
  let accepted = [...snaps];
  const rolledBack: RolledBackSnap[] = [];
  let candidateCells: number | undefined;
  const fallback = (status: RoomTopologyStatus) =>
    base(status, {
      skipped,
      rolledBack,
      rounds: rolledBack.length
        ? Math.max(...rolledBack.map((r) => r.round))
        : 0,
      budget: { limit: cfg.budget, asDrawnCells: drawnCells, candidateCells },
    });

  for (let round = 0; ; round++) {
    if (accepted.length === 0) return fallback("ALL_ROLLED_BACK");
    const segs = applySnaps(legacySegs, accepted);
    candidateCells = roomGridSize(segs, legacyQuantizer).cells;
    if (candidateCells > cfg.budget) return fallback("CANDIDATE_OVER_BUDGET");
    const rooms = roomsFromWallSegments(segs, labels, {
      maxCells: cfg.hardLimit,
      quantizer: legacyQuantizer,
    });
    const bad = newThinRooms(drawnInfo, rooms, cfg.thin);
    if (bad.length === 0) {
      if (refinementViolation(asDrawn, rooms))
        return fallback("FALLBACK_SHAPE");
      return {
        rooms,
        status: "APPLIED",
        applied: accepted.map((s) => ({
          decision: s.decision,
          seg: s.seg,
          end: s.end,
          nodeId: s.nodeId,
          kind: s.kind,
          target: s.target,
          gapFt: s.gapFt,
          from: s.from,
          to: s.to,
          provenance: provenanceOf(ledger, s.seg),
        })),
        skipped,
        rolledBack,
        rounds: round,
        budget: { limit: cfg.budget, asDrawnCells: drawnCells, candidateCells },
      };
    }
    if (round >= cfg.iters) return fallback("FALLBACK_ITERATION_CAP");
    // Roll back every decision whose (uncovered) extension borders a new thin room ...
    const blamed = new Set<number>();
    for (const room of bad) {
      const mine = accepted.filter((s) => borders(room, legacySegs, s));
      if (mine.length === 0) return fallback("FALLBACK_ATTRIBUTION");
      mine.forEach((s) => blamed.add(s.decision));
    }
    // ... and, all or none, the mutual L partner of each of them (direct pairs
    // only, no transitive grouping): a lone partner would leave a half-closed corner.
    const reject = withMutualPartners(
      blamed,
      accepted.map((s) => s.decision),
      partners,
    );
    for (const s of accepted)
      if (reject.has(s.decision))
        rolledBack.push({
          decision: s.decision,
          seg: s.seg,
          end: s.end,
          round: round + 1,
          reason: blamed.has(s.decision) ? "THIN_ROOM" : "MUTUAL_PARTNER",
        });
    accepted = accepted.filter((s) => !reject.has(s.decision));
  }
}
