// Stage 3c-2a: Mode B axis-alignment failures are surfaced, never silent.
import { describe, expect, it } from "vitest";
import {
  dxfToGeometryDetailed,
  MAX_AXIS_REJECTION_DETAILS,
} from "./dxf-to-geometry";
import {
  analyzeAxisAlignment,
  detectRoomsFromWallSegments,
  isAxisAligned,
  roomsFromWallSegments,
  type Seg,
} from "./line-plan";
import { parseDxf } from "./parse-dxf";
import { ParseReport } from "./report";

type P = [number, number];
const CODE = "ROOM_DETECTION_SKIPPED_NOT_AXIS_ALIGNED";
const line = (layer: string, a: P, b: P) => ({
  type: "LINE",
  layer,
  vertices: [
    { x: a[0], y: a[1] },
    { x: b[0], y: b[1] },
  ],
});
const W = (a: P, b: P) => line("WALLS", a, b);
const box = () => [
  W([0, 0], [20, 0]),
  W([20, 0], [20, 15]),
  W([20, 15], [0, 15]),
  W([0, 15], [0, 0]),
];
// 1.9 degrees off vertical: beyond the 3c-2b near-axis tolerance, so still rejected
const tilted = () => [...box(), W([10, 0], [10.5, 15])];
function run(
  entities: unknown[],
  ctx: { unitTrusted?: boolean; junctionSnapping?: boolean } = {
    unitTrusted: true,
  },
) {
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
  return { res, meta, hits: meta.warnings.filter((w) => w.code === CODE) };
}

describe("analyzeAxisAlignment (the single calculation)", () => {
  it("reports displacement, length, deviation and the tolerance", () => {
    const a = analyzeAxisAlignment([
      { x1: 0, y1: 0, x2: 10, y2: 0 },
      { x1: 10, y1: 0, x2: 10.0131, y2: 15 },
    ]);
    expect(a.aligned).toBe(false);
    expect(a.toleranceFt).toBe(0.01);
    expect(a.rejected).toHaveLength(1);
    const r = a.rejected[0];
    expect(r.index).toBe(1);
    expect(r.dxFt).toBeCloseTo(0.0131, 12);
    expect(r.dyFt).toBe(15);
    expect(r.lengthFt).toBeCloseTo(Math.hypot(0.0131, 15), 12);
    expect(r.deviationDeg).toBeCloseTo(
      (Math.atan2(0.0131, 15) * 180) / Math.PI,
      12,
    );
    expect(r.toleranceFt).toBe(0.01);
  });
  it("agrees exactly with isAxisAligned, including the 0.01 boundary", () => {
    for (const d of [0, 0.005, 0.0099, 0.01, 0.0101, 0.5]) {
      const s: Seg = { x1: 0, y1: 0, x2: d, y2: 12 };
      expect(analyzeAxisAlignment([s]).aligned).toBe(isAxisAligned(s));
    }
    expect(isAxisAligned({ x1: 0, y1: 0, x2: 0.0099, y2: 12 })).toBe(true);
    expect(isAxisAligned({ x1: 0, y1: 0, x2: 0.01, y2: 12 })).toBe(false);
  });
  it("agrees with the gate on 2,000 random segments", () => {
    let seed = 11;
    const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let i = 0; i < 2000; i++) {
      const s: Seg = { x1: r() * 5, y1: r() * 5, x2: r() * 5, y2: r() * 5 };
      if (r() < 0.5) s.x2 = s.x1 + (r() - 0.5) * 0.04;
      expect(analyzeAxisAlignment([s]).aligned).toBe(isAxisAligned(s));
    }
  });
  it("handles non-finite coordinates and keeps input order", () => {
    const a = analyzeAxisAlignment([
      { x1: 0, y1: 0, x2: 1, y2: 5 },
      { x1: 0, y1: 0, x2: Number.NaN, y2: 5 },
      { x1: 0, y1: 0, x2: 0, y2: 5 },
    ]);
    expect(a.rejected.map((x) => x.index)).toEqual([0, 1]);
    expect(Number.isNaN(a.rejected[1].deviationDeg)).toBe(true);
  });
  it("an empty array is aligned", () => {
    expect(analyzeAxisAlignment([])).toEqual({
      aligned: true,
      toleranceFt: 0.01,
      rejected: [],
      nearAxis: [],
    });
  });
});

