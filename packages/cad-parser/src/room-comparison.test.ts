// Stage 3c-2c S2b-1a: the independent room comparison.
import type { Room } from "@vectroq/shared-types";
import { describe, expect, it } from "vitest";
import {
  compareRooms,
  MAX_COMPARISON_DETAILS,
  ROOM_COMPARISON_DEFAULTS,
  type RoomComparison,
  type RoomComparisonOptions,
} from "./room-comparison";

/** A room made of one rectangle. */
const R = (
  name: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Room => ({
  id: name,
  name,
  area: (x1 - x0) * (y1 - y0),
  type: "general",
  shapes: [
    [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  ],
});
/** A room made of unit-cell rectangles, like the real detector produces. */
const cells = (
  name: string,
  x0: number,
  y0: number,
  w: number,
  h: number,
): Room => {
  const shapes: Room["shapes"] = [];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++)
      shapes!.push([
        { x: x0 + i, y: y0 + j },
        { x: x0 + i + 1, y: y0 + j },
        { x: x0 + i + 1, y: y0 + j + 1 },
        { x: x0 + i, y: y0 + j + 1 },
      ]);
  return { id: name, name, area: w * h, type: "general", shapes };
};
const ok = (
  a: Room[],
  b: Room[],
  o?: RoomComparisonOptions,
): RoomComparison => {
  const r = compareRooms(a, b, o);
  if (!r.ok) throw new Error(`comparison failed: ${r.reason}`);
  return r.comparison;
};
const deepFreeze = <T>(v: T): T => {
  if (typeof v === "object" && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v))
      deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
};

