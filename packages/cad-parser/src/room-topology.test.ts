// Stage 3c-1: opt-in junction snapping for Mode B room detection.
import { describe, expect, it } from "vitest";
import { dxfToGeometryDetailed } from "./dxf-to-geometry";
import { normalizeModeBSegments } from "./mode-b-walls";
import { roomsFromWallSegments, type Seg } from "./line-plan";
import { RoomGridTooLargeError } from "./room-grid";
import {
  ROOM_TOPOLOGY_DEFAULTS,
  fitsSquare,
  ledgerMatchesSegments,
  planRoomTopology,
  refinementViolation,
  withMutualPartners,
} from "./room-topology";
import { ParseReport } from "./report";
import { analyzeEndpointTopology } from "./topology";
import { PARSER_VERSION } from "./report";

type P = [number, number];
const line = (layer: string, a: P, b: P) => ({
  type: "LINE",
  layer,
  vertices: [
    { x: a[0], y: a[1] },
    { x: b[0], y: b[1] },
  ],
});
const W = (a: P, b: P) => line("WALLS", a, b);
const LBL = (x: number, y: number, text: string) => ({
  type: "TEXT",
  layer: "LABELS",
  startPoint: { x, y },
  text,
});
/** 20 x 10 box; the top wall stops `topEnd` short of the right wall corner when < 20. */
const box = (topEnd = 20) => [
  W([0, 0], [20, 0]),
  W([20, 0], [20, 10]),
  W([topEnd, 10], [0, 10]),
  W([0, 10], [0, 0]),
];
/** vertical partition at x whose top end stops `gap` below the top wall */
const part = (x: number, gap: number) => W([x, 0], [x, 10 - gap]);

const run = (entities: unknown[], snap: boolean, cfg = {}, trusted = true) =>
  dxfToGeometryDetailed({ entities } as never, undefined, {
    unitTrusted: trusted,
    junctionSnapping: snap,
    roomTopology: cfg,
  });
const areas = (g: { rooms: { area: number }[] }) =>
  g.rooms.map((r) => r.area).sort((a, b) => a - b);

function ledgerOf(raw: Seg[]) {
  const { legacySegs, provenance } = normalizeModeBSegments(raw, {
    merge: true,
  });
  return {
    legacy: legacySegs,
    ledger: analyzeEndpointTopology(legacySegs, provenance),
  };
}
const seg = (x1: number, y1: number, x2: number, y2: number): Seg => ({
  x1,
  y1,
  x2,
  y2,
});
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === "object") {
    Object.values(o as object).forEach(deepFreeze);
    Object.freeze(o);
  }
  return o;
};

describe("default off", () => {
  const ents = [...box(19.96)];
  it("omitted or false: identical geometry, no planner result", () => {
    const a = run(ents, false);
    const b = dxfToGeometryDetailed({ entities: ents } as never, undefined, {
      unitTrusted: true,
    });
    expect(a.geometry).toEqual(b.geometry);
    expect(a.roomTopology).toBeUndefined();
    expect(b.roomTopology).toBeUndefined();
    expect(a.geometry.rooms).toEqual([]); // the leaky box has no room as drawn
  });
  it("true with an untrusted unit still runs the existing path", () => {
    const a = run(ents, true, {}, false);
    expect(a.geometry.rooms).toEqual([]);
    expect(a.roomTopology).toBeUndefined();
  });
  it("PARSER_VERSION was bumped for this behaviour change", () => {
    expect(PARSER_VERSION).toBe("0.3.2-stage3c2b");
  });
});

