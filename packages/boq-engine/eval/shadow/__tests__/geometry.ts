// Room footprints as rectangles, and all-pairs one-to-one matching.
import type { Room } from "../../../../shared-types/src";
import { ROOM_COMPARISON_DEFAULTS } from "../../../../cad-parser/src/room-comparison";

export type Point = { x: number; y: number };
type Rect = [number, number, number, number]; // x0, y0, x1, y1

export const MAX_MATCH_CELLS = ROOM_COMPARISON_DEFAULTS.maxCompressedCells;

export const roomRects = (r: Room): Rect[] =>
  (r.shapes ?? []).map((s) => {
    const xs = s.map((p) => p.x);
    const ys = s.map((p) => p.y);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  });

export const rectsArea = (rs: Rect[]) =>
  rs.reduce((a, [x0, y0, x1, y1]) => a + (x1 - x0) * (y1 - y0), 0);

/**
 * Intersection area of every (a, b) room pair, on the compressed grid of all
 * rectangle edges. Bounded by MAX_MATCH_CELLS; throws above it. Rooms within
 * one side must not overlap each other.
 */
export function overlaps(a: Rect[][], b: Rect[][]) {
  const all = [...a, ...b].flat();
  const xs = [...new Set(all.flatMap((r) => [r[0], r[2]]))].sort(
    (p, q) => p - q,
  );
  const ys = [...new Set(all.flatMap((r) => [r[1], r[3]]))].sort(
    (p, q) => p - q,
  );
  const nx = Math.max(0, xs.length - 1);
  const ny = Math.max(0, ys.length - 1);
  if (nx * ny > MAX_MATCH_CELLS) throw new RangeError("OVER_BUDGET");
  const xi = new Map(xs.map((v, i) => [v, i]));
  const yi = new Map(ys.map((v, i) => [v, i]));
  const owners = (rooms: Rect[][]) => {
    const own = new Int32Array(nx * ny).fill(-1);
    rooms.forEach((rects, id) => {
      for (const [x0, y0, x1, y1] of rects)
        for (let j = yi.get(y0)!; j < yi.get(y1)!; j++)
          for (let i = xi.get(x0)!; i < xi.get(x1)!; i++) own[j * nx + i] = id;
    });
    return own;
  };
  const oa = owners(a);
  const ob = owners(b);
  const out = new Map<string, { a: number; b: number; area: number }>();
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const l = oa[j * nx + i];
      const c = ob[j * nx + i];
      if (l < 0 || c < 0) continue;
      const k = `${l}:${c}`;
      const e = out.get(k) ?? { a: l, b: c, area: 0 };
      e.area += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
      out.set(k, e);
    }
  return [...out.values()];
}

/**
 * Every one-to-one match (compareRooms only lists a capped subset). Same rule:
 * rooms under minArea never match, best IoU first. Exact for thresholds above 0.5.
 */
export function matchRooms(
  a: Room[],
  b: Room[],
  iouThreshold: number,
  minArea: number = ROOM_COMPARISON_DEFAULTS.sliverAreaSqFt,
) {
  const ra = a.map(roomRects);
  const rb = b.map(roomRects);
  const areaA = ra.map(rectsArea);
  const areaB = rb.map(rectsArea);
  const candidates = overlaps(ra, rb)
    .map((o) => ({ ...o, iou: o.area / (areaA[o.a] + areaB[o.b] - o.area) }))
    .filter(
      (o) =>
        areaA[o.a] >= minArea &&
        areaB[o.b] >= minArea &&
        o.iou >= iouThreshold - 1e-12,
    )
    .sort((p, q) => q.iou - p.iou || p.a - q.a || p.b - q.b);
  const usedA = new Set<number>();
  const usedB = new Set<number>();
  return candidates
    .filter((c) => {
      if (usedA.has(c.a) || usedB.has(c.b)) return false;
      usedA.add(c.a);
      usedB.add(c.b);
      return true;
    })
    .sort((p, q) => p.a - q.a)
    .map(({ a, b, iou }) => ({ a, b, iou }));
}