describe("S2b-1a room comparison: basic outcomes", () => {
  it("identical rooms match one-to-one and are within tolerance", () => {
    const rooms = [R("Kitchen", 0, 0, 10, 10), R("Bedroom", 10, 0, 20, 10)];
    const c = ok(rooms, rooms);
    expect(c).toMatchObject({
      legacyRoomCount: 2,
      canonicalRoomCount: 2,
      roomCountDelta: 0,
      absoluteAreaDelta: 0,
      relativeAreaDelta: 0,
      matchedCount: 2,
      matchedWithinTolerance: 2,
      matchedOutsideTolerance: 0,
      unmatchedLegacyCount: 0,
      unmatchedCanonicalCount: 0,
      splitCandidateCount: 0,
      mergeCandidateCount: 0,
      labelDifferenceCount: 0,
    });
  });

  it("a small boundary movement still matches; a larger one matches but is outside tolerance", () => {
    const base = [R("A", 0, 0, 10, 10)];
    const small = ok(base, [R("A", 0, 0, 10.04, 10)]); // area +0.4 <= 0.5, centroid 0.02
    expect(small.matchedCount).toBe(1);
    expect(small.matchedWithinTolerance).toBe(1);
    const moved = ok(base, [R("A", 0, 0, 10.2, 10)]); // area +2
    expect(moved.matchedCount).toBe(1);
    expect(moved.matchedOutsideTolerance).toBe(1);
    expect(moved.matchedOutsideToleranceDetails).toHaveLength(1);
    expect(moved.unmatchedLegacyCount + moved.unmatchedCanonicalCount).toBe(0);
  });

  it("reports a different room count and a total-area delta", () => {
    const c = ok(
      [R("A", 0, 0, 10, 10), R("B", 10, 0, 20, 10)],
      [R("A", 0, 0, 10, 10)],
    );
    expect(c.roomCountDelta).toBe(-1);
    expect(c.absoluteAreaDelta).toBe(100);
    expect(c.relativeAreaDelta).toBe(0.5);
    expect(c.missingCount).toBe(1);
    expect(c.unmatchedLegacy).toEqual([
      expect.objectContaining({
        kind: "MISSING",
        room: expect.objectContaining({ name: "B" }),
      }),
    ]);
  });

  it("relative delta is null (not Infinity) when the legacy total is 0", () => {
    const c = ok([], [R("A", 0, 0, 10, 10)]);
    expect(c.relativeAreaDelta).toBeNull();
    expect(c.newCount).toBe(1);
    expect(JSON.parse(JSON.stringify(c)).relativeAreaDelta).toBeNull();
  });

  it("empty on both sides is a valid, empty comparison", () => {
    const c = ok([], []);
    expect(c).toMatchObject({
      matchedCount: 0,
      legacyRoomCount: 0,
      canonicalRoomCount: 0,
    });
  });

  it("a split: one legacy room becomes two canonical rooms", () => {
    const c = ok(
      [R("Hall", 0, 0, 10, 10)],
      [R("Hall", 0, 0, 5, 10), R("Hall 2", 5, 0, 10, 10)],
    );
    expect(c.matchedCount).toBe(0);
    expect(c.splitCandidateCount).toBe(1);
    expect(c.mergeCandidateCount).toBe(0);
    expect(c.splitCandidates[0]).toMatchObject({
      partCount: 2,
      room: { name: "Hall" },
    });
    expect(c.unmatchedLegacy[0].kind).toBe("SPLIT");
    expect(c.unmatchedCanonical.map((u) => u.kind)).toEqual(["SPLIT", "SPLIT"]);
    expect(c.missingCount + c.newCount).toBe(0);
  });

  it("a merge: two legacy rooms become one canonical room", () => {
    const c = ok(
      [R("A", 0, 0, 5, 10), R("B", 5, 0, 10, 10)],
      [R("AB", 0, 0, 10, 10)],
    );
    expect(c.matchedCount).toBe(0);
    expect(c.mergeCandidateCount).toBe(1);
    expect(c.splitCandidateCount).toBe(0);
    expect(c.mergeCandidates[0]).toMatchObject({
      partCount: 2,
      room: { name: "AB" },
    });
    expect(c.unmatchedLegacy.map((u) => u.kind)).toEqual(["MERGED", "MERGED"]);
    expect(c.unmatchedCanonical[0].kind).toBe("MERGED");
  });

  it("a missing room and a new room are not called split or merge", () => {
    const c = ok(
      [R("A", 0, 0, 10, 10), R("Gone", 30, 0, 40, 10)],
      [R("A", 0, 0, 10, 10), R("Fresh", 50, 0, 60, 10)],
    );
    expect(c.matchedCount).toBe(1);
    expect(c.missingCount).toBe(1);
    expect(c.newCount).toBe(1);
    expect(c.splitCandidateCount + c.mergeCandidateCount).toBe(0);
    expect(c.unmatchedLegacy[0]).toMatchObject({ kind: "MISSING" });
    expect(c.unmatchedCanonical[0]).toMatchObject({ kind: "NEW" });
  });

  it("an overlapping room that is neither matched nor split/merged is a boundary CHANGE", () => {
    const c = ok([R("A", 0, 0, 10, 10)], [R("A", 0, 0, 10, 6)]); // IoU 0.6
    expect(c.matchedCount).toBe(0);
    expect(c.changedLegacyCount).toBe(1);
    expect(c.changedCanonicalCount).toBe(1);
    expect(c.missingCount + c.newCount).toBe(0);
    expect(c.splitCandidateCount + c.mergeCandidateCount).toBe(0);
  });

  it("slivers are counted on each side and never matched, missing or new", () => {
    const c = ok(
      [R("A", 0, 0, 10, 10), R("sl", 50, 50, 50.5, 50.5)],
      [R("A", 0, 0, 10, 10), R("sc", 70, 70, 70.4, 70.4)],
    );
    expect(c.legacySliverCount).toBe(1);
    expect(c.canonicalSliverCount).toBe(1);
    expect(c.matchedCount).toBe(1);
    expect(c.missingCount + c.newCount).toBe(0);
    expect(c.slivers.map((s) => s.side)).toEqual(["LEGACY", "CANONICAL"]);
    // counts reconcile
    expect(c.legacyRoomCount).toBe(
      c.matchedCount + c.unmatchedLegacyCount + c.legacySliverCount,
    );
    expect(c.canonicalRoomCount).toBe(
      c.matchedCount + c.unmatchedCanonicalCount + c.canonicalSliverCount,
    );
  });

  it("reports label differences on matched pairs, but not for auto-named rooms", () => {
    const c = ok(
      [
        R("Kitchen", 0, 0, 10, 10),
        R("Room 1", 10, 0, 20, 10),
        R("Hall", 20, 0, 30, 10),
      ],
      [
        R("Bedroom", 0, 0, 10, 10),
        R("Room 7", 10, 0, 20, 10),
        R("Hall", 20, 0, 30, 10),
      ],
    );
    expect(c.matchedCount).toBe(3);
    expect(c.labelDifferenceCount).toBe(1);
    expect(c.labelDifferences).toEqual([
      { legacyName: "Kitchen", canonicalName: "Bedroom" },
    ]);
  });

  it("works on cell-built rooms with different grids (exact overlap on the compressed grid)", () => {
    const legacy = [cells("A", 0, 0, 4, 3)];
    const canonical = [R("A", 0, 0, 4, 3)];
    const c = ok(legacy, canonical);
    expect(c.matchedCount).toBe(1);
    expect(c.matchedWithinTolerance).toBe(1);
    expect(c.matchedOutsideToleranceDetails).toEqual([]);
  });
});