describe("snapping enabled: expected rooms", () => {
  it("repairs a leaky box (top wall 0.04 ft short of the corner)", () => {
    const r = run(box(19.96), true);
    expect(areas(r.geometry)).toEqual([200]);
    expect(r.roomTopology!.status).toBe("APPLIED");
    expect(r.roomTopology!.applied).toHaveLength(1);
    expect(r.roomTopology!.applied[0]).toMatchObject({ kind: "L", seg: 2 });
  });

  it("a legitimate split: a partition 0.04 ft short of the top wall makes two rooms", () => {
    const ents = [...box(), part(10, 0.04)];
    expect(areas(run(ents, false).geometry)).toEqual([200]);
    const r = run(ents, true);
    expect(areas(r.geometry)).toEqual([100, 100]);
    expect(r.roomTopology!.applied[0].kind).toBe("T");
  });

  it("bathroom and kitchen labels classify after the split", () => {
    const ents = [
      ...box(),
      part(8, 0.04),
      part(14, 0.04),
      LBL(4, 5, "BEDROOM"),
      LBL(11, 5, "KITCHEN"),
      LBL(17, 5, "BATH"),
    ];
    const before = run(ents, false).geometry.rooms;
    expect(before).toHaveLength(1);
    expect(before[0].type).toBe("general");
    const after = run(ents, true).geometry.rooms;
    expect(after.map((x) => [x.name, x.type, x.area])).toEqual([
      ["Bedroom", "general", 80],
      ["Kitchen", "kitchen", 60],
      ["Bath", "bathroom", 60],
    ]);
  });

  it("an unlabeled sliver (0.5 ft strip) is rolled back to the as-drawn room", () => {
    const ents = [...box(), part(0.5, 0.04)];
    const r = run(ents, true);
    expect(r.roomTopology!.status).toBe("ALL_ROLLED_BACK");
    expect(r.roomTopology!.rolledBack).toHaveLength(1);
    expect(r.geometry.rooms).toEqual(run(ents, false).geometry.rooms);
    expect(areas(r.geometry)).toEqual([200]);
  });

  it("a pre-existing sliver is preserved while a real split is still taken", () => {
    const sliver = [
      W([1, 1], [1.5, 1]),
      W([1.5, 1], [1.5, 9]),
      W([1.5, 9], [1, 9]),
      W([1, 9], [1, 1]),
    ];
    const ents = [...box(), ...sliver, part(10, 0.04)];
    expect(areas(run(ents, false).geometry)).toEqual([4, 196]);
    const r = run(ents, true);
    expect(r.roomTopology!.status).toBe("APPLIED");
    expect(areas(r.geometry)).toEqual([4, 96, 100]);
  });

  it("a 2 ft cavity exceeds T = 1.25 ft, so it is kept (heuristic limit, not intent)", () => {
    const ents = [...box(), part(2, 0.04)];
    const r = run(ents, true);
    expect(r.roomTopology!.status).toBe("APPLIED");
    expect(areas(r.geometry)).toEqual([20, 180]);
    // the threshold is configurable: at 2.5 ft the same strip is thin and rolled back
    const t = run(ents, true, { thinRoomFt: 2.5 });
    expect(t.roomTopology!.status).toBe("ALL_ROLLED_BACK");
    expect(areas(t.geometry)).toEqual([200]);
  });

  it("iteration cap 0 falls back to the complete as-drawn rooms", () => {
    const ents = [...box(), part(0.5, 0.04)];
    const r = run(ents, true, { maxRollbackIterations: 0 });
    expect(r.roomTopology!.status).toBe("FALLBACK_ITERATION_CAP");
    expect(r.geometry.rooms).toEqual(run(ents, false).geometry.rooms);
  });

  it("a rollback keeps unrelated good snaps (split) and drops only the sliver snap", () => {
    const ents = [...box(), part(0.5, 0.04), part(12, 0.04)];
    const r = run(ents, true);
    expect(r.roomTopology!.status).toBe("APPLIED");
    expect(r.roomTopology!.applied.map((s) => s.seg)).toEqual([5]);
    expect(r.roomTopology!.rolledBack.map((s) => s.seg)).toEqual([4]);
    expect(areas(r.geometry)).toEqual([80, 120]);
  });

  it("several snaps contributing to ONE thin room are all rolled back", () => {
    // two partitions 0.6 ft apart: the strip between them is bounded by both extensions
    const ents = [...box(), part(8, 0.04), part(8.6, 0.04)];
    const r = run(ents, true);
    expect(r.roomTopology!.rolledBack.map((s) => s.seg).sort()).toEqual([4, 5]);
    expect(r.geometry.rooms).toEqual(run(ents, false).geometry.rooms);
  });

  it("a snap whose extension is already covered by another wall is never blamed", () => {
    // a second (overlapping, offset) wall already closes the gap line, so the
    // sliver is attributed to nothing -> verified fallback to the as-drawn rooms
    const ents = [
      ...box(),
      part(0.5, 0.04),
      W([0.5, 9.96], [0.5, 10]), // covers the extension edge
    ];
    const r = run(ents, true);
    expect([
      "ALL_ROLLED_BACK",
      "FALLBACK_ATTRIBUTION",
      "NO_ELIGIBLE_SNAPS",
    ]).toContain(r.roomTopology!.status);
    expect(r.geometry.rooms).toEqual(run(ents, false).geometry.rooms);
  });
});

describe("ineligible situations never snap", () => {
  const baseline = (ents: unknown[]) => run(ents, false).geometry.rooms;
  const same = (ents: unknown[]) => {
    const r = run(ents, true);
    expect(r.geometry.rooms).toEqual(baseline(ents));
    expect(r.roomTopology!.applied).toHaveLength(0);
    return r.roomTopology!;
  };
  it("collinear bridge (top wall split with a 0.04 ft gap)", () => {
    const ents = [
      W([0, 0], [20, 0]),
      W([20, 0], [20, 10]),
      W([20, 10], [10.02, 10]),
      W([9.98, 10], [0, 10]),
      W([0, 10], [0, 0]),
    ];
    same(ents);
    expect(baseline(ents)).toEqual([]);
  });
  it("report-only gap (0.12 ft) is not repaired", () => {
    same([...box(), part(10, 0.12)]);
  });
  it("isolated end far from any wall is not repaired", () => {
    same([...box(), W([5, 3], [5, 6])]);
  });
  it("ambiguous: an end within tolerance of two walls at different junctions", () => {
    same([...box(), part(10, 0.03), W([5, 9.99], [15, 9.99])]);
  });
  it("short-segment target is not used", () => {
    const ents = [
      W([0, 0], [20, 0]),
      W([20, 0], [20, 10]),
      W([0, 10], [20, 10]),
      W([0, 10], [0, 0]),
      W([10, 0], [10, 4.96]),
      W([9.96, 5], [10.04, 5]), // 0.08 ft: short, 0.04 ft above the partition end
    ];
    const p = same(ents);
    expect(p.applied).toHaveLength(0);
  });
  it("a non-axis-aligned plan keeps the existing result", () => {
    const ents = [
      W([0, 0], [20, 0]),
      W([20, 0], [20, 10]),
      W([20, 10], [0, 9]),
      W([0, 9], [0, 0]),
    ];
    const r = run(ents, true);
    expect(r.roomTopology!.status).toBe("NOT_AXIS_ALIGNED");
    expect(r.geometry.rooms).toEqual(baseline(ents));
  });
  it("Mode A (closed polylines) is untouched", () => {
    const ents = [
      {
        type: "LWPOLYLINE",
        layer: "WALLS",
        vertices: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
          { x: 0, y: 10 },
        ],
      },
      W([20, 0], [20, 10]),
    ];
    const a = run(ents, true);
    expect(a.roomTopology).toBeUndefined();
    expect(a.geometry).toEqual(run(ents, false).geometry);
  });
});

