// Stage 3c-2c S2b-0: the safe coordinate accessors and the segment-to-coordinate mapping of the
// S2a model. Nothing here is wired into production; these tests pin the API contract.
import { describe, expect, it } from "vitest";
import {
  buildCoordinateModel,
  type CoordSeg,
  type CoordSegmentSource,
  type CoordinateModel,
  type CoordinateModelContext,
  type CoordinateModelOptions,
  type SegmentMapping,
  type SegmentMappingSuccess,
} from "./room-grid-coordinates";

const CTX: CoordinateModelContext = { mode: "B", unitTrusted: true };
const V = (x: number, y0: number, y1: number): CoordSeg => ({
  x1: x,
  y1: y0,
  x2: x,
  y2: y1,
});
const H = (y: number, x0: number, x1: number): CoordSeg => ({
  x1: x0,
  y1: y,
  x2: x1,
  y2: y,
});
const S = (x1: number, y1: number, x2: number, y2: number): CoordSeg => ({
  x1,
  y1,
  x2,
  y2,
});
const build = (
  segs: readonly CoordSeg[],
  opts?: CoordinateModelOptions,
  src?: readonly (CoordSegmentSource | undefined)[],
  ctx: CoordinateModelContext | undefined = CTX,
) => buildCoordinateModel(segs, ctx, opts, src);
const box = (interior: readonly number[] = []): CoordSeg[] => [
  H(0, 0, 20),
  H(10, 0, 20),
  V(0, 0, 10),
  V(20, 0, 10),
  ...interior.map((x) => V(x, 0, 10)),
];
const ok = (r: SegmentMapping): SegmentMappingSuccess => {
  expect(r.ok).toBe(true);
  return r as SegmentMappingSuccess;
};
const fails = (r: SegmentMapping, reason: string) =>
  expect(r).toMatchObject({ ok: false, reason });

/** One fixture per model status. */
const MODELS: Record<string, () => CoordinateModel> = {
  CANONICAL: () => build(box([10])),
  AMBIGUOUS_UNRESOLVED: () => build(box([9.99, 10, 10.01])),
  AMBIGUOUS_SPLIT: () => build(box([10, 10.008, 10.016, 10.024])),
  INVALID: () => build([...box([10]), S(Number.NaN, 0, 5, 0)]),
  TOO_LARGE: () => build(box([5, 10]), { maxCells: 2 }),
  INELIGIBLE_MODE: () =>
    build(box([10]), undefined, undefined, { mode: "A", unitTrusted: true }),
  INELIGIBLE_UNIT: () =>
    build(box([10]), undefined, undefined, { mode: "B", unitTrusted: false }),
  INELIGIBLE_NO_CONTEXT: () => buildCoordinateModel(box([10]), undefined),
};

