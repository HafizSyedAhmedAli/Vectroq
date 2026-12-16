// Stage 3c-2c S2b-1a: the pure shadow evaluation of canonical-coordinate room detection.
//
// Everything here is a pure-function test: nothing is wired into parseDxf, and the legacy
// inputs are deep-frozen and snapshotted in most cases to prove they are never touched.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Room } from "@vectroq/shared-types";
import { describe, expect, it } from "vitest";
import { roomsFromWallSegments, type Label, type Seg } from "./line-plan";
import type { WallProvenance } from "./provenance";
import {
  RoomGridTooLargeError,
  identityQuantizer,
  legacyQuantizer,
} from "./room-grid";
import {
  buildCoordinateModel,
  type CoordinateModel,
} from "./room-grid-coordinates";
import {
  DEFAULT_SHADOW_MAX_SEGMENTS,
  SHADOW_SEGMENT_CEILING,
  runRoomGridShadow,
  type RoomGridShadowHooks,
  type RoomGridShadowInput,
  type RoomGridShadowOptions,
  type RoomGridShadowResult,
} from "./room-grid-shadow";

const S = (x1: number, y1: number, x2: number, y2: number): Seg => ({
  x1,
  y1,
  x2,
  y2,
});
const V = (x: number, y0: number, y1: number): Seg => S(x, y0, x, y1);
const H = (y: number, x0: number, x1: number): Seg => S(x0, y, x1, y);
const box = (w: number, h: number): Seg[] => [
  H(0, 0, w),
  H(h, 0, w),
  V(0, 0, h),
  V(w, 0, h),
];
/** 20 x 10 box with a partition at x = 10: two rooms. */
const twoRooms = (): Seg[] => [...box(20, 10), V(10, 0, 10)];

const deepFreeze = <T>(v: T): T => {
  if (typeof v === "object" && v !== null && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v))
      deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
};

function provenanceOf(
  n: number,
  over: {
    aliases?: Record<number, number[]>;
    entity?: (i: number) => number;
  } = {},
): WallProvenance {
  const entity = over.entity ?? ((i: number) => 100 + i);
  const rawCount = n + 4;
  return {
    entityOfRaw: Array.from({ length: rawCount }, (_, i) => entity(i)),
    rawToLegacy: Array.from({ length: rawCount }, (_, i) => Math.min(i, n - 1)),
    legacy: Array.from({ length: n }, (_, i) => ({
      id: i,
      rawRep: i,
      rawAliases: over.aliases?.[i] ?? [],
      aliasOffsets: (over.aliases?.[i] ?? []).map((raw) => ({
        raw,
        offsetFt: 0,
      })),
      walls: [i],
      primaryWall: i,
    })),
    wallRaw: [],
    wallLegacy: [],
    wallIds: [],
  };
}

interface Built {
  input: RoomGridShadowInput;
  options: RoomGridShadowOptions;
}
function build(
  segs: Seg[],
  over: Partial<RoomGridShadowInput> = {},
  opts: RoomGridShadowOptions = { enabled: true },
  labels: Label[] = [],
): Built {
  const nearAxis = over.nearAxis ?? true;
  const legacyRooms =
    over.legacyRooms ??
    roomsFromWallSegments(segs, labels, {
      nearAxis,
      quantizer: legacyQuantizer,
    });
  return {
    input: {
      mode: "B",
      unitTrusted: true,
      snappingEnabled: false,
      legacySegs: segs,
      legacyRooms,
      provenance: provenanceOf(segs.length),
      labels,
      nearAxis,
      ...over,
    },
    options: opts,
  };
}
const run = (b: Built, hooks?: RoomGridShadowHooks) =>
  runRoomGridShadow(b.input, hooks ? { ...b.options, hooks } : b.options);
/** Everything but the nondeterministic field. */
const stable = (r: RoomGridShadowResult) => {
  const { elapsedTimeMs: _t, ...rest } = r;
  return JSON.stringify(rest);
};
const snapshot = (b: Built) => JSON.stringify([b.input, b.options.maxSegments]);