describe("detectRoomsFromWallSegments", () => {
  const rect: Seg[] = [
    { x1: 0, y1: 0, x2: 20, y2: 0 },
    { x1: 20, y1: 0, x2: 20, y2: 15 },
    { x1: 20, y1: 15, x2: 0, y2: 15 },
    { x1: 0, y1: 15, x2: 0, y2: 0 },
  ];
  it("DETECTED rooms equal roomsFromWallSegments", () => {
    const d = detectRoomsFromWallSegments(rect, []);
    expect(d.status).toBe("DETECTED");
    expect(d.rooms).toEqual(roomsFromWallSegments(rect, []));
    expect(d.rooms.map((r) => r.area)).toEqual([300]);
  });
  it("NOT_AXIS_ALIGNED returns no rooms plus the analysis", () => {
    const segs = [...rect, { x1: 10, y1: 0, x2: 10.0131, y2: 15 }];
    const d = detectRoomsFromWallSegments(segs, []);
    expect(d.status).toBe("NOT_AXIS_ALIGNED");
    expect(d.rooms).toEqual([]);
    expect(d.status === "NOT_AXIS_ALIGNED" && d.axis.rejected[0].index).toBe(4);
    expect(roomsFromWallSegments(segs, [])).toEqual([]);
  });
  it("NO_SEGMENTS is distinct from a skip", () => {
    expect(detectRoomsFromWallSegments([], []).status).toBe("NO_SEGMENTS");
  });
});

describe("warning behaviour in the pipeline", () => {
  it("1. a normal axis-aligned rectangle has no warning", () => {
    const { res, hits } = run(box());
    expect(hits).toEqual([]);
    expect(res.geometry.rooms.map((r) => r.area)).toEqual([300]);
  });

  it("2. one slightly tilted partition: warning, zero rooms, walls unchanged", () => {
    const { res, hits, meta } = run(tilted());
    expect(res.geometry.rooms).toEqual([]);
    expect(res.geometry.walls).toHaveLength(5);
    expect(hits).toHaveLength(1);
    expect(hits[0].severity).toBe("warning");
    expect(hits[0].entity).toEqual({ kind: "wall", id: "line-4" });
    expect(hits[0].message).toContain("Room detection was skipped");
    expect(hits[0].message).toContain("1 wall segment(s) are not axis-aligned");
    expect(hits[0].message).toContain("within 0.25 degrees (or 0.01 ft)");
    expect(hits[0].message).toContain("floor area");
    expect(hits[0].message).toContain("line-4 (DXF entity 4)");
    expect(hits[0].message).toContain("dx 0.5 ft, dy 15 ft");
    expect(meta.stats.roomDetectionAxisRejectedSegments).toBe(1);
  });

  it("3. several offenders: deterministic count, worst first, bounded details", () => {
    const parts = [0.6, 3, 1, 2, 1.5, 0.8].map((dx, i) =>
      W([2 + i * 3, 0], [2 + i * 3 + dx, 15]),
    );
    const a = run([...box(), ...parts]);
    const b = run([...box(), ...parts]);
    expect(a.hits).toHaveLength(1);
    expect(a.hits[0]).toEqual(b.hits[0]);
    const msg = a.hits[0].message;
    expect(msg).toContain("6 wall segment(s) are not axis-aligned");
    expect(msg).toContain(`and ${6 - MAX_AXIS_REJECTION_DETAILS} more`);
    // line-5 is dx 3 (worst), then line-7 dx 2, then line-8 dx 1.5
    const named = [...msg.matchAll(/line-(\d+)/g)].map((m) => m[1]);
    expect(named).toEqual(["5", "7", "8"]);
    expect(a.hits[0].entity).toEqual({ kind: "wall", id: "line-5" });
    expect(msg.length).toBeLessThan(900);
  });

  it("3b. the warning stays bounded for a large drawing", () => {
    const many = Array.from({ length: 500 }, (_, i) =>
      W([i, 0], [i + 0.5, 20]),
    );
    const { hits } = run([...box(), ...many]);
    expect(hits).toHaveLength(1);
    expect(hits[0].message.length).toBeLessThan(900);
    expect(hits[0].message).toContain("500 wall segment(s)");
  });

  it("4. snapping disabled (explicit) behaves like the default", () => {
    const a = run(tilted(), { unitTrusted: true, junctionSnapping: false });
    const b = run(tilted());
    expect(a.hits).toHaveLength(1);
    expect(a.res.geometry).toEqual(b.res.geometry);
    expect(a.res.roomTopology).toBeUndefined();
  });

  it("5. snapping requested: still rejected by 3c-1 rules, one warning, no snaps", () => {
    const { res, hits } = run(tilted(), {
      unitTrusted: true,
      junctionSnapping: true,
    });
    expect(res.roomTopology?.status).toBe("NOT_AXIS_ALIGNED");
    expect(res.roomTopology?.applied).toEqual([]);
    expect(res.geometry.rooms).toEqual([]);
    expect(hits).toHaveLength(1);
  });

  it("5b. snapping requested on a clean plan: no warning", () => {
    const { hits } = run(box(), { unitTrusted: true, junctionSnapping: true });
    expect(hits).toEqual([]);
  });

  it("7. Mode A (closed polylines): no warning", () => {
    const skew = {
      type: "LWPOLYLINE",
      layer: "WALLS",
      shape: true,
      vertices: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 21, y: 15 },
        { x: 0, y: 15 },
      ],
    };
    const { hits } = run([skew]);
    expect(hits).toEqual([]);
  });

  it("8. untrusted-unit Mode B: no warning (rooms behave as before)", () => {
    const { res, hits } = run(tilted(), { unitTrusted: false });
    expect(hits).toEqual([]);
    expect(res.geometry.rooms).toEqual([]);
    expect(res.geometry.walls).toHaveLength(5);
  });

  it("walls and openings are identical to a plan without the warning path", () => {
    const withDoor = [
      ...tilted(),
      line("DOORS", [3, 0], [5, 0]),
      line("WINDOWS", [20, 4], [20, 6]),
    ];
    const t = run(withDoor, { unitTrusted: true });
    const u = run(withDoor, { unitTrusted: false });
    expect(t.res.geometry.walls).toEqual(u.res.geometry.walls);
    expect(t.res.geometry.openings).toEqual(u.res.geometry.openings);
    expect(t.res.geometry.openings).toHaveLength(2);
  });
});

