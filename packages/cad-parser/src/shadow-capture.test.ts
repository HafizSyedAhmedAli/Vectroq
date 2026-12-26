// Stage 3c-2c S2b-1b-i: the shadow input capture seam.
// The capture is a plain-data, in-memory observation of the LEGACY Mode B room detection. These
// tests pin (A) that it is invisible unless asked for, (B) exactly what it records for every
// parser mode and detection status, (C) that it shares nothing with the parser, and (D) that
// turning it on changes neither geometry nor metadata.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FIXTURES } from "../eval/fixtures";
import { dxfText } from "../eval/golden/corpus";
import { dxfToGeometryDetailed } from "./dxf-to-geometry";
import { normalizeModeBSegments } from "./mode-b-walls";
import { parseDxf } from "./parse-dxf";
import { isRoomGridTooLargeError } from "./room-grid";
import {
  SHADOW_CAPTURE_VERSION,
  captureModeA,
  captureModeB,
  type ModeBCaptureInput,
  type ShadowCapture,
} from "./shadow-capture";

// ---------------------------------------------------------------- plan builders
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
const rectWalls = (x0: number, y0: number, x1: number, y1: number) => [
  W([x0, y0], [x1, y0]),
  W([x1, y0], [x1, y1]),
  W([x1, y1], [x0, y1]),
  W([x0, y1], [x0, y0]),
];
/** 24 x 16 house with two partitions: three rooms. */
const HOUSE = [
  ...rectWalls(0, 0, 24, 16),
  W([12, 0], [12, 16]),
  W([12, 8], [24, 8]),
  LBL(6, 8, "Living"),
  LBL(18, 4, "Kitchen"),
  LBL(18, 12, "Bath"),
];
/** An open side (6 ft gap): the legacy detector completes and finds ZERO rooms. */
const OPEN_PLAN = [
  W([0, 0], [20, 0]),
  W([20, 0], [20, 14]),
  W([20, 14], [0, 14]),
  W([0, 14], [0, 6]),
  W([8, 0], [8, 7]),
];
/** A box plus a 45-degree wall: the legacy detector SKIPS (not axis aligned). */
const DIAGONAL = [...rectWalls(0, 0, 20, 10), W([0, 0], [10, 10])];
/** A box whose top wall is 0.143 degrees off horizontal: accepted only by the relaxed gate. */
const TILTED = [
  W([0, 0], [20, 0]),
  W([20, 0], [20, 10.05]),
  W([20, 10.05], [0, 10]),
  W([0, 10], [0, 0]),
  LBL(10, 5, "Hall"),
];

const detailed = (
  ents: unknown[],
  ctx: Record<string, unknown> = {},
  trusted = true,
) =>
  dxfToGeometryDetailed({ entities: ents } as never, undefined, {
    unitTrusted: trusted,
    ...ctx,
  });
const capOf = (r: { shadowCapture?: ShadowCapture }): ShadowCapture => {
  expect(r.shadowCapture).toBeDefined();
  return r.shadowCapture as ShadowCapture;
};
const json = (x: unknown) => JSON.stringify(x);

/** Raw test entities -> the corpus's DXF text builder (which has its own entity shape). */
const toDxf = (ents: any[], alpha = 0, insunits?: number): string =>
  dxfText(
    ents.map((e) =>
      e.type === "LINE"
        ? {
            k: "line",
            layer: e.layer,
            a: [e.vertices[0].x, e.vertices[0].y],
            b: [e.vertices[1].x, e.vertices[1].y],
          }
        : e.type === "TEXT"
          ? {
              k: "text",
              layer: e.layer,
              p: [e.startPoint.x, e.startPoint.y],
              text: e.text,
            }
          : e.type === "LWPOLYLINE"
            ? {
                k: "poly",
                layer: e.layer,
                pts: e.vertices.map((v: any) => [v.x, v.y]),
              }
            : e,
    ) as never,
    alpha,
    insunits,
  );

// ---------------------------------------------------------------- 1, 2. default off / explicit on
describe("A. the capture is off unless explicitly requested", () => {
  it("is absent by default: no key at all, not even undefined", () => {
    const g = detailed(HOUSE);
    expect("shadowCapture" in g).toBe(false);
    const r = parseDxf(toDxf(HOUSE, 0, 2));
    expect("shadowInputs" in r).toBe(false);
  });

  it("is absent for every value other than exactly true", () => {
    for (const v of [false, undefined, null, 0, 1, "true", {}, []]) {
      const g = detailed(HOUSE, { captureShadowInputs: v });
      expect("shadowCapture" in g, String(v)).toBe(false);
      const r = parseDxf(toDxf(HOUSE, 0, 2), {
        captureShadowInputs: v as never,
      });
      expect("shadowInputs" in r, String(v)).toBe(false);
    }
  });

  it("is present, versioned and in Mode B when explicitly enabled", () => {
    const c = capOf(detailed(HOUSE, { captureShadowInputs: true }));
    expect(c.version).toBe(SHADOW_CAPTURE_VERSION);
    expect(c.mode).toBe("B");
    const r = parseDxf(toDxf(HOUSE, 0, 2), {
      captureShadowInputs: true,
    });
    expect(r.shadowInputs?.mode).toBe("B");
  });
});