describe("physical walls and openings are never affected", () => {
  const ents = [
    ...box(),
    part(10, 0.04),
    line("DOORS", [4, 0], [6, 0]),
    line("WINDOWS", [20, 3], [20, 6]),
    line("DOORS", [10, 3], [10, 5]),
    LBL(5, 5, "BEDROOM"),
  ];
  it("walls and openings are deeply equal with and without snapping", () => {
    const off = run(ents, false).geometry;
    const on = run(ents, true).geometry;
    expect(on.rooms).not.toEqual(off.rooms); // the room result did change
    expect(on.walls).toEqual(off.walls);
    expect(on.openings).toEqual(off.openings);
    expect(on.walls.find((w) => w.id === "wall-4")).toMatchObject({
      startX: 10,
      startY: 0,
      endX: 10,
      endY: 9.96, // the drawn end, NOT the snapped one
    });
  });
  it("opening host, hinge and swing fields are unchanged", () => {
    const off = run(ents, false).geometry.openings;
    const on = run(ents, true).geometry.openings;
    expect(JSON.stringify(on)).toBe(JSON.stringify(off));
  });
  it("frozen inputs are never mutated", () => {
    const frozen = deepFreeze(JSON.parse(JSON.stringify(ents)));
    expect(() => run(frozen, true)).not.toThrow();
    const { legacy, ledger } = ledgerOf([
      seg(0, 0, 20, 0),
      seg(20, 0, 20, 10),
      seg(20, 10, 0, 10),
      seg(0, 10, 0, 0),
      seg(10, 0, 10, 9.96),
    ]);
    deepFreeze(legacy);
    deepFreeze(ledger);
    expect(() =>
      planRoomTopology(legacy, [], ledger, { unitTrusted: true }),
    ).not.toThrow();
  });
  it("provenance of an applied snap reaches the raw DXF entity and the physical wall", () => {
    const e = [...box(), LBL(1, 1, "x"), part(10, 0.04)];
    const p = run(e, true).roomTopology!.applied[0];
    expect(p.provenance.entityIndices).toEqual([5]); // DXF entity index of the partition
    expect(p.provenance.wallIds).toEqual(["wall-4"]);
    expect(p.provenance.rawIndices).toEqual([4]);
  });
});

describe("alias stability (dedupeWithAliases keeps the first representative)", () => {
  const ends = (a: number, b: number) => [
    W([10, 0], [10, 10 - a]),
    W([10, 0], [10, 10 - b]),
  ];
  const perms = <T>(a: T[]): T[][] =>
    a.length <= 1
      ? [a]
      : a.flatMap((x, i) =>
          perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]),
        );
  const flip = (e: any) => ({ ...e, vertices: [...e.vertices].reverse() });
  const outcomes = (gapA: number, gapB: number) => {
    const set = new Set<string>();
    const statuses = new Set<string>();
    const reasons = new Set<string>();
    const dup = ends(gapA, gapB);
    for (const order of perms([...box(), ...dup])) {
      for (const f of [0, 1, 2, 3]) {
        const e = order.map((x) =>
          x === dup[0] && f & 1 ? flip(x) : x === dup[1] && f & 2 ? flip(x) : x,
        );
        const r = run(e, true);
        set.add(JSON.stringify(r.geometry.rooms));
        statuses.add(r.roomTopology!.status);
        r.roomTopology!.skipped.forEach((s) => reasons.add(s.reason));
      }
    }
    return { rooms: set, statuses, reasons };
  };
  it("0.046 / 0.054 ft: identical rooms for every order and direction; no snap", () => {
    const o = outcomes(0.046, 0.054);
    expect(o.rooms.size).toBe(1);
    expect(JSON.parse([...o.rooms][0]).length).toBe(1);
    expect(JSON.parse([...o.rooms][0])[0].area).toBe(200);
    expect(o.reasons.has("ALIAS_AMBIGUOUS")).toBe(true); // the order that saw 0.046 first
  });
  it("0.049 / 0.051 ft: identical rooms for every order and direction; no snap", () => {
    const o = outcomes(0.049, 0.051);
    expect(o.rooms.size).toBe(1);
    expect(JSON.parse([...o.rooms][0]).length).toBe(1);
    expect(o.reasons.has("ALIAS_AMBIGUOUS")).toBe(true);
  });
  it("safely below the threshold (0.020 / 0.024 ft): always snapped, identical rooms", () => {
    const o = outcomes(0.02, 0.024);
    expect(o.rooms.size).toBe(1);
    expect(JSON.parse([...o.rooms][0]).map((r: any) => r.area)).toEqual([
      100, 100,
    ]);
    expect(o.statuses).toEqual(new Set(["APPLIED"]));
    expect(o.reasons.has("ALIAS_AMBIGUOUS")).toBe(false);
  });
  it("safely above the threshold (0.120 / 0.124 ft): never snapped, identical rooms", () => {
    const o = outcomes(0.12, 0.124);
    expect(o.rooms.size).toBe(1);
    expect(JSON.parse([...o.rooms][0]).length).toBe(1);
    expect(o.statuses).not.toContain("APPLIED");
  });
  it("alias offset uses the recorded offsetFt (a 0.046 gap with NO alias still snaps)", () => {
    const r = run([...box(), W([10, 0], [10, 9.954])], true);
    expect(areas(r.geometry)).toEqual([100, 100]);
  });
  it("mutual L pair: one end near the threshold rejects the whole pair in every order", () => {
    // top wall 0.046 short of the right wall, doubled with a 0.054 copy
    const top = [W([19.954, 10], [0, 10]), W([19.946, 10], [0, 10])];
    const set = new Set<string>();
    for (const order of perms([
      W([0, 0], [20, 0]),
      W([20, 0], [20, 10]),
      W([0, 10], [0, 0]),
      ...top,
    ]))
      set.add(JSON.stringify(run(order, true).geometry.rooms));
    expect(set.size).toBe(1);
  });
});

