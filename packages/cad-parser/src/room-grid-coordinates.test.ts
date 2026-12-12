// Stage 3c-2c S2a: tests for the pure room-grid coordinate model.
//
// Oracle note: tests that mention "one noisy wall" or "two genuine walls" assert only how the
// NUMBERS are classified. Coordinates alone cannot tell the two apart, and several tests
// assert exactly that: both inputs get the identical classification.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { canonicalizeAxis } from "./axis-canon";
import {
  buildCoordinateModel,
  canonicalGridSize,
  type CoordSeg,
  type CoordSegmentSource,
  type CoordinateModel,
  type CoordinateModelContext,
  type CoordinateModelOptions,
} from "./room-grid-coordinates";
import { key, MAX_ROOM_GRID_CELLS } from "./room-grid";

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
) => buildCoordinateModel(segs, CTX, opts, src);

/** 20 x 10 box with the given interior vertical walls (x positions). */
const box = (interior: readonly number[] = []): CoordSeg[] => [
  H(0, 0, 20),
  H(10, 0, 20),
  V(0, 0, 10),
  V(20, 0, 10),
  ...interior.map((x) => V(x, 0, 10)),
];

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}
function shuffled<T>(a: readonly T[], r: () => number): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
const reversed = (segs: readonly CoordSeg[]): CoordSeg[] =>
  segs.map((s) => ({ x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 }));
const shift = (segs: readonly CoordSeg[], dx: number, dy = dx): CoordSeg[] =>
  segs.map((s) => ({
    x1: s.x1 + dx,
    y1: s.y1 + dy,
    x2: s.x2 + dx,
    y2: s.y2 + dy,
  }));

/** Everything geometric about a model: independent of input order and endpoint direction. */
function geometry(m: CoordinateModel) {
  const ax = (a: CoordinateModel["x"]) => ({
    coords: a.coordinates.map((c) => ({
      id: c.id,
      status: c.status,
      unsafeCandidate: c.unsafeCandidate,
      members: [...c.members],
      safe: c.safeForCanonicalUse,
      kind: c.ambiguity?.kind ?? null,
      values: c.sources.map((s) => s.value),
      roles: c.sources.map((s) => s.role),
    })),
    pairs: a.closePairs.map((p) => ({
      lower: p.lowerId,
      upper: p.upperId,
      gap: p.gapFt,
      state: p.state,
    })),
  });
  return {
    status: m.status,
    usable: m.usable,
    reasons: m.reasons.map((r) => `${r.code}|${r.axis}|${r.count}`),
    x: ax(m.x),
    y: ax(m.y),
    grid: [m.grid.xLines, m.grid.yLines, m.grid.cells],
  };
}

/** A random plan: k x m lattice with jittered walls (jitter in ft). */
function randomPlan(r: () => number, jitter: number): CoordSeg[] {
  const k = 2 + Math.floor(r() * 4);
  const m = 2 + Math.floor(r() * 3);
  const X = [r() * 100 - 50];
  const Y = [r() * 100 - 50];
  for (let i = 0; i < k; i++) X.push(X[i] + 4 + Math.floor(r() * 9) * 0.5);
  for (let j = 0; j < m; j++) Y.push(Y[j] + 4 + Math.floor(r() * 9) * 0.5);
  const u = () => (r() * 2 - 1) * jitter;
  const segs: CoordSeg[] = [];
  for (let i = 0; i <= k; i++)
    for (let j = 0; j < m; j++)
      if (i === 0 || i === k || r() < 0.85) {
        const o = u();
        segs.push({
          x1: X[i] + o,
          y1: Y[j] + u(),
          x2: X[i] + o,
          y2: Y[j + 1] + u(),
        });
      }
  for (let j = 0; j <= m; j++)
    for (let i = 0; i < k; i++)
      if (j === 0 || j === m || r() < 0.85) {
        const o = u();
        segs.push({
          x1: X[i] + u(),
          y1: Y[j] + o,
          x2: X[i + 1] + u(),
          y2: Y[j] + o,
        });
      }
  return segs;
}

describe("A. S1 status preservation (M1, M2)", () => {
  it("a clean plan is CANONICAL, usable, and exposes plain numbers", () => {
    const m = build(box([10]));
    expect(m.status).toBe("CANONICAL");
    expect(m.usable).toBe(true);
    expect(m.reasons).toEqual([]);
    expect(m.fallbackReason).toBeNull();
    expect(m.canonicalLines).toEqual({ x: [0, 10, 20], y: [0, 10] });
    for (const c of [...m.x.coordinates, ...m.y.coordinates]) {
      expect(c.status).toBe("CANONICAL");
      expect(c.ambiguity).toBeNull();
      expect(c.safeForCanonicalUse).toBe(true);
    }
    expect(m.grid).toMatchObject({
      xLines: 3,
      yLines: 2,
      columns: 2,
      rows: 1,
      cells: 2,
    });
  });

  it("an UNRESOLVED cluster stays flagged and the model is AMBIGUOUS", () => {
    const m = build(box([9.99, 10, 10.01])); // [0.01, 0.02] chain: UNRESOLVED
    const c = m.x.coordinates.find((k) => k.members.includes(10))!;
    expect(c.status).toBe("UNRESOLVED");
    expect(c.ambiguity).toMatchObject({ kind: "UNRESOLVED" });
    expect(c.safeForCanonicalUse).toBe(false);
    expect(m.status).toBe("AMBIGUOUS");
    expect(m.usable).toBe(false);
    expect(m.fallbackReason).toEqual({
      code: "UNRESOLVED_CLUSTER",
      axis: "x",
      count: 1,
    });
    expect(m.canonicalLines).toBeNull();
    expect(m.ambiguousClusters).toHaveLength(1);
    expect(m.safeCandidateOf("x", 10)).toBeUndefined();
    // S2b-0 plan-wide policy: even an unrelated CLEAN cluster is not handed out by an unusable
    // model. Its own flag still says it is clean; the diagnostic accessor still reads it.
    expect(m.safeCandidateOf("x", 0)).toBeUndefined();
    expect(m.unsafeCandidateOf("x", 0)).toBe(0);
    expect(m.x.coordinates.find((c) => c.unsafeCandidate === 0)).toMatchObject({
      safeForCanonicalUse: true,
    });
  });

  it("SPLIT clusters stay flagged", () => {
    const m = build(box([10, 10.008, 10.016, 10.024]));
    const split = m.x.coordinates.filter((c) => c.status === "SPLIT");
    expect(split.length).toBeGreaterThan(1);
    for (const c of split) {
      expect(c.ambiguity!.kind).toBe("SPLIT");
      expect(c.safeForCanonicalUse).toBe(false);
    }
    expect(m.status).toBe("AMBIGUOUS");
    expect(m.reasons.find((r) => r.code === "SPLIT_CLUSTER")).toEqual({
      code: "SPLIT_CLUSTER",
      axis: "x",
      count: 1,
    });
    for (const c of split)
      for (const v of c.members)
        expect(m.safeCandidateOf("x", v)).toBeUndefined();
  });

  it("no numeric path leaks a flagged coordinate (randomized)", () => {
    const r = rng(1);
    let flagged = 0;
    for (let t = 0; t < 400; t++) {
      const m = build(randomPlan(r, [0.002, 0.006, 0.0075, 0.012][t % 4]));
      for (const c of [...m.x.coordinates, ...m.y.coordinates]) {
        if (c.safeForCanonicalUse) {
          expect(c.status).toBe("CANONICAL");
          expect(c.ambiguity).toBeNull();
        } else {
          flagged++;
          for (const v of c.members)
            expect(m.safeCandidateOf(c.axis, v)).toBeUndefined();
        }
      }
      if (m.usable) {
        expect(m.canonicalLines!.x).toEqual(
          m.x.coordinates.map((c) => c.unsafeCandidate),
        );
        expect(m.x.coordinates.every((c) => c.safeForCanonicalUse)).toBe(true);
        expect(m.y.coordinates.every((c) => c.safeForCanonicalUse)).toBe(true);
      } else {
        expect(m.canonicalLines).toBeNull();
        expect(m.fallbackReason).not.toBeNull();
      }
      expect(m.ambiguousClusters.every((c) => c.status !== "CANONICAL")).toBe(
        true,
      );
    }
    expect(flagged).toBeGreaterThan(100);
  });

  it("`ambiguity` is null iff the status is CANONICAL, and ids are S1's geometric ids", () => {
    const r = rng(2);
    for (let t = 0; t < 200; t++) {
      const m = build(randomPlan(r, 0.01));
      for (const a of [m.x, m.y])
        a.coordinates.forEach((c, i) => {
          expect(c.id).toBe(i);
          expect(c.ambiguity === null).toBe(c.status === "CANONICAL");
          if (i > 0) expect(c.min).toBeGreaterThan(a.coordinates[i - 1].max);
        });
    }
  });
});