describe("S2b-1a room comparison: thresholds (below / at / above)", () => {
  const matched = (c: RoomComparison) => c.matchedCount;
  it("IoU 0.9: 0.89 does not match, 0.9 matches, 0.91 matches", () => {
    const L = [R("A", 0, 0, 10, 1)];
    expect(matched(ok(L, [R("A", 0, 0, 8.9, 1)]))).toBe(0); // 0.89
    expect(matched(ok(L, [R("A", 0, 0, 9, 1)]))).toBe(1); // exactly 0.9
    expect(matched(ok(L, [R("A", 0, 0, 9.1, 1)]))).toBe(1); // 0.91
  });

  it("centroid tolerance 0.05 ft: 0.04 and 0.05 are within, 0.06 is outside", () => {
    const L = [R("A", 0, 0, 100, 100)];
    const within = (dx: number) =>
      ok(L, [R("A", dx, 0, 100 + dx, 100)]).matchedWithinTolerance;
    expect(within(0.04)).toBe(1);
    expect(within(0.05)).toBe(1);
    expect(within(0.06)).toBe(0);
  });

  it("area tolerance max(0.5%, 0.1 sq ft): relative branch (100 sq ft -> 0.5)", () => {
    const L = [R("A", 0, 0, 10, 10)];
    const within = (w: number) =>
      ok(L, [R("A", 0, 0, w, 10)]).matchedWithinTolerance;
    expect(within(10.04)).toBe(1); // +0.4
    expect(within(10.05)).toBe(1); // +0.5 (at)
    expect(within(10.06)).toBe(0); // +0.6
  });

  it("area tolerance: absolute branch (10 sq ft -> 0.1, not 0.05)", () => {
    const L = [R("A", 0, 0, 10, 1)];
    const within = (w: number) =>
      ok(L, [R("A", 0, 0, w, 1)]).matchedWithinTolerance;
    expect(within(10.09)).toBe(1);
    expect(within(10.1)).toBe(1); // +0.1 (at; centroid 0.05, also at)
    expect(within(10.11)).toBe(0);
  });

  it("sliver 1 sq ft: 0.99 is a sliver, 1.0 and 1.01 are rooms", () => {
    const sl = (a: number) =>
      ok([R("x", 0, 0, a, 1)], [R("x", 0, 0, a, 1)]).legacySliverCount;
    expect(sl(0.99)).toBe(1);
    expect(sl(1)).toBe(0);
    expect(sl(1.01)).toBe(0);
  });

  it("material overlap 0.1: at the threshold a part counts, just below it does not", () => {
    const L = [R("L", 0, 0, 10, 10)];
    const at = ok(L, [R("c1", 0, 0, 9, 10), R("c2", 9, 0, 10, 10)]); // c2 covers exactly 0.1 of L
    expect(at.splitCandidateCount).toBe(1);
    expect(at.matchedCount).toBe(1); // L <-> c1 (IoU exactly 0.9) while ALSO a split candidate
    const below = ok(L, [R("c1", 0, 0, 9, 10), R("c2", 9.01, 0, 10, 10)]);
    expect(below.splitCandidateCount).toBe(0);
  });

  it("defaults are the documented provisional values", () => {
    expect(ROOM_COMPARISON_DEFAULTS).toMatchObject({
      iouThreshold: 0.9,
      centroidToleranceFt: 0.05,
      areaRelTolerance: 0.005,
      areaAbsToleranceSqFt: 0.1,
      sliverAreaSqFt: 1,
    });
    expect(ok([], []).thresholds.iouThreshold).toBe(0.9);
  });
});