describe("S2b-1a shadow: eligibility", () => {
  it("is DISABLED unless enabled is exactly true", () => {
    const b = build(twoRooms());
    for (const o of [
      {},
      { enabled: false },
      { enabled: undefined },
      { enabled: 1 as unknown as boolean },
    ])
      expect(runRoomGridShadow(b.input, o)).toMatchObject({
        status: "DISABLED",
        reason: "SHADOW_NOT_ENABLED",
        comparison: null,
      });
    expect(runRoomGridShadow(b.input)).toMatchObject({ status: "DISABLED" });
  });

  it("a disabled run does not even build the model", () => {
    let built = 0;
    const b = build(twoRooms());
    runRoomGridShadow(b.input, {
      enabled: false,
      hooks: {
        buildModel: ((...a: Parameters<typeof buildCoordinateModel>) => (
          built++,
          buildCoordinateModel(...a)
        )) as typeof buildCoordinateModel,
      },
    });
    expect(built).toBe(0);
  });

  it("Mode A is INELIGIBLE", () => {
    expect(run(build(twoRooms(), { mode: "A" }))).toMatchObject({
      status: "INELIGIBLE",
      reason: "NOT_MODE_B",
    });
  });

  it("untrusted units are INELIGIBLE", () => {
    expect(run(build(twoRooms(), { unitTrusted: false }))).toMatchObject({
      status: "INELIGIBLE",
      reason: "UNTRUSTED_UNIT",
    });
  });

  it("snapping enabled is SKIPPED_SNAPPING_ENABLED and never compares", () => {
    const r = run(build(twoRooms(), { snappingEnabled: true }));
    expect(r).toMatchObject({
      status: "SKIPPED_SNAPPING_ENABLED",
      reason: "SNAPPING_ENABLED",
      comparison: null,
    });
  });

  it("a non-boolean snappingEnabled is not read as 'off'", () => {
    expect(
      run(
        build(twoRooms(), { snappingEnabled: undefined as unknown as boolean }),
      ),
    ).toMatchObject({
      status: "SKIPPED_SNAPPING_ENABLED",
    });
  });

  it("an empty segment list is INELIGIBLE (not zero rooms, not compared)", () => {
    const r = run(build([], { legacyRooms: [] }));
    expect(r).toMatchObject({
      status: "INELIGIBLE",
      reason: "NO_SEGMENTS",
      comparison: null,
    });
  });

  it("segment count exactly at the limit runs; one above is OVER_BUDGET", () => {
    const segs = twoRooms(); // 5 segments
    const at = runRoomGridShadow(build(segs).input, {
      enabled: true,
      maxSegments: 5,
    });
    expect(at.status).toBe("COMPARED");
    expect(at.segmentCount).toBe(5);
    const above = runRoomGridShadow(build(segs).input, {
      enabled: true,
      maxSegments: 4,
    });
    expect(above).toMatchObject({
      status: "OVER_BUDGET",
      reason: "SEGMENT_COUNT_OVER_LIMIT",
      segmentCount: 5,
      segmentLimit: 4,
    });
    expect(above.comparison).toBeNull();
    expect(above.model).toBeNull(); // the model is never built over budget
  });

  it("the default limit is 10,000 and an invalid limit is an error, never 'unlimited'", () => {
    expect(DEFAULT_SHADOW_MAX_SEGMENTS).toBe(10_000);
    expect(run(build(twoRooms())).segmentLimit).toBe(10_000);
    for (const bad of [
      0,
      -1,
      1.5,
      Number.NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
      "5" as unknown as number,
    ])
      expect(
        runRoomGridShadow(build(twoRooms()).input, {
          enabled: true,
          maxSegments: bad,
        }),
      ).toMatchObject({
        status: "INVALID",
        reason: "INVALID_OPTIONS",
      });
  });

  it("the 10,000 hard ceiling cannot be bypassed by a direct engine call", () => {
    expect(SHADOW_SEGMENT_CEILING).toBe(10_000);
    expect(SHADOW_SEGMENT_CEILING).toBe(DEFAULT_SHADOW_MAX_SEGMENTS);
    for (const v of [10_001, 1_000_000, Number.MAX_SAFE_INTEGER]) {
      let touched = 0;
      const b = build(twoRooms());
      const r = runRoomGridShadow(b.input, {
        enabled: true,
        maxSegments: v,
        hooks: {
          buildModel: () => (touched++, undefined as never),
          detect: () => (touched++, undefined as never),
          compare: () => (touched++, undefined as never),
        },
      });
      expect(r).toMatchObject({
        status: "INVALID",
        reason: "SEGMENT_LIMIT_ABOVE_CEILING",
        segmentLimit: 10_000, // reported as the ceiling, never the requested value
        model: null,
        nearAxis: null,
        comparison: null,
      });
      expect(touched).toBe(0); // no processing began
    }
  });

  it("the ceiling is refused before the input is even read, so a huge input costs nothing", () => {
    const hostile = new Proxy([], {
      get() {
        throw new Error("input must not be read");
      },
    }) as unknown as Seg[];
    const r = runRoomGridShadow(
      build(twoRooms(), { legacySegs: hostile }).input,
      {
        enabled: true,
        maxSegments: 10_001,
      },
    );
    expect(r.reason).toBe("SEGMENT_LIMIT_ABOVE_CEILING");
  });

  it("exactly 10,000 and lower custom limits are still accepted, and the default is unchanged", () => {
    for (const v of [5, 6, 9_999, 10_000, undefined]) {
      const r = runRoomGridShadow(build(twoRooms()).input, {
        enabled: true,
        ...(v === undefined ? {} : { maxSegments: v }),
      });
      expect(r.status).toBe("COMPARED");
      expect(r.segmentLimit).toBe(v ?? 10_000);
    }
    // an over-limit PLAN against a valid limit is still the typed budget result
    expect(
      runRoomGridShadow(build(twoRooms()).input, {
        enabled: true,
        maxSegments: 4,
      }),
    ).toMatchObject({
      status: "OVER_BUDGET",
      reason: "SEGMENT_COUNT_OVER_LIMIT",
    });
  });

  it("an invalid cell limit is INVALID_OPTIONS", () => {
    expect(run(build(twoRooms(), { maxRoomGridCells: 0 }))).toMatchObject({
      status: "INVALID",
      reason: "INVALID_OPTIONS",
    });
  });

  it("malformed top-level input is contained", () => {
    expect(
      runRoomGridShadow(null as unknown as RoomGridShadowInput, {
        enabled: true,
      }),
    ).toMatchObject({ status: "INVALID" });
    expect(
      run(build(twoRooms(), { legacySegs: "x" as unknown as Seg[] })),
    ).toMatchObject({ status: "INVALID", reason: "INVALID_INPUT" });
    expect(
      run(build(twoRooms(), { nearAxis: "yes" as unknown as boolean })),
    ).toMatchObject({ status: "INVALID", reason: "INVALID_INPUT" });
    const bad = twoRooms();
    bad[1] = S(0, 10, Number.NaN, 10);
    expect(run(build(bad, { legacyRooms: [] }))).toMatchObject({
      status: "INVALID",
      reason: "INVALID_SEGMENT",
    });
  });
});