describe("B. suspicious close pairs", () => {
  const model = (gap: number, base = 10) => build(box([base, base + gap]));
  const outcome = (m: CoordinateModel) => ({
    status: m.status,
    pairs: m.x.closePairs.map((p) => p.state),
    xLines: m.grid.xLines,
  });

  it("classifies two interior walls by gap (numbers only, no physical claim)", () => {
    // S1 tolerance 0.01 (inclusive), close-pair threshold 0.02 (inclusive).
    expect(outcome(model(0.005))).toEqual({
      status: "CANONICAL",
      pairs: [],
      xLines: 3,
    }); // merged by S1
    expect(outcome(model(0.01))).toEqual({
      status: "CANONICAL",
      pairs: [],
      xLines: 3,
    }); // exactly tolerance: merged
    expect(outcome(model(0.015))).toEqual({
      status: "AMBIGUOUS",
      pairs: ["SUSPICIOUS"],
      xLines: 4,
    });
    expect(outcome(model(0.02))).toEqual({
      status: "AMBIGUOUS",
      pairs: ["SUSPICIOUS"],
      xLines: 4,
    }); // inclusive
    expect(outcome(model(0.05))).toEqual({
      status: "CANONICAL",
      pairs: [],
      xLines: 4,
    });
    expect(outcome(model(0.25))).toEqual({
      status: "CANONICAL",
      pairs: [],
      xLines: 4,
    });
  });

  it("a suspicious pair keeps both clusters, their values, separation and provenance", () => {
    const m = build(box([10, 10.015]));
    expect(m.x.coordinates.map((c) => c.unsafeCandidate)).toEqual([
      0, 10, 10.015, 20,
    ]);
    const p = m.suspiciousClosePairs[0];
    expect(p).toMatchObject({
      axis: "x",
      lowerId: 1,
      upperId: 2,
      state: "SUSPICIOUS",
    });
    expect(p.gapFt).toBeCloseTo(0.015, 12);
    expect(p.lowerUnsafeCandidate).toBe(10);
    expect(p.upperUnsafeCandidate).toBe(10.015);
    expect(p.lowerEdge).toMatchObject({
      value: 10,
      segIndex: 4,
      role: "ALIGNED_MID",
    });
    expect(p.upperEdge).toMatchObject({ value: 10.015, segIndex: 5 });
    expect(m.x.coordinates[1].safeForCanonicalUse).toBe(false);
    expect(m.x.coordinates[2].safeForCanonicalUse).toBe(false);
    expect(m.x.coordinates[0].safeForCanonicalUse).toBe(true); // unrelated clusters stay safe
    expect(m.fallbackReason).toEqual({
      code: "SUSPICIOUS_CLOSE_PAIR",
      axis: "x",
      count: 1,
    });
    expect(m.canonicalLines).toBeNull();
  });

  it("the close-pair threshold is configurable but never merges and must be >= tolerance", () => {
    const wide = build(box([10, 10.03]), { closePairThresholdFt: 0.05 });
    expect(wide.status).toBe("AMBIGUOUS");
    expect(wide.x.coordinates).toHaveLength(4); // still two separate clusters
    const narrow = build(box([10, 10.015]), { closePairThresholdFt: 0.012 });
    expect(narrow.status).toBe("CANONICAL");
    expect(() => build(box(), { closePairThresholdFt: 0.005 })).toThrow(
      RangeError,
    );
    expect(() => build(box(), { closePairThresholdFt: NaN })).toThrow(
      RangeError,
    );
    expect(build(box()).options.closePairThresholdFt).toBe(0.02);
    expect(
      build(box(), { canon: { maxDiameterFt: 0.03 } }).options
        .closePairThresholdFt,
    ).toBe(0.03);
  });

  it("one noisy wall and two genuine walls get the identical classification", () => {
    const noisy = build(box([51.7149, 51.7264]).map((s) => s)); // one wall, +/-0.0075 jitter, gap 0.0115
    const genuine = build(box([51.7149, 51.7264])); // two real walls 0.0115 apart: same numbers
    expect(geometry(noisy)).toEqual(geometry(genuine));
    expect(noisy.status).toBe("AMBIGUOUS");
    const members = noisy.x.coordinates.flatMap((c) => c.members);
    expect(members).toContain(51.7149);
    expect(members).toContain(51.7264);
    expect(
      noisy.x.coordinates.filter((c) => c.status === "CANONICAL").length,
    ).toBe(noisy.x.coordinates.length);
  });

  it("a double-line wall cavity: 0.05 apart is two trusted lines; 0.01 apart with a bridge is UNRESOLVED", () => {
    expect(build(box([9.975, 10.025])).status).toBe("CANONICAL");
    expect(build(box([9.975, 10.025])).x.coordinates).toHaveLength(4);
    const bridged = build(box([9.99, 10, 10.01]));
    expect(bridged.status).toBe("AMBIGUOUS");
    expect(bridged.reasons.map((r) => r.code)).toContain("UNRESOLVED_CLUSTER");
  });

  it("three or more nearby lines produce one pair per adjacent gap", () => {
    const m = build(box([10, 10.015, 10.03, 10.045]));
    expect(m.x.closePairs.map((p) => [p.lowerId, p.upperId])).toEqual([
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
    expect(m.fallbackReason!.count).toBe(3);
    expect(
      m.x.coordinates.slice(1, 5).every((c) => !c.safeForCanonicalUse),
    ).toBe(true);
  });

  it("pieces of one ambiguous component are not repeated as close pairs", () => {
    const m = build(box([10, 10.008, 10.016, 10.024]));
    expect(m.x.closePairs).toHaveLength(0); // explained by the SPLIT status
    expect(m.status).toBe("AMBIGUOUS");
  });

  it("is unchanged by positive and negative translation", () => {
    for (const gap of [0.005, 0.01, 0.015, 0.02, 0.05, 0.25])
      for (const off of [-1e5, -1234.5678, -3.3, 0, 7.25, 98765.4321]) {
        const a = outcome(build(shift(box([10, 10 + gap]), 0, 0)));
        const b = outcome(build(shift(box([10, 10 + gap]), off, -off / 3)));
        expect(b).toEqual(a);
      }
  });

  it("is unchanged by input shuffle and endpoint reversal", () => {
    const r = rng(5);
    for (const gap of [0.005, 0.015, 0.02, 0.05]) {
      const base = box([10, 10 + gap]);
      const g = geometry(build(base));
      expect(geometry(build(reversed(base)))).toEqual(g);
      for (let i = 0; i < 20; i++)
        expect(geometry(build(reversed(shuffled(base, r))))).toEqual(g);
    }
  });
});

describe("C. near-axis band-end exemption", () => {
  const tilt = (x: number, off = 0.0175, y0 = 0, y1 = 10) =>
    S(x, y0, x + off, y1);
  const near = (m: CoordinateModel) =>
    m.x.closePairs.map((p) => [p.lowerId, p.upperId, p.state] as const);

  it("one accepted near-axis segment: its two band ends are exempt, visibly", () => {
    const segs = [...box(), tilt(12)]; // offset 0.0175 ft over 10 ft (0.1 degrees)
    const m = build(segs);
    expect(m.status).toBe("CANONICAL");
    expect(m.usable).toBe(true);
    expect(m.bandExemptions).toHaveLength(1);
    expect(m.bandExemptions[0]).toMatchObject({
      state: "EXEMPT_BAND_END",
      axis: "x",
      bandSegIndices: [4],
    });
    expect(m.suspiciousClosePairs).toHaveLength(0);
    expect(m.canonicalLines!.x).toEqual([0, 12, 12.0175, 20]);
    expect(m.x.coordinates[1].sources[0]).toMatchObject({
      role: "BAND_END",
      segIndex: 4,
      endpoint: 0,
    });
    expect(m.x.coordinates[2].sources[0]).toMatchObject({
      role: "BAND_END",
      segIndex: 4,
      endpoint: 1,
    });
  });

  it("without a near-axis wall the same coordinates are suspicious (the exemption is not blanket)", () => {
    const m = build([...box(), V(12, 0, 10), V(12.0175, 0, 10)]);
    expect(m.status).toBe("AMBIGUOUS");
    expect(near(m)).toEqual([[1, 2, "SUSPICIOUS"]]);
  });

  it("two near-axis segments whose band ends are unrelated and close: only the cross pair is suspicious", () => {
    // s1 band ends 12 / 12.0175, s2 band ends 12.0375 / 12.055: gap 0.02 between s1.end and s2.start.
    const m = build([...box(), tilt(12), tilt(12.0375)]);
    expect(near(m)).toEqual([
      [1, 2, "EXEMPT_BAND_END"],
      [2, 3, "SUSPICIOUS"],
      [3, 4, "EXEMPT_BAND_END"],
    ]);
    expect(m.status).toBe("AMBIGUOUS");
    expect(m.bandExemptions.map((p) => p.bandSegIndices)).toEqual([[4], [5]]);
  });

  it("a near-axis endpoint near an ordinary wall is suspicious", () => {
    const m = build([...box(), V(12, 0, 5), tilt(12.0175, 0.0175, 0, 10)]);
    // clusters: 12 (ordinary), 12.0175 (band end 0), 12.035 (band end 1)
    expect(near(m)).toEqual([
      [1, 2, "SUSPICIOUS"],
      [2, 3, "EXEMPT_BAND_END"],
    ]);
    expect(m.status).toBe("AMBIGUOUS");
  });

  it("near-axis segments with overlapping band extents are not exempt across segments", () => {
    const m = build([...box(), tilt(12), tilt(12.005, 0.0175)]);
    // 12 and 12.005 merge (one cluster), 12.0175 and 12.0225 merge; the cluster gap is 0.0125
    expect(m.x.coordinates.map((c) => c.members)).toEqual([
      [0],
      [12, 12.005],
      [12.0175, 12.0225],
      [20],
    ]);
    expect(near(m)).toEqual([[1, 2, "SUSPICIOUS"]]);
    expect(m.status).toBe("AMBIGUOUS");
  });

  it("segment identity comes from position; omitting provenance is fine, bad provenance is unresolved", () => {
    const segs = [...box(), tilt(12)];
    expect(build(segs).status).toBe("CANONICAL");
    expect(
      build(
        segs,
        undefined,
        segs.map((_, i) => ({ entityIndex: i })),
      ).status,
    ).toBe("CANONICAL");
    // wrong length: identity cannot be trusted
    const bad = build(segs, undefined, [{ entityIndex: 0 }]);
    expect(bad.status).toBe("AMBIGUOUS");
    expect(bad.fallbackReason).toEqual({
      code: "NEAR_AXIS_EXEMPTION_UNRESOLVED",
      axis: "x",
      count: 1,
    });
    expect(bad.x.closePairs[0].state).toBe("EXEMPTION_UNRESOLVED");
    expect(bad.diagnostics).toEqual([
      { code: "SOURCE_LENGTH_MISMATCH", segIndex: null },
    ]);
    expect(bad.bandExemptions).toHaveLength(0);
    // malformed entry
    const src = segs.map((_, i) => ({
      entityIndex: i,
    })) as CoordSegmentSource[];
    src[4] = { entityIndex: -3 };
    const bad2 = build(segs, undefined, src);
    expect(bad2.status).toBe("AMBIGUOUS");
    expect(bad2.diagnostics).toEqual([
      { code: "SOURCE_ENTITY_INDEX_INVALID", segIndex: 4 },
    ]);
    // a pair that is already suspicious is never downgraded to "unresolved"
    const sus = build([...box(), V(12, 0, 10), V(12.0175, 0, 10)], undefined, [
      { entityIndex: 0 },
    ]);
    expect(sus.x.closePairs[0].state).toBe("SUSPICIOUS");
  });

  it("a genuine diagonal segment is INELIGIBLE, never silently modelled", () => {
    const m = build([...box(), S(0, 0, 5, 5)]);
    expect(m.status).toBe("INELIGIBLE");
    expect(m.fallbackReason).toEqual({
      code: "OFF_AXIS_SEGMENT",
      axis: null,
      count: 1,
    });
    expect(m.diagnostics).toEqual([{ code: "OFF_AXIS_SEGMENT", segIndex: 4 }]);
  });
});

describe("D. determinism and invariance (M3, M4, M5, M7)", () => {
  it("is identical under input order and endpoint reversal on random jittered plans", () => {
    const r = rng(7);
    for (let t = 0; t < 150; t++) {
      const plan = randomPlan(r, [0.002, 0.0055, 0.0075][t % 3]);
      const g = geometry(build(plan));
      expect(geometry(build(reversed(plan)))).toEqual(g);
      expect(geometry(build(shuffled(plan, r)))).toEqual(g);
      expect(geometry(build(reversed(shuffled(plan, r))))).toEqual(g);
    }
  });

  it("classification (not exact floats) is stable under positive and negative translation", () => {
    const r = rng(8);
    for (let t = 0; t < 120; t++) {
      const plan = randomPlan(r, [0.002, 0.0055, 0.0075][t % 3]);
      const a = build(plan);
      for (const [dx, dy] of [
        [1234.5, -987.25],
        [-250.4999, 33.333],
        [1e5 + 0.37, -1e5 - 0.25],
        [0.0049, 0.0051],
      ] as const) {
        const b = build(shift(plan, dx, dy));
        expect(b.status).toBe(a.status);
        expect(b.reasons).toEqual(a.reasons);
        expect(b.grid.xLines).toBe(a.grid.xLines);
        expect(b.x.coordinates.map((c) => c.status)).toEqual(
          a.x.coordinates.map((c) => c.status),
        );
        b.x.coordinates.forEach((c, i) =>
          expect(
            Math.abs(
              c.unsafeCandidate - (a.x.coordinates[i].unsafeCandidate + dx),
            ),
          ).toBeLessThan(1e-6),
        );
      }
    }
  });

  it("mirroring (reflection) keeps the classification of non-SPLIT input", () => {
    const r = rng(9);
    for (let t = 0; t < 150; t++) {
      const plan = randomPlan(r, [0.002, 0.0075][t % 2]);
      const a = build(plan);
      if (a.reasons.some((x) => x.code === "SPLIT_CLUSTER")) continue; // recorded S1 limitation L1
      const m = build(
        plan.map((s) => ({ x1: -s.x1, y1: s.y1, x2: -s.x2, y2: s.y2 })),
      );
      expect(m.status).toBe(a.status);
      expect(m.x.coordinates.map((c) => c.status)).toEqual(
        [...a.x.coordinates].reverse().map((c) => c.status),
      );
      expect(m.x.closePairs.map((p) => p.state)).toEqual(
        [...a.x.closePairs].reverse().map((p) => p.state),
      );
    }
  });

  it("duplicate source values add provenance but no weight", () => {
    const base = box([10, 10.004]);
    const dup = [
      ...base,
      V(10, 0, 10),
      V(10, 0, 10),
      V(10.004, 0, 10),
      H(0, 0, 20),
    ];
    const a = build(base),
      b = build(dup);
    expect(b.x.coordinates.map((c) => c.unsafeCandidate)).toEqual(
      a.x.coordinates.map((c) => c.unsafeCandidate),
    );
    expect(b.x.coordinates[1].sources.length).toBeGreaterThan(
      a.x.coordinates[1].sources.length,
    );
    expect(b.x.coordinates[1].members).toEqual(a.x.coordinates[1].members);
  });

  it("repeated calls are deep-equal, the input is not modified, and the result is frozen", () => {
    const segs = Object.freeze(
      box([10, 10.015]).map((s) => Object.freeze({ ...s })),
    );
    const a = build(segs);
    const b = build(segs);
    expect(geometry(a)).toEqual(geometry(b));
    expect(Object.isFrozen(a)).toBe(true);
    expect(Object.isFrozen(a.x.coordinates)).toBe(true);
    expect(Object.isFrozen(a.x.coordinates[0])).toBe(true);
    expect(Object.isFrozen(a.x.coordinates[0].sources)).toBe(true);
    expect(Object.isFrozen(a.suspiciousClosePairs[0])).toBe(true);
    expect(Object.isFrozen(a.grid)).toBe(true);
    expect(() => {
      (a.x.coordinates as unknown as { id: number }[])[0].id = 9;
    }).toThrow();
  });

  it("geometric ids are the ascending order of cluster minimum, whatever the input order", () => {
    const base = box([14, 6, 10]);
    for (const segs of [base, [...base].reverse(), shuffled(base, rng(3))]) {
      const m = build(segs);
      expect(m.x.coordinates.map((c) => [c.id, c.unsafeCandidate])).toEqual([
        [0, 0],
        [1, 6],
        [2, 10],
        [3, 14],
        [4, 20],
      ]);
    }
  });

  it("provenance records segment, endpoint, role, entity and alias info (unavailable stays null)", () => {
    const segs = [...box(), S(5, 0, 5.0175, 10)];
    const m = build(segs, undefined, [
      { entityIndex: 11, aliasRawIndices: [3, 4] },
      undefined,
      undefined,
      undefined,
      { entityIndex: 40 },
    ]);
    const first = m.y.coordinates[0].sources.find((s) => s.segIndex === 0)!;
    expect(first).toMatchObject({
      entityIndex: 11,
      aliasRawIndices: [3, 4],
      role: "ALIGNED_MID",
      endpoint: "MID",
    });
    const none = m.y.coordinates
      .flatMap((c) => c.sources)
      .find((s) => s.segIndex === 1)!;
    expect(none.entityIndex).toBeNull();
    expect(none.aliasRawIndices).toBeNull();
    const band = m.x.coordinates
      .flatMap((c) => c.sources)
      .filter((s) => s.segIndex === 4);
    expect(band.map((s) => [s.endpoint, s.role, s.entityIndex])).toEqual([
      [0, "BAND_END", 40],
      [1, "BAND_END", 40],
    ]);
  });

  it("large magnitudes keep the classification", () => {
    for (const off of [1e5, -1e5, 1e6, -1e6, 1e8]) {
      const clean = build(shift(box([10, 10.05]), off, -off));
      expect(clean.status).toBe("CANONICAL");
      const close = build(shift(box([10, 10.015]), off, -off));
      expect(close.status).toBe("AMBIGUOUS");
      expect(close.reasons[0].code).toBe("SUSPICIOUS_CLOSE_PAIR");
    }
  });

  it("floating-point threshold boundaries: exact-threshold gaps hold for moderate offsets", () => {
    for (let i = 0; i < 300; i++) {
      const t = (i - 150) * 7.3331 + 0.00031 * i;
      expect(build(shift(box([10, 10.01]), t, -t)).x.coordinates).toHaveLength(
        3,
      ); // gap == tolerance: merged
      expect(build(shift(box([10, 10.02]), t, -t)).status).toBe("AMBIGUOUS"); // gap == threshold: suspicious
    }
  });

  it("REPRESENTATIONAL LIMIT: at 1e9 ft exact thresholds are not exactly reproducible, but the model fails closed", () => {
    // Doubles near 1e9 are about 1.2e-7 apart, far coarser than the 1e-9 tie epsilon, so a 0.01
    // gap may round to 0.01000001. We do not promise invariance here; we promise the model is
    // deterministic and never reports a usable model with a close pair.
    for (const off of [1e9, 1e9 + 0.37, -1e9 - 0.11]) {
      const m = build(shift(box([10, 10.01]), off, -off));
      expect(geometry(build(shift(box([10, 10.01]), off, -off)))).toEqual(
        geometry(m),
      );
      if (m.x.coordinates.length > 3) {
        expect(m.usable).toBe(false);
        expect(m.x.closePairs.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("invalid input and eligibility", () => {
  it("non-finite coordinates are reported with provenance, never dropped silently", () => {
    const segs = [...box([10]), S(Number.NaN, 0, 5, 10), V(7, 0, Infinity)];
    const m = build(
      segs,
      undefined,
      segs.map((_, i) => ({ entityIndex: 100 + i })),
    );
    expect(m.status).toBe("INVALID");
    expect(m.usable).toBe(false);
    expect(m.fallbackReason).toEqual({
      code: "NON_FINITE_COORDINATE",
      axis: null,
      count: 2,
    });
    expect(
      m.invalidCoordinates.map((v) => [
        v.axis,
        v.segIndex,
        v.endpoint,
        v.entityIndex,
      ]),
    ).toEqual([
      ["x", 5, 0, 105],
      ["y", 6, 1, 106],
    ]);
    expect(Number.isNaN(m.invalidCoordinates[0].value)).toBe(true);
    expect(m.invalidCoordinates[1].value).toBe(Infinity);
    expect(m.canonicalLines).toBeNull();
  });

  it("fails closed on context", () => {
    const segs = box([10]);
    const reason = (ctx: CoordinateModelContext | undefined) =>
      buildCoordinateModel(segs, ctx).fallbackReason?.code;
    expect(reason(undefined)).toBe("CONTEXT_MISSING");
    expect(reason({ mode: "A", unitTrusted: true })).toBe("NOT_MODE_B");
    expect(reason({ mode: "B", unitTrusted: false })).toBe("UNTRUSTED_UNIT");
    expect(
      reason({ mode: "B", unitTrusted: undefined as unknown as boolean }),
    ).toBe("UNTRUSTED_UNIT");
    const both = buildCoordinateModel(segs, { mode: "A", unitTrusted: false });
    expect(both.reasons.map((r) => r.code)).toEqual([
      "NOT_MODE_B",
      "UNTRUSTED_UNIT",
    ]);
    expect(both.status).toBe("INELIGIBLE");
    expect(both.canonicalLines).toBeNull();
    expect(both.x.coordinates).toHaveLength(0);
  });

  it("status precedence: INELIGIBLE > INVALID > TOO_LARGE > AMBIGUOUS", () => {
    const tooBigAndAmbiguous = build(
      [
        ...box([10, 10.015]),
        ...Array.from({ length: 30 }, (_, i) => V(1 + i, 0, 10)),
      ],
      {
        maxCells: 5,
      },
    );
    expect(tooBigAndAmbiguous.status).toBe("TOO_LARGE");
    expect(tooBigAndAmbiguous.reasons.map((r) => r.code)).toEqual([
      "GRID_TOO_LARGE",
      "SUSPICIOUS_CLOSE_PAIR",
    ]);
    const invalidToo = build([...box([10, 10.015]), V(NaN, 0, 1)]);
    expect(invalidToo.status).toBe("INVALID");
  });

  it("RESOLUTION_LIMITED makes the model AMBIGUOUS", () => {
    const m = build(shift(box([10]), 1e13, 1e13));
    expect(m.reasons.map((r) => r.code)).toContain("RESOLUTION_LIMITED");
    expect(m.usable).toBe(false);
  });

  it("empty input is INELIGIBLE (NO_SEGMENTS) with an empty grid", () => {
    const m = build([]);
    expect(m.status).toBe("INELIGIBLE");
    expect(m.fallbackReason!.code).toBe("NO_SEGMENTS");
    expect(m.grid).toMatchObject({
      xLines: 0,
      yLines: 0,
      cells: 0,
      exceedsLimit: false,
    });
  });
});

describe("E. grid-size safety", () => {
  it("canonicalGridSize basics", () => {
    expect(canonicalGridSize(0, 0)).toMatchObject({
      columns: 0,
      rows: 0,
      cells: 0,
      exceedsLimit: false,
    });
    expect(canonicalGridSize(1, 5)).toMatchObject({
      columns: 0,
      rows: 4,
      cells: 0,
    });
    expect(canonicalGridSize(3, 2)).toMatchObject({
      columns: 2,
      rows: 1,
      cells: 2,
    });
    expect(canonicalGridSize(251, 401)).toMatchObject({
      cells: 100_000,
      exceedsLimit: false,
      limit: 100_000,
    });
    expect(canonicalGridSize(251, 402)).toMatchObject({
      cells: 100_250,
      exceedsLimit: true,
    });
    expect(canonicalGridSize(12, 9092).cells).toBe(100_001);
    expect(canonicalGridSize(12, 9092).exceedsLimit).toBe(true);
  });

  it("invalid counts and integer overflow are rejected without throwing", () => {
    for (const bad of [Number.NaN, -1, 1.5, Infinity, 2 ** 53]) {
      const g = canonicalGridSize(bad, 10);
      expect(g.cells).toBe(Infinity);
      expect(g.exceedsLimit).toBe(true);
    }
    const huge = canonicalGridSize(2 ** 40, 2 ** 40);
    expect(huge.cells).toBe(Infinity);
    expect(huge.exceedsLimit).toBe(true);
    expect(canonicalGridSize(2 ** 26 + 1, 2 ** 26 + 1).exceedsLimit).toBe(true);
  });

  const lattice = (xs: number, ys: number): CoordSeg[] => [
    ...Array.from({ length: xs }, (_, i) => V(i, 0, ys - 1)),
    ...Array.from({ length: ys }, (_, j) => H(j, 0, xs - 1)),
  ];

  it("exactly 100,000 cells is usable; 100,001 is TOO_LARGE", () => {
    const ok = build(lattice(251, 401));
    expect(ok.grid).toMatchObject({ cells: 100_000, exceedsLimit: false });
    expect(ok.status).toBe("CANONICAL");
    expect(ok.usable).toBe(true);
    const over = build(lattice(12, 9092));
    expect(over.grid).toMatchObject({
      xLines: 12,
      yLines: 9092,
      cells: 100_001,
      exceedsLimit: true,
    });
    expect(over.status).toBe("TOO_LARGE");
    expect(over.fallbackReason).toEqual({
      code: "GRID_TOO_LARGE",
      axis: null,
      count: 1,
    });
    expect(over.canonicalLines).toBeNull();
    expect(MAX_ROOM_GRID_CELLS).toBe(100_000);
  });

  it("a very large grid is classified from line counts alone", () => {
    const m = build(lattice(3000, 3000));
    expect(m.grid.cells).toBe(2999 * 2999);
    expect(m.status).toBe("TOO_LARGE");
  });

  it("one-line axes and tiny grids", () => {
    const one = build([V(5, 0, 10)]); // one x line, two y lines
    expect(one.grid).toMatchObject({
      xLines: 1,
      yLines: 2,
      columns: 0,
      cells: 0,
    });
    expect(one.status).toBe("CANONICAL"); // usable coordinates; no rooms can exist, which is not ambiguity
    expect(one.canonicalLines).toEqual({ x: [5], y: [0, 10] });
  });

  it("the size is decided before anything could be allocated: the module contains no grid allocation", () => {
    const src = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "room-grid-coordinates.ts"),
      "utf8",
    )
      .split("\n")
      .filter((l) => !l.trim().startsWith("//"))
      .join("\n");
    expect(src).not.toMatch(
      /Uint8Array|Int32Array|Float64Array|new Array\(|\.fill\(/,
    );
  });

  it("canonical line counts did not exceed key() counts in any sampled case (empirical, NOT a proof)", () => {
    const r = rng(11);
    let worst = -Infinity;
    for (const mag of [0, 1e3, 1e5, 1e7, 1e9, 1e11])
      for (let t = 0; t < 3000; t++) {
        const base = mag * (r() * 2 - 1);
        const k = Math.floor((base / 0.01) % 1e6);
        const n = 2 + Math.floor(r() * 6);
        const vals = Array.from({ length: n }, (_, i) =>
          t % 2
            ? base + i * (0.0100001 + r() * 1e-6)
            : (k + 0.5 + (r() * 2 - 1) * 1e-4) * 0.01 +
              i * (0.0100001 + r() * 1e-6),
        );
        worst = Math.max(
          worst,
          canonicalizeAxis(vals).clusters.length - new Set(vals.map(key)).size,
        );
      }
    expect(worst).toBeLessThanOrEqual(0);
  });
});

describe("F. no production use", () => {
  it("nothing outside this module's own test imports room-grid-coordinates", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const root = join(here, "..", "..", "..");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (
          name === "node_modules" ||
          name === "dist" ||
          name === ".git" ||
          name === ".next"
        )
          continue;
        const p = join(dir, name);
        const st = statSync(p);
        if (st.isDirectory()) walk(p);
        else if (
          /\.(ts|tsx|js|mjs|cjs)$/.test(name) &&
          !p.endsWith("room-grid-coordinates.ts") &&
          !p.endsWith("room-grid-coordinates.test.ts") &&
          !p.endsWith("room-grid-coordinates.s2b0.test.ts") &&
          // S2b-1a: the pure shadow module and its tests. They are not imported by any
          // production file (room-grid-shadow.test.ts asserts that separately).
          !p.endsWith("room-grid-shadow.ts") &&
          !p.endsWith("room-grid-shadow.test.ts")
        )
          if (readFileSync(p, "utf8").includes("room-grid-coordinates"))
            hits.push(p);
      }
    };
    for (const d of ["packages", "apps"]) {
      try {
        walk(join(root, d));
      } catch {
        /* the directory may not exist */
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("options", () => {
  it("rejects invalid S1 and size options (caller bugs), never input problems", () => {
    expect(() => build(box(), { maxCells: 0 })).toThrow(RangeError);
    expect(() => build(box(), { canon: { toleranceFt: -1 } })).toThrow(
      RangeError,
    );
    expect(build(box(), { maxCells: 1 }).status).toBe("CANONICAL"); // 1 x 1 = 1 cell is within a limit of 1
    expect(build(box([10]), { maxCells: 1 }).status).toBe("TOO_LARGE");
  });
});

// ---------------------------------------------------------------------------------------------
// G. Regression tests added by the S2a independent pre-commit audit. Each one pins a guarantee
// that a deliberate mutation of the module (named in the title) previously left unnoticed.
// ---------------------------------------------------------------------------------------------
describe("G. audit regression tests", () => {
  it("N2: an ambiguous cluster beside a SEPARATE canonical neighbour makes the neighbour unsafe", () => {
    const m = build(box([10, 10.01, 10.02, 10.035]));
    expect(m.reasons.map((r) => r.code)).toContain("SUSPICIOUS_CLOSE_PAIR");
    const nb = m.x.coordinates.find((c) => c.members.includes(10.035))!;
    expect(nb.status).toBe("CANONICAL");
    expect(nb.safeForCanonicalUse).toBe(false);
    expect(m.safeCandidateOf("x", 10.035)).toBeUndefined();
  });

  it("N3: INVALID takes precedence over TOO_LARGE, and both reasons are kept", () => {
    const m = build([...box([1, 2, 3, 4, 5]), V(Number.NaN, 0, 1)], {
      maxCells: 3,
    });
    expect(m.reasons.map((r) => r.code)).toEqual(
      expect.arrayContaining(["NON_FINITE_COORDINATE", "GRID_TOO_LARGE"]),
    );
    expect(m.status).toBe("INVALID");
    expect(m.fallbackReason?.code).toBe("NON_FINITE_COORDINATE");
    expect(m.usable).toBe(false);
  });

  it("N3c: INELIGIBLE takes precedence over INVALID (off-axis segment plus NaN)", () => {
    const m = build([...box(), S(0, 0, 5, 5), V(Number.NaN, 0, 1)]);
    expect(m.reasons.map((r) => r.code)).toEqual(
      expect.arrayContaining(["OFF_AXIS_SEGMENT", "NON_FINITE_COORDINATE"]),
    );
    expect(m.status).toBe("INELIGIBLE");
    expect(m.usable).toBe(false);
  });

  it("N10: fallbackReason is the FIRST reason when several apply", () => {
    const m = build([...box([1, 2, 3, 4, 5]), V(Number.NaN, 0, 1)], {
      maxCells: 3,
    });
    expect(m.reasons.length).toBeGreaterThan(1);
    expect(m.fallbackReason).toBe(m.reasons[0]);
  });

  it("N5: only the band axis of a near-axis segment carries BAND_END", () => {
    const m = build([...box(), S(12, 0, 12.0175, 10)]);
    const roles = (axis: "x" | "y") =>
      m[axis].coordinates
        .flatMap((c) => c.sources)
        .filter((s) => s.segIndex === 4)
        .map((s) => s.role);
    expect(roles("x")).toEqual(["BAND_END", "BAND_END"]);
    expect(roles("y")).toEqual(["ENDPOINT", "ENDPOINT"]);
  });

  it("N6: a span of exactly 0.01 ft is NOT collapsed into an aligned midpoint", () => {
    // 0.01 - 0 is exactly 0.01 in floating point (unlike 5.01 - 5), so this is the boundary.
    const m = build([...box(), S(0, 0, 0.01, 10)]);
    const xs = m.x.coordinates
      .flatMap((c) => c.sources)
      .filter((s) => s.segIndex === 4);
    expect(xs).toHaveLength(2);
    expect(xs.map((s) => s.role)).not.toContain("ALIGNED_MID");
  });

  it("N8: an aligned segment contributes its midpoint, whatever its endpoint direction", () => {
    const valueOf = (m: CoordinateModel) =>
      m.x.coordinates.find((c) => c.sources.some((s) => s.segIndex === 4))!
        .unsafeCandidate;
    const forward = build([...box(), S(5, 0, 5.006, 10)]);
    const backward = build([...box(), S(5.006, 10, 5, 0)]);
    expect(valueOf(forward)).toBeCloseTo(5.003, 12);
    expect(valueOf(backward)).toBe(valueOf(forward));
  });

  it("N9: a gap exactly equal to the threshold plus the tie epsilon is still a close pair", () => {
    const t = 0.02 + 1e-9; // closePairThresholdFt (0.02) + tieEpsilonFt (1e-9), same expression
    const m = build(box([t]));
    const pair = m.x.closePairs.find((p) => p.gapFt === t);
    expect(pair?.state).toBe("SUSPICIOUS");
    expect(m.status).toBe("AMBIGUOUS");
  });

  it("N4: a tiny ORDINARY wall is not given a near-axis band exemption", () => {
    const m = build([...box(), H(5, 6, 6.015)]);
    expect(m.x.closePairs.map((p) => p.state)).toEqual(["SUSPICIOUS"]);
    expect(m.bandExemptions).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------
// H. Deep immutability (audit condition 2). Every array and object the model exposes is frozen,
// including each invalidCoordinates and diagnostics ENTRY.
// ---------------------------------------------------------------------------------------------
describe("H. deep immutability", () => {
  /** Paths of every non-frozen object reachable from `root`. */
  function unfrozenPaths(root: unknown): string[] {
    const out: string[] = [];
    const seen = new Set<unknown>();
    const walk = (o: unknown, path: string) => {
      if (o === null || (typeof o !== "object" && typeof o !== "function"))
        return;
      if (seen.has(o)) return;
      seen.add(o);
      if (typeof o === "object" && !Object.isFrozen(o)) out.push(path);
      for (const k of Object.keys(o as object))
        walk((o as Record<string, unknown>)[k], `${path}.${k}`);
    };
    walk(root, "model");
    return out;
  }

  // NaN, off-axis and a near-axis wall together: every kind of exposed collection is populated.
  const populated = () =>
    build([
      ...box([10, 10.015]),
      S(12, 0, 12.0175, 10),
      S(0, 0, 5, 5),
      V(Number.NaN, 0, 1),
      H(4, Number.POSITIVE_INFINITY, 3),
    ]);

  it("freezes the invalidCoordinates and diagnostics arrays AND each entry", () => {
    const m = populated();
    expect(m.invalidCoordinates.length).toBeGreaterThan(0);
    expect(m.diagnostics.length).toBeGreaterThan(0);
    expect(Object.isFrozen(m.invalidCoordinates)).toBe(true);
    expect(Object.isFrozen(m.diagnostics)).toBe(true);
    for (const e of m.invalidCoordinates) expect(Object.isFrozen(e)).toBe(true);
    for (const e of m.diagnostics) expect(Object.isFrozen(e)).toBe(true);
  });

  it("rejects every mutation of an entry and leaves the model unchanged", () => {
    const m = populated();
    const before = JSON.stringify([m.invalidCoordinates, m.diagnostics]);
    const inv = m.invalidCoordinates[0] as unknown as Record<string, unknown>;
    const diag = m.diagnostics[0] as unknown as Record<string, unknown>;
    expect(() => (inv.value = 5)).toThrow(TypeError);
    expect(() => (inv.segIndex = 99)).toThrow(TypeError);
    expect(() => delete inv.axis).toThrow(TypeError);
    expect(() => (inv.extra = 1)).toThrow(TypeError);
    expect(() => (diag.code = "X")).toThrow(TypeError);
    expect(() => (diag.segIndex = 99)).toThrow(TypeError);
    expect(() => delete diag.code).toThrow(TypeError);
    expect(() => (diag.extra = 1)).toThrow(TypeError);
    expect(() =>
      (m.invalidCoordinates as unknown as unknown[]).push({}),
    ).toThrow(TypeError);
    expect(() => (m.diagnostics as unknown as unknown[]).pop()).toThrow(
      TypeError,
    );
    expect(JSON.stringify([m.invalidCoordinates, m.diagnostics])).toBe(before);
  });

  it("freezes the (empty) arrays when there is nothing to report", () => {
    const m = build(box());
    expect(m.invalidCoordinates).toHaveLength(0);
    expect(m.diagnostics).toHaveLength(0);
    expect(Object.isFrozen(m.invalidCoordinates)).toBe(true);
    expect(Object.isFrozen(m.diagnostics)).toBe(true);
    expect(() =>
      (m.invalidCoordinates as unknown as unknown[]).push({}),
    ).toThrow(TypeError);
    const ineligible = buildCoordinateModel(box(), {
      mode: "A",
      unitTrusted: true,
    });
    expect(ineligible.invalidCoordinates).toHaveLength(0);
    expect(Object.isFrozen(ineligible.invalidCoordinates)).toBe(true);
    expect(Object.isFrozen(ineligible.diagnostics)).toBe(true);
  });

  it("keeps the public data and ordering of both arrays unchanged", () => {
    const m = build([...box(), S(0, 0, 5, 5), V(Number.NaN, 0, 1)]);
    expect(m.invalidCoordinates).toEqual([
      {
        axis: "x",
        value: Number.NaN,
        segIndex: 5,
        endpoint: 0,
        entityIndex: null,
      },
      {
        axis: "x",
        value: Number.NaN,
        segIndex: 5,
        endpoint: 1,
        entityIndex: null,
      },
    ]);
    expect(m.diagnostics).toEqual([{ code: "OFF_AXIS_SEGMENT", segIndex: 4 }]);
  });

  it("exposes no shared mutable object: two builds of one input share no entry", () => {
    const segs = [...box(), V(Number.NaN, 0, 1), S(0, 0, 5, 5)];
    const a = build(segs);
    const b = build(segs);
    expect(a.invalidCoordinates[0]).not.toBe(b.invalidCoordinates[0]);
    expect(a.diagnostics[0]).not.toBe(b.diagnostics[0]);
    expect(a.invalidCoordinates[0]).toEqual(b.invalidCoordinates[0]);
  });

  it("leaves NOTHING reachable from the model mutable (whole-model walk)", () => {
    const src = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        entityIndex: i,
        aliasRawIndices: [i + 10],
      }));
    const plans: CoordinateModel[] = [
      populated(),
      build([...box(), S(12, 0, 12.0175, 10)], undefined, src(5)),
      build(box([10, 10.01, 10.02])),
      build(box([10, 10.008, 10.016, 10.024, 10.036])),
      buildCoordinateModel(box(), { mode: "A", unitTrusted: true }),
      build([]),
    ];
    for (const m of plans) expect(unfrozenPaths(m)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
// I. Explicit malformed-input validation (audit condition 3).
// ---------------------------------------------------------------------------------------------
describe("I. malformed input", () => {
  const asSegs = (v: unknown) => v as unknown as readonly CoordSeg[];
  const asSources = (v: unknown) =>
    v as unknown as readonly (CoordSegmentSource | undefined)[];

  it("a missing or non-array `segs` throws a TypeError that names the argument", () => {
    for (const bad of [undefined, null, {}, "segs", 5, { length: 3 }])
      expect(() => buildCoordinateModel(asSegs(bad), CTX)).toThrow(TypeError);
    expect(() => buildCoordinateModel(asSegs(undefined), CTX)).toThrow(
      /segs must be an array, received undefined/,
    );
    expect(() => buildCoordinateModel(asSegs(null), CTX)).toThrow(
      /segs must be an array, received null/,
    );
  });

  it("a non-object `segs[i]` throws a TypeError naming its index (null, undefined, number, hole)", () => {
    const withBad = (bad: unknown) => [...box(), bad, V(5, 0, 10)];
    expect(() => build(asSegs(withBad(null)))).toThrow(
      /segs\[4\] must be an object .* received null/,
    );
    expect(() => build(asSegs(withBad(undefined)))).toThrow(
      /segs\[4\] .* received undefined/,
    );
    expect(() => build(asSegs(withBad(7)))).toThrow(
      /segs\[4\] .* received number/,
    );
    const sparse: unknown[] = [...box()];
    sparse[6] = V(5, 0, 10); // indices 4 and 5 are holes
    expect(() => build(asSegs(sparse))).toThrow(/segs\[4\]/);
  });

  it("validates `segs` before eligibility, so a malformed array never reads as INELIGIBLE", () => {
    expect(() =>
      buildCoordinateModel(asSegs([null]), { mode: "A", unitTrusted: false }),
    ).toThrow(/segs\[0\]/);
    expect(() => buildCoordinateModel(asSegs(null), undefined)).toThrow(
      /segs must be an array/,
    );
  });

  it("a segment OBJECT with bad coordinates is reported, not thrown, and is never usable", () => {
    for (const bad of [
      { x1: 1 },
      { x1: "5", y1: 0, x2: "5", y2: 10 },
      { x1: null, y1: 0, x2: 5, y2: 10 },
      {},
    ]) {
      const m = build([...box(), bad as unknown as CoordSeg]);
      expect(m.status).toBe("INVALID");
      expect(m.usable).toBe(false);
      expect(m.canonicalLines).toBeNull();
      expect(m.invalidCoordinates.length).toBeGreaterThan(0);
    }
  });

  describe("malformed `sources` is reported and never becomes a trusted exemption", () => {
    const near = () => [...box(), S(12, 0, 12.0175, 10)];
    const good = () =>
      Array.from(
        { length: 5 },
        (_, i) => ({ entityIndex: i }) as CoordSegmentSource,
      );

    it("control: valid provenance and entirely omitted sources stay trusted (EXEMPT_BAND_END)", () => {
      const valid = build(near(), undefined, good());
      expect(valid.status).toBe("CANONICAL");
      expect(valid.bandExemptions).toHaveLength(1);
      expect(valid.diagnostics).toHaveLength(0);
      const omitted = build(near());
      expect(omitted.status).toBe("CANONICAL");
      expect(omitted.x.closePairs.map((p) => p.state)).toEqual([
        "EXEMPT_BAND_END",
      ]);
      expect(omitted.bandExemptions).toHaveLength(1);
      expect(omitted.diagnostics).toHaveLength(0);
      expect(omitted.usable).toBe(true);
    });

    /** Asserts the near-axis exemption was refused because identity is untrusted. */
    const expectUnresolved = (m: CoordinateModel) => {
      expect(m.x.closePairs.map((p) => p.state)).toEqual([
        "EXEMPTION_UNRESOLVED",
      ]);
      expect(m.bandExemptions).toHaveLength(0);
      expect(m.suspiciousClosePairs).toHaveLength(1);
      expect(m.reasons.map((r) => r.code)).toContain(
        "NEAR_AXIS_EXEMPTION_UNRESOLVED",
      );
      expect(m.status).toBe("AMBIGUOUS");
      expect(m.usable).toBe(false);
      expect(m.canonicalLines).toBeNull();
      expect(m.fallbackReason).not.toBeNull();
    };

    it("an explicit `undefined` entry is malformed, like null: SOURCE_ENTRY_INVALID and no band exemption", () => {
      const src: (CoordSegmentSource | undefined)[] = good();
      src[4] = undefined; // the near-axis segment itself
      const m = build(near(), undefined, src);
      expect(m.diagnostics).toEqual([
        { code: "SOURCE_ENTRY_INVALID", segIndex: 4 },
      ]);
      expectUnresolved(m);
    });

    it("an `undefined` entry anywhere untrusts the whole array (it is not the near-axis segment's entry)", () => {
      const src: (CoordSegmentSource | undefined)[] = good();
      src[0] = undefined;
      const m = build(near(), undefined, src);
      expect(m.diagnostics).toEqual([
        { code: "SOURCE_ENTRY_INVALID", segIndex: 0 },
      ]);
      expectUnresolved(m);
    });

    it("an array of only `undefined` entries is malformed, one diagnostic per entry", () => {
      const m = build(
        near(),
        undefined,
        Array.from({ length: 5 }, () => undefined),
      );
      expect(m.diagnostics.map((d) => [d.code, d.segIndex])).toEqual(
        [0, 1, 2, 3, 4].map((i) => ["SOURCE_ENTRY_INVALID", i]),
      );
      expectUnresolved(m);
    });

    it("a hole in a sparse `sources` array is an invalid entry, not skipped", () => {
      const src = good();
      delete src[4]; // length stays 5; index 4 is now a hole
      expect(4 in src).toBe(false);
      expect(src).toHaveLength(5);
      const m = build(near(), undefined, src);
      expect(m.diagnostics).toEqual([
        { code: "SOURCE_ENTRY_INVALID", segIndex: 4 },
      ]);
      expectUnresolved(m);
    });

    it("a hole elsewhere, and a wholly sparse array, are also invalid entries", () => {
      const first = good();
      delete first[0];
      const m1 = build(near(), undefined, first);
      expect(m1.diagnostics).toEqual([
        { code: "SOURCE_ENTRY_INVALID", segIndex: 0 },
      ]);
      expectUnresolved(m1);
      const m2 = build(near(), undefined, new Array(5));
      expect(m2.diagnostics.map((d) => d.segIndex)).toEqual([0, 1, 2, 3, 4]);
      expect(
        m2.diagnostics.every((d) => d.code === "SOURCE_ENTRY_INVALID"),
      ).toBe(true);
      expectUnresolved(m2);
    });

    it("`undefined` entries and holes on a plan with no band exemption are reported without changing the geometry", () => {
      const src: (CoordSegmentSource | undefined)[] = Array.from(
        { length: 4 },
        (_, i) => ({ entityIndex: i }),
      );
      src[1] = undefined;
      delete src[3];
      const m = build(box(), undefined, src);
      expect(m.diagnostics).toEqual([
        { code: "SOURCE_ENTRY_INVALID", segIndex: 1 },
        { code: "SOURCE_ENTRY_INVALID", segIndex: 3 },
      ]);
      expect(m.status).toBe("CANONICAL");
      expect(geometry(m)).toEqual(geometry(build(box())));
    });

    for (const [label, badEntry] of [
      ["null", null],
      ["a number", 3],
      ["a string", "e1"],
      ["an array", [1]],
    ] as const) {
      it(`a ${label} entry is not discarded: identity is untrusted and the exemption is unresolved`, () => {
        const src: unknown[] = good();
        src[4] = badEntry;
        const m = build(near(), undefined, asSources(src));
        expect(m.diagnostics).toContainEqual({
          code: "SOURCE_ENTRY_INVALID",
          segIndex: 4,
        });
        expect(m.x.closePairs.map((p) => p.state)).toEqual([
          "EXEMPTION_UNRESOLVED",
        ]);
        expect(m.bandExemptions).toHaveLength(0);
        expect(m.status).toBe("AMBIGUOUS");
        expect(m.reasons.map((r) => r.code)).toContain(
          "NEAR_AXIS_EXEMPTION_UNRESOLVED",
        );
        expect(m.usable).toBe(false);
        expect(m.canonicalLines).toBeNull();
        expect(m.fallbackReason).not.toBeNull();
      });
    }

    it("a null entry on a plan with no band exemption is reported without changing the geometry", () => {
      const src: unknown[] = Array.from({ length: 4 }, (_, i) => ({
        entityIndex: i,
      }));
      src[0] = null;
      const m = build(box(), undefined, asSources(src));
      expect(m.diagnostics).toEqual([
        { code: "SOURCE_ENTRY_INVALID", segIndex: 0 },
      ]);
      expect(geometry(m)).toEqual(geometry(build(box())));
    });

    it("a non-array or wrong-length `sources` stays SOURCE_LENGTH_MISMATCH (existing contract)", () => {
      for (const bad of [null, {}, "s", [], good().slice(1)]) {
        const m = build(near(), undefined, asSources(bad));
        expect(m.diagnostics).toContainEqual({
          code: "SOURCE_LENGTH_MISMATCH",
          segIndex: null,
        });
        expect(m.x.closePairs.map((p) => p.state)).toEqual([
          "EXEMPTION_UNRESOLVED",
        ]);
        expect(m.usable).toBe(false);
      }
    });

    it("invalid entity index and alias list stay untrusted (existing contract)", () => {
      const a = good();
      (a[4] as { entityIndex: unknown }).entityIndex = "1";
      expect(build(near(), undefined, a).x.closePairs[0].state).toBe(
        "EXEMPTION_UNRESOLVED",
      );
      const b = good();
      (b[4] as { aliasRawIndices: unknown }).aliasRawIndices = [-1];
      expect(build(near(), undefined, b).x.closePairs[0].state).toBe(
        "EXEMPTION_UNRESOLVED",
      );
    });
  });

  describe("idOf / safeCandidateOf validate the axis argument", () => {
    const models: [string, CoordinateModel][] = [
      ["usable", build(box([10]))],
      ["ambiguous", build(box([10, 10.015]))],
      [
        "ineligible",
        buildCoordinateModel(box(), { mode: "A", unitTrusted: true }),
      ],
      ["empty", build([])],
    ];
    for (const [label, m] of models) {
      it(`${label} model: an axis other than "x"/"y" throws a TypeError naming the argument`, () => {
        for (const bad of ["z", "X", "", undefined, null, 0, {}]) {
          expect(() => m.idOf(bad as never, 0)).toThrow(TypeError);
          expect(() => m.safeCandidateOf(bad as never, 0)).toThrow(TypeError);
        }
        expect(() => m.idOf("z" as never, 0)).toThrow(
          /idOf: axis must be "x" or "y", received "z"/,
        );
        expect(() => m.safeCandidateOf("z" as never, 0)).toThrow(
          /safeCandidateOf: axis must be "x" or "y", received "z"/,
        );
      });
      it(`${label} model: a valid axis with an unknown or non-finite value returns undefined`, () => {
        for (const v of [3.14159, Number.NaN, Number.POSITIVE_INFINITY]) {
          expect(m.idOf("x", v)).toBeUndefined();
          expect(m.safeCandidateOf("y", v)).toBeUndefined();
        }
      });
    }
    it("valid axes still resolve ids and safe candidates", () => {
      const m = build(box([10]));
      expect(m.idOf("x", 10)).toBe(1);
      expect(m.safeCandidateOf("x", 10)).toBe(10);
      expect(m.idOf("y", 0)).toBe(0);
    });
  });
});
