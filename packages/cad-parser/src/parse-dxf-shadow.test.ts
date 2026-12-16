// S2b-1b-ii: the opt-in shadow wrapper. Real parser and real engine for the behaviour cases;
// vi.mock passthroughs (no production hook) to craft captures and engine failures.
import { afterEach, describe, expect, it, vi } from "vitest";
import { dxfText } from "../eval/golden/corpus";
import { FIXTURES } from "../eval/fixtures";
import * as parseMod from "./parse-dxf";
import * as engineMod from "./room-grid-shadow";
import {
  SHADOW_DIAGNOSTIC_MAX_DETAILS,
  parseDxfWithShadow,
  type ShadowDiagnostic,
} from "./parse-dxf-shadow";

vi.mock("./parse-dxf", async (orig) => {
  const actual = await orig<typeof import("./parse-dxf")>();
  return { ...actual, parseDxf: vi.fn(actual.parseDxf) };
});
vi.mock("./room-grid-shadow", async (orig) => {
  const actual = await orig<typeof import("./room-grid-shadow")>();
  return { ...actual, runRoomGridShadow: vi.fn(actual.runRoomGridShadow) };
});

const parseSpy = vi.mocked(parseMod.parseDxf);
const engineSpy = vi.mocked(engineMod.runRoomGridShadow);
const realParse = (
  await vi.importActual<typeof import("./parse-dxf")>("./parse-dxf")
).parseDxf;
afterEach(() => {
  parseSpy.mockClear();
  engineSpy.mockClear();
  parseSpy.mockImplementation(realParse);
});

type P = [number, number];
const L = (layer: string, a: P, b: P) => ({ k: "line", layer, a, b });
const W = (a: P, b: P) => L("WALLS", a, b);
const T = (x: number, y: number, text: string) => ({
  k: "text",
  layer: "LABELS",
  p: [x, y] as P,
  text,
});
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  W([x0, y0], [x1, y0]),
  W([x1, y0], [x1, y1]),
  W([x1, y1], [x0, y1]),
  W([x0, y1], [x0, y0]),
];
const HOUSE = [
  ...rect(0, 0, 24, 16),
  W([12, 0], [12, 16]),
  W([12, 8], [24, 8]),
  T(6, 8, "Living"),
  T(18, 4, "Kitchen"),
  T(18, 12, "Bath"),
];
const OPEN_PLAN = [
  W([0, 0], [20, 0]),
  W([20, 0], [20, 14]),
  W([20, 14], [0, 14]),
  W([0, 14], [0, 6]),
  W([8, 0], [8, 7]),
];
const DIAGONAL = [...rect(0, 0, 20, 10), W([0, 0], [10, 10])];
const FEET = 2;
const dxf = (e: unknown[], ...u: [] | [number | undefined]) =>
  dxfText(e as never, 0, u.length ? u[0] : FEET);
const HOUSE_DXF = dxf(HOUSE);
const json = (x: unknown) => JSON.stringify(x);

describe("A. disabled by default", () => {
  for (const [name, opts] of [
    ["no options", undefined],
    ["empty options", {}],
    ["shadow: {}", { shadow: {} }],
    ["enabled false", { shadow: { enabled: false } }],
    ["enabled truthy but not true", { shadow: { enabled: 1 as never } }],
  ] as const) {
    it(`${name}: ordinary parse, no capture, engine never invoked`, () => {
      const r = parseDxfWithShadow(HOUSE_DXF, opts as never);
      expect(engineSpy).not.toHaveBeenCalled();
      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(parseSpy.mock.calls[0]![1]).not.toHaveProperty(
        "captureShadowInputs",
      );
      expect("shadowInputs" in r).toBe(false);
      expect(r.shadow).toMatchObject({
        attempted: false,
        status: "DISABLED",
        reason: "SHADOW_NOT_ENABLED",
        comparison: null,
      });
      expect(r.shadowTiming).toBeNull();
      const plain = realParse(HOUSE_DXF);
      expect(r.geometry).toEqual(plain.geometry);
      expect(r.meta).toEqual(plain.meta);
    });
  }

  it("never forwards a caller-supplied captureShadowInputs when disabled", () => {
    parseDxfWithShadow(HOUSE_DXF, { captureShadowInputs: true } as never);
    expect(parseSpy.mock.calls[0]![1]).not.toHaveProperty(
      "captureShadowInputs",
    );
  });
});