describe("S2b-1a shadow: S2a integration", () => {
  it("a canonical model is COMPARED; clean rooms are identical", () => {
    const r = run(build(twoRooms()));
    expect(r.status).toBe("COMPARED");
    expect(r.reason).toBeNull();
    expect(r.model).toMatchObject({
      status: "CANONICAL",
      xLines: 3,
      yLines: 2,
      cells: 2,
    });
    expect(r.comparison).toMatchObject({
      legacyRoomCount: 2,
      canonicalRoomCount: 2,
      matchedCount: 2,
      matchedWithinTolerance: 2,
      unmatchedLegacyCount: 0,
      unmatchedCanonicalCount: 0,
      absoluteAreaDelta: 0,
    });
  });

  it("small coordinate noise is canonicalized and compared (rooms still match)", () => {
    const noisy = [
      H(0, 0, 20),
      H(10.004, 0, 20),
      V(0.003, 0, 10),
      V(20, 0, 10),
      V(10.004, 0, 10),
    ];
    const r = run(build(noisy));
    expect(r.status).toBe("COMPARED");
    expect(r.comparison!.matchedCount).toBe(2);
    expect(r.comparison!.matchedWithinTolerance).toBe(2);
  });

  it("an AMBIGUOUS model falls back with its reason and returns no comparison", () => {
    const amb = [
      ...box(20, 10),
      V(10, 0, 5),
      V(10.006, 5, 10),
      V(10.012, 2, 3),
    ];
    const r = run(build(amb, { legacyRooms: [] }));
    expect(r).toMatchObject({
      status: "AMBIGUOUS",
      reason: "MODEL_UNRESOLVED_CLUSTER",
      comparison: null,
    });
    expect(r.model).toMatchObject({ status: "AMBIGUOUS" });
  });

  const fake = (
    patch: Partial<CoordinateModel> & { code: string },
  ): RoomGridShadowHooks => ({
    buildModel: ((...a: Parameters<typeof buildCoordinateModel>) => {
      const m = buildCoordinateModel(...a);
      const { code, ...rest } = patch;
      return {
        ...m,
        usable: false,
        canonicalLines: null,
        fallbackReason: { code, axis: null, count: 1 },
        ...rest,
      } as unknown as CoordinateModel;
    }) as typeof buildCoordinateModel,
  });

  it("a SPLIT_CLUSTER model (AMBIGUOUS) falls back", () => {
    expect(
      run(
        build(twoRooms()),
        fake({ status: "AMBIGUOUS", code: "SPLIT_CLUSTER" }),
      ),
    ).toMatchObject({
      status: "AMBIGUOUS",
      reason: "MODEL_SPLIT_CLUSTER",
      comparison: null,
    });
  });

  it("an INVALID model falls back as INVALID", () => {
    expect(
      run(
        build(twoRooms()),
        fake({ status: "INVALID", code: "NON_FINITE_COORDINATE" }),
      ),
    ).toMatchObject({
      status: "INVALID",
      reason: "MODEL_NON_FINITE_COORDINATE",
    });
  });

  it("an INELIGIBLE model (off-axis segment) falls back as INELIGIBLE", () => {
    const diag = [...box(20, 10), S(0, 0, 20, 10)];
    expect(run(build(diag, { legacyRooms: [] }))).toMatchObject({
      status: "INELIGIBLE",
      reason: "MODEL_OFF_AXIS_SEGMENT",
    });
  });

  it("an oversized model is TOO_LARGE (the cell limit is passed to the model)", () => {
    const r = run(build(twoRooms(), { maxRoomGridCells: 1 }));
    expect(r).toMatchObject({
      status: "TOO_LARGE",
      reason: "MODEL_GRID_TOO_LARGE",
      comparison: null,
    });
  });

  it("a model that is not usable but says nothing is still a contained fallback", () => {
    const r = run(build(twoRooms()), {
      buildModel: ((...a: Parameters<typeof buildCoordinateModel>) => ({
        ...buildCoordinateModel(...a),
        usable: false,
        canonicalLines: null,
        fallbackReason: null,
      })) as unknown as typeof buildCoordinateModel,
    });
    expect(r).toMatchObject({
      status: "INELIGIBLE",
      reason: "MODEL_STATUS_UNSPECIFIED",
    });
  });
});