// ---------------------------------------------------------------- 3. Mode A
describe("B1. Mode A", () => {
  const MODE_A = [
    {
      type: "LWPOLYLINE",
      layer: "WALLS",
      vertices: [
        { x: 0, y: 0 },
        { x: 15, y: 0 },
        { x: 15, y: 12 },
        { x: 0, y: 12 },
      ],
    },
    LBL(5, 6, "Bedroom"),
  ];

  it("produces no Mode B payload: flags only, detection NOT_ATTEMPTED", () => {
    const c = capOf(detailed(MODE_A, { captureShadowInputs: true }));
    expect(c).toEqual({
      version: 1,
      mode: "A",
      unitTrusted: true,
      snappingEnabled: false,
      nearAxis: false,
      maxRoomGridCells: undefined,
      legacySegs: [],
      provenance: undefined,
      labels: [],
      legacyDetection: { status: "NOT_ATTEMPTED", reason: "MODE_A" },
    });
  });

  it("a drawing with no walls at all is also Mode A", () => {
    const c = capOf(detailed([LBL(1, 1, "x")], { captureShadowInputs: true }));
    expect(c.mode).toBe("A");
    expect(c.legacyDetection).toEqual({
      status: "NOT_ATTEMPTED",
      reason: "MODE_A",
    });
  });

  it("carries the trust, snapping and limit flags it was given", () => {
    const c = capOf(
      detailed(
        MODE_A,
        {
          captureShadowInputs: true,
          junctionSnapping: true,
          maxRoomGridCells: 77,
        },
        false,
      ),
    );
    expect(c).toMatchObject({
      mode: "A",
      unitTrusted: false,
      snappingEnabled: true,
      maxRoomGridCells: 77,
    });
  });
});

// ---------------------------------------------------------------- 4. untrusted Mode B
describe("B2. untrusted-unit Mode B", () => {
  it("is Mode B, untrusted, strict gate (nearAxis false), rooms captured as detected", () => {
    const r = detailed(HOUSE, { captureShadowInputs: true }, false);
    const c = capOf(r);
    expect(c).toMatchObject({
      mode: "B",
      unitTrusted: false,
      snappingEnabled: false,
      nearAxis: false,
    });
    expect(c.legacyDetection.status).toBe("DETECTED");
    if (c.legacyDetection.status === "DETECTED")
      expect(c.legacyDetection.rooms).toEqual(r.geometry.rooms);
    expect(r.geometry.rooms.length).toBe(3);
  });

  it("an untrusted unit with snapping REQUESTED still ran the plain detector", () => {
    const c = capOf(
      detailed(
        HOUSE,
        { captureShadowInputs: true, junctionSnapping: true },
        false,
      ),
    );
    expect(c).toMatchObject({
      unitTrusted: false,
      snappingEnabled: true,
      nearAxis: false,
    });
    expect(c.legacyDetection.status).toBe("DETECTED");
  });

  it("the strict gate and the relaxed gate are told apart by the captured flag", () => {
    const strict = capOf(
      detailed(TILTED, { captureShadowInputs: true }, false),
    );
    const relaxed = capOf(
      detailed(TILTED, { captureShadowInputs: true }, true),
    );
    expect(strict.nearAxis).toBe(false);
    expect(strict.legacyDetection.status).toBe("NOT_AXIS_ALIGNED");
    expect(relaxed.nearAxis).toBe(true);
    expect(relaxed.legacyDetection.status).toBe("DETECTED");
  });
});

// ---------------------------------------------------------------- 5. snapping
describe("B3. snapping-enabled Mode B", () => {
  it("records snapping, copies the segments, and does NOT present planner rooms as legacy rooms", () => {
    const r = detailed(HOUSE, {
      captureShadowInputs: true,
      junctionSnapping: true,
    });
    const c = capOf(r);
    expect(c).toMatchObject({
      mode: "B",
      unitTrusted: true,
      snappingEnabled: true,
      nearAxis: true,
    });
    expect(c.legacyDetection).toEqual({
      status: "NOT_ATTEMPTED",
      reason: "SNAPPING_ENABLED",
    });
    expect("rooms" in c.legacyDetection).toBe(false);
    expect(c.legacySegs.length).toBeGreaterThan(0);
    expect(r.roomTopology).toBeDefined(); // the planner did run
  });
});

