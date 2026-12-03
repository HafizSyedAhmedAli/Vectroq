// Phase 2 Stage 3c-2b follow-up (audit findings): the near-axis info warning must not
// claim rooms were found when none were, a room label that falls inside a barrier
// band must be handled explicitly, and a space the band can cover must be reported
// instead of silently disappearing. Nothing here changes a physical wall.
import { describe, expect, it } from "vitest";
import { dxfToGeometryDetailed, ParseReport } from "./index";
import { findNarrowSpaces } from "./axis-gate";
import { roomsFromWallSegments, type Seg } from "./line-plan";

type P = [number, number];
const rad = (d: number) => (d * Math.PI) / 180;
const T = (len: number, deg: number) => len * Math.tan(rad(deg));
const W = (a: P, b: P) => ({
  type: "LINE",
  layer: "WALLS",
  vertices: [
    { x: a[0], y: a[1] },
    { x: b[0], y: b[1] },
  ],
});
const TXT = (text: string, x: number, y: number) => ({
  type: "TEXT",
  layer: "TEXT",
  text,
  startPoint: { x, y },
});
const poly = (pts: P[]) => pts.map((p, i) => W(p, pts[(i + 1) % pts.length]));
const shoelace = (p: P[]) =>
  Math.abs(
    p.reduce(
      (s, a, i) =>
        s + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1],
      0,
    ),
  ) / 2;

function run(entities: unknown[], opts: { trusted?: boolean } = {}) {
  const report = new ParseReport();
  const out = dxfToGeometryDetailed({ entities } as never, undefined, {
    report,
    unitTrusted: opts.trusted ?? true,
  });
  const meta = report.toMeta({} as never);
  const code = (c: string) => meta.warnings.find((w) => w.code === c);
  return { geometry: out.geometry, meta, code };
}

const NEAR = "ROOM_GRID_NEAR_AXIS_WALLS_APPROXIMATED";
const SKIP = "ROOM_DETECTION_SKIPPED_NOT_AXIS_ALIGNED";
const NARROW = "ROOM_GRID_NEAR_AXIS_NARROW_SPACE";
const LABEL = "ROOM_LABEL_IN_NEAR_AXIS_BAND";

describe("info warning is accurate about whether rooms were found", () => {
  it("near-axis wall with detected rooms: states the count and the BOQ consequence", () => {
    const r = run(
      poly([
        [0, 0],
        [20, 0],
        [20 + T(15, 0.2), 15],
        [0, 15],
      ]),
    );
    expect(r.geometry.rooms).toHaveLength(1);
    const w = r.code(NEAR)!;
    expect(w.severity).toBe("info");
    expect(w.message).toContain("1 room(s) were detected");
    expect(w.message).not.toContain("so rooms were found");
    expect(w.message).toContain(
      "floor area, wet and dry areas, bathroom count",
    );
    expect(w.message).toContain("differ from earlier results");
    expect(w.message).toContain("Physical walls and openings are unchanged");
    expect(w.message).toContain("approximate");
  });

  it("near-axis wall with zero detected rooms: says none were detected", () => {
    // an open plan: two walls, no enclosure
    const r = run([W([0, 0], [10, 0]), W([10, 0], [10 + T(10, 0.2), 10])]);
    expect(r.geometry.rooms).toHaveLength(0);
    const w = r.code(NEAR)!;
    expect(w.message).toContain("no rooms were detected");
    expect(w.message).toContain("still empty");
    expect(w.message).not.toContain("room(s) were detected");
    expect(w.message).not.toContain("so rooms were found");
  });

  it("a plan with a near-axis wall and a genuinely diagonal wall: the rejection warning wins", () => {
    const r = run([
      ...poly([
        [0, 0],
        [20, 0],
        [20 + T(15, 0.2), 15],
        [0, 15],
      ]),
      W([2, 2], [8, 9]),
    ]);
    expect(r.geometry.rooms).toHaveLength(0);
    expect(r.code(SKIP)?.severity).toBe("warning");
    expect(r.code(NEAR)).toBeUndefined();
    expect(r.code(NARROW)).toBeUndefined();
    expect(r.code(LABEL)).toBeUndefined();
  });

  it("untrusted unit and fully aligned plans emit none of the near-axis findings", () => {
    const tilted = poly([
      [0, 0],
      [20, 0],
      [20 + T(15, 0.2), 15],
      [0, 15],
    ]);
    const u = run(tilted, { trusted: false });
    for (const c of [NEAR, NARROW, LABEL, SKIP])
      expect(u.code(c), c).toBeUndefined();
    const a = run(
      poly([
        [0, 0],
        [20, 0],
        [20, 15],
        [0, 15],
      ]),
    );
    for (const c of [NEAR, NARROW, LABEL, SKIP])
      expect(a.code(c), c).toBeUndefined();
  });
});