describe("B. eligible execution", () => {
  const run = (text = HOUSE_DXF, extra = {}) =>
    parseDxfWithShadow(text, { shadow: { enabled: true }, ...extra });

  it("runs the engine on a trusted Mode B plan; geometry and meta are identical to parseDxf", () => {
    const r = run();
    const plain = realParse(HOUSE_DXF);
    expect(engineSpy).toHaveBeenCalledTimes(1);
    expect(r.shadow.attempted).toBe(true);
    expect(r.shadow.status).toBe("COMPARED");
    expect(r.shadow.legacyDetection).toBe("DETECTED");
    expect(r.shadow.comparison!.legacyRoomCount).toBe(3);
    expect(json(r.geometry)).toBe(json(plain.geometry));
    expect(json(r.meta)).toBe(json(plain.meta));
    expect(r.shadowTiming).not.toBeNull();
  });

  it("does not leak shadowInputs and returns only the documented keys", () => {
    const r = run();
    expect("shadowInputs" in r).toBe(false);
    expect(Object.keys(r).sort()).toEqual(
      [...Object.keys(realParse(HOUSE_DXF)), "shadow", "shadowTiming"]
        .filter((k) => k !== "shadowInputs")
        .sort(),
    );
  });

  it("forwards ordinary parser options unchanged", () => {
    run(HOUSE_DXF, { confirmedUnit: "foot" });
    expect(parseSpy.mock.calls[0]![1]).toMatchObject({
      confirmedUnit: "foot",
      captureShadowInputs: true,
    });
  });

  it("a completed zero-room detection is valid input, not a skip", () => {
    const r = run(dxf(OPEN_PLAN));
    expect(r.shadow.legacyDetection).toBe("DETECTED");
    expect(engineSpy).toHaveBeenCalledTimes(1);
    expect(r.shadow.status).toBe("COMPARED");
    expect(r.shadow.comparison!.legacyRoomCount).toBe(0);
    expect(r.shadow.comparison!.relativeAreaDelta).toBeNull();
  });

  it("works on every real fixture without changing the authoritative result", () => {
    for (const f of FIXTURES as unknown as {
      name?: string;
      dxf?: string;
      text?: string;
    }[]) {
      const text = f.dxf ?? f.text;
      if (typeof text !== "string") continue;
      let plain;
      try {
        plain = realParse(text);
      } catch {
        continue;
      }
      const r = parseDxfWithShadow(text, { shadow: { enabled: true } });
      expect(json(r.geometry)).toBe(json(plain.geometry));
      expect(json(r.meta)).toBe(json(plain.meta));
    }
  });
});

describe("C. ineligible plans are explicit skips, never parser errors", () => {
  const run = (text: string, extra: object = {}) =>
    parseDxfWithShadow(text, { shadow: { enabled: true }, ...extra });

  it("Mode A (wall polylines)", () => {
    const text = dxf([
      {
        k: "poly",
        layer: "WALLS",
        pts: [
          [0, 0],
          [20, 0],
          [20, 10],
          [0, 10],
          [0, 0],
        ],
      },
    ]);
    const r = run(text);
    expect(r.shadow.status).toBe("INELIGIBLE");
    expect(r.shadow.reason).toBe("NOT_MODE_B");
  });

  it("untrusted units", () => {
    const text = dxf(HOUSE, undefined);
    expect(
      realParse(text, { captureShadowInputs: true }).shadowInputs!.unitTrusted,
    ).toBe(false);
    const r = run(text);
    expect(r.shadow).toMatchObject({
      status: "INELIGIBLE",
      reason: "UNTRUSTED_UNIT",
      comparison: null,
    });
  });

  it("no segments", () => {
    const r = run(dxf([T(1, 1, "x")]));
    expect(r.shadow.comparison).toBeNull();
    expect(r.shadow.status).not.toBe("COMPARED");
  });

  it("legacy detection skipped for axis alignment is not zero-room success", () => {
    const r = run(dxf(DIAGONAL));
    expect(r.shadow).toMatchObject({
      attempted: false,
      status: "INELIGIBLE",
      reason: "LEGACY_DETECTION_NOT_DETECTED",
      legacyDetection: "NOT_AXIS_ALIGNED",
    });
    expect(engineSpy).not.toHaveBeenCalled();
    const plain = realParse(dxf(DIAGONAL));
    expect(json(r.geometry)).toBe(json(plain.geometry));
  });

  it("snapping enabled: engine verdict SKIPPED_SNAPPING_ENABLED", () => {
    const r = run(HOUSE_DXF, { junctionSnapping: true });
    expect(r.shadow.status).toBe("SKIPPED_SNAPPING_ENABLED");
    expect(r.shadow.reason).toBe("SNAPPING_ENABLED");
    expect(r.shadow.comparison).toBeNull();
  });

  it("segment budget exceeded is the engine's status, parse unaffected", () => {
    const r = parseDxfWithShadow(HOUSE_DXF, {
      shadow: { enabled: true, maxSegments: 1 },
    });
    expect(r.shadow.status).not.toBe("COMPARED");
    expect(r.shadow.reason).toBe("SEGMENT_COUNT_OVER_LIMIT");
    expect(r.shadow.comparison).toBeNull();
    expect(json(r.geometry)).toBe(json(realParse(HOUSE_DXF).geometry));
  });

  it("room-grid budget status from the engine is passed through, not replaced", () => {
    engineSpy.mockImplementationOnce((i, o) => ({
      ...realEngine(i, o),
      status: "TOO_LARGE",
      reason: "CANONICAL_GRID_TOO_LARGE",
      comparison: null,
    }));
    const r = parseDxfWithShadow(HOUSE_DXF, { shadow: { enabled: true } });
    expect(r.shadow).toMatchObject({
      attempted: true,
      status: "TOO_LARGE",
      reason: "CANONICAL_GRID_TOO_LARGE",
      comparison: null,
    });
  });

  it("an ambiguous/unmappable model status is passed through", () => {
    engineSpy.mockImplementationOnce(() => ({
      status: "AMBIGUOUS",
      reason: "MODEL_STATUS_UNSPECIFIED",
      errorName: null,
      segmentCount: 5,
      segmentLimit: 10000,
      model: null,
      nearAxis: null,
      comparison: null,
      elapsedTimeMs: 1,
    }));
    const r = parseDxfWithShadow(HOUSE_DXF, { shadow: { enabled: true } });
    expect(r.shadow.status).toBe("AMBIGUOUS");
    expect(r.shadow.comparison).toBeNull();
  });
});