// ---------------------------------------------------------------- 6. successful detection
describe("B4. successful Mode B detection", () => {
  it("captures exactly the rooms the parser returned, as an independent copy", () => {
    const r = detailed(HOUSE, { captureShadowInputs: true });
    const c = capOf(r);
    expect(r.geometry.rooms.length).toBe(3);
    expect(c).toMatchObject({
      mode: "B",
      unitTrusted: true,
      snappingEnabled: false,
      nearAxis: true,
    });
    if (c.legacyDetection.status !== "DETECTED")
      throw new Error("not detected");
    const rooms = c.legacyDetection.rooms;
    expect(rooms).toEqual(r.geometry.rooms);
    expect(rooms).not.toBe(r.geometry.rooms);
    rooms.forEach((room, i) => {
      expect(room).not.toBe(r.geometry.rooms[i]);
      room.shapes?.forEach((poly, j) => {
        expect(poly).not.toBe(r.geometry.rooms[i].shapes?.[j]);
      });
    });
  });

  it("preserves the cell limit as given, and undefined when none was given", () => {
    expect(
      capOf(
        detailed(HOUSE, { captureShadowInputs: true, maxRoomGridCells: 5000 }),
      ).maxRoomGridCells,
    ).toBe(5000);
    expect(
      capOf(detailed(HOUSE, { captureShadowInputs: true })).maxRoomGridCells,
    ).toBeUndefined();
  });
});

// ---------------------------------------------------------------- 7. zero rooms vs skipped
describe("B5. zero rooms is distinguishable from detection not completing", () => {
  it("an open plan: detection COMPLETED with zero rooms", () => {
    const r = detailed(OPEN_PLAN, { captureShadowInputs: true });
    expect(r.geometry.rooms).toEqual([]);
    expect(capOf(r).legacyDetection).toEqual({ status: "DETECTED", rooms: [] });
  });

  it("a diagonal wall: detection SKIPPED, with no room list at all", () => {
    const r = detailed(DIAGONAL, { captureShadowInputs: true });
    expect(r.geometry.rooms).toEqual([]); // production sees [] in both cases
    const d = capOf(r).legacyDetection;
    expect(d).toEqual({ status: "NOT_AXIS_ALIGNED" });
    expect("rooms" in d).toBe(false);
  });

  it("the two are never equal, although the production room lists are", () => {
    const zero = capOf(detailed(OPEN_PLAN, { captureShadowInputs: true }));
    const skipped = capOf(detailed(DIAGONAL, { captureShadowInputs: true }));
    expect(zero.legacyDetection.status).not.toBe(
      skipped.legacyDetection.status,
    );
  });

  it("NO_SEGMENTS is its own status", () => {
    const c = captureModeB({
      ...modeBInput(),
      detection: { status: "NO_SEGMENTS" },
    });
    expect(c.legacyDetection).toEqual({ status: "NO_SEGMENTS" });
  });
});

// ---------------------------------------------------------------- 8. failure
describe("B6. legacy detection failure never yields a successful capture", () => {
  it("a detector that throws fails the parse exactly as it does without the capture", () => {
    const grab = (capture: boolean) => {
      try {
        detailed(HOUSE, { maxRoomGridCells: 1, captureShadowInputs: capture });
      } catch (e) {
        return e;
      }
      throw new Error("expected a throw");
    };
    const off = grab(false) as Error;
    const on = grab(true) as Error;
    expect(isRoomGridTooLargeError(on)).toBe(true);
    expect(on.name).toBe(off.name);
    expect(on.message).toBe(off.message);
  });

  it("parseDxf throws the same error and returns no result to hold a capture", () => {
    const text = toDxf(HOUSE, 0, 2);
    const msg = (o: object) => {
      try {
        parseDxf(text, o);
      } catch (e) {
        return (e as Error).message;
      }
      throw new Error("expected a throw");
    };
    expect(msg({ maxRoomGridCells: 1, captureShadowInputs: true })).toBe(
      msg({ maxRoomGridCells: 1 }),
    );
  });

  it("a capture that cannot be copied is CAPTURE_FAILED, carries no plan data and never throws", () => {
    const bad = modeBInput();
    (bad.provenance as unknown as { poison: unknown }).poison = () => 1; // not cloneable
    const c = captureModeB(bad);
    expect(c.legacyDetection.status).toBe("CAPTURE_FAILED");
    expect(c).toMatchObject({
      mode: "B",
      legacySegs: [],
      provenance: undefined,
      labels: [],
    });
    if (c.legacyDetection.status === "CAPTURE_FAILED")
      expect(c.legacyDetection.errorName).toBe("DataCloneError");
  });

  it("DETECTED without a real room list is not accepted as a detection", () => {
    for (const rooms of [undefined, null, "x", { length: 0 }]) {
      const c = captureModeB({
        ...modeBInput(),
        detection: { status: "DETECTED", rooms: rooms as never },
      });
      expect(c.legacyDetection.status, String(rooms)).toBe("CAPTURE_FAILED");
    }
  });

  it("a failed capture does not fail the parse that requested it", () => {
    // captureModeB is total; exercised through its only caller by a plan whose copy succeeds,
    // and above by plans whose copy fails. Here: the parse result is complete either way.
    const r = parseDxf(toDxf(HOUSE, 0, 2), {
      captureShadowInputs: true,
    });
    expect(r.geometry.rooms.length).toBe(3);
  });
});

