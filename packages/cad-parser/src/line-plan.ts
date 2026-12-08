import type { Room, RoomType, Wall } from "@vectroq/shared-types";
import {
  classifyAxis,
  findNarrowSpaces,
  NEAR_AXIS_TOLERANCE_DEG,
  type NarrowSpace,
} from "./axis-gate";
import {
  EPS,
  key,
  assertRoomGridWithinLimit,
  quantizeSegments,
  resolveCoordinateQuantizer,
  resolveMaxRoomGridCells,
  roomGridSizeOfQuantized,
  type CoordinateQuantizer,
} from "./room-grid";

export interface Seg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
export interface Label {
  x: number;
  y: number;
  text: string;
}

export function isAxisAligned(s: Seg): boolean {
  return Math.abs(s.x1 - s.x2) < EPS || Math.abs(s.y1 - s.y2) < EPS;
}

/**
 * Stage 3c-2a: why one segment failed the Mode B axis gate. Diagnostic data
 * only; it never changes what the gate decides.
 */
export interface AxisRejection {
  /** Index into the segment array that was analysed. */
  index: number;
  /** "INVALID": a non-finite coordinate. "OFF_AXIS": it failed the gate that was in force. */
  kind: "INVALID" | "OFF_AXIS";
  dxFt: number;
  dyFt: number;
  lengthFt: number;
  /** Degrees from the nearest horizontal or vertical axis; NaN for non-finite coordinates. */
  deviationDeg: number;
  /** The absolute axis tolerance every gate applies (ft). */
  toleranceFt: number;
}

/** Stage 3c-2b: a segment the relaxed gate accepted although it is not within EPS of an axis. */
export interface NearAxisSegment {
  index: number;
  axis: "H" | "V";
  deviationDeg: number;
  /** Perpendicular offset between the two ends (ft): the width of the barrier band. */
  offsetFt: number;
  lengthFt: number;
}

/**
 * Stage 3c-2b follow-up: a room label that lies inside a near-axis wall's solid
 * band. A band cell belongs to no room, so the label is handed to the one room
 * that borders the band cell, or left unused when that is not unique.
 */
export interface LabelInBand {
  text: string;
  x: number;
  y: number;
  /** ASSIGNED: exactly one room borders the cell. UNRESOLVED: none or several do; the label is not used. */
  outcome: "ASSIGNED" | "UNRESOLVED";
  /** Distinct rooms bordering the band cell. */
  candidates: number;
}

/** Diagnostics from a relaxed-gate detection run. Never changes a room. */
export interface NearAxisNotes {
  roomCount: number;
  bandLabels: LabelInBand[];
  narrowSpaces: NarrowSpace[];
}

export interface AxisAlignmentAnalysis {
  aligned: boolean;
  toleranceFt: number;
  /** Set only when the relaxed (near-axis) gate was used. */
  toleranceDeg?: number;
  /** Every rejected segment, in input order. */
  rejected: AxisRejection[];
  /** Segments accepted only by the relaxed gate, in input order (empty for the strict gate). */
  nearAxis: NearAxisSegment[];
}

/**
 * The single place that decides which segments fail the axis gate.
 * Strict (default): the pre-3c-2b rule, isAxisAligned. Relaxed ({ nearAxis: true }):
 * also accepts segments within NEAR_AXIS_TOLERANCE_DEG of an axis (classifyAxis).
 */