describe("randomized: determinism, invariants and verified results", () => {
  let seed = 20260101;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const gaps = [0, 0.02, 0.03, 0.04, 0.046, 0.049, 0.051, 0.054, 0.12];
  const shuffle = <T>(a: T[]) => {
    const b = [...a];
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  };
  const flip = (e: any) => ({ ...e, vertices: [...e.vertices].reverse() });
  const key = (n: number) => Math.round(n / 0.01) * 0.01;
  function plan() {
    const w = 10 + Math.floor(rnd() * 20);
    const h = 8 + Math.floor(rnd() * 8);
    const ents: any[] = [
      W([0, 0], [w, 0]),
      W([w, 0], [w, h]),
      W(
        [w - (rnd() < 0.3 ? gaps[Math.floor(rnd() * gaps.length)] : 0), h],
        [0, h],
      ),
      W([0, h], [0, 0]),
    ];
    for (let i = 0, k = 1 + Math.floor(rnd() * 4); i < k; i++) {
      const vert = rnd() < 0.5;
      const c = Math.round((0.4 + rnd() * ((vert ? w : h) - 1)) * 4) / 4;
      const gap = gaps[Math.floor(rnd() * gaps.length)];
      const hi = (vert ? h : w) - gap;
      const mk = (end: number) =>
        vert ? W([c, 0], [c, end]) : W([0, c], [end, c]);
      ents.push(mk(hi));
      if (rnd() < 0.5) {
        const d = [0.008, -0.008, 0.004, -0.006][Math.floor(rnd() * 4)];
        if (key(hi + d) === key(hi)) ents.push(mk(hi + d)); // same 0.01 ft bucket: an alias
      }
    }
    return ents;
  }
  it("rooms never depend on input order or direction; walls/openings never change", () => {
    let applied = 0;
    let skippedAlias = 0;
    for (let n = 0; n < 400; n++) {
      const ents = plan();
      const ref = run(ents, true);
      applied += ref.roomTopology!.applied.length ? 1 : 0;
      skippedAlias += ref.roomTopology!.skipped.some(
        (s) => s.reason === "ALIAS_AMBIGUOUS",
      )
        ? 1
        : 0;
      const off = run(ents, false).geometry;
      expect(ref.geometry.walls).toEqual(off.walls);
      expect(ref.geometry.openings).toEqual(off.openings);
      for (let t = 0; t < 6; t++) {
        const e2 = shuffle(ents).map((e) => (rnd() < 0.5 ? flip(e) : e));
        const r = run(e2, true);
        expect(JSON.stringify(r.geometry.rooms), `plan ${n} variant ${t}`).toBe(
          JSON.stringify(ref.geometry.rooms),
        );
      }
    }
    expect(applied).toBeGreaterThan(20); // the plans really exercise snapping
    expect(skippedAlias).toBeGreaterThan(0); // and the alias guard
  });
  it("a non-fallback result never contains a new thin room; rolled back snaps need at most one round", () => {
    for (let n = 0; n < 400; n++) {
      const ents = plan();
      const r = run(ents, true);
      const p = r.roomTopology!;
      expect(p.rounds).toBeLessThanOrEqual(1);
      const drawn = run(ents, false).geometry.rooms;
      if (p.status !== "APPLIED") expect(r.geometry.rooms).toEqual(drawn);
      else
        for (const room of r.geometry.rooms) {
          const pre = drawn.some((d) => Math.abs(d.area - room.area) < 1e-6);
          if (!pre)
            expect(fitsSquare(room, ROOM_TOPOLOGY_DEFAULTS.thinRoomFt)).toBe(
              true,
            );
        }
    }
  });
});