describe("A. safe vs unsafe candidate accessors", () => {
  it("a fully canonical model returns the coordinate for every collected value", () => {
    const m = build(box([10]));
    expect(m.usable).toBe(true);
    expect(m.safeCandidateOf("x", 10)).toBe(10);
    expect(m.safeCandidateOf("x", 0)).toBe(0);
    expect(m.safeCandidateOf("y", 10)).toBe(10);
  });

  it("returns the cluster representative, not the raw value, when values merge", () => {
    const m = build(box([10, 10.004]));
    expect(m.usable).toBe(true);
    const a = m.safeCandidateOf("x", 10);
    expect(a).toBeDefined();
    expect(m.safeCandidateOf("x", 10.004)).toBe(a);
  });

  for (const [name, make] of Object.entries(MODELS)) {
    if (name === "CANONICAL") continue;
    it(`${name}: NO value is safe, even one whose own cluster is clean`, () => {
      const m = make();
      expect(m.usable).toBe(false);
      for (const axis of ["x", "y"] as const)
        for (const c of m[axis].coordinates)
          for (const v of c.members)
            expect(m.safeCandidateOf(axis, v)).toBeUndefined();
      expect(m.safeCandidateOf("x", 0)).toBeUndefined();
      expect(m.safeCandidateOf("y", 10)).toBeUndefined();
    });
  }

  it("no partially usable model exists: a usable model never has an unsafe cluster", () => {
    for (const make of Object.values(MODELS)) {
      const m = make();
      const allSafe = [...m.x.coordinates, ...m.y.coordinates].every(
        (c) => c.safeForCanonicalUse,
      );
      if (m.usable) expect(allSafe).toBe(true);
      // and an unusable one yields no safe value for any member of any cluster
      if (!m.usable)
        for (const axis of ["x", "y"] as const)
          for (const c of m[axis].coordinates)
            expect(m.safeCandidateOf(axis, c.members[0])).toBeUndefined();
    }
  });

  it("unknown coordinate, missing cluster and malformed values return undefined (no throw)", () => {
    const m = build(box([10]));
    for (const bad of [
      12345,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "10",
      null,
      undefined,
      {},
      [],
      true,
    ] as unknown as number[])
      expect(m.safeCandidateOf("x", bad)).toBeUndefined();
    expect(m.unsafeCandidateOf("x", 12345)).toBeUndefined();
    expect(m.unsafeCandidateOf("x", "10" as unknown as number)).toBeUndefined();
  });

  it("an invalid axis is a caller bug on both accessors", () => {
    const m = build(box([10]));
    for (const a of ["z", "", null, undefined, 1] as unknown as "x"[]) {
      expect(() => m.safeCandidateOf(a, 10)).toThrow(TypeError);
      expect(() => m.unsafeCandidateOf(a, 10)).toThrow(TypeError);
    }
  });

  it("the diagnostic accessor is distinguishable and still reads an unusable model", () => {
    const m = build(box([9.99, 10, 10.01]));
    expect(m.usable).toBe(false);
    const diag = m.unsafeCandidateOf("x", 10);
    expect(typeof diag).toBe("number");
    expect(m.safeCandidateOf("x", 10)).toBeUndefined();
    // the property is named so it cannot be read as a production coordinate
    const c = m.x.coordinates.find((k) => k.members.includes(10))!;
    expect(c.unsafeCandidate).toBe(diag);
    expect("candidate" in c).toBe(false);
    expect(m.x.closePairs.every((p) => "lowerUnsafeCandidate" in p)).toBe(true);
    expect(m.canonicalLines).toBeNull();
  });

  it("on a usable model the two accessors agree", () => {
    const m = build(box([10]));
    for (const axis of ["x", "y"] as const)
      for (const c of m[axis].coordinates)
        for (const v of c.members)
          expect(m.unsafeCandidateOf(axis, v)).toBe(m.safeCandidateOf(axis, v));
  });
});