// ---------------------------------------------------------------- 9. independent copies
function modeBInput(): ModeBCaptureInput {
  const raw = [
    { x1: 0, y1: 0, x2: 10, y2: 0 },
    { x1: 10, y1: 0, x2: 10, y2: 10 },
    { x1: 10, y1: 10, x2: 0, y2: 10 },
    { x1: 0, y1: 10, x2: 0, y2: 0 },
    { x1: 10, y1: 10, x2: 0, y2: 10 }, // reversed duplicate -> alias
  ];
  const { legacySegs, provenance } = normalizeModeBSegments(raw, {
    merge: true,
    entityIndices: [5, 6, 7, 8, 9],
  });
  return {
    unitTrusted: true,
    snappingEnabled: false,
    nearAxis: true,
    maxRoomGridCells: undefined,
    legacySegs,
    provenance,
    labels: [{ x: 5, y: 5, text: "Room" }],
    detection: {
      status: "DETECTED",
      rooms: [
        {
          id: "room-0",
          name: "Room",
          area: 100,
          type: "general",
          labelX: 5,
          labelY: 5,
          shapes: [
            [
              { x: 0, y: 0 },
              { x: 10, y: 0 },
              { x: 10, y: 10 },
              { x: 0, y: 10 },
            ],
          ],
        },
      ],
    },
  };
}

/** Every object/array reachable from the capture that is ALSO reachable from `source`. */
function sharedReferences(capture: unknown, source: unknown): string[] {
  const seen = new Set<object>();
  const collect = (v: unknown) => {
    if (typeof v !== "object" || v === null || seen.has(v)) return;
    seen.add(v);
    for (const k of Object.keys(v)) collect((v as Record<string, unknown>)[k]);
  };
  collect(source);
  const shared: string[] = [];
  const walk = (v: unknown, path: string, visited: Set<object>) => {
    if (typeof v !== "object" || v === null || visited.has(v)) return;
    visited.add(v);
    if (seen.has(v)) shared.push(path);
    for (const k of Object.keys(v))
      walk((v as Record<string, unknown>)[k], `${path}.${k}`, visited);
  };
  walk(capture, "capture", new Set());
  return shared;
}