describe("fitsSquare / refinement", () => {
  const room = (rects: [number, number, number, number][]) =>
    ({
      id: "r",
      name: "r",
      area: 0,
      type: "general",
      labelX: 0,
      labelY: 0,
      shapes: rects.map(([x0, y0, x1, y1]) => [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ]),
    }) as never;
  it("a strip exactly T wide fits, a narrower one does not", () => {
    expect(fitsSquare(room([[0, 0, 1.25, 10]]), 1.25)).toBe(true);
    expect(fitsSquare(room([[0, 0, 1.24, 10]]), 1.25)).toBe(false);
  });
  it("a square can span several grid cells of one room", () => {
    expect(
      fitsSquare(
        room([
          [0, 0, 0.7, 2],
          [0.7, 0, 1.5, 2],
        ]),
        1.25,
      ),
    ).toBe(true);
  });
  it("an L whose arms are both thin does not fit a square", () => {
    expect(
      fitsSquare(
        room([
          [0, 0, 1, 6],
          [1, 0, 6, 1],
        ]),
        1.25,
      ),
    ).toBe(false);
  });
  describe("refinementViolation", () => {
    const a = room([[0, 0, 5, 5]]);
    const b = room([[5, 0, 10, 5]]);
    it("permits legitimate subdivision of every as-drawn room", () => {
      expect(
        refinementViolation(
          [a, b],
          [room([[0, 0, 2, 5]]), room([[2, 0, 5, 5]]), room([[5, 0, 10, 5]])],
        ),
      ).toBe(false);
    });
    it("permits a new room wholly outside while every as-drawn room is still covered", () => {
      expect(refinementViolation([a], [a, room([[20, 20, 25, 25]])])).toBe(
        false,
      );
    });
    it("rejects a candidate room spanning two as-drawn rooms", () => {
      expect(refinementViolation([a, b], [room([[0, 0, 10, 5]])])).toBe(true);
    });
    it("rejects a candidate room spanning an as-drawn room and outside space", () => {
      expect(refinementViolation([a], [room([[0, 0, 8, 5]])])).toBe(true);
    });
    it("rejects a candidate that omits one as-drawn room", () => {
      expect(refinementViolation([a, b], [room([[0, 0, 5, 5]])])).toBe(true);
      expect(refinementViolation([a, b], [])).toBe(true);
    });
    it("rejects a candidate that covers only part of an as-drawn room", () => {
      expect(refinementViolation([a], [room([[0, 0, 4, 5]])])).toBe(true);
    });
    it("is not fooled by equal area at a different position", () => {
      // same 25 sq ft, but in a different place: the as-drawn room is not covered
      expect(refinementViolation([a], [room([[10, 0, 15, 5]])])).toBe(true);
    });
    it("is deterministic and order-independent", () => {
      const d = [a, b];
      const c = [
        room([[5, 0, 10, 5]]),
        room([[0, 0, 2, 5]]),
        room([[2, 0, 5, 5]]),
      ];
      expect(refinementViolation(d, c)).toBe(false);
      expect(refinementViolation([...d].reverse(), [...c].reverse())).toBe(
        false,
      );
      expect(refinementViolation(d, c)).toBe(refinementViolation(d, c));
    });
    it("no rooms on either side is not a violation", () => {
      expect(refinementViolation([], [])).toBe(false);
    });
  });
});

describe("resource budgets", () => {
  const gridPlan = (cx: number, cy: number, topGap = 0.04): Seg[] => {
    const segs: Seg[] = [
      seg(0, 0, cx, 0),
      seg(cx, 0, cx, cy),
      seg(0, cy, cx - topGap, cy),
      seg(0, 0, 0, cy),
    ];
    for (let x = 1; x < cx; x++) segs.push(seg(x, 0, x, cy));
    for (let y = 1; y < cy; y++) segs.push(seg(0, y, cx, y));
    return segs;
  };
  const plan = (segs: Seg[], cfg = {}) => {
    const { legacy, ledger } = ledgerOf(segs);
    return planRoomTopology(legacy, [], ledger, { unitTrusted: true }, cfg);
  };
  it("defaults: T = 1.25 ft, 10,000 cells, 4 rounds", () => {
    expect(ROOM_TOPOLOGY_DEFAULTS).toEqual({
      thinRoomFt: 1.25,
      snapGridBudgetCells: 10_000,
      maxRollbackIterations: 4,
    });
  });
  it("exactly 10,000 cells is within the snapping budget", () => {
    // the 0.04 ft gap adds one extra grid column, so 99 + 1 columns x 100 rows
    const p = plan(gridPlan(99, 100));
    expect(p.budget.asDrawnCells).toBe(10_000);
    // within budget: the candidate was evaluated (1 ft cells are thin, so it is rolled back)
    expect(p.status).not.toBe("AS_DRAWN_OVER_BUDGET");
    expect(p.budget.candidateCells).toBeDefined();
  });
  it("10,100 cells skips snapping and returns the as-drawn rooms (never empty)", () => {
    const segs = gridPlan(100, 100);
    const p = plan(segs);
    expect(p.status).toBe("AS_DRAWN_OVER_BUDGET");
    expect(p.budget.asDrawnCells).toBe(10_100);
    expect(p.rooms.length).toBeGreaterThan(0);
    expect(p.rooms).toEqual(roomsFromWallSegments(segs, []));
    expect(p.applied).toEqual([]);
  });
  it("the snapping budget is configurable and separate from the hard guard", () => {
    expect(plan(gridPlan(9, 10), { snapGridBudgetCells: 99 }).status).toBe(
      "AS_DRAWN_OVER_BUDGET",
    );
    expect(plan(gridPlan(9, 10), { snapGridBudgetCells: 100 }).status).not.toBe(
      "AS_DRAWN_OVER_BUDGET",
    );
  });
  it("the 100,000-cell hard guard still throws, with or without a ledger", () => {
    const big: Seg[] = [
      seg(0, 0, 251, 0),
      seg(251, 0, 251, 401),
      seg(251, 401, 0, 401),
      seg(0, 401, 0, 0),
    ];
    for (let x = 1; x < 251; x++) big.push(seg(x, 0, x, 1));
    for (let y = 1; y < 401; y++) big.push(seg(0, y, 1, y));
    expect(() =>
      planRoomTopology(big, [], undefined, { unitTrusted: true }),
    ).toThrow(RoomGridTooLargeError);
    expect(() =>
      run(
        big.map((s) => W([s.x1, s.y1], [s.x2, s.y2])),
        true,
      ),
    ).toThrow(RoomGridTooLargeError);
  });
  it("rejects invalid configuration", () => {
    const { legacy, ledger } = ledgerOf(gridPlan(3, 3));
    for (const cfg of [
      { thinRoomFt: 0 },
      { thinRoomFt: NaN },
      { snapGridBudgetCells: 0 },
      { snapGridBudgetCells: 1.5 },
      { maxRollbackIterations: -1 },
    ])
      expect(() =>
        planRoomTopology(legacy, [], ledger, { unitTrusted: true }, cfg),
      ).toThrow(RangeError);
  });
  it("degenerate inputs return the as-drawn result without throwing", () => {
    expect(
      planRoomTopology([], [], undefined, { unitTrusted: true }).rooms,
    ).toEqual([]);
    const { legacy, ledger } = ledgerOf(gridPlan(3, 3));
    expect(
      planRoomTopology(legacy, [], ledger, { unitTrusted: false }).status,
    ).toBe("UNTRUSTED_UNIT");
    expect(
      planRoomTopology(legacy, [], undefined, { unitTrusted: true }).status,
    ).toBe("NO_TOPOLOGY");
  });
});