describe("a room label inside a near-axis barrier band", () => {
  // 20 x 20 bathroom whose right wall is tilted 0.249 deg: its band is the column
  // x 20 .. 20.087, which belongs to no room.
  const d = T(20, 0.249);
  const bathWalls = poly([
    [0, 0],
    [20, 0],
    [20 + d, 20],
    [0, 20],
  ]);

  it("a label in the band of an exterior wall goes to the one room that borders it", () => {
    const r = run([...bathWalls, TXT("BATH", 20 + d / 2, 10)]);
    expect(r.geometry.rooms).toHaveLength(1);
    expect(r.geometry.rooms[0].type).toBe("bathroom");
    expect(r.code(LABEL)).toBeUndefined();
    expect(r.meta.stats.roomLabelsAssignedFromBand).toBe(1);
  });

  it("a label in the band of a wall shared by two rooms is NOT given to either; it is reported", () => {
    const shared = [
      ...poly([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([10, 0], [10 + d, 20]),
    ];
    const r = run([
      ...shared,
      TXT("BATH", 10 + d / 2, 10),
      TXT("BEDROOM", 15, 10),
    ]);
    expect(r.geometry.rooms).toHaveLength(2);
    expect(r.geometry.rooms.some((x) => x.type === "bathroom")).toBe(false);
    expect(r.geometry.rooms.filter((x) => x.name === "Bedroom")).toHaveLength(
      1,
    );
    const w = r.code(LABEL)!;
    expect(w.severity).toBe("warning");
    expect(w.message).toContain('"BATH"');
    expect(r.meta.stats.roomLabelsInBandUnresolved).toBe(1);
  });

  it("is deterministic: reversed and shuffled entity order give the same rooms and the same finding", () => {
    const base = [
      ...poly([
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
      ]),
      W([10, 0], [10 + d, 20]),
      TXT("BATH", 10 + d / 2, 10),
      TXT("BEDROOM", 15, 10),
    ];
    const sig = (e: unknown[]) => {
      const r = run(e);
      return JSON.stringify([
        r.geometry.rooms.map((x) => [x.name, x.type, x.area]).sort(),
        r.meta.stats.roomLabelsInBandUnresolved,
      ]);
    };
    const want = sig(base);
    expect(sig([...base].reverse())).toBe(want);
    expect(
      sig([base[5], base[2], base[6], base[0], base[4], base[1], base[3]]),
    ).toBe(want);
  });

  it("ordinary labels and labels on a room boundary behave exactly as before", () => {
    const segs: Seg[] = [
      { x1: 0, y1: 0, x2: 20, y2: 0 },
      { x1: 20, y1: 0, x2: 20, y2: 15 },
      { x1: 20, y1: 15, x2: 0, y2: 15 },
      { x1: 0, y1: 15, x2: 0, y2: 0 },
      { x1: 10, y1: 0, x2: 10, y2: 15 },
    ];
    const labels = [
      { x: 9.99, y: 7, text: "Left" },
      { x: 10, y: 7, text: "Right" }, // exactly on the partition line
      { x: 5, y: 7.5, text: "Left Two" },
    ];
    const strict = roomsFromWallSegments(segs, labels);
    const relaxed = roomsFromWallSegments(segs, labels, { nearAxis: true });
    expect(relaxed).toEqual(strict);
    expect(strict.map((r) => r.name).sort()).toEqual(["Left", "Right"]);
    // an ordinary label inside a room of a tilted plan is untouched, and no finding is made
    const r = run([...bathWalls, TXT("BATH", 5, 10)]);
    expect(r.geometry.rooms[0].type).toBe("bathroom");
    expect(r.code(LABEL)).toBeUndefined();
    expect(r.meta.stats.roomLabelsAssignedFromBand).toBeUndefined();
  });

  it("a label in a band that touches no room (wide, isolated band) is unresolved and reported", () => {
    // 0 candidate rooms: the cell is surrounded by solid / outside cells only
    const r = run([
      W([0, 0], [10, 0]),
      W([10, 0], [10 + T(100, 0.249), 100]),
      TXT("STORE", 10 + T(100, 0.249) / 2, 50),
    ]);
    expect(r.geometry.rooms).toHaveLength(0);
    expect(r.code(LABEL)).toBeDefined();
  });
});

describe("narrow rooms next to tilted walls", () => {
  // Quadrilateral room: bottom (0,0)-(w,0), right wall to (w+d2, L), top, left wall back.
  // "converge" fixtures whose walls would cross are not rooms and are skipped.
  type Mode = "converge" | "parallel" | "right-only" | "diverge";
  function fixture(w: number, L: number, deg: number, mode: Mode) {
    const dx = T(L, deg);
    const [d1, d2] =
      mode === "converge"
        ? [dx, -dx]
        : mode === "parallel"
          ? [dx, dx]
          : mode === "diverge"
            ? [-dx, dx]
            : [0, dx];
    if (w + d2 - d1 < 0.1) return undefined; // self-crossing
    const pts: P[] = [
      [0, 0],
      [w, 0],
      [w + d2, L],
      [d1, L],
    ];
    return { pts, truth: shoelace(pts) };
  }
  const toSegs = (pts: P[]): Seg[] =>
    pts.map((p, i) => ({
      x1: p[0],
      y1: p[1],
      x2: pts[(i + 1) % pts.length][0],
      y2: pts[(i + 1) % pts.length][1],
    }));
  const MODES: Mode[] = ["converge", "parallel", "right-only", "diverge"];

  it("1 x 300 ft room, walls tilted the same way: the bands cover the whole room, it disappears, and that is reported", () => {
    for (const deg of [0.2, 0.249]) {
      const f = fixture(1, 300, deg, "parallel")!;
      const r = run(poly(f.pts));
      expect(r.geometry.rooms, `@${deg}`).toHaveLength(0);
      const warn = r.code(NARROW)!;
      expect(warn.severity).toBe("warning");
      expect(warn.message).toContain("may be missed or its area understated");
      expect(warn.message).toContain("No room was invented or resized");
      // cause: each band (> 0.5 ft wide) overlaps the other, so no cell is left
      const sp = findNarrowSpaces(toSegs(f.pts));
      expect(sp.length).toBeGreaterThan(0);
      expect(Math.min(...sp.map((x) => x.clearFt))).toBeLessThanOrEqual(0.5);
    }
  });

  it("1 x 200 ft @ 0.249 and 1 x 300 ft @ 0.1 (the audit sizes): kept but heavily under-estimated, and reported", () => {
    // (the audit's "converge" versions of these two are self-crossing, not rooms)
    for (const [w, L, deg] of [
      [1, 200, 0.249],
      [1, 300, 0.1],
    ] as const) {
      const f = fixture(w, L, deg, "parallel")!;
      const r = run(poly(f.pts));
      const area = r.geometry.rooms.reduce((s, x) => s + x.area, 0);
      expect(area, `${w}x${L}@${deg}`).toBeLessThan(f.truth * 0.5);
      expect(r.code(NARROW), `${w}x${L}@${deg}`).toBeDefined();
    }
  });

  it("widths 1, 2, 3, 4, 8: a lost or heavily reduced room is never silent, and area is never over-estimated", () => {
    let flagged = 0,
      checked = 0;
    for (const w of [1, 2, 3, 4, 8])
      for (const L of [10, 20, 60, 100, 200, 300])
        for (const deg of [0.05, 0.1, 0.2, 0.249])
          for (const mode of MODES) {
            const f = fixture(w, L, deg, mode);
            if (!f) continue;
            checked++;
            const r = run(poly(f.pts));
            const tag = `${w}x${L} ${deg} ${mode}`;
            const area = r.geometry.rooms.reduce((s, x) => s + x.area, 0);
            // 0.01 ft rounding of the grid lines can add a hair on tiny rooms
            expect(area, tag).toBeLessThanOrEqual(f.truth * 1.002 + 0.05);
            expect(r.geometry.rooms.length, tag).toBeLessThanOrEqual(1);
            const warned = r.code(NARROW) !== undefined;
            if (warned) flagged++;
            // calibrated bound: a room that loses more than 15% is always flagged
            if (r.geometry.rooms.length === 0 || area < f.truth * 0.85)
              expect(warned, `${tag}: silent loss`).toBe(true);
            // and a flagged room really did lose area (no alarm on healthy rooms)
            if (warned) expect(area, tag).toBeLessThan(f.truth * 0.95);
          }
    expect(checked).toBeGreaterThan(400);
    expect(flagged).toBeGreaterThan(50);
  });

  it("ordinary rooms (>= 4 ft wide, <= 20 ft long, <= 0.25 deg) raise no narrow-space warning and lose under 3%", () => {
    for (const w of [4, 8])
      for (const L of [10, 20])
        for (const mode of MODES) {
          const f = fixture(w, L, 0.249, mode)!;
          const r = run(poly(f.pts));
          const tag = `${w}x${L} ${mode}`;
          expect(r.code(NARROW), tag).toBeUndefined();
          expect(r.geometry.rooms, tag).toHaveLength(1);
          const a = r.geometry.rooms[0].area;
          expect(a, tag).toBeGreaterThanOrEqual(f.truth * 0.97);
          expect(a, tag).toBeLessThanOrEqual(f.truth * 1.001);
        }
  });

  it("findNarrowSpaces is read-only and order independent", () => {
    const segs: Seg[] = [
      { x1: 0, y1: 0, x2: T(200, 0.249), y2: 200 },
      { x1: 1, y1: 0, x2: 1, y2: 200 },
      { x1: 0, y1: 0, x2: 1, y2: 0 },
    ];
    const frozen = JSON.stringify(segs);
    const a = findNarrowSpaces(segs);
    expect(JSON.stringify(segs)).toBe(frozen);
    expect(a).toHaveLength(1);
    expect(JSON.stringify(findNarrowSpaces(segs))).toBe(JSON.stringify(a));
  });
});

describe("Stage 3c-1 safeguards are untouched", () => {
  const d = T(20, 0.249);
  const plan = [
    ...poly([
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ]),
    W([10, 0], [10 + d, 20]),
    TXT("BATH", 10 + d / 2, 10),
    TXT("BEDROOM", 15, 10),
  ];
  const go = (junctionSnapping: boolean | undefined) => {
    const report = new ParseReport();
    const out = dxfToGeometryDetailed({ entities: plan } as never, undefined, {
      report,
      unitTrusted: true,
      ...(junctionSnapping === undefined ? {} : { junctionSnapping }),
    });
    return { out, meta: report.toMeta({} as never) };
  };

  it("snapping is off by default: no planner runs and no roomTopology is returned", () => {
    expect(go(undefined).out.roomTopology).toBeUndefined();
    expect(go(false).out.roomTopology).toBeUndefined();
  });

  it("with snapping requested, a near-axis plan is refused before any candidate exists, rooms equal the default path, and the findings are still reported", () => {
    const off = go(false);
    const on = go(true);
    const rt = on.out.roomTopology!;
    expect(rt.status).toBe("NOT_AXIS_ALIGNED");
    expect(rt.applied).toHaveLength(0);
    expect(rt.rolledBack).toHaveLength(0);
    expect(on.out.geometry.rooms).toEqual(off.out.geometry.rooms);
    expect(on.out.geometry.walls).toEqual(off.out.geometry.walls);
    expect(on.out.geometry.openings).toEqual(off.out.geometry.openings);
    const codes = (m: typeof on.meta) => m.warnings.map((w) => w.code).sort();
    for (const c of [NEAR, LABEL]) {
      expect(codes(on.meta)).toContain(c);
      expect(codes(off.meta)).toContain(c);
    }
    expect(on.meta.warnings.find((w) => w.code === LABEL)?.message).toBe(
      off.meta.warnings.find((w) => w.code === LABEL)?.message,
    );
  });
});