describe("C. captured inputs are independent copies", () => {
  it("shares no object or array with the inputs it was built from", () => {
    const input = modeBInput();
    expect(sharedReferences(captureModeB(input), input)).toEqual([]);
  });

  it("mutating the capture leaves the source untouched, and vice versa", () => {
    const input = modeBInput();
    const before = json(input);
    const c = captureModeB(input);
    const snapshot = json(c);
    // mutate EVERYTHING reachable in the capture
    c.legacySegs[0].x1 = 999;
    c.legacySegs.push({ x1: 1, y1: 1, x2: 2, y2: 2 });
    c.labels[0].text = "mutated";
    c.provenance!.entityOfRaw[0] = -42;
    c.provenance!.legacy[0].rawAliases.push(77);
    c.provenance!.legacy[0].aliasOffsets.push({ raw: 77, offsetFt: 1 });
    if (c.legacyDetection.status === "DETECTED") {
      c.legacyDetection.rooms[0].area = -1;
      c.legacyDetection.rooms[0].shapes![0][0].x = 123;
    }
    expect(json(input)).toBe(before);
    // and mutate the source: a capture taken earlier must not move
    const c2 = captureModeB(modeBInput());
    const snap2 = json(c2);
    const src = modeBInput();
    src.legacySegs[0].x1 = -5;
    src.labels[0].x = -5;
    expect(json(c2)).toBe(snap2);
    expect(snapshot).not.toBe(json(c)); // the mutation really changed the capture
  });

  it("accepts deep-frozen inputs and never modifies them", () => {
    const deepFreeze = <T>(v: T): T => {
      if (typeof v === "object" && v !== null && !Object.isFrozen(v)) {
        Object.freeze(v);
        for (const k of Object.keys(v)) deepFreeze((v as never)[k]);
      }
      return v;
    };
    const input = deepFreeze(modeBInput());
    const before = json(input);
    const c = captureModeB(input);
    expect(c.legacyDetection.status).toBe("DETECTED");
    expect(json(input)).toBe(before);
  });

  it("end to end: mutating a captured parse never changes the geometry that was returned", () => {
    const r = detailed(HOUSE, { captureShadowInputs: true });
    const geometryBefore = json(r.geometry);
    const c = capOf(r);
    c.legacySegs.forEach((s) => {
      s.x1 = s.y1 = s.x2 = s.y2 = Number.NaN;
    });
    c.labels.length = 0;
    if (c.legacyDetection.status === "DETECTED") {
      c.legacyDetection.rooms.forEach((room) => {
        room.area = Number.NaN;
        room.shapes = [];
      });
      c.legacyDetection.rooms.length = 0;
    }
    expect(json(r.geometry)).toBe(geometryBefore);
    expect(r.geometry.rooms.length).toBe(3);
  });

  it("assertion sanity: the sharing check does flag a capture that reuses the source objects", () => {
    const input = modeBInput();
    const lazy = {
      ...captureModeB(input),
      legacySegs: input.legacySegs as never,
    };
    expect(sharedReferences(lazy, input).length).toBeGreaterThan(0);
    const lazyProv = { ...captureModeB(input), provenance: input.provenance };
    expect(sharedReferences(lazyProv, input).length).toBeGreaterThan(0);
  });

  it("the capture holds no wall or opening objects", () => {
    const r = detailed([...HOUSE, line("DOORS", [4, 0], [7, 0])], {
      captureShadowInputs: true,
    });
    const c = capOf(r);
    expect(r.geometry.walls.length).toBeGreaterThan(0);
    expect(sharedReferences(c, r.geometry)).toEqual([]);
    expect(Object.keys(c).sort()).toEqual(
      [
        "labels",
        "legacyDetection",
        "legacySegs",
        "maxRoomGridCells",
        "mode",
        "nearAxis",
        "provenance",
        "snappingEnabled",
        "unitTrusted",
        "version",
      ].sort(),
    );
  });
});

// ---------------------------------------------------------------- 10, 11. provenance, labels
describe("D. provenance, aliases, labels and near-axis facts", () => {
  // a non-wall entity first, so raw index != entity index, plus exact/reversed duplicates
  const ENTS = [
    LBL(1, 1, "Hall"),
    line("DOORS", [4, 0], [7, 0]),
    ...rectWalls(0, 0, 20, 10),
    W([20, 10], [0, 10]), // reversed duplicate of the top wall
    W([0, 0], [20, 0]), // exact duplicate of the bottom wall
    LBL(10, 5, "Lounge 200 sq ft"),
  ];
  const rawWalls = ENTS.filter(
    (e) => e.type === "LINE" && e.layer === "WALLS",
  ).map((l) => {
    const v = (l as ReturnType<typeof line>).vertices;
    return { x1: v[0].x, y1: v[0].y, x2: v[1].x, y2: v[1].y };
  });
  const entityIndices = ENTS.map((e, i) =>
    e.type === "LINE" && e.layer === "WALLS" ? i : -1,
  ).filter((i) => i >= 0);

  it("matches an independently computed provenance and legacy segments exactly", () => {
    const c = capOf(detailed(ENTS, { captureShadowInputs: true }));
    const expected = normalizeModeBSegments(rawWalls, {
      merge: true,
      entityIndices,
    });
    expect(c.legacySegs).toEqual(expected.legacySegs);
    expect(c.provenance).toEqual(expected.provenance);
  });

  it("alias relationships survive: duplicates are recorded and map to their raw lines and entities", () => {
    const c = capOf(detailed(ENTS, { captureShadowInputs: true }));
    const p = c.provenance!;
    expect(rawWalls.length).toBe(6);
    expect(c.legacySegs.length).toBe(4); // two duplicates absorbed
    const aliased = p.legacy.filter((l) => l.rawAliases.length > 0);
    expect(aliased.length).toBe(2);
    // raw index -> DXF entity index is NOT the identity here
    expect(p.entityOfRaw).toEqual(entityIndices);
    expect(p.entityOfRaw[0]).not.toBe(0);
    for (const l of p.legacy) {
      expect(l.id).toBe(p.legacy.indexOf(l));
      for (const a of l.rawAliases) {
        expect(p.rawToLegacy[a]).toBe(l.id);
        expect(a).toBeLessThan(p.entityOfRaw.length);
      }
      expect(p.rawToLegacy[l.rawRep]).toBe(l.id);
    }
    expect(p.legacy.length).toBe(c.legacySegs.length);
  });

  it("labels are the legacy detector's labels, in order, as plain {x,y,text}", () => {
    const c = capOf(detailed(ENTS, { captureShadowInputs: true }));
    expect(c.labels).toEqual([
      { x: 1, y: 1, text: "Hall" },
      { x: 10, y: 5, text: "Lounge 200 sq ft" },
    ]);
    c.labels.forEach((l) =>
      expect(Object.keys(l).sort()).toEqual(["text", "x", "y"]),
    );
  });

  it("near-axis facts: the flag and the tilted coordinates are preserved unaltered", () => {
    const r = detailed(TILTED, { captureShadowInputs: true });
    const c = capOf(r);
    expect(c.nearAxis).toBe(true);
    expect(c.legacySegs).toContainEqual({ x1: 20, y1: 10.05, x2: 0, y2: 10 });
    expect(c.legacyDetection.status).toBe("DETECTED");
    if (c.legacyDetection.status === "DETECTED")
      expect(c.legacyDetection.rooms).toEqual(r.geometry.rooms);
  });
});