describe("S2b-1a room comparison: matching is greedy, and exact above IoU 0.5", () => {
  // 1-D rooms (height 1). C1=[0,10], C2=[10,20]; L1=[4,14] overlaps both, L2=[0,4] overlaps C1 only.
  const L = [R("L1", 4, 0, 14, 1), R("L2", 0, 0, 4, 1)];
  const C = [R("C1", 0, 0, 10, 1), R("C2", 10, 0, 20, 1)];

  it("COUNTEREXAMPLE: below 0.5 greedy is not globally optimal", () => {
    // IoU: L1-C1 = 6/14 = 0.4286 (best), L1-C2 = 4/16 = 0.25, L2-C1 = 4/10 = 0.4.
    // Optimal assignment (L1-C2, L2-C1) matches 2 rooms; greedy takes L1-C1 first and matches 1.
    const c = ok(L, C, { iouThreshold: 0.2 });
    expect(c.matchedCount).toBe(1);
    const iouL1C2 = 4 / (10 + 10 - 4);
    const iouL2C1 = 4 / (4 + 10 - 4);
    expect(iouL1C2).toBeGreaterThanOrEqual(0.2);
    expect(iouL2C1).toBeGreaterThanOrEqual(0.2);
    // so an optimal 2-matching exists that greedy missed: the documented failure boundary
    expect(2).toBeGreaterThan(c.matchedCount);
  });

  it("above 0.5 every room has at most one candidate, so greedy equals the exhaustive answer", () => {
    // Deterministic pseudo-random rectangles; compare with brute-force candidate counting.
    let seed = 12345;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let trial = 0; trial < 60; trial++) {
      const leg: Room[] = [],
        can: Room[] = [];
      for (let k = 0; k < 4; k++) {
        const x0 = k * 12;
        leg.push(R(`L${k}`, x0, 0, x0 + 10, 10));
        const dx = (rnd() - 0.5) * 6,
          dw = (rnd() - 0.5) * 6;
        can.push(R(`C${k}`, x0 + dx, 0, x0 + 10 + dx + dw, 10));
      }
      const th = 0.55;
      const c = ok(leg, can, { iouThreshold: th });
      // brute force: count pairs with IoU >= th; each room has at most one, so matches == pairs
      let pairs = 0;
      const per = new Map<number, number>();
      leg.forEach((a, i) =>
        can.forEach((b) => {
          const A = a.shapes![0],
            B = b.shapes![0];
          const w = Math.max(
            0,
            Math.min(A[1].x, B[1].x) - Math.max(A[0].x, B[0].x),
          );
          const inter = w * 10;
          const iou = inter / (a.area + b.area - inter);
          if (iou >= th - 1e-12) {
            pairs++;
            per.set(i, (per.get(i) ?? 0) + 1);
          }
        }),
      );
      expect([...per.values()].every((n) => n === 1)).toBe(true);
      expect(c.matchedCount).toBe(pairs);
    }
  });

  it("ties on IoU are broken by centroid distance then geometry order, never by input order", () => {
    // Two canonical rooms with IDENTICAL IoU against one legacy room; the nearer centroid wins.
    const leg = [R("L", 0, 0, 10, 1)];
    const can = [R("Far", 0.5, 0, 10.5, 1), R("Near", -0.5, 0, 9.5, 1)];
    // both have inter 9.5, same IoU; centroids differ by 0.5 each -> a true tie broken by order
    const a = ok(leg, can, { iouThreshold: 0.5 });
    const b = ok(leg, [...can].reverse(), { iouThreshold: 0.5 });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.matchedCount).toBe(1);
  });

  it("two adjacent rooms with similar scores are matched to their own partner", () => {
    const leg = [R("A", 0, 0, 10, 10), R("B", 10, 0, 20, 10)];
    const can = [R("A", 0.3, 0, 10.3, 10), R("B", 10.3, 0, 20.3, 10)];
    const c = ok(leg, can);
    expect(c.matchedCount).toBe(2);
    expect(c.labelDifferenceCount).toBe(0); // A<->A, B<->B, not crossed
  });
});