export function analyzeAxisAlignment(
  segs: readonly Seg[],
  opts: { nearAxis?: boolean } = {},
): AxisAlignmentAnalysis {
  const rejected: AxisRejection[] = [];
  const nearAxis: NearAxisSegment[] = [];
  segs.forEach((s, index) => {
    const c = classifyAxis(s);
    if (c.kind === "ALIGNED") return;
    if (c.kind === "NEAR_AXIS" && opts.nearAxis) {
      nearAxis.push({
        index,
        axis: c.axis!,
        deviationDeg: c.deviationDeg,
        offsetFt: c.offsetFt,
        lengthFt: c.lengthFt,
      });
      return;
    }
    rejected.push({
      index,
      kind: c.kind === "INVALID" ? "INVALID" : "OFF_AXIS",
      dxFt: c.dxFt,
      dyFt: c.dyFt,
      lengthFt: c.lengthFt,
      deviationDeg: c.deviationDeg,
      toleranceFt: EPS,
    });
  });
  return {
    aligned: rejected.length === 0,
    toleranceFt: EPS,
    ...(opts.nearAxis ? { toleranceDeg: NEAR_AXIS_TOLERANCE_DEG } : {}),
    rejected,
    nearAxis,
  };
}

export function dedupeSegments(segs: Seg[]): Seg[] {
  const seen = new Set<string>();
  const out: Seg[] = [];
  for (const s of segs) {
    const a = `${key(s.x1)},${key(s.y1)}`;
    const b = `${key(s.x2)},${key(s.y2)}`;
    const id = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(s);
  }
  return out;
}

/** One surviving segment of {@link dedupeWithAliases} and everything it absorbed. */
export interface DedupeAlias {
  /** Index into the input array of a duplicate dropped in favour of the representative. */
  raw: number;
  /**
   * Largest endpoint distance (ft) between the dropped segment and its
   * representative, matched in the better of the two directions. 0 for an
   * exact or reversed duplicate; > 0 for a near-duplicate that fell into the
   * same 0.01 ft rounding bucket.
   */
  offsetFt: number;
}
export interface DedupeWithAliases {
  /** Identical to dedupeSegments(segs): same objects, same order. */
  segs: Seg[];
  /** segs[i] was input[repRaw[i]]. */
  repRaw: number[];
  /** Input index -> index into `segs` of the representative that now stands for it (never absent). */
  rawToLegacy: number[];
  /** Per surviving segment: the duplicates it absorbed, ascending by input index. */
  aliases: DedupeAlias[][];
}

const endpointOffset = (a: Seg, b: Seg): number => {
  const same = Math.max(
    Math.hypot(a.x1 - b.x1, a.y1 - b.y1),
    Math.hypot(a.x2 - b.x2, a.y2 - b.y2),
  );
  const flip = Math.max(
    Math.hypot(a.x1 - b.x2, a.y1 - b.y2),
    Math.hypot(a.x2 - b.x1, a.y2 - b.y1),
  );
  return Math.min(same, flip);
};

/**
 * Same selection as {@link dedupeSegments} (which is left untouched), but also
 * records which input index each survivor came from and which inputs it
 * absorbed, so later stages can map a topology segment back to raw lines.
 */
export function dedupeWithAliases(segs: readonly Seg[]): DedupeWithAliases {
  const seen = new Map<string, number>();
  const out: Seg[] = [];
  const repRaw: number[] = [];
  const aliases: DedupeAlias[][] = [];
  const rawToLegacy: number[] = new Array(segs.length);
  segs.forEach((s, i) => {
    const a = `${key(s.x1)},${key(s.y1)}`;
    const b = `${key(s.x2)},${key(s.y2)}`;
    const id = a < b ? `${a}|${b}` : `${b}|${a}`;
    const at = seen.get(id);
    if (at !== undefined) {
      rawToLegacy[i] = at;
      aliases[at].push({ raw: i, offsetFt: endpointOffset(out[at], s) });
      return;
    }
    seen.set(id, out.length);
    rawToLegacy[i] = out.length;
    out.push(s);
    repRaw.push(i);
    aliases.push([]);
  });
  return { segs: out, repRaw, rawToLegacy, aliases };
}