// ------------------------------------------------------------------------
// Audit follow-ups (Stage 3c-1 pre-commit audit)
// ------------------------------------------------------------------------

describe("rollback: position, double-drawn walls, extension coverage", () => {
  it("a pre-existing closed 0.4 x 10 ft sliver is not mistaken for the new one", () => {
    // pre-existing sliver: walls at x = 15 and 15.4, closed against the box (4.0 sq ft).
    // new sliver: partition at x = 0.4 would create ANOTHER 0.4 x 10 ft strip (4.0 sq ft).
    const e = [
      ...box(),
      W([15, 0], [15, 10]),
      W([15.4, 0], [15.4, 10]),
      part(0.4, 0.04),
    ];
    const off = run(e, false);
    const on = run(e, true);
    expect(areas(off.geometry)).toEqual([4, 46, 150]);
    const p = on.roomTopology!;
    expect(p.status).toBe("ALL_ROLLED_BACK");
    expect(p.rolledBack).toHaveLength(1);
    expect(p.rolledBack[0]).toMatchObject({ seg: 6, reason: "THIN_ROOM" }); // the partition
    expect(on.geometry.rooms).toEqual(off.geometry.rooms);
    // the surviving 4 sq ft room is the pre-existing one at x = 15..15.4
    const kept = on.geometry.rooms.find((r) => r.area === 4)!;
    const xs = kept.shapes!.flatMap((s) => s.map((pt) => pt.x));
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([15, 15.4]);
  });

  it("double-drawn wall, 0.01 ft apart: not silently repaired into a split (conservative)", () => {
    const e = [...box(), part(10, 0.04), part(10.01, 0.04)];
    const on = run(e, true);
    expect(on.roomTopology!.status).toBe("ALL_ROLLED_BACK");
    expect(on.roomTopology!.rolledBack).toHaveLength(2);
    expect(on.roomTopology!.applied).toEqual([]);
    expect(on.geometry.rooms).toEqual(run(e, false).geometry.rooms);
    expect(areas(on.geometry)).toEqual([200]);
  });

  it("double-drawn wall, 0.1 ft apart: also not repaired into an accepted split", () => {
    const e = [...box(), part(10, 0.04), part(10.1, 0.04)];
    const on = run(e, true);
    expect(on.roomTopology!.status).toBe("ALL_ROLLED_BACK");
    expect(on.roomTopology!.rolledBack).toHaveLength(2);
    expect(areas(on.geometry)).toEqual([200]);
  });

  // The analyzer never offers a snap whose extension is covered by another wall
  // (that wall is a collinear candidate and blocks the snap), so the coverage rules
  // are defensive. They are pinned here against a ledger from which the collinear
  // candidates were removed, which is the only way to reach them.
  const plannedWithoutCollinear = (segs: Seg[]) => {
    const { legacy, ledger } = ledgerOf(segs);
    const patched = structuredClone(ledger);
    for (const d of patched.decisions)
      d.candidates = d.candidates.filter((c) => c.kind !== "COLLINEAR");
    return {
      legacy,
      plan: planRoomTopology(legacy, [], patched, { unitTrusted: true }),
    };
  };
  const boxSegs = [
    seg(0, 0, 20, 0),
    seg(20, 0, 20, 10),
    seg(20, 10, 0, 10),
    seg(0, 10, 0, 0),
  ];

  it("PINNED: a partly covered extension is still blamed as a whole (over-rollback)", () => {
    const { plan } = plannedWithoutCollinear([
      ...boxSegs,
      seg(0.5, 0, 0.5, 9.96),
      seg(0.5, 9.98, 0.5, 10), // covers only the upper half of the extension 9.96..10
    ]);
    expect(plan.status).toBe("ALL_ROLLED_BACK");
    expect(plan.rolledBack).toHaveLength(1);
    expect(plan.rolledBack[0].reason).toBe("THIN_ROOM");
  });

  it("PINNED: a fully covered extension changes nothing and is never blamed", () => {
    const segs = [
      ...boxSegs,
      seg(0.5, 0, 0.5, 9.96),
      seg(0.5, 9.961, 0.5, 10), // keyed 9.96..10: already closes the strip as drawn
    ];
    const { legacy, plan } = plannedWithoutCollinear(segs);
    expect(plan.status).toBe("APPLIED");
    expect(plan.rooms).toEqual(roomsFromWallSegments(legacy, []));
    expect(plan.rooms.map((r) => r.area).sort((a, b) => a - b)).toEqual([
      5, 195,
    ]);
  });
});