describe("S2b-1a room comparison: bounds, failures, determinism, purity", () => {
  it("keeps at most 20 unmatched details but counts every room", () => {
    const leg: Room[] = [];
    for (let i = 0; i < 30; i++)
      leg.push(R(`G${i}`, i * 20, 0, i * 20 + 10, 10));
    const c = ok(leg, []);
    expect(c.unmatchedLegacyCount).toBe(30);
    expect(c.missingCount).toBe(30);
    expect(c.unmatchedLegacy).toHaveLength(20);
    expect(MAX_COMPARISON_DETAILS).toBe(20);
    expect(c.unmatchedLegacy[0].room.name).toBe("G0");
    expect(c.unmatchedLegacy[19].room.name).toBe("G19");
  });

  it("bounds the size of the result however many rooms differ", () => {
    const leg: Room[] = [],
      can: Room[] = [];
    for (let i = 0; i < 200; i++) {
      leg.push(R(`L${i}`, i * 20, 0, i * 20 + 10, 10));
      can.push(R(`C${i}`, i * 20, 100, i * 20 + 10, 110));
    }
    const small = JSON.stringify(ok(leg.slice(0, 25), can.slice(0, 25))).length;
    const big = JSON.stringify(ok(leg, can)).length;
    expect(big).toBeLessThan(small * 1.5);
  });

  it("is deterministic and independent of the input room order", () => {
    const leg = [
      R("A", 0, 0, 10, 10),
      R("B", 10, 0, 20, 10),
      R("C", 0, 10, 20, 20),
    ];
    const can = [
      R("A", 0.2, 0, 10, 10),
      R("B", 10, 0, 20, 10),
      R("Cx", 0, 10, 20, 20),
    ];
    const base = JSON.stringify(ok(leg, can));
    expect(JSON.stringify(ok(leg, can))).toBe(base);
    expect(JSON.stringify(ok([...leg].reverse(), can))).toBe(base);
    expect(JSON.stringify(ok(leg, [...can].reverse()))).toBe(base);
    expect(
      JSON.stringify(ok([leg[1], leg[2], leg[0]], [can[2], can[0], can[1]])),
    ).toBe(base);
  });

  it("does not mutate its inputs and keeps no reference to them", () => {
    const leg = deepFreeze([R("A", 0, 0, 10, 10)]);
    const can = deepFreeze([R("A", 0, 0, 10, 10)]);
    const c = ok(leg, can);
    expect(c.unmatchedLegacy).toEqual([]);
    const j = JSON.stringify(c);
    expect(j).not.toContain("shapes");
  });

  it("fails (never throws) on non-finite room geometry", () => {
    const bad = R("A", 0, 0, 10, 10);
    bad.shapes![0][2].x = Number.NaN;
    expect(compareRooms([bad], [R("A", 0, 0, 10, 10)])).toEqual({
      ok: false,
      reason: "NON_FINITE_ROOM_GEOMETRY",
      side: "LEGACY",
    });
    const inf = R("B", 0, 0, 10, 10);
    inf.area = Infinity;
    expect(compareRooms([R("B", 0, 0, 10, 10)], [inf])).toMatchObject({
      ok: false,
      reason: "NON_FINITE_ROOM_GEOMETRY",
      side: "CANONICAL",
    });
  });

  it("fails on missing shapes, non-rectangular shapes and malformed rooms", () => {
    const noShapes = {
      ...R("A", 0, 0, 10, 10),
      shapes: undefined,
    } as unknown as Room;
    expect(compareRooms([noShapes], [])).toMatchObject({
      ok: false,
      reason: "ROOM_SHAPES_MISSING",
    });
    const tri = R("T", 0, 0, 10, 10);
    tri.shapes = [
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 0, y: 10 },
      ],
    ];
    expect(compareRooms([tri], [])).toMatchObject({
      ok: false,
      reason: "SHAPE_NOT_RECTANGLE",
    });
    const skew = R("S", 0, 0, 10, 10);
    skew.shapes = [
      [
        { x: 0, y: 0 },
        { x: 10, y: 1 },
        { x: 10, y: 10 },
        { x: 0, y: 10 },
      ],
    ];
    expect(compareRooms([skew], [])).toMatchObject({
      ok: false,
      reason: "SHAPE_NOT_RECTANGLE",
    });
    expect(compareRooms([null as unknown as Room], [])).toMatchObject({
      ok: false,
      reason: "ROOM_MALFORMED",
    });
    expect(compareRooms("x" as unknown as Room[], [])).toMatchObject({
      ok: false,
      reason: "ROOMS_NOT_ARRAY",
    });
  });

  it("fails with COMPARISON_OVER_BUDGET instead of allocating beyond the compressed-grid cap", () => {
    const leg = [R("A", 0, 0, 10, 10), R("B", 20, 0, 30, 10)];
    const can = [R("A", 0.5, 0.5, 10.5, 10.5), R("B", 20.5, 0.5, 30.5, 10.5)];
    expect(compareRooms(leg, can, { maxCompressedCells: 4 })).toMatchObject({
      ok: false,
      reason: "COMPARISON_OVER_BUDGET",
    });
    expect(compareRooms(leg, can, { maxCompressedCells: 1000 }).ok).toBe(true);
  });

  it("rejects invalid options", () => {
    for (const bad of [
      { iouThreshold: 0 },
      { iouThreshold: 1.5 },
      { iouThreshold: Number.NaN },
      { centroidToleranceFt: -1 },
      { materialOverlap: 0 },
      { maxCompressedCells: 0 },
      { maxCompressedCells: 1.5 },
    ] as RoomComparisonOptions[])
      expect(compareRooms([], [], bad)).toMatchObject({
        ok: false,
        reason: "INVALID_OPTIONS",
      });
  });
});