describe("D. capture problems fail closed", () => {
  const withCapture = (mut: (c: any) => any) => {
    parseSpy.mockImplementation(((t: string, o: never) => {
      const r = realParse(t, o) as any;
      return mut(r);
    }) as never);
  };
  const run = () =>
    parseDxfWithShadow(HOUSE_DXF, { shadow: { enabled: true } });

  it("missing capture", () => {
    withCapture((r) => {
      const { shadowInputs, ...rest } = r;
      return rest;
    });
    const r = run();
    expect(r.shadow).toMatchObject({
      attempted: false,
      status: "INVALID",
      reason: "CAPTURE_MISSING",
    });
    expect(engineSpy).not.toHaveBeenCalled();
    expect(r.geometry).toBeDefined();
  });

  for (const [name, mut] of [
    ["wrong version", (c: any) => ({ ...c, version: 99 })],
    ["bad mode", (c: any) => ({ ...c, mode: "Z" })],
    ["non-boolean flag", (c: any) => ({ ...c, unitTrusted: "yes" })],
    ["segs not array", (c: any) => ({ ...c, legacySegs: null })],
    ["no legacyDetection", (c: any) => ({ ...c, legacyDetection: undefined })],
    [
      "NOT_ATTEMPTED in trusted non-snapping Mode B",
      (c: any) => ({
        ...c,
        legacyDetection: { status: "NOT_ATTEMPTED", reason: "MODE_A" },
      }),
    ],
    [
      "DETECTED without rooms array",
      (c: any) => ({
        ...c,
        legacyDetection: { status: "DETECTED", rooms: null },
      }),
    ],
  ] as const) {
    it(`malformed capture (${name})`, () => {
      withCapture((r) => ({ ...r, shadowInputs: mut(r.shadowInputs) }));
      const r = run();
      expect(r.shadow).toMatchObject({
        status: "INVALID",
        reason: "CAPTURE_MALFORMED",
        comparison: null,
      });
      expect(engineSpy).not.toHaveBeenCalled();
    });
  }

  it("CAPTURE_FAILED is reported, never compared; only the class name is kept", () => {
    withCapture((r) => ({
      ...r,
      shadowInputs: {
        ...r.shadowInputs,
        legacyDetection: { status: "CAPTURE_FAILED", errorName: "RangeError" },
      },
    }));
    const r = run();
    expect(r.shadow).toMatchObject({
      attempted: false,
      status: "ERROR",
      reason: "CAPTURE_FAILED",
      errorName: "RangeError",
      comparison: null,
    });
    expect(engineSpy).not.toHaveBeenCalled();
    expect(r.geometry).toEqual(realParse(HOUSE_DXF).geometry);
  });
});