/** Minimal DXF text, optionally rotated. */
function dxf(lines: [P, P][], alpha = 0, insunits = 2): string {
  const o: (string | number)[] = [
    "0",
    "SECTION",
    "2",
    "HEADER",
    "9",
    "$INSUNITS",
    "70",
    insunits,
    "0",
    "ENDSEC",
    "0",
    "SECTION",
    "2",
    "ENTITIES",
  ];
  const rp = ([x, y]: P): P => [
    x * Math.cos(alpha) - y * Math.sin(alpha),
    x * Math.sin(alpha) + y * Math.cos(alpha),
  ];
  for (const [a, b] of lines) {
    const [ax, ay] = rp(a),
      [bx, by] = rp(b);
    o.push(
      "0",
      "LINE",
      "8",
      "WALLS",
      "10",
      ax,
      "20",
      ay,
      "30",
      0,
      "11",
      bx,
      "21",
      by,
      "31",
      0,
    );
  }
  o.push("0", "ENDSEC", "0", "EOF");
  return o.join("\n");
}
const RECT: [P, P][] = [
  [
    [0, 0],
    [20, 0],
  ],
  [
    [20, 0],
    [20, 15],
  ],
  [
    [20, 15],
    [0, 15],
  ],
  [
    [0, 15],
    [0, 0],
  ],
];

describe("through parseDxf", () => {
  it("6. a whole plan rotated and normalized by Stage 3b gets no new warning", () => {
    for (const deg of [0.05, 0.25, 2, 5, 30]) {
      const r = parseDxf(
        dxf(
          [
            ...RECT,
            [
              [10, 0],
              [10, 15],
            ],
          ],
          (deg * Math.PI) / 180,
        ),
      );
      expect(r.meta.warnings.map((w) => w.code)).not.toContain(CODE);
      expect(r.geometry.rooms.map((x) => x.area)).toEqual([150, 150]);
    }
  });

  it("9. the warning survives JSON serialization of ParseMeta", () => {
    const r = parseDxf(
      dxf([
        ...RECT,
        [
          [10, 0],
          [10.5, 15],
        ],
      ]),
    );
    const hit = r.meta.warnings.find((w) => w.code === CODE);
    expect(hit).toBeDefined();
    const round = JSON.parse(JSON.stringify(r.meta));
    expect(
      round.warnings.find((w: { code: string }) => w.code === CODE),
    ).toEqual(hit);
    expect(round.stats.roomDetectionAxisRejectedSegments).toBe(1);
    expect(round.parserVersion).toBe("0.3.2-stage3c2b");
    expect(r.geometry.rooms).toEqual([]);
  });

  it("9b. parsing the same text twice gives identical warnings", () => {
    const text = dxf([
      ...RECT,
      [
        [10, 0],
        [10.5, 15],
      ],
      [
        [5, 0],
        [5.4, 15],
      ],
    ]);
    expect(parseDxf(text).meta).toEqual(parseDxf(text).meta);
  });

  it("an unconfirmed unit does not warn", () => {
    // no $INSUNITS header and small coordinates: the unit needs confirmation
    const text = dxf(
      [
        ...RECT,
        [
          [10, 0],
          [10.5, 15],
        ],
      ],
      0,
      0,
    );
    const r = parseDxf(text);
    if (r.meta.unit.needsConfirmation)
      expect(r.meta.warnings.map((w) => w.code)).not.toContain(CODE);
  });
});