describe("S2b-1a room comparison: exact-boundary and ordering pins", () => {
  it("centroid tolerance is inclusive, checked with exactly representable values", () => {
    const L = [R("A", 0, 0, 100, 100)];
    const o = { centroidToleranceFt: 0.5 };
    expect(ok(L, [R("A", 0.5, 0, 100.5, 100)], o).matchedWithinTolerance).toBe(
      1,
    ); // exactly 0.5
    expect(
      ok(L, [R("A", 0.75, 0, 100.75, 100)], o).matchedWithinTolerance,
    ).toBe(0);
  });

  it("area tolerance is inclusive, checked with exactly representable values", () => {
    const L = [R("A", 0, 0, 10, 1)];
    const o = {
      areaRelTolerance: 0,
      areaAbsToleranceSqFt: 0.5,
      centroidToleranceFt: 5,
    };
    expect(ok(L, [R("A", 0, 0, 10.5, 1)], o).matchedWithinTolerance).toBe(1); // delta exactly 0.5
    expect(ok(L, [R("A", 0, 0, 10.75, 1)], o).matchedWithinTolerance).toBe(0);
  });

  it("an IoU tie is broken by the NEARER centroid, not by room order", () => {
    // Both canonical rooms have IoU exactly 0.3 with L; Cb's centroid is nearer.
    const L = [R("L", 0, 0, 10, 1)];
    const C = [R("Ca", 0, 0, 3, 1), R("Cb", 5, 0, 8, 1)];
    const c = ok(L, C, { iouThreshold: 0.3 });
    expect(c.matchedCount).toBe(1);
    expect(c.unmatchedCanonical.map((u) => u.room.name)).toEqual(["Ca"]);
  });

  it("detail lists are ordered by geometry (minX, then minY), whatever the input order", () => {
    const rooms = [
      R("later", 10, 0, 20, 10),
      R("up", 0, 10, 10, 20),
      R("first", 0, 0, 10, 10),
    ];
    const c = ok(rooms, []);
    expect(c.unmatchedLegacy.map((u) => u.room.name)).toEqual([
      "first",
      "up",
      "later",
    ]);
    expect(
      ok([...rooms].reverse(), []).unmatchedLegacy.map((u) => u.room.name),
    ).toEqual(["first", "up", "later"]);
  });
});
