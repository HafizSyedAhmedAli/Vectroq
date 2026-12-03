// Stage 3c-2b: length-relative axis gate. Classification only: no geometry is ever changed.
import { describe, expect, it } from "vitest";
import {
  classifyAxis,
  NEAR_AXIS_TOLERANCE_DEG,
  type AxisClass,
} from "./axis-gate";
import { dxfToGeometryDetailed } from "./dxf-to-geometry";
import {
  analyzeAxisAlignment,
  detectRoomsFromWallSegments,
  isAxisAligned,
  roomsFromWallSegments,
  type Seg,
} from "./line-plan";
import { ParseReport } from "./report";
import { RoomGridTooLargeError } from "./room-grid";

type P = [number, number];
type Ln = [P, P];
const seg = ([a, b]: Ln): Seg => ({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
const rad = (d: number) => (d * Math.PI) / 180;
const TOL = NEAR_AXIS_TOLERANCE_DEG;

/** Segment of `len` ft tilted `deg` off the vertical (or horizontal), anchored at (x, y). */
function tilted(
  len: number,
  deg: number,
  vertical: boolean,
  x = 0,
  y = 0,
): Seg {
  const off = len * Math.tan(rad(deg));
  return vertical
    ? { x1: x, y1: y, x2: x + off, y2: y + len }
    : { x1: x, y1: y, x2: x + len, y2: y + off };
}
/** The documented rule, written independently of the implementation. */
const expected = (s: Seg): AxisClass["kind"] => {
  const dx = Math.abs(s.x2 - s.x1),
    dy = Math.abs(s.y2 - s.y1);
  if (dx < 0.01 || dy < 0.01) return "ALIGNED";
  return Math.min(dx, dy) <= Math.tan(rad(TOL)) * Math.max(dx, dy)
    ? "NEAR_AXIS"
    : "DIAGONAL";
};

describe("A. exact axis alignment", () => {
  it("accepts horizontal, vertical and reversed segments of any length", () => {
    for (const len of [0.02, 0.5, 4, 60, 500]) {
      for (const s of [
        { x1: 3, y1: 7, x2: 3 + len, y2: 7 },
        { x1: 3, y1: 7, x2: 3, y2: 7 + len },
        { x1: 3 + len, y1: 7, x2: 3, y2: 7 },
        { x1: 3, y1: 7 + len, x2: 3, y2: 7 },
      ]) {
        const c = classifyAxis(s);
        expect(c.kind).toBe("ALIGNED");
        expect(c.offsetFt).toBe(0);
        expect(isAxisAligned(s)).toBe(true);
      }
    }
  });
  it("reports the axis: V wins only when |dx| < 0.01", () => {
    expect(classifyAxis({ x1: 0, y1: 0, x2: 0, y2: 9 }).axis).toBe("V");
    expect(classifyAxis({ x1: 0, y1: 0, x2: 9, y2: 0 }).axis).toBe("H");
  });
  it("stays aligned at every coordinate magnitude", () => {
    for (const off of [0, 1e3, 1e5, 1e6, 1e9])
      for (const s of [
        { x1: off + 5, y1: off, x2: off + 5, y2: off + 12 },
        { x1: off, y1: off + 5, x2: off + 12, y2: off + 5 },
      ])
        expect(classifyAxis(s).kind).toBe("ALIGNED");
  });
});

describe("B. angular deviations", () => {
  const angles = [0, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5];
  it("matches the documented rule for horizontal-like and vertical-like walls at short, medium and long lengths", () => {
    for (const vertical of [true, false])
      for (const len of [4, 15, 60, 200])
        for (const deg of angles) {
          if (Math.abs(deg - TOL) < 1e-9) continue; // exactly at tolerance: float-dependent, not asserted
          const s = tilted(len, deg, vertical);
          expect(classifyAxis(s).kind, `${vertical} ${len} ${deg}`).toBe(
            expected(s),
          );
        }
  });
  it("is based on the angle, not the length: 0.1 degrees is accepted at every length that exceeds 0.01 ft of offset", () => {
    for (const len of [10, 60, 200, 1000])
      expect(classifyAxis(tilted(len, 0.1, true)).kind).toBe("NEAR_AXIS");
  });
  it("rejects 0.5 degrees and beyond at every length", () => {
    for (const len of [4, 15, 60, 200])
      for (const deg of [0.5, 1, 2, 5, 45])
        expect(classifyAxis(tilted(len, deg, true)).kind).toBe("DIAGONAL");
  });
  it("a short wall with under 0.01 ft of offset keeps the legacy ALIGNED result at any angle", () => {
    expect(classifyAxis({ x1: 0, y1: 0, x2: 0.009, y2: 0.2 }).kind).toBe(
      "ALIGNED",
    );
  });
  it("is direction independent", () => {
    for (const deg of [0.05, 0.1, 0.2, 1, 5])
      for (const vertical of [true, false]) {
        const s = tilted(30, deg, vertical, 4, 9);
        const r = { x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 };
        const m = { x1: -s.x1, y1: s.y1, x2: -s.x2, y2: s.y2 };
        const k = classifyAxis(s);
        for (const o of [r, m]) {
          const c = classifyAxis(o);
          expect(c.kind).toBe(k.kind);
          expect(c.axis).toBe(k.axis);
          expect(c.deviationDeg).toBeCloseTo(k.deviationDeg, 12);
        }
      }
  });
  it("handles degenerate and non-finite segments safely", () => {
    expect(classifyAxis({ x1: 5, y1: 5, x2: 5, y2: 5 }).kind).toBe("ALIGNED");
    for (const bad of [Number.NaN, Infinity, -Infinity])
      expect(classifyAxis({ x1: 0, y1: 0, x2: bad, y2: 3 }).kind).toBe(
        "INVALID",
      );
    expect(
      Number.isNaN(classifyAxis({ x1: 0, y1: 0, x2: NaN, y2: 3 }).offsetFt),
    ).toBe(true);
  });
  it("the strict gate (isAxisAligned) is unchanged", () => {
    expect(isAxisAligned(tilted(60, 0.1, true))).toBe(false);
    expect(isAxisAligned({ x1: 0, y1: 0, x2: 0.0099, y2: 40 })).toBe(true);
  });
});

describe("C. coordinate magnitude and translation", () => {
  it("classification does not change with translation up to 1e6 ft", () => {
    for (const deg of [0.01, 0.1, 0.2, 1, 5])
      for (const vertical of [true, false]) {
        const base = classifyAxis(tilted(60, deg, vertical)).kind;
        for (const off of [0, 1e3, 1e5, 1e6]) {
          const s = tilted(60, deg, vertical);
          const t = {
            x1: s.x1 + off,
            y1: s.y1 + off,
            x2: s.x2 + off,
            y2: s.y2 + off,
          };
          expect(classifyAxis(t).kind, `${deg} ${vertical} +${off}`).toBe(base);
        }
      }
  });
  it("at 1e9 ft the doubles resolve about 1e-7 ft: offsets far above that classify identically", () => {
    // PRECISION LIMIT (documented, gate not weakened): a 60 ft wall at 0.1 degrees has a
    // 0.105 ft offset, a million times the 1e-7 resolution, so it classifies as at the origin.
    for (const deg of [0.05, 0.1, 0.2, 1, 5]) {
      const s = tilted(60, deg, true);
      const t = {
        x1: s.x1 + 1e9,
        y1: s.y1 + 1e9,
        x2: s.x2 + 1e9,
        y2: s.y2 + 1e9,
      };
      expect(classifyAxis(t).kind).toBe(classifyAxis(s).kind);
    }
  });
});

describe("analysis and detection", () => {
  const rect: Seg[] = [
    { x1: 0, y1: 0, x2: 20, y2: 0 },
    { x1: 20, y1: 0, x2: 20, y2: 15 },
    { x1: 20, y1: 15, x2: 0, y2: 15 },
    { x1: 0, y1: 15, x2: 0, y2: 0 },
  ];
  it("strict analysis (default) rejects what it always did", () => {
    const a = analyzeAxisAlignment([...rect, tilted(15, 0.05, true, 10, 0)]);
    expect(a.aligned).toBe(false);
    expect(a.toleranceDeg).toBeUndefined();
    expect(a.nearAxis).toEqual([]);
  });
  it("relaxed analysis lists near-axis walls separately from rejected ones", () => {
    const a = analyzeAxisAlignment(
      [...rect, tilted(15, 0.05, true, 10, 0), tilted(15, 3, true, 5, 0)],
      { nearAxis: true },
    );
    expect(a.toleranceDeg).toBe(0.25);
    expect(a.nearAxis.map((n) => n.index)).toEqual([4]);
    expect(a.nearAxis[0].axis).toBe("V");
    expect(a.rejected.map((r) => r.index)).toEqual([5]);
    expect(a.rejected[0].kind).toBe("OFF_AXIS");
  });
  it("invalid segments are reported as INVALID", () => {
    const a = analyzeAxisAlignment([{ x1: 0, y1: 0, x2: NaN, y2: 4 }], {
      nearAxis: true,
    });
    expect(a.rejected[0].kind).toBe("INVALID");
  });
  it("roomsFromWallSegments is strict unless nearAxis is requested", () => {
    const segs = [...rect, tilted(15, 0.05, true, 10, 0)];
    expect(roomsFromWallSegments(segs, [])).toEqual([]);
    expect(roomsFromWallSegments(segs, [], { nearAxis: true })).toHaveLength(2);
    expect(detectRoomsFromWallSegments(segs, []).status).toBe(
      "NOT_AXIS_ALIGNED",
    );
    const d = detectRoomsFromWallSegments(segs, [], { nearAxis: true });
    expect(d.status).toBe("DETECTED");
    expect(d.status === "DETECTED" && d.nearAxis).toHaveLength(1);
  });
  it("strictly aligned plans give identical rooms with the relaxed gate on or off", () => {
    const plans: Seg[][] = [
      rect,
      [...rect, { x1: 10, y1: 0, x2: 10, y2: 15 }],
      [
        ...rect,
        { x1: 10, y1: 0, x2: 10, y2: 15 },
        { x1: 0, y1: 7, x2: 20, y2: 7 },
      ],
      [...rect, { x1: 0, y1: 0, x2: 0.004, y2: 12 }],
    ];
    for (const p of plans)
      expect(
        JSON.stringify(roomsFromWallSegments(p, [], { nearAxis: true })),
      ).toBe(JSON.stringify(roomsFromWallSegments(p, [])));
  });
});

// ---- D. room detection through the real pipeline ----
const line = (layer: string, a: P, b: P) => ({
  type: "LINE",
  layer,
  vertices: [
    { x: a[0], y: a[1] },
    { x: b[0], y: b[1] },
  ],
});
const W = (a: P, b: P) => line("WALLS", a, b);
const run = (
  entities: unknown[],
  ctx: { unitTrusted?: boolean; junctionSnapping?: boolean } = {
    unitTrusted: true,
  },
) => {
  const report = new ParseReport();
  const res = dxfToGeometryDetailed({ entities } as never, undefined, {
    report,
    ...ctx,
  } as never);
  const meta = report.toMeta({
    source: "header",
    code: 2,
    feetPerUnit: 1,
    needsConfirmation: false,
  } as never);
  const codes = meta.warnings.map((w) => w.code);
  return {
    res,
    meta,
    codes,
    areas: res.geometry.rooms.map((r) => r.area).sort((a, b) => a - b),
  };
};
const polyLines = (p: P[]): P[][] =>
  p.map((a, i) => [a, p[(i + 1) % p.length]]);
const walls = (p: P[]) => polyLines(p).map(([a, b]) => W(a, b));
const shoelace = (p: P[]) =>
  Math.abs(
    p.reduce(
      (s, a, i) =>
        s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1],
      0,
    ),
  ) / 2;
const NEAR = "ROOM_GRID_NEAR_AXIS_WALLS_APPROXIMATED";
const SKIP = "ROOM_DETECTION_SKIPPED_NOT_AXIS_ALIGNED";

describe("D. room detection with near-axis walls", () => {
  it("a rectangle with one slightly tilted long wall keeps its room (was: no rooms)", () => {
    const t = Math.tan(rad(0.1));
    const poly: P[] = [
      [0, 0],
      [60, 0],
      [60 + 15 * t, 15],
      [0, 15],
    ]; // right wall 0.1 degrees off vertical
    const r = run(walls(poly));
    expect(r.areas).toHaveLength(1);
    expect(Math.abs(r.areas[0] - shoelace(poly)) / shoelace(poly)).toBeLessThan(
      0.02,
    );
    expect(r.codes).not.toContain(SKIP);
    expect(r.codes).toContain(NEAR);
  });

  it("no room is lost and none appears, at every corner, both tilt signs and tilt axes", () => {
    let n = 0;
    for (const [W0, H0] of [
      [20, 4],
      [20, 15],
      [60, 60],
    ] as P[])
      for (const deg of [0.02, 0.05, 0.1, 0.2])
        for (const sign of [1, -1])
          for (const ci of [0, 1, 2, 3])
            for (const ax of [0, 1]) {
              const poly: P[] = [
                [0, 0],
                [W0, 0],
                [W0, H0],
                [0, H0],
              ];
              poly[ci][ax] += (ax === 0 ? H0 : W0) * Math.tan(rad(deg)) * sign;
              const truth = shoelace(poly);
              const r = run(walls(poly));
              expect(
                r.areas,
                `${W0}x${H0} ${deg} ${sign} c${ci} a${ax}`,
              ).toHaveLength(1);
              expect(Math.abs(r.areas[0] - truth) / truth).toBeLessThan(0.02);
              n++;
            }
    expect(n).toBe(192);
  });

  it("multiple connected rooms with slight endpoint deviations", () => {
    const e = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([10, 0], [10.04, 20]), // 0.11 degrees
      W([0, 10], [20, 10.03]), // 0.09 degrees
    ];
    const r = run(e);
    expect(r.areas).toHaveLength(4);
    for (const a of r.areas) expect(Math.abs(a - 100) / 100).toBeLessThan(0.02);
    expect(r.codes).toContain(NEAR);
  });

  it("a T-junction with a slightly off-axis partition", () => {
    const e = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([10, 0], [10, 20]),
      W([10, 10], [20, 10.03]),
    ];
    const r = run(e);
    expect(r.areas).toHaveLength(3);
    expect(r.areas[0]).toBeGreaterThan(95);
    expect(r.areas[2]).toBeGreaterThan(195);
  });

  it("a cross-junction of two slightly tilted partitions", () => {
    const e = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([10, 0], [10.02, 20]),
      W([0, 10], [20, 10.02]),
    ];
    const r = run(e);
    expect(r.areas).toHaveLength(4);
  });

  it("a narrow corridor beside a room with a slightly tilted wall", () => {
    const e = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([3, 0], [3.03, 20]),
    ];
    const r = run(e);
    expect(r.areas).toHaveLength(2);
    expect(Math.abs(r.areas[0] - 60) / 60).toBeLessThan(0.03);
  });

  it("a genuinely diagonal wall remains unsupported and is reported", () => {
    const e = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([0, 0], [20, 20]),
    ];
    const r = run(e);
    expect(r.areas).toEqual([]);
    expect(r.codes.filter((c) => c === SKIP)).toHaveLength(1);
    expect(r.codes).not.toContain(NEAR);
  });

  it("a plan with one near-axis wall and one genuinely diagonal wall is rejected once, naming only the diagonal", () => {
    const e = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([10, 0], [10.03, 20]),
      W([2, 2], [8, 9]),
    ];
    const r = run(e);
    expect(r.areas).toEqual([]);
    const hit = r.meta.warnings.filter((w) => w.code === SKIP);
    expect(hit).toHaveLength(1);
    expect(hit[0].message).toContain("1 wall segment(s) are not axis-aligned");
    expect(hit[0].message).toContain("line-5");
    expect(hit[0].message).not.toContain("line-4");
    expect(r.codes).not.toContain(NEAR);
  });

  it("near-axis acceptance never reports the skip warning; the info note is bounded and deterministic", () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      W([1 + i * 0.4, 0], [1 + i * 0.4 + 0.02, 20]),
    );
    const a = run([
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      ...many,
    ]);
    const b = run([
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      ...many,
    ]);
    expect(a.codes).not.toContain(SKIP);
    const note = a.meta.warnings.filter((w) => w.code === NEAR);
    expect(note).toHaveLength(1);
    expect(note[0].severity).toBe("info");
    expect(note[0].message.length).toBeLessThan(900);
    expect(note[0]).toEqual(b.meta.warnings.find((w) => w.code === NEAR));
    expect(a.meta.stats.roomGridNearAxisSegments).toBe(40);
  });

  it("walls and openings are identical to the strict (untrusted-unit) path", () => {
    const e = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([10, 0], [10.03, 20]),
      line("DOORS", [3, 0], [5, 0]),
      line("WINDOWS", [20, 4], [20, 6]),
    ];
    const relaxed = run(e);
    const strict = run(e, { unitTrusted: false });
    expect(relaxed.res.geometry.walls).toEqual(strict.res.geometry.walls);
    expect(relaxed.res.geometry.openings).toEqual(strict.res.geometry.openings);
    expect(relaxed.res.geometry.openings).toHaveLength(2);
    // the physical wall keeps its drawn coordinates (nothing was rotated or shortened)
    const w = relaxed.res.geometry.walls.find(
      (x) =>
        Math.abs(x.endX - 10.03) < 1e-9 || Math.abs(x.startX - 10.03) < 1e-9,
    );
    expect(w).toBeDefined();
  });

  it("untrusted-unit Mode B is unchanged: still no rooms and no new message", () => {
    const e = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([10, 0], [10.03, 20]),
    ];
    const r = run(e, { unitTrusted: false });
    expect(r.areas).toEqual([]);
    expect(r.codes).not.toContain(SKIP);
    expect(r.codes).not.toContain(NEAR);
  });

  it("Mode A is unaffected", () => {
    const poly = {
      type: "LWPOLYLINE",
      layer: "WALLS",
      shape: true,
      vertices: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20.02, y: 15 },
        { x: 0, y: 15 },
      ],
    };
    const r = run([poly]);
    expect(r.codes).not.toContain(NEAR);
    expect(r.codes).not.toContain(SKIP);
  });

  it("a strictly aligned plan gets no near-axis note and identical rooms", () => {
    const r = run([
      ...walls([
        [0, 0],
        [20, 0],
        [20, 15],
        [0, 15],
      ]),
      W([10, 0], [10, 15]),
    ]);
    expect(r.areas).toEqual([150, 150]);
    expect(r.codes).not.toContain(NEAR);
  });
});

