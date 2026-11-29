// Stage 3c-1a: pre-allocation guard for the Mode B room grid.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dxfText, goldenCorpus } from "../eval/golden/corpus";
import { roomsFromWallSegments, type Seg } from "./line-plan";
import { parseDxf } from "./parse-dxf";
import {
  EPS,
  MAX_ROOM_GRID_CELLS,
  RoomGridTooLargeError,
  assertRoomGridWithinLimit,
  isRoomGridTooLargeError,
  key,
  resolveMaxRoomGridCells,
  roomGridSize,
  safeCellCount,
} from "./room-grid";

const s = (x1: number, y1: number, x2: number, y2: number): Seg => ({
  x1,
  y1,
  x2,
  y2,
});
const box = (w: number, h: number, x0 = 0, y0 = 0): Seg[] => [
  s(x0, y0, x0 + w, y0),
  s(x0 + w, y0, x0 + w, y0 + h),
  s(x0 + w, y0 + h, x0, y0 + h),
  s(x0, y0 + h, x0, y0),
];

/**
 * An enclosing box with `cols` x `rows` grid cells but only a handful of rooms:
 * short stubs add the grid lines (stub endpoints reuse existing coordinates, so
 * the unique-coordinate counts are exactly cols + 1 and rows + 1).
 */
function sparseGrid(cols: number, rows: number): Seg[] {
  const segs = box(cols, rows);
  for (let x = 1; x < cols; x++) segs.push(s(x, 0, x, 1));
  for (let y = 1; y < rows; y++) segs.push(s(0, y, 1, y));
  return segs;
}

// The ORIGINAL grid-dimension expression, copied verbatim from the pre-3c-1a
// roomsFromWallSegments, as an independent reference for the new pure function.
const refKey = (n: number) => Math.round(n / 0.01) * 0.01;
function referenceDims(segs: Seg[]) {
  const xs = [...new Set(segs.flatMap((q) => [refKey(q.x1), refKey(q.x2)]))];
  const ys = [...new Set(segs.flatMap((q) => [refKey(q.y1), refKey(q.y2)]))];
  return { nx: xs.length - 1, ny: ys.length - 1 };
}