describe("S2b-1a shadow: provenance", () => {
  it("missing provenance is INVALID (no substitute representation)", () => {
    expect(run(build(twoRooms(), { provenance: undefined }))).toMatchObject({
      status: "INVALID",
      reason: "PROVENANCE_MISSING",
    });
  });

  it("an entity index of -1 (caller gave none) is missing, not zero", () => {
    expect(
      run(
        build(twoRooms(), {
          provenance: provenanceOf(5, { entity: () => -1 }),
        }),
      ),
    ).toMatchObject({
      status: "INVALID",
      reason: "PROVENANCE_ENTITY_MISSING",
    });
  });

  it("malformed provenance is INVALID in every shape", () => {
    const n = 5;
    const mut = (f: (p: WallProvenance) => void) => {
      const p = provenanceOf(n);
      f(p);
      return run(build(twoRooms(), { provenance: p }));
    };
    const bad = (r: RoomGridShadowResult) =>
      expect(r).toMatchObject({
        status: "INVALID",
        reason: "PROVENANCE_MALFORMED",
        comparison: null,
      });
    bad(mut((p) => p.legacy.pop()));
    bad(mut((p) => ((p as { legacy: unknown }).legacy = "x")));
    bad(mut((p) => ((p as { entityOfRaw: unknown }).entityOfRaw = null)));
    bad(mut((p) => (p.legacy[2].id = 9)));
    bad(mut((p) => (p.legacy[1].rawRep = -1)));
    bad(mut((p) => (p.legacy[1].rawRep = 99)));
    bad(mut((p) => (p.legacy[1].rawRep = 1.5)));
    bad(mut((p) => (p.entityOfRaw[3] = 2.5)));
    bad(mut((p) => (p.entityOfRaw[3] = -7)));
    bad(
      mut((p) => ((p.legacy[0] as { rawAliases: unknown }).rawAliases = "x")),
    );
    bad(mut((p) => (p.legacy[0].rawAliases = [-1])));
    bad(mut((p) => (p.legacy[0].rawAliases = [999])));
    bad(mut((p) => (p.legacy[0].rawAliases = [1.5])));
    bad(mut((p) => ((p.legacy as unknown[])[0] = null)));
  });

  it("duplicate aliases are passed through to the model and the result is unchanged", () => {
    const aliases = { 0: [5, 6], 2: [7] };
    const withAliases = run(
      build(twoRooms(), { provenance: provenanceOf(5, { aliases }) }),
    );
    const without = run(build(twoRooms()));
    expect(withAliases.status).toBe("COMPARED");
    expect(stable(withAliases)).toBe(stable(without));
  });

  it("the sources handed to the model are exactly entityOfRaw[rawRep] and rawAliases", () => {
    let seen: unknown;
    run(
      build(twoRooms(), {
        provenance: provenanceOf(5, {
          aliases: { 1: [5, 6] },
          entity: (i) => 1000 + i,
        }),
      }),
      {
        buildModel: ((segs, ctx, opts, sources) => {
          seen = sources;
          return buildCoordinateModel(segs, ctx, opts, sources);
        }) as typeof buildCoordinateModel,
      },
    );
    expect(seen).toEqual([
      { entityIndex: 1000, aliasRawIndices: [] },
      { entityIndex: 1001, aliasRawIndices: [5, 6] },
      { entityIndex: 1002, aliasRawIndices: [] },
      { entityIndex: 1003, aliasRawIndices: [] },
      { entityIndex: 1004, aliasRawIndices: [] },
    ]);
  });
});