export function segmentsToWalls(
  segs: Seg[],
  height: number,
  exteriorThickness: number,
  interiorThickness: number,
): Wall[] {
  const xs = segs.flatMap((s) => [s.x1, s.x2]);
  const ys = segs.flatMap((s) => [s.y1, s.y2]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  const minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const onEdge = (s: Seg) =>
    (Math.abs(s.x1 - s.x2) < EPS &&
      (Math.abs(s.x1 - minX) < EPS || Math.abs(s.x1 - maxX) < EPS)) ||
    (Math.abs(s.y1 - s.y2) < EPS &&
      (Math.abs(s.y1 - minY) < EPS || Math.abs(s.y1 - maxY) < EPS));
  return segs.map((s, i) => ({
    id: `wall-${i}`,
    startX: s.x1,
    startY: s.y1,
    endX: s.x2,
    endY: s.y2,
    length: Math.hypot(s.x2 - s.x1, s.y2 - s.y1),
    height,
    thickness: onEdge(s) ? exteriorThickness : interiorThickness,
  }));
}

function detectRoomType(label: string): RoomType {
  if (/bath|washroom|toilet|wc/i.test(label)) return "bathroom";
  if (/kitchen/i.test(label)) return "kitchen";
  return "general";
}

function tidyName(raw: string): string {
  const t = raw.replace(/\\P/g, " ").replace(/\s+/g, " ").trim();
  // "BEDROOM 1" -> "Bedroom 1" (only when the drafter typed ALL CAPS)
  return t === t.toUpperCase()
    ? t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase())
    : t;
}

function lastAtOrBelow(arr: number[], v: number): number {
  let idx = -1;
  for (let k = 0; k < arr.length; k++) if (arr[k] <= v) idx = k;
  return idx;
}

class UF {
  p: number[];
  constructor(n: number) {
    this.p = Array.from({ length: n }, (_, i) => i);
  }
  f(a: number): number {
    while (this.p[a] !== a) a = this.p[a] = this.p[this.p[a]];
    return a;
  }
  u(a: number, b: number) {
    this.p[this.f(a)] = this.f(b);
  }
}

/**
 * Finds enclosed rooms in an orthogonal wall plan drawn as separate LINEs.
 * The wall coordinates split the plane into a grid of cells; two neighbouring
 * cells are joined unless a wall lies on their shared edge. Cells connected to
 * the outside are not rooms. Each label is assigned to the room it sits in.
 * Returns [] if walls are not axis-aligned or do not close.
 *
 * Stage 3c-1a: when the grid would need more than `opts.maxCells` cells
 * (default MAX_ROOM_GRID_CELLS) a RoomGridTooLargeError is thrown BEFORE any
 * grid array is allocated. It is never replaced by an empty or partial result.
 */
export function roomsFromWallSegments(
  segs: Seg[],
  labels: Label[],
  opts: RoomDetectionOptions = {},
): Room[] {
  return detectRoomsFromWallSegments(segs, labels, opts).rooms;
}

/** Stage 3c-2a: how room detection ended, so a caller can tell a skip from "no rooms". */
export type RoomDetection =
  | {
      status: "DETECTED";
      rooms: Room[];
      /** Stage 3c-2b: segments accepted only by the relaxed gate (empty unless opts.nearAxis). */
      nearAxis: NearAxisSegment[];
      /** Stage 3c-2b: diagnostics for the relaxed gate; empty lists for a strict-aligned plan. */
      notes: NearAxisNotes;
    }
  | { status: "NO_SEGMENTS"; rooms: [] }
  | {
      status: "NOT_AXIS_ALIGNED";
      rooms: [];
      axis: AxisAlignmentAnalysis;
    };