describe("Stage 3c-1 compatibility", () => {
  const e = () => [
    ...walls([
      [0, 0],
      [20, 0],
      [20, 15],
      [0, 15],
    ]),
    W([10, 0], [10.03, 15]),
  ];
  it("snapping requested on a near-axis plan: baseline rooms returned, nothing snapped, no skip warning", () => {
    const on = run(e(), { unitTrusted: true, junctionSnapping: true });
    const off = run(e(), { unitTrusted: true });
    expect(on.res.roomTopology?.status).toBe("NOT_AXIS_ALIGNED");
    expect(on.res.roomTopology?.applied).toEqual([]);
    expect(on.areas).toEqual(off.areas);
    expect(on.areas).toHaveLength(2);
    expect(on.codes).not.toContain(SKIP);
    expect(on.res.geometry.walls).toEqual(off.res.geometry.walls);
  });
  it("snapping requested on a strictly aligned plan behaves as before", () => {
    const e2 = [
      ...walls([
        [0, 0],
        [20, 0],
        [20, 15],
        [0, 0.03 + 15],
      ]).slice(0, 3),
      W([0, 15], [0.03, 15]),
      W([0, 15], [0, 0]),
    ];
    const on = run(e2, { unitTrusted: true, junctionSnapping: true });
    expect(on.res.roomTopology).toBeDefined();
  });
  it("the hard cell guard still applies to plans with near-axis walls", () => {
    expect(() =>
      roomsFromWallSegments(
        [
          ...walls([
            [0, 0],
            [20, 0],
            [20, 15],
            [0, 15],
          ]).map((_, i) =>
            seg(
              polyLines([
                [0, 0],
                [20, 0],
                [20, 15],
                [0, 15],
              ])[i] as Ln,
            ),
          ),
          tilted(15, 0.1, true, 10, 0),
        ],
        [],
        { nearAxis: true, maxCells: 1 },
      ),
    ).toThrow(RoomGridTooLargeError);
  });
});