describe("S2b-1a shadow: mapping is all-or-nothing", () => {
  const failing = (reason: string, at = 2): RoomGridShadowHooks => ({
    buildModel: ((...a: Parameters<typeof buildCoordinateModel>) => {
      const m = buildCoordinateModel(...a);
      return {
        ...m,
        mapSegments: () => ({ ok: false, segIndex: at, reason }),
      } as unknown as CoordinateModel;
    }) as typeof buildCoordinateModel,
  });

  it.each([
    ["MODEL_UNUSABLE", "MAP_FAILED"],
    ["SEGMENT_INDEX_INVALID", "MAP_FAILED"],
    ["SEGMENT_NOT_MAPPED", "MAP_FAILED"],
    ["COORDINATE_NOT_SAFE", "MAP_FAILED"],
    ["PROVENANCE_INVALID", "INVALID"],
  ])(
    "mapping failure %s -> %s, detection never runs, no rooms returned",
    (reason, status) => {
      let detected = 0;
      const r = run(build(twoRooms()), {
        ...failing(reason),
        detect: () => {
          detected++;
          throw new Error("must not run");
        },
      });
      expect(r).toMatchObject({
        status,
        reason: `MAPPING_FAILED_${reason}`,
        comparison: null,
      });
      expect(detected).toBe(0);
    },
  );

  it("a mapping that returns the wrong number of segments is inconsistent, not partial", () => {
    const r = run(build(twoRooms()), {
      buildModel: ((...a: Parameters<typeof buildCoordinateModel>) => {
        const m = buildCoordinateModel(...a);
        const ok = m.mapSegments();
        if (!ok.ok) throw new Error("setup");
        return {
          ...m,
          mapSegments: () => ({ ok: true, segments: ok.segments.slice(0, 3) }),
        } as unknown as CoordinateModel;
      }) as typeof buildCoordinateModel,
    });
    expect(r).toMatchObject({
      status: "MAP_FAILED",
      reason: "MAPPING_RESULT_INCONSISTENT",
      comparison: null,
    });
  });

  it("a mapped segment with the wrong index, endpoint order or provenance is rejected", () => {
    const corrupt = (edit: (s: any[]) => void): RoomGridShadowResult =>
      run(build(twoRooms()), {
        buildModel: ((...a: Parameters<typeof buildCoordinateModel>) => {
          const m = buildCoordinateModel(...a);
          const ok = m.mapSegments();
          if (!ok.ok) throw new Error("setup");
          const segs = ok.segments.map((s) => JSON.parse(JSON.stringify(s)));
          edit(segs);
          return {
            ...m,
            mapSegments: () => ({ ok: true, segments: segs }),
          } as unknown as CoordinateModel;
        }) as typeof buildCoordinateModel,
      });
    for (const edit of [
      (s: any[]) => (s[1].segIndex = 0),
      (s: any[]) => s[0].endpoints.reverse(),
      (s: any[]) => (s[2].entityIndex = 555),
      (s: any[]) => (s[3].aliasRawIndices = [1]),
    ])
      expect(corrupt(edit)).toMatchObject({
        status: "MAP_FAILED",
        reason: "MAPPING_RESULT_INCONSISTENT",
      });
    expect(corrupt((s) => (s[0].endpoints[0].x = Number.NaN))).toMatchObject({
      status: "INVALID",
      reason: "CANONICAL_CONSTRUCTION_FAILED",
    });
    expect(corrupt((s) => (s[0].endpoints[0].x = 0.123456))).toMatchObject({
      status: "INVALID",
      reason: "NON_CANONICAL_COORDINATE",
    });
  });
});

describe("S2b-1a shadow: canonical segment construction", () => {
  /** Captures what the canonical detector is handed. */
  const spy = () => {
    const calls: { segs: Seg[]; labels: Label[]; opts: any }[] = [];
    let model: CoordinateModel | undefined;
    const hooks: RoomGridShadowHooks = {
      buildModel: ((...a: Parameters<typeof buildCoordinateModel>) =>
        (model = buildCoordinateModel(...a))) as typeof buildCoordinateModel,
      detect: (segs, labels, opts) => {
        calls.push({ segs, labels, opts });
        return require_detect()(segs, labels, opts);
      },
    };
    return { calls, hooks, model: () => model! };
  };
  // late import keeps the spy a pure wrapper around the real detector
  const require_detect = () => realDetect;

  it("horizontal and vertical segments become fresh plain canonical copies", () => {
    const s = spy();
    const segs = deepFreeze(twoRooms());
    run(build(segs), s.hooks);
    const [c] = s.calls;
    expect(c.segs).toHaveLength(5);
    c.segs.forEach((copy, i) => {
      expect(copy).not.toBe(segs[i]);
      expect(Object.keys(copy).sort()).toEqual(["x1", "x2", "y1", "y2"]);
      expect(Object.isFrozen(copy)).toBe(false); // a fresh, plain, mutable object
    });
    expect(c.segs[0]).toEqual(H(0, 0, 20));
    expect(c.segs[2]).toEqual(V(0, 0, 10));
  });

  it("segment direction and endpoint identity are preserved (reversed segments stay reversed)", () => {
    const s = spy();
    const segs = [
      S(20, 0, 0, 0),
      S(0, 10, 20, 10),
      S(0, 10, 0, 0),
      S(20, 0, 20, 10),
      S(10, 10, 10, 0),
    ];
    run(build(segs), s.hooks);
    expect(s.calls[0].segs).toEqual(segs);
  });

  it("every coordinate the identity quantizer sees is a canonical line of the model", () => {
    const s = spy();
    const noisy = [
      H(0.001, 0, 20),
      H(10.004, 0.002, 20),
      V(0.003, 0, 10),
      V(20, 0, 10.003),
      V(10.004, 0, 10),
    ];
    const r = run(build(noisy), s.hooks);
    expect(r.status).toBe("COMPARED");
    const lines = s.model().canonicalLines!;
    const xs = new Set(lines.x),
      ys = new Set(lines.y);
    for (const c of s.calls[0].segs) {
      expect(xs.has(c.x1) && xs.has(c.x2)).toBe(true);
      expect(ys.has(c.y1) && ys.has(c.y2)).toBe(true);
    }
    // and NONE of the raw noisy values leaked through
    const raw = new Set(noisy.flatMap((n) => [n.x1, n.y1, n.x2, n.y2]));
    const canon = new Set(
      s.calls[0].segs.flatMap((n) => [n.x1, n.y1, n.x2, n.y2]),
    );
    expect(
      [...raw].filter((v) => canon.has(v) && !xs.has(v) && !ys.has(v)),
    ).toEqual([]);
    expect(canon.has(0.003)).toBe(false);
  });

  it("the detector is called with identityQuantizer, the legacy cell limit and the near-axis flag", () => {
    const s = spy();
    run(build(twoRooms(), { maxRoomGridCells: 777, nearAxis: true }), s.hooks);
    expect(s.calls[0].opts.quantizer).toBe(identityQuantizer);
    expect(s.calls[0].opts.quantizer).not.toBe(legacyQuantizer);
    expect(s.calls[0].opts.maxCells).toBe(777);
    expect(s.calls[0].opts.nearAxis).toBe(true);
    const s2 = spy();
    run(build(twoRooms(), { nearAxis: false }), s2.hooks);
    expect(s2.calls[0].opts.nearAxis).toBe(false);
  });

  it("canonical copies and a label copy are handed over, never the caller's objects", () => {
    const s = spy();
    const labels: Label[] = deepFreeze([{ x: 5, y: 5, text: "KITCHEN" }]);
    run(build(twoRooms(), {}, { enabled: true }, labels), s.hooks);
    expect(s.calls[0].labels).toEqual(labels);
    expect(s.calls[0].labels[0]).not.toBe(labels[0]);
    expect(s.calls[0].labels).not.toBe(labels);
  });

  it("deep-frozen legacy inputs are accepted and never modified", () => {
    const b = build(twoRooms(), {}, { enabled: true, maxSegments: 50 }, [
      { x: 5, y: 5, text: "A" },
    ]);
    deepFreeze(b.input);
    const before = snapshot(b);
    expect(() => run(b)).not.toThrow();
    expect(run(b).status).toBe("COMPARED");
    expect(snapshot(b)).toBe(before);
  });
});