export interface RoomDetectionOptions {
  maxCells?: number;
  /**
   * Stage 3c-2b. Default false: the pre-3c-2b strict gate (every segment within
   * 0.01 ft of an axis). True: also accept segments within NEAR_AXIS_TOLERANCE_DEG
   * of an axis, represented in the grid as solid barrier bands. Geometry is never
   * modified. Strictly aligned plans give identical results either way.
   */
  nearAxis?: boolean;
  /**
   * Stage 3c-2c S2b-0. How coordinates become grid lines. Default (omitted): the legacy
   * 0.01 ft `key`, i.e. exactly the previous behaviour. One quantizer is used for EVERY
   * coordinate operation of a call: it runs ONCE per endpoint coordinate (a snapshot, see
   * quantizeSegments) and the size guard, the grid lines and the wall-to-line lookups
   * (including near-axis band ends) all read that snapshot, so an impure quantizer cannot
   * make them disagree. Every result must be a finite number (TypeError / RangeError
   * otherwise, before any grid exists). Label lookup compares the raw label coordinate
   * against those same grid lines. Wall SPAN bounds are still raw: see the KNOWN SEAM note
   * in gridRooms. Nothing in production supplies this yet.
   * A non-function throws TypeError; a quantizer that throws (identity on a non-finite
   * value) propagates its error.
   */
  quantizer?: CoordinateQuantizer;
}

/**
 * Same behaviour as roomsFromWallSegments (which wraps this), plus a typed
 * reason when the axis gate returns no rooms. Throws RoomGridTooLargeError
 * exactly as before.
 */
export function detectRoomsFromWallSegments(
  segs: Seg[],
  labels: Label[],
  opts: RoomDetectionOptions = {},
): RoomDetection {
  // Validated up front so a bad quantizer fails the same way on every path.
  resolveCoordinateQuantizer(opts.quantizer);
  if (segs.length === 0) return { status: "NO_SEGMENTS", rooms: [] };
  const axis = analyzeAxisAlignment(segs, { nearAxis: opts.nearAxis === true });
  if (!axis.aligned) return { status: "NOT_AXIS_ALIGNED", rooms: [], axis };
  const bandLabels: LabelInBand[] = [];
  const rooms = gridRooms(segs, labels, opts, bandLabels);
  return {
    status: "DETECTED",
    rooms,
    nearAxis: axis.nearAxis,
    notes: {
      roomCount: rooms.length,
      bandLabels,
      narrowSpaces: axis.nearAxis.length > 0 ? findNarrowSpaces(segs) : [],
    },
  };
}