// ---------------------------------------------------------------- 12. equivalence
const PLAN_TEXTS: [string, string][] = [
  ["house trusted", toDxf(HOUSE, 0, 2)],
  ["house no unit header", toDxf(HOUSE, 0)],
  ["open plan", toDxf(OPEN_PLAN, 0, 2)],
  ["diagonal", toDxf(DIAGONAL, 0, 2)],
  ["tilted", toDxf(TILTED, 0, 2)],
  ["rotated 30", toDxf(HOUSE, (30 * Math.PI) / 180, 2)],
  [
    "mode A",
    dxfText(
      [
        {
          k: "poly",
          layer: "WALLS",
          pts: [
            [0, 0],
            [15, 0],
            [15, 12],
            [0, 12],
          ],
        },
        { k: "text", layer: "ROOMS", p: [5, 6], text: "Bedroom" },
      ] as never,
      0,
      2,
    ),
  ],
  ...FIXTURES.map((f): [string, string] => [
    `fixture ${f.name}`,
    readFileSync(f.path, "utf8"),
  ]),
];
const OPTION_SETS: [string, Record<string, unknown>][] = [
  ["defaults", {}],
  ["junctionSnapping", { junctionSnapping: true }],
  ["confirmed foot", { confirmedUnit: "foot" }],
  ["tight cell limit", { maxRoomGridCells: 100000 }],
];
const strip = (r: Record<string, unknown>) => {
  const { shadowInputs: _drop, ...rest } = r;
  return rest;
};

describe("E. capture on versus off: production output is identical", () => {
  for (const [name, text] of PLAN_TEXTS)
    for (const [oname, opts] of OPTION_SETS)
      it(`${name} / ${oname}`, () => {
        const off = parseDxf(text, opts);
        const on = parseDxf(text, { ...opts, captureShadowInputs: true });
        expect("shadowInputs" in off).toBe(false);
        expect(on.shadowInputs).toBeDefined();
        // same keys, same values, byte for byte (geometry, meta, warnings, stats, topology...)
        expect(Object.keys(strip(on as never)).sort()).toEqual(
          Object.keys(off).sort(),
        );
        expect(strip(on as never)).toEqual(off);
        expect(json(strip(on as never))).toBe(json(off));
        expect(json(on.geometry)).toBe(json(off.geometry));
        expect(json(on.meta)).toBe(json(off.meta));
      });

  it("the capture adds no warning, no stat and no meta field", () => {
    const text = PLAN_TEXTS[0][1];
    const off = parseDxf(text);
    const on = parseDxf(text, { captureShadowInputs: true });
    expect(on.meta.warnings).toEqual(off.meta.warnings);
    expect(on.meta.stats).toEqual(off.meta.stats);
    expect(Object.keys(on.meta).sort()).toEqual(Object.keys(off.meta).sort());
    expect(Object.keys(on.geometry).sort()).toEqual(
      Object.keys(off.geometry).sort(),
    );
    expect(json(on.meta)).not.toContain("shadow");
    expect(json(on.geometry)).not.toContain("shadow");
  });

  it("walls, openings and labels are unchanged when a plan has doors, windows and swings", () => {
    const ents = [
      ...HOUSE,
      line("DOORS", [4, 0], [7, 0]),
      line("WINDOWS", [16, 16], [20, 16]),
      {
        type: "ARC",
        layer: "DOORS",
        center: { x: 4, y: 0 },
        radius: 3,
        startAngle: 0,
        endAngle: 90,
      },
    ];
    const off = detailed(ents);
    const on = detailed(ents, { captureShadowInputs: true });
    expect(on.geometry.openings.length).toBe(2);
    expect(json(on.geometry)).toBe(json(off.geometry));
  });
});