describe("E. failure containment", () => {
  const run = () =>
    parseDxfWithShadow(HOUSE_DXF, { shadow: { enabled: true } });
  const SECRET = "SECRET-DXF-CONTENT 12.5 Living";

  it("engine throws: ordinary result, bounded ERROR, no message", () => {
    engineSpy.mockImplementationOnce(() => {
      throw new RangeError(SECRET);
    });
    const r = run();
    expect(r.shadow).toMatchObject({
      attempted: true,
      status: "ERROR",
      reason: "WRAPPER_THREW",
      errorName: "RangeError",
    });
    expect(json(r.shadow)).not.toContain("SECRET");
    expect(json(r.geometry)).toBe(json(realParse(HOUSE_DXF).geometry));
    expect(json(r.meta)).toBe(json(realParse(HOUSE_DXF).meta));
  });

  it("a thrown non-Error and an overlong name are bounded", () => {
    engineSpy.mockImplementationOnce(() => {
      throw SECRET;
    });
    expect(run().shadow.errorName).toBe("NonError");
    class X extends Error {
      override name = "N".repeat(200);
    }
    engineSpy.mockImplementationOnce(() => {
      throw new X(SECRET);
    });
    expect(run().shadow.errorName!.length).toBeLessThanOrEqual(40);
  });

  it("projection failure (engine returns a malformed comparison)", () => {
    engineSpy.mockImplementationOnce((i, o) => {
      const real = vi.importActual(
        "./room-grid-shadow",
      ) as never as typeof engineMod;
      void real;
      return {
        status: "COMPARED",
        reason: null,
        errorName: null,
        segmentCount: 1,
        segmentLimit: 2,
        model: null,
        nearAxis: null,
        comparison: { legacyRoomCount: "x" } as never,
        elapsedTimeMs: 1,
      };
    });
    const r = run();
    expect(r.shadow).toMatchObject({
      attempted: true,
      status: "ERROR",
      reason: "PROJECTION_FAILED",
      comparison: null,
    });
    expect(r.geometry).toBeDefined();
  });

  it("COMPARED without a comparison is a projection failure", () => {
    engineSpy.mockImplementationOnce(() => ({
      status: "COMPARED",
      reason: null,
      errorName: null,
      segmentCount: 1,
      segmentLimit: 2,
      model: null,
      nearAxis: null,
      comparison: null,
      elapsedTimeMs: 1,
    }));
    expect(run().shadow.reason).toBe("PROJECTION_FAILED");
  });

  it("genuine parser errors propagate unchanged, enabled or not", () => {
    const boom = new SyntaxError("parser boom");
    parseSpy.mockImplementation((() => {
      throw boom;
    }) as never);
    expect(() =>
      parseDxfWithShadow(HOUSE_DXF, { shadow: { enabled: true } }),
    ).toThrow(boom);
    expect(() => parseDxfWithShadow(HOUSE_DXF)).toThrow(boom);
    expect(engineSpy).not.toHaveBeenCalled();
  });

  it("a real parser error (garbage input) propagates exactly as parseDxf's", () => {
    let plainErr: unknown;
    try {
      realParse("not a dxf");
    } catch (e) {
      plainErr = e;
    }
    if (plainErr === undefined) return;
    expect(() =>
      parseDxfWithShadow("not a dxf", { shadow: { enabled: true } }),
    ).toThrow((plainErr as Error).message);
  });
});

describe("F. isolation and determinism", () => {
  const run = (extra = {}) =>
    parseDxfWithShadow(HOUSE_DXF, { shadow: { enabled: true }, ...extra });

  it("authoritative geometry/meta are the very objects parseDxf returned", () => {
    let produced: any;
    parseSpy.mockImplementation(
      ((t: string, o: never) => (produced = realParse(t, o))) as never,
    );
    const r = run();
    expect(r.geometry).toBe(produced.geometry);
    expect(r.meta).toBe(produced.meta);
    expect("shadowInputs" in r).toBe(false);
    expect("shadowInputs" in produced).toBe(true); // original not mutated
  });

  it("does not mutate the capture it consumes", () => {
    let produced: any;
    let before = "";
    parseSpy.mockImplementation(((t: string, o: never) => {
      produced = realParse(t, o);
      before = json(produced.shadowInputs);
      return produced;
    }) as never);
    run();
    expect(json(produced.shadowInputs)).toBe(before);
  });

  it("adds nothing to warnings or stats", () => {
    const r = run();
    const p = realParse(HOUSE_DXF);
    expect(r.meta.warnings).toEqual(p.meta.warnings);
    expect(r.meta.stats).toEqual(p.meta.stats);
    expect(json(r.geometry)).not.toMatch(/shadow|canonical/i);
  });

  it("the diagnostic carries no names, coordinates, segments or canonical rooms", () => {
    const s = json(run().shadow);
    for (const bad of [
      "Living",
      "Kitchen",
      '"centroid"',
      '"bbox"',
      "legacySegs",
      "provenance",
      "canonicalRooms",
      "shapes",
    ])
      expect(s).not.toContain(bad);
  });

  it("repeated runs give identical deterministic diagnostics; timing is separate", () => {
    const a = run();
    const b = run();
    expect(json(a.shadow)).toBe(json(b.shadow));
    expect(json(a.shadow)).not.toMatch(/elapsed/i);
    expect(typeof a.shadowTiming!.elapsedMs).toBe("number");
  });

  it("is JSON round-trippable", () => {
    const d = run().shadow;
    expect(JSON.parse(json(d))).toEqual(d);
  });

  it("detail lists are bounded whatever the engine returns", () => {
    const many = Array.from({ length: 200 }, () => ({
      kind: "MISSING",
      room: { name: "n", area: 5, centroid: { x: 1, y: 2 }, bbox: {} },
    }));
    engineSpy.mockImplementationOnce((i, o) => {
      const real = realEngine(i, o);
      return {
        ...real,
        comparison: {
          ...real.comparison!,
          unmatchedLegacy: many,
          unmatchedCanonical: many,
          slivers: many.map((m) => ({ side: "LEGACY", room: m.room })),
        },
      } as never;
    });
    const d: ShadowDiagnostic = run().shadow;
    expect(d.comparison!.details.unmatchedLegacy.length).toBe(
      SHADOW_DIAGNOSTIC_MAX_DETAILS,
    );
    expect(d.comparison!.details.unmatchedCanonical.length).toBe(
      SHADOW_DIAGNOSTIC_MAX_DETAILS,
    );
    expect(d.comparison!.details.slivers.length).toBe(
      SHADOW_DIAGNOSTIC_MAX_DETAILS,
    );
    expect(json(d)).not.toContain('"centroid"');
  });
});