describe("S2b-1a shadow: near-axis walls", () => {
  const nearPartition = (): Seg[] => [...box(20, 10), S(10, 0, 10.02, 10)];

  it("a valid near-axis partition: the band separates two rooms on both sides", () => {
    const b = build(nearPartition());
    expect(b.input.legacyRooms).toHaveLength(2); // legacy sanity
    const r = run(b);
    expect(r.status).toBe("COMPARED");
    expect(r.comparison!.legacyRoomCount).toBe(2);
    expect(r.comparison!.canonicalRoomCount).toBe(2);
    expect(r.comparison!.matchedCount).toBe(2);
    expect(r.nearAxis).toEqual({ legacy: 1, canonical: 1 });
  });

  it("the band's two end lines are canonical values of the same model (no stale raw coordinates)", () => {
    let copies: Seg[] = [];
    let model: CoordinateModel | undefined;
    const noisyBand = [...box(20, 10), S(10.001, 0.001, 10.021, 9.999)];
    const r = run(build(noisyBand), {
      buildModel: ((...a: Parameters<typeof buildCoordinateModel>) =>
        (model = buildCoordinateModel(...a))) as typeof buildCoordinateModel,
      detect: (segs, labels, opts) => {
        copies = segs;
        return realDetect(segs, labels, opts);
      },
    });
    expect(r.status).toBe("COMPARED");
    const band = copies[4];
    const xs = new Set(model!.canonicalLines!.x);
    expect(xs.has(band.x1) && xs.has(band.x2)).toBe(true);
    expect(band.x1).not.toBe(band.x2); // still a band, not collapsed
    // (a cluster with one member legitimately keeps its raw value, so equality with the raw
    // coordinate is not a leak; membership in the model's lines above is the real check)
    expect(model!.idOf("x", band.x1)).toBeDefined();
    expect(model!.idOf("x", band.x2)).toBeDefined();
    expect(r.comparison!.canonicalRoomCount).toBe(2);
  });

  it("a near-axis plan is not supported when the caller's gate was strict: explicit INELIGIBLE, no guess", () => {
    const r = run(build(nearPartition(), { nearAxis: false, legacyRooms: [] }));
    expect(r).toMatchObject({
      status: "INELIGIBLE",
      reason: "CANONICAL_NOT_AXIS_ALIGNED",
      comparison: null,
    });
  });

  it("a wall beyond the near-axis tolerance is INELIGIBLE at the model", () => {
    const tilted = [...box(20, 10), S(10, 0, 10.2, 10)]; // ~1.1 degrees
    expect(run(build(tilted, { legacyRooms: [] }))).toMatchObject({
      status: "INELIGIBLE",
      reason: "MODEL_OFF_AXIS_SEGMENT",
    });
  });

  it("the detector rejecting the canonical copies is reported, never swallowed", () => {
    const r = run(build(twoRooms()), {
      detect: () => ({
        status: "NOT_AXIS_ALIGNED",
        rooms: [],
        axis: {} as never,
      }),
    });
    expect(r).toMatchObject({
      status: "INELIGIBLE",
      reason: "CANONICAL_NOT_AXIS_ALIGNED",
    });
    const none = run(build(twoRooms()), {
      detect: () => ({ status: "NO_SEGMENTS", rooms: [] }),
    });
    expect(none).toMatchObject({
      status: "INELIGIBLE",
      reason: "CANONICAL_NO_SEGMENTS",
    });
    const weird = run(build(twoRooms()), {
      detect: () => ({ status: "WHAT" }) as never,
    });
    expect(weird).toMatchObject({
      status: "ERROR",
      reason: "DETECTION_RESULT_INVALID",
    });
  });
});