function gridRooms(
  segs: Seg[],
  labels: Label[],
  opts: RoomDetectionOptions,
  bandLabels: LabelInBand[] = [],
): Room[] {
  // ONE quantization snapshot for the whole call (S2b-0 correction): the quantizer runs
  // exactly once per endpoint coordinate, inside quantizeSegments, and every result is
  // validated there. The guard, the grid lines and the lookups below all read `qs`; the
  // quantizer is never called again, so they cannot observe different values even if it is
  // impure. Invalid results throw before any grid or room geometry exists. `key` must not
  // appear below this line.
  const qs = quantizeSegments(segs, opts.quantizer);
  assertRoomGridWithinLimit(
    roomGridSizeOfQuantized(qs),
    resolveMaxRoomGridCells(opts.maxCells),
  );
  const xs = [...new Set(qs.flatMap((t) => [t.x1, t.x2]))].sort(
    (a, b) => a - b,
  );
  const ys = [...new Set(qs.flatMap((t) => [t.y1, t.y2]))].sort(
    (a, b) => a - b,
  );
  const nx = xs.length - 1,
    ny = ys.length - 1;
  if (nx < 1 || ny < 1) return [];
  const cell = (i: number, j: number) => j * nx + i;
  const OUT = nx * ny;
  const uf = new UF(nx * ny + 1);

  // blockedV[a][j]: vertical wall on line xs[a] covering row j
  const blockedV = Array.from({ length: xs.length }, () =>
    new Array<boolean>(ny).fill(false),
  );
  const blockedH = Array.from({ length: ys.length }, () =>
    new Array<boolean>(nx).fill(false),
  );
  // Stage 3c-2b: solid[c] marks cells covered by a near-axis wall's barrier band.
  // Allocated only when the relaxed gate is on, so the strict path is unchanged.
  const solid = opts.nearAxis === true ? new Uint8Array(nx * ny) : undefined;
  // KNOWN SEAM (S2b-0, documented limitation -- do not change here): a wall's LINE is looked
  // up with its quantized value (`t`), but its SPAN (`lo`/`hi`) is compared against the grid
  // lines as RAW segment bounds with the fixed legacy EPS tolerance. For the legacy
  // quantizer (0.01 ft rounding fits inside EPS) and for the identity quantizer on segments
  // whose endpoints already ARE the lines, raw == quantized and the two agree. For any other
  // quantizer applied to RAW, non-canonical segments they do not: with a 0.5 ft quantizer a
  // wall from y 0.2 to 5.8 sits on lines 0..6 yet its raw span 0.2..5.8 does not cover them,
  // so the wall silently fails to block and rooms merge (reproduced in
  // room-grid-quantizer.test.ts, section G). S2b-1 MUST either substitute canonical
  // coordinates into copies of the segments before using the identity quantizer (so raw ==
  // canonical), or deliberately quantize `lo`/`hi` with the same snapshot. Until then only
  // the legacy quantizer may reach production.
  for (let si = 0; si < segs.length; si++) {
    const s = segs[si];
    const t = qs[si];
    const legacyV = Math.abs(s.x1 - s.x2) < EPS;
    const legacyH = !legacyV && Math.abs(s.y1 - s.y2) < EPS;
    if (solid && !legacyV && !legacyH) {
      // Near-axis wall (the gate guarantees it is one). Direction-independent:
      // both end lines are used, never "the first endpoint". The wall's two end
      // grid lines bound a band of cells that is marked solid; cells in it are
      // neither connected to a neighbour nor counted as a room. The band is a
      // superset of the wall, so it can only close gaps, never open one, and it
      // cannot become a room.
      const vertical = classifyAxis(s).axis === "V";
      if (vertical) {
        const a1 = xs.indexOf(t.x1),
          a2 = xs.indexOf(t.x2);
        const lo = Math.min(s.y1, s.y2),
          hi = Math.max(s.y1, s.y2);
        for (let j = 0; j < ny; j++)
          if (ys[j] >= lo - EPS && ys[j + 1] <= hi + EPS) {
            if (a1 === a2) blockedV[a1][j] = true;
            else
              for (let i = Math.min(a1, a2); i < Math.max(a1, a2); i++)
                solid[cell(i, j)] = 1;
          }
      } else {
        const b1 = ys.indexOf(t.y1),
          b2 = ys.indexOf(t.y2);
        const lo = Math.min(s.x1, s.x2),
          hi = Math.max(s.x1, s.x2);
        for (let i = 0; i < nx; i++)
          if (xs[i] >= lo - EPS && xs[i + 1] <= hi + EPS) {
            if (b1 === b2) blockedH[b1][i] = true;
            else
              for (let j = Math.min(b1, b2); j < Math.max(b1, b2); j++)
                solid[cell(i, j)] = 1;
          }
      }
    } else if (legacyV) {
      const a = xs.indexOf(t.x1);
      const lo = Math.min(s.y1, s.y2),
        hi = Math.max(s.y1, s.y2);
      for (let j = 0; j < ny; j++)
        if (ys[j] >= lo - EPS && ys[j + 1] <= hi + EPS) blockedV[a][j] = true;
    } else {
      const b = ys.indexOf(t.y1);
      const lo = Math.min(s.x1, s.x2),
        hi = Math.max(s.x1, s.x2);
      for (let i = 0; i < nx; i++)
        if (xs[i] >= lo - EPS && xs[i + 1] <= hi + EPS) blockedH[b][i] = true;
    }
  }
  // Union two cells unless one is solid (a solid cell joins nothing).
  const join = (a: number, b: number) => {
    if (solid && (solid[a] || (b < nx * ny && solid[b]))) return;
    uf.u(a, b);
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      if (i + 1 < nx ? !blockedV[i + 1][j] : !blockedV[nx][j])
        join(cell(i, j), i + 1 < nx ? cell(i + 1, j) : OUT);
      if (i === 0 && !blockedV[0][j]) join(cell(0, j), OUT);
      if (j + 1 < ny ? !blockedH[j + 1][i] : !blockedH[ny][i])
        join(cell(i, j), j + 1 < ny ? cell(i, j + 1) : OUT);
      if (j === 0 && !blockedH[0][i]) join(cell(i, 0), OUT);
    }

  // replace the `acc` declaration and the loop body
  const acc = new Map<
    number,
    {
      area: number;
      cx: number;
      cy: number;
      shapes: { x: number; y: number }[][];
    }
  >();
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      if (solid && solid[cell(i, j)]) continue;
      const r = uf.f(cell(i, j));
      if (r === uf.f(OUT)) continue;
      const a = (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
      const m = acc.get(r) ?? { area: 0, cx: 0, cy: 0, shapes: [] };
      m.area += a;
      m.cx += (a * (xs[i] + xs[i + 1])) / 2;
      m.cy += (a * (ys[j] + ys[j + 1])) / 2;
      m.shapes.push([
        { x: xs[i], y: ys[j] },
        { x: xs[i + 1], y: ys[j] },
        { x: xs[i + 1], y: ys[j + 1] },
        { x: xs[i], y: ys[j + 1] },
      ]);
      acc.set(r, m);
    }

  const nameByRoot = new Map<number, string>();
  const posByRoot = new Map<number, { x: number; y: number }>();
  for (const l of labels) {
    const i = lastAtOrBelow(xs, l.x);
    const j = lastAtOrBelow(ys, l.y);
    if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
    let r = uf.f(cell(i, j));
    if (solid && solid[cell(i, j)]) {
      // The label sits in a near-axis wall's band, which belongs to no room.
      // Use the room that borders the cell only when it is the single one;
      // never guess between rooms, and say so when the label cannot be used.
      const near = new Set<number>();
      for (const [di, dj] of [
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ]) {
        const ni = i + di,
          nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
        if (solid[cell(ni, nj)]) continue;
        const nr = uf.f(cell(ni, nj));
        if (acc.has(nr)) near.add(nr);
      }
      const unique = near.size === 1 ? [...near][0] : undefined;
      bandLabels.push({
        text: l.text,
        x: l.x,
        y: l.y,
        outcome: unique === undefined ? "UNRESOLVED" : "ASSIGNED",
        candidates: near.size,
      });
      if (unique === undefined) continue;
      r = unique;
    }
    if (acc.has(r) && !nameByRoot.has(r)) {
      nameByRoot.set(r, tidyName(l.text));
      posByRoot.set(r, { x: l.x, y: l.y });
    }
  }

  const rooms = [...acc.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([root, m], n) => {
      const pos = posByRoot.get(root) ?? { x: m.cx / m.area, y: m.cy / m.area };
      return {
        root,
        area: Math.round(m.area * 100) / 100,
        name: nameByRoot.get(root) ?? `Room ${n + 1}`,
        labelX: pos.x,
        labelY: pos.y,
        shapes: m.shapes,
      };
    });
  const count = new Map<string, number>();
  rooms.forEach((r) => count.set(r.name, (count.get(r.name) ?? 0) + 1));
  const seen = new Map<string, number>();
  return rooms.map((r, n) => {
    let name = r.name;
    if ((count.get(name) ?? 0) > 1) {
      const k = (seen.get(name) ?? 0) + 1;
      seen.set(name, k);
      name = `${name} ${k}`;
    }
    return {
      id: `room-${n}`,
      name,
      area: r.area,
      type: detectRoomType(name),
      labelX: r.labelX,
      labelY: r.labelY,
      shapes: r.shapes,
    };
  });
}