const realEngine = (
  await vi.importActual<typeof import("./room-grid-shadow")>(
    "./room-grid-shadow",
  )
).runRoomGridShadow;

// ------------------------------------------------------------------ audit: ceilings
describe("G. hard resource ceilings (a caller may lower a limit, never raise it)", () => {
  const on = (shadow: object = {}, extra: object = {}) =>
    parseDxfWithShadow(HOUSE_DXF, {
      shadow: { enabled: true, ...shadow },
      ...extra,
    });
  const engineOptions = () => engineSpy.mock.calls.map((c) => c[1]);

  it("default: the engine gets no override and reports the 10,000 default", () => {
    const r = on();
    expect(r.shadow.segmentLimit).toBe(10_000);
    expect(r.shadow.segmentLimit).toBe(engineMod.DEFAULT_SHADOW_MAX_SEGMENTS);
    expect(engineOptions()[0]).not.toHaveProperty("maxSegments");
    expect(r.shadow.status).toBe("COMPARED");
  });

  it("a lower custom limit is forwarded and enforced (typed over-limit, not clamped)", () => {
    const ok = on({ maxSegments: 6 }); // HOUSE has exactly 6 wall segments
    expect(ok.shadow).toMatchObject({
      status: "COMPARED",
      segmentCount: 6,
      segmentLimit: 6,
    });
    const over = on({ maxSegments: 5 });
    expect(over.shadow).toMatchObject({
      attempted: true,
      reason: "SEGMENT_COUNT_OVER_LIMIT",
      segmentCount: 6,
      segmentLimit: 5,
      comparison: null,
    });
    expect(over.shadow.status).not.toBe("COMPARED");
    expect(engineOptions().map((o) => o?.maxSegments)).toEqual([6, 5]);
  });

  it("the exact hard limit (10,000) is accepted and forwarded unchanged", () => {
    const r = on({ maxSegments: 10_000 });
    expect(r.shadow.status).toBe("COMPARED");
    expect(r.shadow.segmentLimit).toBe(10_000);
    expect(engineOptions()[0]?.maxSegments).toBe(10_000);
  });

  it("a value above the hard limit is refused: typed INVALID, never clamped, engine not invoked", () => {
    for (const v of [10_001, 1_000_000, Number.MAX_SAFE_INTEGER]) {
      engineSpy.mockClear();
      const r = on({ maxSegments: v });
      expect(r.shadow).toMatchObject({
        attempted: false,
        status: "INVALID",
        reason: "SEGMENT_LIMIT_ABOVE_CEILING",
        segmentLimit: 10_000,
        comparison: null,
      });
      expect(engineSpy).not.toHaveBeenCalled();
      expect(r.shadowTiming).toBeNull();
      expect(json(r.geometry)).toBe(json(realParse(HOUSE_DXF).geometry));
    }
  });

  it("an invalid value (0, negative, fraction, NaN, Infinity, string) is INVALID_OPTIONS, never silently default", () => {
    for (const v of [0, -1, 1.5, NaN, Infinity, "10" as never]) {
      engineSpy.mockClear();
      const r = on({ maxSegments: v });
      expect(r.shadow).toMatchObject({
        attempted: false,
        status: "INVALID",
        reason: "INVALID_OPTIONS",
      });
      expect(engineSpy).not.toHaveBeenCalled();
    }
  });

  it("the ceiling verdict is the same for an ineligible plan (options are judged first)", () => {
    const r = parseDxfWithShadow(dxf(DIAGONAL), {
      shadow: { enabled: true, maxSegments: 99_999 },
    });
    expect(r.shadow.reason).toBe("SEGMENT_LIMIT_ABOVE_CEILING");
  });

  it("room-grid: the capture's limit at the exact ceiling runs; above it is refused", () => {
    const at = on({}, { maxRoomGridCells: 100_000 });
    expect(at.shadow.status).toBe("COMPARED");
    expect(engineSpy.mock.calls[0]![0].maxRoomGridCells).toBe(100_000);
    engineSpy.mockClear();
    const above = on({}, { maxRoomGridCells: 100_001 });
    expect(above.shadow).toMatchObject({
      attempted: false,
      status: "INVALID",
      reason: "ROOM_GRID_LIMIT_ABOVE_CEILING",
      comparison: null,
    });
    expect(engineSpy).not.toHaveBeenCalled();
    expect(json(above.geometry)).toBe(
      json(realParse(HOUSE_DXF, { maxRoomGridCells: 100_001 }).geometry),
    );
  });

  it("room-grid: a lower limit is honoured; the default passes no override", () => {
    const cells = on().shadow.model!.cells;
    engineSpy.mockClear();
    const exact = on({}, { maxRoomGridCells: cells });
    expect(exact.shadow.status).toBe("COMPARED");
    expect(engineSpy.mock.calls[0]![0].maxRoomGridCells).toBe(cells);
    engineSpy.mockClear();
    on();
    expect(engineSpy.mock.calls[0]![0]).not.toHaveProperty("maxRoomGridCells");
  });

  it("room-grid: a limit below the plan's grid is the parser's own error and propagates", () => {
    expect(() => on({}, { maxRoomGridCells: 1 })).toThrow();
    expect(engineSpy).not.toHaveBeenCalled();
  });

  it("room-grid: an engine TOO_LARGE verdict is passed through typed", () => {
    engineSpy.mockImplementationOnce(() => ({
      status: "TOO_LARGE",
      reason: "CANONICAL_GRID_TOO_LARGE",
      errorName: null,
      segmentCount: 6,
      segmentLimit: 10_000,
      model: null,
      nearAxis: null,
      comparison: null,
      elapsedTimeMs: 1,
    }));
    expect(on().shadow).toMatchObject({
      status: "TOO_LARGE",
      reason: "CANONICAL_GRID_TOO_LARGE",
    });
  });
});