describe("S2b-1a shadow: failure containment", () => {
  const legacyUntouched = (b: Built, f: () => RoomGridShadowResult) => {
    deepFreeze(b.input);
    const before = snapshot(b);
    const r = f();
    expect(snapshot(b)).toBe(before);
    expect(r.comparison).toBeNull();
    return r;
  };

  it("a throwing model builder", () => {
    const b = build(twoRooms());
    const r = legacyUntouched(b, () =>
      run(b, {
        buildModel: () => {
          throw new TypeError("boom");
        },
      }),
    );
    expect(r).toMatchObject({
      status: "ERROR",
      reason: "MODEL_BUILD_THREW",
      errorName: "TypeError",
    });
  });

  it("a throwing mapSegments", () => {
    const b = build(twoRooms());
    const r = legacyUntouched(b, () =>
      run(b, {
        buildModel: ((...a: Parameters<typeof buildCoordinateModel>) => ({
          ...buildCoordinateModel(...a),
          mapSegments: () => {
            throw new RangeError("x");
          },
        })) as unknown as typeof buildCoordinateModel,
      }),
    );
    expect(r).toMatchObject({
      status: "ERROR",
      reason: "MAPPING_THREW",
      errorName: "RangeError",
    });
  });

  it("an invalid quantizer input (RangeError from the identity quantizer)", () => {
    const b = build(twoRooms());
    const r = legacyUntouched(b, () =>
      run(b, {
        detect: (segs, _l, o) =>
          segs.forEach((s) => o.quantizer(Number.NaN)) as never,
      }),
    );
    expect(r).toMatchObject({
      status: "INVALID",
      reason: "QUANTIZER_REJECTED_COORDINATE",
      errorName: "RangeError",
    });
  });

  it("canonical grid too large (detector error) and model grid too large", () => {
    const b = build(twoRooms());
    const r = legacyUntouched(b, () =>
      run(b, {
        detect: () => {
          throw new RoomGridTooLargeError(
            { columns: 400, rows: 400, cells: 160_000 },
            100_000,
          );
        },
      }),
    );
    expect(r).toMatchObject({
      status: "TOO_LARGE",
      reason: "CANONICAL_GRID_TOO_LARGE",
      errorName: "RoomGridTooLargeError",
    });
    const small = build(twoRooms(), { maxRoomGridCells: 1 });
    expect(legacyUntouched(small, () => run(small))).toMatchObject({
      status: "TOO_LARGE",
      reason: "MODEL_GRID_TOO_LARGE",
    });
  });

  it("an unexpected detector error is ERROR with the class name only", () => {
    const b = build(twoRooms());
    const r = legacyUntouched(b, () =>
      run(b, {
        detect: () => {
          throw new Error("secret-source-data 12345");
        },
      }),
    );
    expect(r).toMatchObject({
      status: "ERROR",
      reason: "DETECTION_THREW",
      errorName: "Error",
    });
    expect(JSON.stringify(r)).not.toContain("secret-source-data");
  });

  it("segment budget exceeded", () => {
    const b = build(twoRooms());
    b.options = { enabled: true, maxSegments: 1 };
    expect(legacyUntouched(b, () => run(b))).toMatchObject({
      status: "OVER_BUDGET",
    });
  });

  it("non-finite canonical room geometry is a contained INVALID, never partial rooms", () => {
    const b = build(twoRooms());
    const r = legacyUntouched(b, () =>
      run(b, {
        detect: (segs, labels, opts) => {
          const d = realDetect(segs, labels, opts);
          if (d.status !== "DETECTED") throw new Error("setup");
          const rooms = structuredClone(d.rooms);
          rooms[0].shapes![0][1].x = Number.POSITIVE_INFINITY;
          return { ...d, rooms };
        },
      }),
    );
    expect(r).toMatchObject({
      status: "INVALID",
      reason: "COMPARISON_NON_FINITE_ROOM_GEOMETRY",
    });
  });

  it("an exception inside the comparison", () => {
    const b = build(twoRooms());
    const r = legacyUntouched(b, () =>
      run(b, {
        compare: () => {
          throw new RangeError("cmp");
        },
      }),
    );
    expect(r).toMatchObject({
      status: "ERROR",
      reason: "COMPARISON_THREW",
      errorName: "RangeError",
    });
  });

  it("an over-budget comparison is OVER_BUDGET", () => {
    const b = build(twoRooms());
    b.options = { enabled: true, comparison: { maxCompressedCells: 1 } };
    expect(legacyUntouched(b, () => run(b))).toMatchObject({
      status: "OVER_BUDGET",
      reason: "COMPARISON_COMPARISON_OVER_BUDGET",
    });
  });

  it("legacy rooms the comparison cannot read (no shapes) are INVALID, not zero rooms", () => {
    const rooms =
      twoRooms() &&
      (roomsFromWallSegments(twoRooms(), [], {}).map((r) => ({
        ...r,
        shapes: undefined,
      })) as unknown as Room[]);
    const b = build(twoRooms(), { legacyRooms: rooms });
    expect(legacyUntouched(b, () => run(b))).toMatchObject({
      status: "INVALID",
      reason: "COMPARISON_ROOM_SHAPES_MISSING",
    });
  });

  it("errors are recorded by a bounded class name, never a message or an input value", () => {
    class Evil extends Error {
      constructor() {
        super("x".repeat(10_000));
        this.name = "N".repeat(500);
      }
    }
    const r = run(build(twoRooms()), {
      buildModel: () => {
        throw new Evil();
      },
    });
    expect(r.errorName!.length).toBeLessThanOrEqual(40);
    expect(JSON.stringify(r).length).toBeLessThan(2000);
    const weird = run(build(twoRooms()), {
      buildModel: () => {
        throw "just a string";
      },
    });
    expect(weird).toMatchObject({
      status: "ERROR",
      reason: "MODEL_BUILD_THREW",
      errorName: "NonError",
    });
  });

  it("a broken clock cannot break the result", () => {
    const r = run(build(twoRooms()), {
      now: () => {
        throw new Error("clock");
      },
    });
    expect(r.status).toBe("COMPARED");
    expect(r.elapsedTimeMs).toBe(0);
    const nan = run(build(twoRooms()), { now: () => Number.NaN });
    expect(nan.elapsedTimeMs).toBe(0);
  });

  it("run never throws, whatever the failure", () => {
    for (const bad of [undefined, null, 5, "x", [], {}] as unknown[])
      expect(() =>
        runRoomGridShadow(bad as RoomGridShadowInput, { enabled: true }),
      ).not.toThrow();
    expect(() =>
      runRoomGridShadow(
        {} as RoomGridShadowInput,
        null as unknown as RoomGridShadowOptions,
      ),
    ).not.toThrow();
  });
});