describe("determinism and safety", () => {
  const base: Seg[] = [
    ...polyLines([
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ]).map((l) => seg(l as Ln)),
    { x1: 10, y1: 0, x2: 10.03, y2: 20 },
    { x1: 0, y1: 10, x2: 20, y2: 10.02 },
    // 0.02 ft offset: a near-axis band. (A sub-0.01 ft offset takes the pre-3c-2b path, whose
    // placement uses the first endpoint; that existing order dependence is untouched here.)
    { x1: 0, y1: 5, x2: 10, y2: 5.02 },
  ];
  it("input order and endpoint direction do not change rooms (120 variants)", () => {
    let seed = 99;
    const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const key = (segs: Seg[]) =>
      JSON.stringify(
        roomsFromWallSegments(segs, [], { nearAxis: true })
          .map((x) => [x.area, x.centroid])
          .sort(),
      );
    const ref = key(base);
    expect(JSON.parse(ref).length).toBeGreaterThan(3);
    for (let t = 0; t < 120; t++) {
      const v = base.map((s) =>
        r() < 0.5 ? s : { x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 },
      );
      for (let i = v.length - 1; i > 0; i--) {
        const k = Math.floor(r() * (i + 1));
        [v[i], v[k]] = [v[k], v[i]];
      }
      expect(key(v)).toBe(ref);
    }
  });
  it("repeated detection is identical and inputs are not mutated", () => {
    const before = JSON.stringify(base);
    const a = JSON.stringify(
      roomsFromWallSegments(base, [], { nearAxis: true }),
    );
    const b = JSON.stringify(
      roomsFromWallSegments(base, [], { nearAxis: true }),
    );
    expect(a).toBe(b);
    expect(JSON.stringify(base)).toBe(before);
  });
  it("translating a near-axis plan to large offsets keeps the room count and areas", () => {
    const ref = roomsFromWallSegments(base, [], { nearAxis: true }).map(
      (x) => x.area,
    );
    for (const off of [1e3, 1e5, 1e6]) {
      const t = base.map((s) => ({
        x1: s.x1 + off,
        y1: s.y1 + off,
        x2: s.x2 + off,
        y2: s.y2 + off,
      }));
      const got = roomsFromWallSegments(t, [], { nearAxis: true }).map(
        (x) => x.area,
      );
      expect(got).toHaveLength(ref.length);
      got.forEach((a, i) => expect(Math.abs(a - ref[i])).toBeLessThan(0.5));
    }
  });
});