// ------------------------------------------------------------------ audit: projection
describe("H. projection of deliberately populated engine output", () => {
  const room = (area: number) => ({
    name: "CANARY-NAME",
    area,
    centroid: { x: 111.5, y: 222.5 },
    bbox: { minX: 1, minY: 2, maxX: 3, maxY: 4 },
    shapes: [{ x: 9.25, y: 9.75 }],
    canary: "CANARY-ROOM",
  });
  const many = <T>(n: number, f: (i: number) => T) =>
    Array.from({ length: n }, (_, i) => f(i));
  const populated = () => {
    const real = realEngine;
    return (i: never, o: never) => {
      const base = real(i, o);
      const c = base.comparison!;
      return {
        ...base,
        canary: "CANARY-TOP",
        model: {
          ...base.model!,
          xs: [1.5, 2.5],
          ys: [3.5],
          clusters: [{ rep: 7.77 }],
          canary: "CANARY-MODEL",
        },
        nearAxis: { ...base.nearAxis!, reps: [8.88], canary: "CANARY-NEAR" },
        comparison: {
          ...c,
          canary: "CANARY-CMP",
          canonicalRooms: [room(1)],
          legacyRooms: [room(2)],
          segments: [{ a: [0, 0] }],
          provenance: { entity: 4 },
          unmatchedLegacy: many(60, () => ({
            kind: "MISSING",
            room: room(10),
            canary: "CANARY-U",
          })),
          unmatchedCanonical: many(60, () => ({ kind: "NEW", room: room(11) })),
          splitCandidates: many(60, () => ({
            room: room(12),
            partCount: 40,
            parts: many(40, () => room(3)),
          })),
          mergeCandidates: many(60, () => ({
            room: room(13),
            partCount: 41,
            parts: many(41, () => room(4)),
          })),
          slivers: many(60, (k) => ({
            side: k % 2 ? "CANONICAL" : "LEGACY",
            room: room(0.5),
          })),
          matchedOutsideToleranceDetails: many(60, () => ({
            iou: 0.5,
            centroidDistanceFt: 1,
            areaDeltaSqFt: 2,
            legacy: room(5),
            canonical: room(6),
          })),
          labelDifferences: many(60, () => ({
            legacy: "CANARY-LBL",
            canonical: "x",
          })),
        },
      } as never;
    };
  };
  const out = (): ShadowDiagnostic => {
    engineSpy.mockImplementationOnce(populated());
    return parseDxfWithShadow(HOUSE_DXF, { shadow: { enabled: true } }).shadow;
  };

  const FORBIDDEN_KEYS = new Set([
    "centroid",
    "bbox",
    "x",
    "y",
    "name",
    "shapes",
    "rooms",
    "segments",
    "provenance",
    "parts",
    "room",
    "legacyRooms",
    "canonicalRooms",
    "xs",
    "ys",
    "clusters",
    "reps",
    "labelDifferences",
    "canary",
  ]);
  const walk = (
    v: unknown,
    path: string,
    visit: (path: string, key: string | null, v: unknown) => void,
  ) => {
    visit(path, null, v);
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`, visit));
    else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        visit(path, k, x);
        walk(x, `${path}.${k}`, visit);
      }
  };

  it("no canary string, coordinate, room, cluster or provenance escapes", () => {
    const s = json(out());
    expect(s).not.toMatch(/CANARY/);
    for (const n of [
      "111.5",
      "222.5",
      "9.25",
      "9.75",
      "7.77",
      "8.88",
      "1.5,2.5",
    ])
      expect(s).not.toContain(n);
  });

  it("no forbidden key exists at any depth", () => {
    walk(out(), "$", (path, key) => {
      if (key) expect([path, FORBIDDEN_KEYS.has(key)]).toEqual([path, false]);
    });
  });

  it("every array is bounded, including every nested detail list", () => {
    const d = out();
    let arrays = 0;
    walk(d, "$", (_p, key, v) => {
      if (key === null && Array.isArray(v)) {
        arrays++;
        expect(v.length).toBeLessThanOrEqual(SHADOW_DIAGNOSTIC_MAX_DETAILS);
      }
    });
    expect(arrays).toBe(6);
    const det = d.comparison!.details;
    for (const l of [
      det.unmatchedLegacy,
      det.unmatchedCanonical,
      det.splitCandidates,
      det.mergeCandidates,
      det.slivers,
      det.matchedOutsideTolerance,
    ])
      expect(l.length).toBe(SHADOW_DIAGNOSTIC_MAX_DETAILS);
  });

  it("split/merge details are an area and a part count only (parts are never emitted)", () => {
    const det = out().comparison!.details;
    expect(det.splitCandidates[0]).toEqual({ areaSqFt: 12, partCount: 40 });
    expect(det.mergeCandidates[0]).toEqual({ areaSqFt: 13, partCount: 41 });
  });

  it("exact runtime shapes: model, nearAxis, comparison and detail entries have only the documented keys", () => {
    const d = out();
    expect(Object.keys(d).sort()).toEqual([
      "attempted",
      "comparison",
      "errorName",
      "legacyDetection",
      "model",
      "nearAxis",
      "reason",
      "schemaVersion",
      "segmentCount",
      "segmentLimit",
      "status",
    ]);
    expect(Object.keys(d.model!).sort()).toEqual([
      "cells",
      "status",
      "xLines",
      "yLines",
    ]);
    expect(Object.keys(d.nearAxis!).sort()).toEqual(["canonical", "legacy"]);
    expect(Object.keys(d.comparison!).sort()).toEqual([
      "absoluteAreaDelta",
      "canonicalRoomCount",
      "canonicalSliverCount",
      "canonicalTotalArea",
      "changedCanonicalCount",
      "changedLegacyCount",
      "details",
      "labelDifferenceCount",
      "legacyRoomCount",
      "legacySliverCount",
      "legacyTotalArea",
      "matchedCount",
      "matchedOutsideTolerance",
      "matchedWithinTolerance",
      "maxMatchedAreaDeltaSqFt",
      "maxMatchedCentroidDistanceFt",
      "mergeCandidateCount",
      "missingCount",
      "newCount",
      "relativeAreaDelta",
      "roomCountDelta",
      "splitCandidateCount",
      "thresholds",
      "unmatchedCanonicalCount",
      "unmatchedLegacyCount",
    ]);
    expect(Object.keys(d.comparison!.details).sort()).toEqual([
      "matchedOutsideTolerance",
      "mergeCandidates",
      "slivers",
      "splitCandidates",
      "unmatchedCanonical",
      "unmatchedLegacy",
    ]);
    expect(
      Object.keys(d.comparison!.details.unmatchedLegacy[0]!).sort(),
    ).toEqual(["areaSqFt", "kind"]);
    expect(Object.keys(d.comparison!.details.slivers[0]!).sort()).toEqual([
      "areaSqFt",
      "side",
    ]);
    expect(
      Object.keys(d.comparison!.details.matchedOutsideTolerance[0]!).sort(),
    ).toEqual(["areaDeltaSqFt", "centroidDistanceFt", "iou"]);
    walk(d, "$", (_p, key, v) => {
      if (key !== null)
        expect(["string", "number", "boolean", "object"]).toContain(typeof v);
    });
  });

  it("every scalar in the diagnostic is a finite number, string, boolean or null", () => {
    walk(out(), "$", (_p, key, v) => {
      if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
      if (typeof v === "function" || typeof v === "undefined")
        throw new Error("non-JSON value");
    });
  });

  it("a non-finite number anywhere in the engine output is a PROJECTION_FAILED, not a leak", () => {
    engineSpy.mockImplementationOnce((i, o) => {
      const b = realEngine(i, o);
      return {
        ...b,
        comparison: { ...b.comparison!, legacyTotalArea: NaN },
      } as never;
    });
    expect(
      parseDxfWithShadow(HOUSE_DXF, { shadow: { enabled: true } }).shadow
        .reason,
    ).toBe("PROJECTION_FAILED");
  });
});

// ------------------------------------------------------------------ audit: precedence
describe("I. status precedence", () => {
  const go = (text: string, extra: object = {}) =>
    parseDxfWithShadow(text, { shadow: { enabled: true }, ...extra });
  const POLY = [
    {
      k: "poly",
      layer: "WALLS",
      pts: [
        [0, 0],
        [20, 0],
        [20, 10],
        [0, 10],
        [0, 0],
      ],
    },
  ];

  it("1. Mode A + untrusted units: NOT_MODE_B wins; engine not invoked", () => {
    const r = go(dxf(POLY, undefined));
    expect(r.shadow).toMatchObject({
      attempted: false,
      status: "INELIGIBLE",
      reason: "NOT_MODE_B",
      comparison: null,
    });
    expect(engineSpy).not.toHaveBeenCalled();
  });

  it("2. untrusted Mode B + skipped legacy detection: UNTRUSTED_UNIT wins; raw detection status reported, no comparison", () => {
    const r = go(dxf(DIAGONAL, undefined));
    expect(r.shadow).toMatchObject({
      attempted: false,
      status: "INELIGIBLE",
      reason: "UNTRUSTED_UNIT",
      legacyDetection: "NOT_AXIS_ALIGNED",
      comparison: null,
    });
    expect(engineSpy).not.toHaveBeenCalled();
  });

  it("3. snapping enabled + skipped detection: SNAPPING_ENABLED wins; detection reported as not attempted", () => {
    const r = go(dxf(DIAGONAL), { junctionSnapping: true });
    expect(r.shadow).toMatchObject({
      attempted: false,
      status: "SKIPPED_SNAPPING_ENABLED",
      reason: "SNAPPING_ENABLED",
      legacyDetection: "NOT_ATTEMPTED",
      comparison: null,
    });
    expect(engineSpy).not.toHaveBeenCalled();
  });

  it("3b. snapping + untrusted: UNTRUSTED_UNIT precedes SNAPPING_ENABLED (engine order)", () => {
    const r = go(dxf(HOUSE, undefined), { junctionSnapping: true });
    expect(r.shadow.reason).toBe("UNTRUSTED_UNIT");
  });

  it("4. trusted Mode B + skipped detection: LEGACY_DETECTION_NOT_DETECTED, never a zero-room comparison", () => {
    const r = go(dxf(DIAGONAL));
    expect(r.shadow).toMatchObject({
      attempted: false,
      status: "INELIGIBLE",
      reason: "LEGACY_DETECTION_NOT_DETECTED",
      legacyDetection: "NOT_AXIS_ALIGNED",
      comparison: null,
    });
    expect(engineSpy).not.toHaveBeenCalled();
  });

  it("5. completed zero-room detection is a real comparison, and says DETECTED", () => {
    const r = go(dxf(OPEN_PLAN));
    expect(r.shadow).toMatchObject({
      attempted: true,
      status: "COMPARED",
      legacyDetection: "DETECTED",
    });
    expect(r.shadow.comparison!.legacyRoomCount).toBe(0);
    expect(engineSpy).toHaveBeenCalledTimes(1);
  });

  it("no ineligible combination ever reports a comparison or invokes the engine", () => {
    const cases: [string, object][] = [
      [dxf(POLY), {}],
      [dxf(POLY, undefined), {}],
      [dxf(DIAGONAL, undefined), {}],
      [dxf(DIAGONAL), { junctionSnapping: true }],
      [dxf(HOUSE, undefined), {}],
      [dxf(HOUSE), { junctionSnapping: true }],
      [dxf(DIAGONAL), {}],
      [dxf([T(1, 1, "x")]), {}],
    ];
    for (const [text, extra] of cases) {
      engineSpy.mockClear();
      const r = go(text, extra);
      expect([r.shadow.attempted, r.shadow.comparison, r.shadowTiming]).toEqual(
        [false, null, null],
      );
      expect(r.shadow.status).not.toBe("COMPARED");
      expect(engineSpy).not.toHaveBeenCalled();
    }
  });

  it("the engine is invoked only for trusted, non-snapping Mode B with completed detection", () => {
    go(dxf(HOUSE));
    go(dxf(OPEN_PLAN));
    expect(engineSpy).toHaveBeenCalledTimes(2);
    for (const [c] of engineSpy.mock.calls)
      expect([c.mode, c.unitTrusted, c.snappingEnabled]).toEqual([
        "B",
        true,
        false,
      ]);
  });

  it("capture problems outrank every eligibility verdict", () => {
    parseSpy.mockImplementation(((t: string, o: never) => {
      const r = realParse(t, o) as any;
      const { shadowInputs, ...rest } = r;
      return rest;
    }) as never);
    expect(go(dxf(POLY, undefined)).shadow.reason).toBe("CAPTURE_MISSING");
  });
});