describe("mutual L-pair rollback is all or none", () => {
  const corner = (g = 0.03) => [
    W([0, 0], [20, 0]),
    W([20, 0], [20, 10 - g]),
    W([20 - g, 10], [0, 10]),
    W([0, 10], [0, 0]),
  ];
  const shuffle = <T>(a: T[], r: () => number) => {
    const b = [...a];
    for (let i = b.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [b[i], b[j]] = [b[j], b[i]];
    }
    return b;
  };
  const flip = (e: any) => ({ ...e, vertices: [...e.vertices].reverse() });
  const variants = (e: any[], n = 120) => {
    let seed = 99;
    const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const seen = new Set<string>();
    for (let t = 0; t < n; t++) {
      const x = shuffle(e, r).map((q) => (r() < 0.5 ? flip(q) : q));
      const o = run(x, true);
      seen.add(
        JSON.stringify([
          o.geometry.rooms,
          o.roomTopology!.status,
          o.roomTopology!.applied.length,
          o.roomTopology!.rolledBack.length,
        ]),
      );
    }
    return seen;
  };

  it("both partners accepted when nothing is thin", () => {
    const r = run(corner(), true).roomTopology!;
    expect(r.status).toBe("APPLIED");
    expect(r.applied.map((a) => a.seg).sort()).toEqual([1, 2]);
    expect(r.rolledBack).toEqual([]);
  });

  it("both rolled back together when the thin room borders the corner", () => {
    // a wall at y = 9 makes a 1.0 ft strip under the top wall that only the corner repair closes
    const e = [...corner(), W([0, 9], [20, 9])];
    const off = run(e, false);
    expect(areas(off.geometry)).toEqual([180]);
    const on = run(e, true).roomTopology!;
    expect(on.status).toBe("ALL_ROLLED_BACK");
    expect(on.rolledBack.map((r) => r.seg).sort()).toEqual([1, 2]);
    expect(on.rolledBack.map((r) => r.reason)).toEqual([
      "THIN_ROOM",
      "THIN_ROOM",
    ]);
    expect(on.rooms).toEqual(off.geometry.rooms);
  });

  it("an unrelated snap stays independently eligible when the pair is rolled back", () => {
    // strip wall at y = 9 sinks the corner pair; the partition below it is unrelated
    const f = [...corner(), W([0, 9], [20, 9]), W([10, 0], [10, 8.96])];
    const r = run(f, true);
    const on = r.roomTopology!;
    expect(on.status).toBe("APPLIED");
    expect(on.rolledBack.map((x) => x.seg).sort()).toEqual([1, 2]);
    expect(on.applied.map((a) => a.seg)).toEqual([5]); // the partition: kept
    expect(areas(r.geometry)).toEqual([90, 90]);
  });

  it("a partner that was not itself blamed is rolled back with the one that was (MUTUAL_PARTNER)", () => {
    // Only reachable with a ledger where the right wall's extension is already covered by a
    // cover wall at x = 20 (so only the TOP end's extension borders the new thin strip).
    const segs = [
      seg(0, 0, 20, 0),
      seg(20, 0, 20, 9.97), // right wall, short by 0.03
      seg(19.97, 10, 0, 10), // top wall, short by 0.03
      seg(0, 10, 0, 0),
      seg(0, 9, 20, 9), // 1.0 ft strip under the top wall
      seg(20, 9.971, 20, 10), // cover wall: keyed 9.97..10, covers the right wall's extension
    ];
    const { legacy, ledger } = ledgerOf(segs);
    const patched = structuredClone(ledger);
    for (const d of patched.decisions)
      d.candidates = d.candidates.filter(
        (c) => c.kind !== "COLLINEAR" && c.target !== 5,
      );
    const p = planRoomTopology(legacy, [], patched, { unitTrusted: true });
    expect(p.status).toBe("ALL_ROLLED_BACK");
    const byReason = Object.fromEntries(
      p.rolledBack.map((r) => [r.seg, r.reason]),
    );
    expect(byReason).toEqual({ 2: "THIN_ROOM", 1: "MUTUAL_PARTNER" });
    expect(p.applied).toEqual([]);
    expect(p.rooms).toEqual(roomsFromWallSegments(legacy, []));
  });

  it("an unrelated sliver rollback does not drag the corner pair along", () => {
    const e = [...corner(), part(0.5, 0.04), part(12, 0.04)];
    const on = run(e, true).roomTopology!;
    expect(on.status).toBe("APPLIED");
    expect(on.rolledBack.map((r) => r.seg)).toEqual([4]);
    expect(on.applied.map((a) => a.seg).sort()).toEqual([1, 2, 5]);
  });

  it("is invariant to input order and endpoint direction (pair accepted)", () => {
    expect(variants([...corner(), part(12, 0.04)]).size).toBe(1);
  });
  it("is invariant to input order and endpoint direction (pair rolled back)", () => {
    expect(variants([...corner(), W([0, 9], [20, 9])]).size).toBe(1);
  });
  it("is invariant to input order and endpoint direction (mixed)", () => {
    expect(
      variants([...corner(), W([0, 9], [20, 9]), W([10, 0], [10, 8.96])]).size,
    ).toBe(1);
  });

  describe("withMutualPartners (pure)", () => {
    const partners = new Map<number, Set<number>>([
      [1, new Set([2])],
      [2, new Set([1, 3])], // 2 is also linked to 3, but pairs are NOT grouped transitively
      [3, new Set([2])],
      [5, new Set([6])],
      [6, new Set([5])],
    ]);
    const live = [1, 2, 5, 6, 9];
    it("either partner pulls the other", () => {
      expect(
        [...withMutualPartners(new Set([5]), live, partners)].sort(),
      ).toEqual([5, 6]);
      expect(
        [...withMutualPartners(new Set([6]), live, partners)].sort(),
      ).toEqual([5, 6]);
    });
    it("unpaired decisions are untouched", () => {
      expect([...withMutualPartners(new Set([9]), live, partners)]).toEqual([
        9,
      ]);
    });
    it("one hop only, and only partners that are still accepted", () => {
      expect(
        [...withMutualPartners(new Set([1]), live, partners)].sort(),
      ).toEqual([1, 2]);
      expect(
        [...withMutualPartners(new Set([2]), live, partners)].sort(),
      ).toEqual([1, 2]); // 3 is not accepted
    });
    it("does not mutate its inputs", () => {
      const blamed = new Set([5]);
      withMutualPartners(blamed, live, partners);
      expect([...blamed]).toEqual([5]);
    });
  });
});