// ---------------------------------------------------------------- scope
/** The ONE file outside cad-parser that may request the capture (offline evaluation). */
const CAPTURE_EXCEPTION =
  "packages/boq-engine/eval/shadow/__tests__/capture.test.support.ts";

/** Non-test files under apps/ and packages/ (except cad-parser) that use the capture. */
function captureUses(root: string): string[] {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (["node_modules", ".next", "dist", ".git"].includes(name)) continue;
      const p = join(dir, name);
      const rel = relative(root, p).split(sep).join("/");
      if (statSync(p).isDirectory()) walk(p);
      else if (
        /\.(ts|tsx|js|mjs)$/.test(name) &&
        !/\.test\.(ts|tsx|js|mjs)$/.test(name) &&
        !rel.startsWith("packages/cad-parser/") &&
        rel !== CAPTURE_EXCEPTION
      ) {
        const t = readFileSync(p, "utf8");
        if (t.includes("captureShadowInputs") || t.includes("shadowInputs"))
          hits.push(rel);
      }
    }
  };
  for (const top of ["apps", "packages"])
    if (existsSync(join(root, top))) walk(join(root, top));
  return hits.sort();
}

describe("F. scope: nothing else was connected", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = resolve(here, "..", "..", "..");
  const read = (f: string) => readFileSync(join(here, f), "utf8");
  const SHADOW = ["room-grid" + "-shadow", "room-" + "comparison"];

  it("the seam's own files do not mention the shadow evaluator or the comparison", () => {
    for (const f of ["shadow-capture.ts", "dxf-to-geometry.ts", "parse-dxf.ts"])
      for (const m of SHADOW) expect(read(f), `${f} ~ ${m}`).not.toContain(m);
  });

  it("shadow-capture.ts imports only types", () => {
    const imports = read("shadow-capture.ts")
      .split("\n")
      .filter((l) => /^import\b/.test(l));
    expect(imports.length).toBeGreaterThan(0);
    for (const l of imports) expect(l).toMatch(/^import type\b/);
  });

  it("no production route or app file uses the option or reads the result field", () => {
    expect(captureUses(root)).toEqual([]);
  });

  it("permits exactly one evaluation helper, by its full path", () => {
    const tmp = mkdtempSync(join(tmpdir(), "capture-scope-"));
    const use = "export const o = { captureShadowInputs: true };";
    const put = (path: string) => {
      mkdirSync(dirname(join(tmp, path)), { recursive: true });
      writeFileSync(join(tmp, path), use);
    };
    const eval_ = "packages/boq-engine/eval/shadow/__tests__";
    const forbidden = [
      `${eval_}/capture.test.support.tsx`,
      `${eval_}/other.test.support.ts`,
      `${eval_}/evaluate.ts`,
      `${eval_}/nested/capture.test.support.ts`,
      "packages/boq-engine/src/capture.test.support.ts",
      "packages/other/eval/shadow/__tests__/capture.test.support.ts",
      "apps/web/src/page.ts",
      "apps/web/src/route.test.helper.ts",
    ];
    try {
      put(CAPTURE_EXCEPTION);
      put("apps/web/src/real.test.ts");
      forbidden.forEach(put);
      mkdirSync(join(tmp, "apps"), { recursive: true });
      expect(captureUses(tmp)).toEqual([...forbidden].sort());
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("captureModeA / captureModeB are plain functions of plain data (no hidden state)", () => {
    const a = captureModeA({
      unitTrusted: true,
      snappingEnabled: false,
      maxRoomGridCells: undefined,
    });
    const b = captureModeA({
      unitTrusted: true,
      snappingEnabled: false,
      maxRoomGridCells: undefined,
    });
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });
});

// ---------------------------------------------------------------- G. containment at the parser boundary
// The capture's copy step is the only thing that can fail at run time. These tests make exactly
// that step fail INSIDE a real parseDxf call, with no test hook in production code: a spy on the
// global structuredClone that throws only for calls made from shadow-capture.ts. (topology.ts
// also uses structuredClone on the same path, and must keep working.)
describe("G. a failing capture never fails or alters the parse", () => {
  afterEach(() => vi.restoreAllMocks());

  function failCaptureClone(
    shouldFail: (nthCaptureCall: number) => boolean,
    thrown: unknown = new DOMException("simulated", "DataCloneError"),
  ) {
    const real = globalThis.structuredClone;
    const seen = { fromCapture: 0, other: 0, failed: 0 };
    vi.spyOn(globalThis, "structuredClone").mockImplementation(((
      v: unknown,
      o?: unknown,
    ) => {
      if (new Error().stack?.includes("shadow-capture.ts")) {
        seen.fromCapture++;
        if (shouldFail(seen.fromCapture)) {
          seen.failed++;
          throw thrown;
        }
      } else seen.other++;
      return real(v as never, o as never);
    }) as never);
    return seen;
  }

  const TRUSTED = toDxf(HOUSE, 0, 2);
  const UNTRUSTED = toDxf(HOUSE, 0);
  const baseline = (text: string, opts: object = {}) => parseDxf(text, opts);

  const expectFailedCapture = (c: ShadowCapture | undefined) => {
    expect(c).toBeDefined();
    expect(c!.legacyDetection.status).toBe("CAPTURE_FAILED");
    expect(c).toMatchObject({
      version: 1,
      mode: "B",
      legacySegs: [],
      provenance: undefined,
      labels: [],
    });
  };

  // [name, text, options, topology diagnostics run (trusted units only)]
  const CASES: [string, string, object, boolean][] = [
    ["trusted Mode B", TRUSTED, {}, true],
    ["untrusted-unit Mode B", UNTRUSTED, {}, false],
    ["junction snapping", TRUSTED, { junctionSnapping: true }, true],
  ];

  for (const [name, text, opts, topologyRuns] of CASES) {
    it(`${name}: the parse succeeds with identical geometry, meta and extras`, () => {
      const off = baseline(text, opts); // computed with the real structuredClone
      const seen = failCaptureClone(() => true);
      const on = parseDxf(text, { ...opts, captureShadowInputs: true });
      expect(seen.failed).toBeGreaterThan(0); // the failure path really ran
      // topology diagnostics (trusted units) still clone through the same spy, unaffected
      if (topologyRuns) expect(seen.other).toBeGreaterThan(0);
      expectFailedCapture(on.shadowInputs);
      expect(strip(on as never)).toEqual(off);
      expect(json(strip(on as never))).toBe(json(off));
      expect(on.geometry.rooms.length).toBe(off.geometry.rooms.length);
    });
  }

  it("a failure at either copy step (rooms, then provenance) is contained", () => {
    const off = baseline(TRUSTED);
    for (const failAt of [1, 2]) {
      const seen = failCaptureClone((n) => n === failAt);
      const on = parseDxf(TRUSTED, { captureShadowInputs: true });
      expect(seen.failed, `call ${failAt}`).toBe(1);
      expectFailedCapture(on.shadowInputs);
      expect(json(strip(on as never))).toBe(json(off));
      vi.restoreAllMocks();
    }
  });

  it("a non-Error throw is contained and reported as NonError", () => {
    failCaptureClone(() => true, "just a string");
    const on = parseDxf(TRUSTED, { captureShadowInputs: true });
    expectFailedCapture(on.shadowInputs);
    const d = on.shadowInputs!.legacyDetection;
    if (d.status === "CAPTURE_FAILED") expect(d.errorName).toBe("NonError");
  });

  it("the error name is bounded and carries no message or plan data", () => {
    failCaptureClone(
      () => true,
      Object.assign(new Error("secret plan text"), { name: "X".repeat(500) }),
    );
    const on = parseDxf(TRUSTED, { captureShadowInputs: true });
    const d = on.shadowInputs!.legacyDetection;
    expect(d.status).toBe("CAPTURE_FAILED");
    if (d.status === "CAPTURE_FAILED") expect(d.errorName.length).toBe(40);
    expect(json(on.shadowInputs)).not.toContain("secret plan text");
  });

  it("Mode A has no copy step, so it is unaffected by a failing clone", () => {
    const modeA = PLAN_TEXTS.find(([n]) => n === "mode A")![1];
    const seen = failCaptureClone(() => true);
    const on = parseDxf(modeA, { captureShadowInputs: true });
    expect(seen.failed).toBe(0);
    expect(on.shadowInputs?.mode).toBe("A");
    expect(on.shadowInputs?.legacyDetection).toEqual({
      status: "NOT_ATTEMPTED",
      reason: "MODE_A",
    });
  });

  it("capture disabled: shadow-capture.ts is never reached, even with a failing clone installed", () => {
    const off = baseline(TRUSTED, {});
    const seen = failCaptureClone(() => true);
    for (const v of [undefined, false] as const) {
      const r = parseDxf(TRUSTED, { captureShadowInputs: v });
      expect("shadowInputs" in r).toBe(false);
      expect(json(r)).toBe(json(off));
    }
    expect(parseDxf(TRUSTED)).toEqual(off);
    expect(seen.fromCapture).toBe(0);
    expect(seen.failed).toBe(0);
    expect(seen.other).toBeGreaterThan(0); // the spy was live: topology cloned through it
  });
});