describe("B. segment mapping", () => {
  it("a horizontal segment maps to canonical endpoints and keeps index and endpoint identity", () => {
    const segs = [...box([10]), H(5, 0, 10)];
    const m = build(segs);
    const r = ok(m.mapSegment(5));
    expect(r.segIndex).toBe(5);
    expect(r.segment).toEqual({ x1: 0, y1: 5, x2: 10, y2: 5 });
    expect(r.endpoints.map((e) => e.endpoint)).toEqual([0, 1]);
    expect(r.endpoints[0]).toMatchObject({ x: 0, y: 5 });
    expect(r.endpoints[1]).toMatchObject({ x: 10, y: 5 });
    expect(r.roles).toEqual({ x: "ENDPOINT", y: "ALIGNED_MID" });
  });

  it("a vertical segment maps; its x is the shared ALIGNED_MID value for both endpoints", () => {
    const m = build(box([10]));
    const r = ok(m.mapSegment(4));
    expect(r.roles).toEqual({ x: "ALIGNED_MID", y: "ENDPOINT" });
    expect(r.endpoints[0].x).toBe(r.endpoints[1].x);
    expect(r.endpoints[0].xClusterId).toBe(r.endpoints[1].xClusterId);
    expect(r.segment).toEqual({ x1: 10, y1: 0, x2: 10, y2: 10 });
    expect(r.sources.x).toHaveLength(1);
    expect(r.sources.y).toHaveLength(2);
  });

  it("near-axis jitter inside the legacy tolerance maps both endpoints onto the cluster representative", () => {
    // 0.004 ft off: ALIGNED_MID (below the 0.01 ft legacy axis test)
    const m = build([...box(), S(10, 0, 10.004, 10), V(10.002, 0, 10)]);
    expect(m.usable).toBe(true);
    const r = ok(m.mapSegment(4));
    expect(r.roles.x).toBe("ALIGNED_MID");
    expect(r.segment.x1).toBe(r.segment.x2);
    expect(r.segment.x1).toBe(m.safeCandidateOf("x", 10.002));
  });

  it("a near-axis band segment keeps two distinct x lines (BAND_END role)", () => {
    const m = build([...box(), S(12, 0, 12.0175, 10)]);
    expect(m.usable).toBe(true);
    const r = ok(m.mapSegment(4));
    expect(r.roles.x).toBe("BAND_END");
    expect(r.segment).toEqual({ x1: 12, y1: 0, x2: 12.0175, y2: 10 });
    expect(r.endpoints[0].xClusterId).not.toBe(r.endpoints[1].xClusterId);
    expect(r.sources.x.map((s) => [s.role, s.endpoint])).toEqual([
      ["BAND_END", 0],
      ["BAND_END", 1],
    ]);
  });

  it("a reversed segment keeps ITS endpoint order and maps to the same set of points", () => {
    const fwd = [...box([10]), S(0, 5, 10, 5)];
    const rev = [...box([10]), S(10, 5, 0, 5)];
    const a = ok(build(fwd).mapSegment(5));
    const b = ok(build(rev).mapSegment(5));
    expect(b.segment).toEqual({
      x1: a.segment.x2,
      y1: a.segment.y2,
      x2: a.segment.x1,
      y2: a.segment.y1,
    });
    expect(b.endpoints[0].endpoint).toBe(0);
    expect(b.endpoints[0].x).toBe(a.endpoints[1].x);
  });

  it("shuffled input gives the same canonical geometry for the same segment", () => {
    const base = [...box([10, 14]), H(5, 0, 10), H(6, 10, 20)];
    const key = (s: CoordSeg) => JSON.stringify(s);
    const want = new Map(
      ok0(build(base)).map((r) => [key(base[r.segIndex]), r.segment] as const),
    );
    let seed = 7;
    const rnd = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    for (let t = 0; t < 20; t++) {
      const sh = [...base];
      for (let i = sh.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [sh[i], sh[j]] = [sh[j], sh[i]];
      }
      for (const r of ok0(build(sh)))
        expect(r.segment).toEqual(want.get(key(sh[r.segIndex])));
    }
  });

  it("duplicate segments and their aliases keep their own provenance", () => {
    const segs = [...box([10]), V(10, 0, 10)];
    const src: CoordSegmentSource[] = segs.map((_, i) => ({ entityIndex: i }));
    src[4] = { entityIndex: 4, aliasRawIndices: [9, 11] };
    const m = build(segs, undefined, src);
    expect(m.usable).toBe(true);
    const a = ok(m.mapSegment(4));
    const b = ok(m.mapSegment(5));
    expect(a.segment).toEqual(b.segment);
    expect(a.entityIndex).toBe(4);
    expect(a.aliasRawIndices).toEqual([9, 11]);
    expect(b.entityIndex).toBe(5);
    expect(b.aliasRawIndices).toBeNull();
    expect(a.sources.x[0].segIndex).toBe(4);
    expect(b.sources.x[0].segIndex).toBe(5);
  });

  it("missing provenance is null, never invented", () => {
    const r = ok(build(box([10])).mapSegment(4));
    expect(r.entityIndex).toBeNull();
    expect(r.aliasRawIndices).toBeNull();
    expect(r.sources.x[0].entityIndex).toBeNull();
  });

  it("partial provenance fields stay null individually", () => {
    const segs = box([10]);
    const m = build(
      segs,
      undefined,
      segs.map(() => ({ entityIndex: 3 })),
    );
    const r = ok(m.mapSegment(4));
    expect(r.entityIndex).toBe(3);
    expect(r.aliasRawIndices).toBeNull();
  });

  describe("malformed provenance is rejected, per segment or plan-wide", () => {
    const segs = box([10]);
    const good = (): CoordSegmentSource[] =>
      segs.map((_, i) => ({ entityIndex: i }));
    it("an invalid entity index rejects only that segment", () => {
      const s = good();
      s[4] = { entityIndex: -1 };
      const m = build(segs, undefined, s);
      expect(m.usable).toBe(true);
      fails(m.mapSegment(4), "PROVENANCE_INVALID");
      ok(m.mapSegment(0));
      fails(m.mapSegments() as SegmentMapping, "PROVENANCE_INVALID");
    });
    it("an invalid alias list rejects that segment", () => {
      const s = good();
      s[4] = { aliasRawIndices: [1.5] };
      fails(build(segs, undefined, s).mapSegment(4), "PROVENANCE_INVALID");
    });
    it("null, undefined and sparse entries reject that segment", () => {
      const withNull = good();
      (withNull as unknown[])[4] = null;
      fails(
        build(segs, undefined, withNull).mapSegment(4),
        "PROVENANCE_INVALID",
      );
      const withUndef = good() as (CoordSegmentSource | undefined)[];
      withUndef[4] = undefined;
      fails(
        build(segs, undefined, withUndef).mapSegment(4),
        "PROVENANCE_INVALID",
      );
      const sparse = new Array(segs.length) as (
        CoordSegmentSource | undefined
      )[];
      for (let i = 0; i < segs.length; i++)
        if (i !== 4) sparse[i] = { entityIndex: i };
      const m = build(segs, undefined, sparse);
      fails(m.mapSegment(4), "PROVENANCE_INVALID");
      ok(m.mapSegment(3));
    });
    it("a wrong-length sources array rejects every segment", () => {
      const m = build(segs, undefined, [{ entityIndex: 0 }]);
      for (let i = 0; i < segs.length; i++)
        fails(m.mapSegment(i), "PROVENANCE_INVALID");
    });
  });

  it("non-finite coordinates make the model INVALID and nothing maps", () => {
    const m = build([
      ...box([10]),
      S(Number.NaN, 0, 5, 0),
      S(0, Number.POSITIVE_INFINITY, 1, 1),
    ]);
    expect(m.status).toBe("INVALID");
    for (let i = 0; i < 7; i++) fails(m.mapSegment(i), "MODEL_UNUSABLE");
  });

  it("an ambiguous coordinate cluster makes the whole model unusable, including unrelated segments", () => {
    const m = build(box([9.99, 10, 10.01]));
    expect(m.status).toBe("AMBIGUOUS");
    for (let i = 0; i < 7; i++) fails(m.mapSegment(i), "MODEL_UNUSABLE");
    fails(m.mapSegments() as SegmentMapping, "MODEL_UNUSABLE");
  });

  for (const [name, make] of Object.entries(MODELS)) {
    if (name === "CANONICAL") continue;
    it(`${name}: the whole-model check precedes any success`, () => {
      const m = make();
      for (let i = 0; i < 6; i++) fails(m.mapSegment(i), "MODEL_UNUSABLE");
      const batch = m.mapSegments();
      expect(batch.ok).toBe(false);
    });
  }

  it("bad indices are failure results, not exceptions", () => {
    const m = build(box([10]));
    for (const bad of [
      -1,
      99,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "0",
      null,
      undefined,
      {},
    ] as unknown as number[])
      fails(m.mapSegment(bad), "SEGMENT_INDEX_INVALID");
    expect(m.mapSegment(-1)).toMatchObject({ segIndex: null });
    expect(m.mapSegment(99)).toMatchObject({ segIndex: 99 });
  });

  it("mapSegments is all-or-nothing and ordered", () => {
    const m = build(box([10]));
    const b = m.mapSegments();
    expect(b.ok).toBe(true);
    if (b.ok) {
      expect(b.segments.map((s) => s.segIndex)).toEqual([0, 1, 2, 3, 4]);
      expect(b.segments.every((s) => s.ok)).toBe(true);
    }
    const s = box([10]).map((_, i) => ({
      entityIndex: i,
    })) as CoordSegmentSource[];
    s[2] = { entityIndex: -5 };
    const bad = build(box([10]), undefined, s).mapSegments();
    expect(bad).toMatchObject({
      ok: false,
      reason: "PROVENANCE_INVALID",
      segIndex: 2,
    });
    expect("segments" in bad).toBe(false);
  });

  it("a success is never partial: every endpoint field is a finite number and cluster ids are integers", () => {
    const segs = [...box([10, 14]), H(5, 0, 10), S(3, 1, 3.0175, 9)];
    const m = build(segs);
    expect(m.usable).toBe(true);
    for (let i = 0; i < segs.length; i++) {
      const r = ok(m.mapSegment(i));
      for (const e of r.endpoints) {
        expect(Number.isFinite(e.x)).toBe(true);
        expect(Number.isFinite(e.y)).toBe(true);
        expect(Number.isInteger(e.xClusterId)).toBe(true);
        expect(Number.isInteger(e.yClusterId)).toBe(true);
      }
    }
  });

  it("mapped coordinates are exactly the model's canonical lines", () => {
    const segs = [...box([10, 14]), H(5, 0, 10), S(3, 1, 3.0175, 9)];
    const m = build(segs);
    const xs = new Set(m.canonicalLines!.x);
    const ys = new Set(m.canonicalLines!.y);
    for (let i = 0; i < segs.length; i++) {
      const r = ok(m.mapSegment(i));
      for (const e of r.endpoints) {
        expect(xs.has(e.x)).toBe(true);
        expect(ys.has(e.y)).toBe(true);
      }
    }
  });

  it("repeated calls return equivalent results and the model is not changed", () => {
    const segs = [...box([10]), H(5, 0, 10)];
    const m = build(segs);
    const before = JSON.stringify(m);
    const a = m.mapSegment(5);
    const b = m.mapSegment(5);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(m.mapSegments()).toEqual(m.mapSegments());
    expect(JSON.stringify(m)).toBe(before);
  });

  it("frozen input segments and sources are accepted and never mutated", () => {
    const segs = box([10]).map((s) => Object.freeze({ ...s }));
    Object.freeze(segs);
    const src = Object.freeze(
      segs.map((_, i) =>
        Object.freeze({
          entityIndex: i,
          aliasRawIndices: Object.freeze([i + 10]),
        }),
      ),
    );
    const snapshot = JSON.stringify([segs, src]);
    const m = buildCoordinateModel(segs, CTX, undefined, src);
    for (let i = 0; i < segs.length; i++) ok(m.mapSegment(i));
    m.mapSegments();
    expect(JSON.stringify([segs, src])).toBe(snapshot);
  });

  it("results are deeply frozen and do not alias mutable model state", () => {
    const m = build([...box([10]), H(5, 0, 10)]);
    const r = ok(m.mapSegment(5));
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.segment)).toBe(true);
    expect(Object.isFrozen(r.endpoints)).toBe(true);
    expect(Object.isFrozen(r.endpoints[0])).toBe(true);
    expect(Object.isFrozen(r.roles)).toBe(true);
    expect(Object.isFrozen(r.sources)).toBe(true);
    expect(Object.isFrozen(r.sources.x)).toBe(true);
    expect(() => {
      (r.segment as { x1: number }).x1 = 99;
    }).toThrow(TypeError);
    expect(ok(m.mapSegment(5)).segment.x1).toBe(0);
    const f = m.mapSegment(99);
    expect(Object.isFrozen(f)).toBe(true);
  });

  it("the input segment objects are never aliased by a result", () => {
    const segs = [...box([10]), H(5, 0, 10)];
    const m = build(segs);
    const r = ok(m.mapSegment(5));
    expect(r.segment).not.toBe(segs[5]);
  });
});

function ok0(m: CoordinateModel): SegmentMappingSuccess[] {
  const b = m.mapSegments();
  if (!b.ok) throw new Error(`mapSegments failed: ${b.reason}`);
  return [...b.segments];
}