describe("ledger validation", () => {
  const A = [
    seg(0, 0, 20, 0),
    seg(20, 0, 20, 10),
    seg(20, 10, 0, 10),
    seg(0, 10, 0, 0),
    seg(10, 0, 10, 9.96),
  ];
  const B = [
    seg(0, 0, 20, 0),
    seg(20, 0, 20, 10),
    seg(20, 10, 0, 10),
    seg(0, 10, 0, 0),
    seg(12, 0, 12, 9.96), // same count, different coordinates
  ];
  it("accepts the ledger it was built from", () => {
    const { legacy, ledger } = ledgerOf(A);
    expect(ledgerMatchesSegments(legacy, ledger)).toBe(true);
    expect(
      planRoomTopology(legacy, [], ledger, { unitTrusted: true }).status,
    ).toBe("APPLIED");
  });
  it("rejects a same-count ledger of a different plan, with the as-drawn rooms", () => {
    const a = ledgerOf(A);
    const b = ledgerOf(B);
    expect(a.legacy).toHaveLength(b.legacy.length);
    const p = planRoomTopology(a.legacy, [], b.ledger, { unitTrusted: true });
    expect(p.status).toBe("LEDGER_MISMATCH");
    expect(p.rooms).toEqual(roomsFromWallSegments(a.legacy, []));
    expect(p.applied).toEqual([]);
  });
  it("rejects a one-coordinate difference of 1e-9 (no tolerance, no fingerprint)", () => {
    const { legacy, ledger } = ledgerOf(A);
    const t = legacy.map((s) => ({ ...s }));
    t[4].y2 += 1e-9;
    expect(ledgerMatchesSegments(t, ledger)).toBe(false);
  });
  it("a reordered plan is valid with a ledger recomputed from that order", () => {
    const rev = [...A].reverse();
    const r = ledgerOf(rev);
    expect(ledgerMatchesSegments(r.legacy, r.ledger)).toBe(true);
    const p = planRoomTopology(r.legacy, [], r.ledger, { unitTrusted: true });
    expect(p.status).toBe("APPLIED");
    expect(p.rooms.map((x) => x.area).sort((x, y) => x - y)).toEqual([
      100, 100,
    ]);
  });
  it("the ledger of the original order is rejected for the reordered array (positional contract)", () => {
    const a = ledgerOf(A);
    const r = ledgerOf([...A].reverse());
    const p = planRoomTopology(r.legacy, [], a.ledger, { unitTrusted: true });
    expect(p.status).toBe("LEDGER_MISMATCH");
  });
  it("valid aliases and duplicate provenance are accepted", () => {
    const withAlias = [
      ...A.slice(0, 4),
      seg(10, 0, 10, 9.98),
      seg(10, 0, 10, 9.976),
    ];
    const { legacy, ledger } = ledgerOf(withAlias);
    expect(legacy.length).toBe(5); // the two near-duplicates became one representative
    expect(ledger.provenance.legacy.some((l) => l.rawAliases.length > 0)).toBe(
      true,
    );
    expect(ledgerMatchesSegments(legacy, ledger)).toBe(true);
    expect(
      planRoomTopology(legacy, [], ledger, { unitTrusted: true }).status,
    ).toBe("APPLIED");
  });
  it("rejects a ledger whose index scheme or tables are damaged", () => {
    const { legacy, ledger } = ledgerOf(A);
    const short = structuredClone(ledger);
    short.decisions.pop();
    expect(ledgerMatchesSegments(legacy, short)).toBe(false);
    const swapped = structuredClone(ledger);
    [swapped.decisions[0], swapped.decisions[1]] = [
      swapped.decisions[1],
      swapped.decisions[0],
    ];
    expect(ledgerMatchesSegments(legacy, swapped)).toBe(false);
    const prov = structuredClone(ledger);
    prov.provenance.legacy.pop();
    expect(ledgerMatchesSegments(legacy, prov)).toBe(false);
    const badTarget = structuredClone(ledger);
    const d = badTarget.decisions.find((x) => x.candidates.length)!;
    d.candidates[0].target = 999;
    expect(ledgerMatchesSegments(legacy, badTarget)).toBe(false);
  });
});

describe("diagnostic message stays truthful", () => {
  const e = [...box(), part(10, 0.04)];
  const message = (snap: boolean) => {
    const report = new ParseReport();
    dxfToGeometryDetailed({ entities: e } as never, undefined, {
      unitTrusted: true,
      junctionSnapping: snap,
      report,
    });
    return report.warnings.find((w) => w.code === "WALL_ENDPOINT_NEAR_MISSES")!
      .message;
  };
  const OLD =
    "Diagnostics only: no walls were moved or connected and room, opening and quantity results are unchanged.";
  it("default-off keeps the exact Stage 3c-0 wording", () => {
    expect(message(false)).toContain(OLD);
  });
  it("with snapping enabled it does not claim room results are unchanged", () => {
    const m = message(true);
    expect(m).not.toContain("room, opening and quantity results are unchanged");
    expect(m).toContain("Junction snapping is enabled");
    expect(m).toContain("do not move or connect any physical wall");
  });
});
