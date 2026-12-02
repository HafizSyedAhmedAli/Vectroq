import type { Room, RoomType, Wall } from "@vectroq/shared-types";
import {
  EPS,
  key,
  assertRoomGridWithinLimit,
  resolveMaxRoomGridCells,
  roomGridSize,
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
 * only; it never changes what the gate decides (isAxisAligned does).
 */
export interface AxisRejection {
  /** Index into the segment array that was analysed. */
  index: number;
  dxFt: number;
  dyFt: number;
  lengthFt: number;
  /** Degrees from the nearest horizontal or vertical axis; NaN for non-finite coordinates. */
  deviationDeg: number;
  /** The absolute axis tolerance the gate applied (ft). */
  toleranceFt: number;
}

export interface AxisAlignmentAnalysis {
  aligned: boolean;
  toleranceFt: number;
  /** Every rejected segment, in input order. */
  rejected: AxisRejection[];
}

/**
 * The single place that decides which segments fail the axis gate. The gate
 * itself is isAxisAligned (unchanged); this only adds the explanation.
 */
export function analyzeAxisAlignment(
  segs: readonly Seg[],
): AxisAlignmentAnalysis {
  const rejected: AxisRejection[] = [];
  segs.forEach((s, index) => {
    if (isAxisAligned(s)) return;
    const dx = s.x2 - s.x1;
    const dy = s.y2 - s.y1;
    const minD = Math.min(Math.abs(dx), Math.abs(dy));
    const maxD = Math.max(Math.abs(dx), Math.abs(dy));
    rejected.push({
      index,
      dxFt: dx,
      dyFt: dy,
      lengthFt: Math.hypot(dx, dy),
      deviationDeg: (Math.atan2(minD, maxD) * 180) / Math.PI,
      toleranceFt: EPS,
    });
  });
  return { aligned: rejected.length === 0, toleranceFt: EPS, rejected };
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
  opts: { maxCells?: number } = {},
): Room[] {
  return detectRoomsFromWallSegments(segs, labels, opts).rooms;
}

/** Stage 3c-2a: how room detection ended, so a caller can tell a skip from "no rooms". */
export type RoomDetection =
  | { status: "DETECTED"; rooms: Room[] }
  | { status: "NO_SEGMENTS"; rooms: [] }
  | {
      status: "NOT_AXIS_ALIGNED";
      rooms: [];
      axis: AxisAlignmentAnalysis;
    };

/**
 * Same behaviour as roomsFromWallSegments (which wraps this), plus a typed
 * reason when the axis gate returns no rooms. Throws RoomGridTooLargeError
 * exactly as before.
 */
export function detectRoomsFromWallSegments(
  segs: Seg[],
  labels: Label[],
  opts: { maxCells?: number } = {},
): RoomDetection {
  if (segs.length === 0) return { status: "NO_SEGMENTS", rooms: [] };
  if (!segs.every(isAxisAligned))
    return {
      status: "NOT_AXIS_ALIGNED",
      rooms: [],
      axis: analyzeAxisAlignment(segs),
    };
  return { status: "DETECTED", rooms: gridRooms(segs, labels, opts) };
}

function gridRooms(
  segs: Seg[],
  labels: Label[],
  opts: { maxCells?: number },
): Room[] {
  assertRoomGridWithinLimit(
    roomGridSize(segs),
    resolveMaxRoomGridCells(opts.maxCells),
  );
  const xs = [...new Set(segs.flatMap((s) => [key(s.x1), key(s.x2)]))].sort(
    (a, b) => a - b,
  );
  const ys = [...new Set(segs.flatMap((s) => [key(s.y1), key(s.y2)]))].sort(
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
  for (const s of segs) {
    if (Math.abs(s.x1 - s.x2) < EPS) {
      const a = xs.indexOf(key(s.x1));
      const lo = Math.min(s.y1, s.y2),
        hi = Math.max(s.y1, s.y2);
      for (let j = 0; j < ny; j++)
        if (ys[j] >= lo - EPS && ys[j + 1] <= hi + EPS) blockedV[a][j] = true;
    } else {
      const b = ys.indexOf(key(s.y1));
      const lo = Math.min(s.x1, s.x2),
        hi = Math.max(s.x1, s.x2);
      for (let i = 0; i < nx; i++)
        if (xs[i] >= lo - EPS && xs[i + 1] <= hi + EPS) blockedH[b][i] = true;
    }
  }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      if (i + 1 < nx ? !blockedV[i + 1][j] : !blockedV[nx][j])
        uf.u(cell(i, j), i + 1 < nx ? cell(i + 1, j) : OUT);
      if (i === 0 && !blockedV[0][j]) uf.u(cell(0, j), OUT);
      if (j + 1 < ny ? !blockedH[j + 1][i] : !blockedH[ny][i])
        uf.u(cell(i, j), j + 1 < ny ? cell(i, j + 1) : OUT);
      if (j === 0 && !blockedH[0][i]) uf.u(cell(i, 0), OUT);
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
    const r = uf.f(cell(i, j));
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