describe("S2b-1a shadow: determinism and bounds", () => {
  const plan = () => [
    ...box(30, 20),
    V(10, 0, 20),
    V(20, 0, 20),
    H(10, 10, 30),
  ];

  it("repeated calls give identical results apart from elapsed time", () => {
    const b = build(plan());
    const a = run(b),
      c = run(b);
    expect(a.status).toBe("COMPARED");
    expect(stable(a)).toBe(stable(c));
    expect(typeof a.elapsedTimeMs).toBe("number");
    expect(a.elapsedTimeMs).toBeGreaterThanOrEqual(0);
  });

  it("an injected clock is the only source of elapsed time", () => {
    let t = 0;
    const r = run(build(plan()), { now: () => (t += 5) });
    expect(r.elapsedTimeMs).toBe(5);
  });

  it("reversed segment order gives the same comparison", () => {
    const segs = plan();
    const forward = run(build(segs));
    const rev = [...segs].reverse();
    const backward = run(build(rev));
    expect(forward.status).toBe("COMPARED");
    expect(backward.status).toBe("COMPARED");
    expect(JSON.stringify(backward.comparison)).toBe(
      JSON.stringify(forward.comparison),
    );
  });

  it("segments with swapped endpoints give the same comparison", () => {
    const segs = plan();
    const flipped = segs.map((s) => S(s.x2, s.y2, s.x1, s.y1));
    expect(JSON.stringify(run(build(flipped)).comparison)).toBe(
      JSON.stringify(run(build(segs)).comparison),
    );
  });

  it("the legacy room order does not change the diagnostics", () => {
    const b = build(plan());
    const base = stable(run(b));
    const shuffled = build(plan(), {
      legacyRooms: [...b.input.legacyRooms].reverse(),
    });
    expect(stable(run(shuffled))).toBe(base);
  });

  it("the diagnostic size does not grow with the number of rooms", () => {
    const grid = (n: number): Seg[] => {
      const out: Seg[] = [];
      for (let i = 0; i <= n; i++) {
        out.push(H(i * 10, 0, n * 10));
        out.push(V(i * 10, 0, n * 10));
      }
      return out;
    };
    const small = JSON.stringify(run(build(grid(3))));
    const big = JSON.stringify(run(build(grid(12))));
    expect(JSON.parse(big).comparison.legacyRoomCount).toBe(144);
    expect(big.length).toBeLessThan(small.length * 1.5);
    expect(big).not.toContain("shapes");
  });

  it("has no filesystem, network or application imports", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    for (const f of ["room-grid-shadow.ts", "room-comparison.ts"]) {
      const src = readFileSync(join(here, f), "utf8");
      const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
      for (const i of imports)
        expect(i).toMatch(/^(\.\/|@vectroq\/shared-types)/);
      expect(src).not.toMatch(/node:|fetch\(|process\.|require\(/);
    }
  });

  // "Not imported by production code" is enforced repository-wide, with no hardcoded file list,
  // by shadow-import-boundary.test.ts.
});

import { detectRoomsFromWallSegments as realDetect } from "./line-plan";