describe("roomGridSize", () => {
  it("empty input has no cells", () => {
    expect(roomGridSize([])).toEqual({ columns: 0, rows: 0, cells: 0 });
  });

  it.each([
    ["a single point", [s(3, 4, 3, 4)]],
    ["one horizontal line (one unique Y)", [s(0, 5, 10, 5)]],
    ["one vertical line (one unique X)", [s(5, 0, 5, 10)]],
    ["two collinear horizontals", [s(0, 5, 10, 5), s(10, 5, 20, 5)]],
  ])("degenerate input (%s) has zero cells", (_n, segs) => {
    expect(roomGridSize(segs).cells).toBe(0);
  });

  it("small normal grids", () => {
    expect(roomGridSize(box(20, 12))).toEqual({
      columns: 1,
      rows: 1,
      cells: 1,
    });
    expect(roomGridSize([...box(20, 12), s(10, 0, 10, 12)])).toEqual({
      columns: 2,
      rows: 1,
      cells: 2,
    });
    expect(
      roomGridSize([...box(20, 12), s(10, 0, 10, 12), s(0, 6, 20, 6)]),
    ).toEqual({ columns: 2, rows: 2, cells: 4 });
  });

  it("counts exactly cols x rows for a sparse grid, and counts exactly at and one above the limit", () => {
    expect(roomGridSize(sparseGrid(250, 400))).toEqual({
      columns: 250,
      rows: 400,
      cells: 100_000,
    });
    // 11 x 9091 = 100,001: one cell above the limit.
    expect(roomGridSize(sparseGrid(11, 9091))).toEqual({
      columns: 11,
      rows: 9091,
      cells: 100_001,
    });
    expect(100_000).toBe(MAX_ROOM_GRID_CELLS);
  });

  it("duplicate coordinates and duplicate segments add no cells", () => {
    const base = [...box(20, 12), s(10, 0, 10, 12)];
    const dup = [...base, ...base, ...base, s(10, 12, 10, 0)];
    expect(roomGridSize(dup)).toEqual(roomGridSize(base));
  });

  it("coordinates that round to the same grid key share one grid line", () => {
    // 5.001 and 5.004 both key to 5.00; 0 and 10 remain: 2 columns, not 3.
    const merged = [
      s(0, 0, 10, 0),
      s(5.001, 0, 5.001, 8),
      s(5.004, 0, 5.004, 8),
      s(0, 8, 10, 8),
    ];
    expect(roomGridSize(merged).columns).toBe(2);
    expect(key(5.001)).toBe(key(5.004));
  });

  it("key boundary: 0.004 and 0.006 apart can land on different keys", () => {
    expect(key(5.004)).not.toBe(key(5.006));
    const split = [
      s(0, 0, 10, 0),
      s(5.004, 0, 5.004, 8),
      s(5.006, 0, 5.006, 8),
      s(0, 8, 10, 8),
    ];
    expect(roomGridSize(split).columns).toBe(3);
    expect(EPS).toBe(0.01);
  });

  it("handles very large coordinates the same way as the grid does", () => {
    const far = box(20, 12, 1e9, 1e9);
    expect(roomGridSize(far).cells).toBe(1);
    expect(roomGridSize(far)).toEqual({
      columns: referenceDims(far).nx,
      rows: referenceDims(far).ny,
      cells: referenceDims(far).nx * referenceDims(far).ny,
    });
    const huge = [s(1e300, 0, 1e300, 5), s(-1e300, 0, -1e300, 5)];
    expect(Number.isFinite(roomGridSize(huge).cells)).toBe(true);
  });

  it("matches the original grid-dimension expression on 400 random plans, including key-boundary coordinates", () => {
    let seed = 20260213;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const coords = [0.004, 0.005, 0.006, 0.014, 0.015, 0.016, 5.005, 12.345];
    const pick = () =>
      rnd() < 0.4 ? coords[Math.floor(rnd() * coords.length)] : rnd() * 30;
    for (let n = 0; n < 400; n++) {
      const segs: Seg[] = [];
      for (let i = 0, m = 1 + Math.floor(rnd() * 25); i < m; i++)
        segs.push(
          rnd() < 0.5
            ? s(pick(), pick(), pick(), pick())
            : s(-pick(), -pick(), pick(), -pick()),
        );
      const got = roomGridSize(segs);
      const ref = referenceDims(segs);
      expect(got.columns).toBe(Math.max(0, ref.nx));
      expect(got.rows).toBe(Math.max(0, ref.ny));
    }
  });

  it("does not mutate its input", () => {
    const segs = [...box(20, 12), s(10, 0, 10, 12)];
    const before = JSON.stringify(segs);
    roomGridSize(segs);
    expect(JSON.stringify(segs)).toBe(before);
  });
});

describe("safeCellCount (overflow and invalid dimensions)", () => {
  it("is columns * rows for ordinary sizes", () => {
    expect(safeCellCount(250, 400)).toBe(100_000);
    expect(safeCellCount(0, 400)).toBe(0);
    expect(safeCellCount(400, 0)).toBe(0);
  });
  it("is Infinity when the product would not be a safe integer", () => {
    expect(safeCellCount(2 ** 27, 2 ** 27)).toBe(Number.POSITIVE_INFINITY);
    expect(safeCellCount(Number.MAX_SAFE_INTEGER, 2)).toBe(
      Number.POSITIVE_INFINITY,
    );
    // 94,906,265^2 is the largest square that is still a safe integer.
    expect(safeCellCount(94_906_265, 94_906_265)).toBe(9_007_199_136_250_225);
    expect(safeCellCount(94_906_266, 94_906_266)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });
  it("stays exact right below the safe-integer boundary", () => {
    expect(safeCellCount(2 ** 26, 2 ** 26)).toBe(2 ** 52);
  });
  it.each([
    [-1, 5],
    [5, -1],
    [1.5, 5],
    [5, Number.NaN],
    [Number.POSITIVE_INFINITY, 5],
    [5, Number.POSITIVE_INFINITY],
  ])("invalid dimensions (%s, %s) are never accepted", (c, r) => {
    expect(safeCellCount(c, r)).toBe(Number.POSITIVE_INFINITY);
    expect(() =>
      assertRoomGridWithinLimit(
        { columns: c, rows: r, cells: safeCellCount(c, r) },
        MAX_ROOM_GRID_CELLS,
      ),
    ).toThrow(RoomGridTooLargeError);
  });
});

describe("limit configuration", () => {
  it("defaults to 100,000", () => {
    expect(MAX_ROOM_GRID_CELLS).toBe(100_000);
    expect(resolveMaxRoomGridCells()).toBe(100_000);
    expect(resolveMaxRoomGridCells(7)).toBe(7);
  });
  it.each([0, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    "rejects an invalid limit (%s) instead of silently using it",
    (bad) => {
      expect(() => resolveMaxRoomGridCells(bad)).toThrow(RangeError);
      expect(() =>
        roomsFromWallSegments(box(20, 12), [], { maxCells: bad }),
      ).toThrow(RangeError);
    },
  );
});

describe("RoomGridTooLargeError", () => {
  it("is a dedicated, recognisable error carrying the numbers", () => {
    const e = new RoomGridTooLargeError(
      { columns: 11, rows: 9091, cells: 100_001 },
      100_000,
    );
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(RoomGridTooLargeError);
    expect(e.name).toBe("RoomGridTooLargeError");
    expect(e.code).toBe("ROOM_GRID_TOO_LARGE");
    expect(e.cells).toBe(100_001);
    expect(e.limit).toBe(100_000);
    expect(e.message).toContain("100,001");
    expect(e.message).toContain("100,000");
    expect(isRoomGridTooLargeError(e)).toBe(true);
  });
  it("is not confused with other errors", () => {
    expect(isRoomGridTooLargeError(new Error("boom"))).toBe(false);
    expect(isRoomGridTooLargeError(new RangeError("x"))).toBe(false);
    expect(isRoomGridTooLargeError({ code: "ROOM_GRID_TOO_LARGE" })).toBe(
      false,
    );
    expect(isRoomGridTooLargeError(null)).toBe(false);
    expect(isRoomGridTooLargeError("ROOM_GRID_TOO_LARGE")).toBe(false);
  });
  it("describes an unrepresentable cell count in words", () => {
    const e = new RoomGridTooLargeError(
      { columns: 2 ** 27, rows: 2 ** 27, cells: Number.POSITIVE_INFINITY },
      100_000,
    );
    expect(e.message).toContain("unrepresentable");
  });
});

describe("roomsFromWallSegments grid limit", () => {
  afterEach(() => vi.restoreAllMocks());

  it("a plan exactly at the limit is still supported and gives real rooms", () => {
    const segs = sparseGrid(250, 400);
    expect(roomGridSize(segs).cells).toBe(100_000);
    const rooms = roomsFromWallSegments(segs, []);
    expect(rooms.length).toBeGreaterThan(0);
    expect(rooms.reduce((a, r) => a + r.area, 0)).toBeGreaterThan(0);
  });

  it("a plan one cell above the limit throws the dedicated error", () => {
    const segs = sparseGrid(11, 9091);
    let thrown: unknown;
    let result: unknown = "not assigned";
    try {
      result = roomsFromWallSegments(segs, []);
    } catch (e) {
      thrown = e;
    }
    expect(isRoomGridTooLargeError(thrown)).toBe(true);
    const err = thrown as RoomGridTooLargeError;
    expect(err.cells).toBe(100_001);
    expect(err.limit).toBe(100_000);
    // No partial or empty room result was produced instead of the error.
    expect(result).toBe("not assigned");
  });

  it("fails BEFORE any grid allocation (spies on every allocation primitive the grid uses)", () => {
    const from = vi.spyOn(Array, "from");
    const fill = vi.spyOn(Array.prototype, "fill");
    const segs = sparseGrid(11, 9091);
    let thrown: unknown;
    try {
      roomsFromWallSegments(segs, []);
    } catch (e) {
      thrown = e;
    }
    const fromCalls = from.mock.calls.length;
    const fillCalls = fill.mock.calls.length;
    from.mockRestore();
    fill.mockRestore();
    expect(isRoomGridTooLargeError(thrown)).toBe(true);
    expect(fromCalls).toBe(0); // union-find and blockedV/blockedH are built with Array.from
    expect(fillCalls).toBe(0); // each blocked row is new Array(n).fill(false)
  });

  it("control: the same spies DO observe allocation when the plan is within the limit", () => {
    const from = vi.spyOn(Array, "from");
    const fill = vi.spyOn(Array.prototype, "fill");
    roomsFromWallSegments(box(20, 12), []);
    const fromCalls = from.mock.calls.length;
    const fillCalls = fill.mock.calls.length;
    from.mockRestore();
    fill.mockRestore();
    expect(fromCalls).toBeGreaterThan(0);
    expect(fillCalls).toBeGreaterThan(0);
  });

  it("a plan far too large to ever allocate is rejected immediately", () => {
    // 4,000 x 4,000 = 16 million cells. Allocating it would need gigabytes.
    const segs = sparseGrid(4000, 4000);
    expect(roomGridSize(segs).cells).toBe(16_000_000);
    expect(() => roomsFromWallSegments(segs, [])).toThrow(
      RoomGridTooLargeError,
    );
  });

  it("the limit is configurable per call", () => {
    const plan = [...box(20, 12), s(10, 0, 10, 12)]; // 2 cells
    expect(() => roomsFromWallSegments(plan, [], { maxCells: 1 })).toThrow(
      RoomGridTooLargeError,
    );
    expect(roomsFromWallSegments(plan, [], { maxCells: 2 })).toHaveLength(2);
    expect(roomsFromWallSegments(plan, [], { maxCells: 2 })).toEqual(
      roomsFromWallSegments(plan, []),
    );
  });

  it("plans below the limit give exactly the rooms they gave before (limit does not change output)", () => {
    const plan = [
      ...box(20, 12),
      s(10, 0, 10, 12),
      s(0, 6, 10, 6),
      s(10, 8, 20, 8),
    ];
    const labels = [
      { x: 5, y: 3, text: "Bedroom 1" },
      { x: 5, y: 9, text: "Kitchen" },
      { x: 15, y: 4, text: "Living" },
    ];
    const guarded = roomsFromWallSegments(plan, labels);
    const unlimited = roomsFromWallSegments(plan, labels, {
      maxCells: Number.MAX_SAFE_INTEGER,
    });
    expect(guarded).toEqual(unlimited);
    expect(guarded.map((r) => r.area).sort((x, y) => x - y)).toEqual([
      40, 60, 60, 80,
    ]);
    expect(guarded.map((r) => r.name)).toEqual(
      expect.arrayContaining(["Bedroom 1", "Kitchen", "Living"]),
    );
  });

  it("empty, degenerate and non-axis-aligned input behave exactly as before and never throw", () => {
    expect(roomsFromWallSegments([], [])).toEqual([]);
    expect(roomsFromWallSegments([s(0, 0, 10, 0)], [])).toEqual([]);
    expect(roomsFromWallSegments([s(0, 0, 5, 5)], [])).toEqual([]);
    // A non-axis plan never builds a grid, so even a huge one is unchanged: [].
    const diagonalHuge = [...sparseGrid(4000, 4000), s(0, 0, 5, 5)];
    expect(roomsFromWallSegments(diagonalHuge, [])).toEqual([]);
  });

  it("does not mutate its input, whether it succeeds or throws", () => {
    const ok = [...box(20, 12), s(10, 0, 10, 12)];
    const okBefore = JSON.stringify(ok);
    roomsFromWallSegments(ok, [{ x: 5, y: 5, text: "A" }]);
    expect(JSON.stringify(ok)).toBe(okBefore);

    const big = sparseGrid(11, 9091);
    const bigBefore = JSON.stringify(big);
    expect(() => roomsFromWallSegments(big, [])).toThrow(RoomGridTooLargeError);
    expect(JSON.stringify(big)).toBe(bigBefore);
  });
});

describe("parseDxf integration", () => {
  const lines = (segs: Seg[]) =>
    segs.map((q) => ({
      k: "line" as const,
      layer: "WALLS",
      a: [q.x1, q.y1] as [number, number],
      b: [q.x2, q.y2] as [number, number],
    }));
  /** feet ($INSUNITS 2), so the unit is trusted and no confirmation is needed. */
  const dxf = (segs: Seg[]) => dxfText(lines(segs), 0, 2);

  it("a Mode B plan above the limit makes parseDxf throw the dedicated error", () => {
    const text = dxf(sparseGrid(11, 9091));
    let thrown: unknown;
    let parsed: unknown = "not assigned";
    try {
      parsed = parseDxf(text);
    } catch (e) {
      thrown = e;
    }
    expect(isRoomGridTooLargeError(thrown)).toBe(true);
    expect(parsed).toBe("not assigned");
  });

  it("a Mode B plan exactly at the limit still parses", () => {
    const { geometry } = parseDxf(dxf(sparseGrid(250, 400)));
    expect(geometry.rooms.length).toBeGreaterThan(0);
    expect(geometry.walls.length).toBeGreaterThan(0);
  });

  it("maxRoomGridCells is honoured and a small plan below the limit parses identically with or without it", () => {
    const text = dxf([...box(20, 12), s(10, 0, 10, 12)]);
    expect(() => parseDxf(text, { maxRoomGridCells: 1 })).toThrow(
      RoomGridTooLargeError,
    );
    const plain = parseDxf(text);
    const explicit = parseDxf(text, { maxRoomGridCells: 1_000_000 });
    expect(explicit.geometry).toEqual(plain.geometry);
    expect(plain.geometry.rooms).toHaveLength(2);
  });

  it("Mode A (closed polylines) does not use the room grid and ignores the limit", () => {
    const text = dxfText(
      [
        {
          k: "poly",
          layer: "WALLS",
          pts: [
            [0, 0],
            [20, 0],
            [20, 12],
            [0, 12],
          ],
        },
      ],
      0,
      2,
    );
    const limited = parseDxf(text, { maxRoomGridCells: 1 });
    expect(limited.geometry).toEqual(parseDxf(text).geometry);
    expect(limited.geometry.rooms).toHaveLength(1);
  });

  it("every golden plan still gives exactly the geometry captured from the unmodified Stage 3b code (walls, openings and rooms)", () => {
    const baseline = JSON.parse(
      readFileSync(
        join(__dirname, "../eval/golden/golden-baseline.json"),
        "utf8",
      ),
    ) as { cases: Record<string, { geometry: unknown }> };
    const corpus = goldenCorpus();
    expect(corpus.length).toBeGreaterThan(8);
    for (const c of corpus) {
      const base = baseline.cases[c.name];
      expect(base, `baseline entry for ${c.name}`).toBeDefined();
      const got = JSON.parse(JSON.stringify(c.run().geometry));
      expect(got, c.name).toEqual(base.geometry);
    }
  });
});
