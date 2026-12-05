// Stage 3c-2c S1: property tests for the isolated axis-canonicalization primitive.
// Nothing here touches the parser; see the guarantees G1-G7 and limitations L1-L4 in
// axis-canon.ts. Where the algorithm has a known weakness the test asserts the ACTUAL
// behavior and says so, instead of weakening the property.
import { describe, expect, it } from "vitest";
import {
  AXIS_CANON_DEFAULTS,
  canonicalizeAxis,
  collectAxisValues,
  isCanonical,
  segmentAxisValues,
  type AxisCanonicalization,
} from "./axis-canon";

const TOL = AXIS_CANON_DEFAULTS.toleranceFt; // 0.01, PROVISIONAL
const CAP = AXIS_CANON_DEFAULTS.maxDiameterFt; // 0.02, PROVISIONAL
const EPS = AXIS_CANON_DEFAULTS.tieEpsilonFt;

// Deterministic generator (no Math.random: failures must reproduce).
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

/** Random coordinate sets: some tight groups, some sparse, some near-tolerance chains. */
function randomSet(r: () => number): number[] {
  const out: number[] = [];
  const groups = 1 + Math.floor(r() * 8);
  let at = r() * 50;
  for (let g = 0; g < groups; g++) {
    const n = 1 + Math.floor(r() * 6);
    const step = r() < 0.5 ? r() * 0.012 : r() * 0.004;
    for (let k = 0; k < n; k++) out.push(at + k * step * (0.5 + r()));
    at += 0.015 + r() * (r() < 0.5 ? 0.05 : 10);
  }
  return out;
}

/** Partition fingerprint: member counts and the cluster id of each distinct sorted value. */
function structure(c: AxisCanonicalization, values: readonly number[]) {
  const distinct = [...new Set(values.filter(Number.isFinite))].sort(
    (a, b) => a - b,
  );
  return JSON.stringify({
    sizes: c.clusters.map((k) => k.members.length),
    ids: distinct.map((v) => c.idOf(v)),
    status: c.clusters.map((k) => k.status),
  });
}

describe("G2 translation invariance", () => {
  it("keeps the partition and shifts every representative by the offset, across grid phases and magnitudes", () => {
    const r = rng(1);
    let checked = 0;
    for (let trial = 0; trial < 300; trial++) {
      const base = randomSet(r);
      const ref = canonicalizeAxis(base);
      // offsets across one whole 0.01 ft lattice period (step 0.0005 ft) plus other bases
      const offsets: number[] = [];
      for (let i = 0; i < 20; i++) offsets.push(i * 0.0005 + 0.00013);
      offsets.push(1234.5671, -987.6543, 1e6 + 0.3, 5e4 - 0.00071);
      for (const t of offsets) {
        const moved = base.map((v) => v + t);
        const c = canonicalizeAxis(moved);
        expect(structure(c, moved), `trial ${trial} offset ${t}`).toBe(
          structure(ref, base),
        );
        c.lines.forEach((line, i) => {
          expect(Math.abs(line - t - ref.lines[i])).toBeLessThan(1e-7);
        });
        checked++;
      }
    }
    expect(checked).toBe(300 * 24);
  });

  it("is invariant at the lattice boundaries that break the current 0.01 ft rounding", () => {
    // 0.0049 / 0.0051 straddle a rounding boundary of the absolute lattice at some phase;
    // the canonical result must not care.
    for (let i = 0; i < 100; i++) {
      const t = i * 0.0001 + 0.00003;
      const c = canonicalizeAxis([t + 12.0, t + 12.0049, t + 12.0051, t + 40]);
      expect(c.clusters.map((k) => k.members.length)).toEqual([3, 1]);
    }
  });
});

describe("G1 order and reversal invariance", () => {
  it("any permutation of the input gives identical lines, ids, members and representatives", () => {
    const r = rng(2);
    for (let trial = 0; trial < 300; trial++) {
      const base = randomSet(r);
      const ref = canonicalizeAxis(base);
      for (let k = 0; k < 5; k++) {
        const p = shuffled(base, r);
        const c = canonicalizeAxis(p);
        expect(c.lines).toEqual(ref.lines);
        expect(
          c.clusters.map((x) => [
            x.id,
            x.members,
            x.representative,
            x.ambiguity,
          ]),
        ).toEqual(
          ref.clusters.map((x) => [
            x.id,
            x.members,
            x.representative,
            x.ambiguity,
          ]),
        );
      }
      expect(canonicalizeAxis([...base].reverse()).lines).toEqual(ref.lines);
    }
  });

  it("reversing segments, and shuffling them, changes nothing (legacy-aligned walls use the midpoint)", () => {
    const r = rng(3);
    const mk = () => {
      const segs = [];
      for (let i = 0; i < 40; i++) {
        const vertical = r() < 0.5;
        const line = Math.round(r() * 20) * 2.5 + (r() - 0.5) * 0.009; // jittered grid lines
        const a = r() * 30,
          b = a + 1 + r() * 10;
        const wob = (r() - 0.5) * 0.0099; // end-to-end skew below the 0.01 ft aligned test
        segs.push(
          vertical
            ? { x1: line, y1: a, x2: line + wob, y2: b }
            : { x1: a, y1: line, x2: b, y2: line + wob },
        );
      }
      return segs;
    };
    for (let trial = 0; trial < 100; trial++) {
      const segs = mk();
      const rev = segs.map((s) => ({ x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 }));
      const mixed = shuffled(
        segs.map((s) =>
          r() < 0.5 ? { x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1 } : s,
        ),
        r,
      );
      for (const axis of ["x", "y"] as const) {
        const ref = canonicalizeAxis(collectAxisValues(segs, axis));
        expect(canonicalizeAxis(collectAxisValues(rev, axis)).lines).toEqual(
          ref.lines,
        );
        expect(canonicalizeAxis(collectAxisValues(mixed, axis)).lines).toEqual(
          ref.lines,
        );
      }
    }
  });

  it("inputIndices permute with the input while everything else stays put", () => {
    const base = [5, 5.004, 9, 5.001];
    const c = canonicalizeAxis(base);
    const p = [9, 5.001, 5, 5.004];
    const d = canonicalizeAxis(p);
    expect(c.lines).toEqual(d.lines);
    expect(c.clusters[0].inputIndices).toEqual([0, 1, 3]);
    expect(d.clusters[0].inputIndices).toEqual([1, 2, 3]);
  });
});

describe("G3 diameter bound, G4 no unflagged chain, G5 component gap", () => {
  it("diameter bounds per status; ambiguity is null if and only if CANONICAL (G3, G4)", () => {
    const r = rng(4);
    const seen = { CANONICAL: 0, UNRESOLVED: 0, SPLIT: 0 };
    for (let trial = 0; trial < 3000; trial++) {
      // dense chains on purpose: many values spaced just under the tolerance
      const n = 1 + Math.floor(r() * 40);
      const step = r() * 0.0125;
      const vals = Array.from(
        { length: n },
        (_, k) => 3 + k * step * (0.3 + r()),
      );
      const c = canonicalizeAxis(vals);
      for (const k of c.clusters) {
        seen[k.status]++;
        expect(k.diameter).toBeLessThanOrEqual(CAP + EPS);
        expect(k.ambiguity === null).toBe(k.status === "CANONICAL");
        if (k.status === "CANONICAL") {
          // G4: every pair of members is within the tolerance
          expect(k.diameter).toBeLessThanOrEqual(TOL + EPS);
        } else if (k.status === "SPLIT") {
          expect(k.diameter).toBeLessThanOrEqual(TOL + EPS);
          expect(k.ambiguity!.kind).toBe("SPLIT");
          expect(k.ambiguity!.componentDiameter).toBeGreaterThan(CAP + EPS);
        } else {
          expect(k.diameter).toBeGreaterThan(TOL + EPS);
          expect(k.ambiguity!.kind).toBe("UNRESOLVED");
          expect(k.ambiguity!.componentDiameter).toBe(k.diameter);
        }
      }
      expect(c.allCanonical).toBe(c.clusters.every(isCanonical));
      expect(c.ambiguousComponents).toBe(
        c.unresolvedComponents + c.splitComponents,
      );
    }
    // every status was actually exercised
    expect(seen.CANONICAL).toBeGreaterThan(100);
    expect(seen.UNRESOLVED).toBeGreaterThan(100);
    expect(seen.SPLIT).toBeGreaterThan(100);
  });

  it("adjacent clusters of different components are more than the tolerance apart", () => {
    const r = rng(5);
    for (let trial = 0; trial < 1000; trial++) {
      const c = canonicalizeAxis(randomSet(r));
      for (let i = 1; i < c.clusters.length; i++) {
        const a = c.clusters[i - 1],
          b = c.clusters[i];
        const sameComponent =
          a.ambiguity &&
          b.ambiguity &&
          a.ambiguity.componentId === b.ambiguity.componentId;
        if (!sameComponent) expect(b.min - a.max).toBeGreaterThan(TOL + EPS);
      }
    }
  });

  it("honors custom options (options are explicit, not baked in)", () => {
    const vals = [0, 0.04, 0.08, 0.12];
    expect(canonicalizeAxis(vals).clusters).toHaveLength(4);
    const wide = canonicalizeAxis(vals, {
      toleranceFt: 0.05,
      maxDiameterFt: 0.2,
    });
    expect(wide.clusters).toHaveLength(1);
    expect(wide.options.toleranceFt).toBe(0.05);
    // exact mode: tolerance 0 clusters only identical values
    expect(
      canonicalizeAxis([1, 1, 1.0000001], {
        toleranceFt: 0,
        maxDiameterFt: 0,
        tieEpsilonFt: 0,
      }).clusters,
    ).toHaveLength(2);
  });
});

describe("exact threshold behavior", () => {
  it("links below and AT the tolerance, separates above it", () => {
    const sizes = (gap: number) =>
      canonicalizeAxis([0, gap]).clusters.map((k) => k.members.length);
    expect(sizes(TOL - 1e-7)).toEqual([2]);
    expect(sizes(TOL)).toEqual([2]);
    expect(sizes(TOL + 0.5 * EPS)).toEqual([2]); // inside the tie epsilon
    expect(sizes(TOL + 1e-7)).toEqual([1, 1]);
    expect(sizes(TOL + 1e-4)).toEqual([1, 1]);
  });

  it("an exact-tolerance gap stays linked under translation (the tie epsilon absorbs float noise)", () => {
    for (let i = 0; i < 200; i++) {
      const t = i * 0.00037 + 1000.00001 * (i % 7);
      expect(canonicalizeAxis([t, t + TOL]).clusters).toHaveLength(1);
      expect(canonicalizeAxis([t, t + TOL + 1e-7]).clusters).toHaveLength(2);
      expect(canonicalizeAxis([t, t + TOL - 1e-7]).clusters).toHaveLength(1);
    }
  });

  it("[0, 0.01, 0.02] is one UNRESOLVED cluster, never an ordinary one (the S1 defect)", () => {
    const c = canonicalizeAxis([0, 0.01, 0.02]);
    expect(c.clusters).toHaveLength(1);
    expect(c.clusters[0].status).toBe("UNRESOLVED");
    expect(c.clusters[0].ambiguity).toMatchObject({
      kind: "UNRESOLVED",
      componentValues: 3,
    });
    expect(c.allCanonical).toBe(false);
    expect(c.unresolvedComponents).toBe(1);
    expect(c.splitComponents).toBe(0);
  });

  it("status at, just below and just above the tolerance and the diameter cap", () => {
    const st = (vals: number[]) =>
      canonicalizeAxis(vals).clusters.map((k) => k.status);
    // diameter around the tolerance (two values)
    expect(st([0, TOL - 1e-7])).toEqual(["CANONICAL"]);
    expect(st([0, TOL])).toEqual(["CANONICAL"]);
    expect(st([0, TOL + 1e-7])).toEqual(["CANONICAL", "CANONICAL"]); // two components
    // diameter around the cap, linked by a bridge at the midpoint
    const bridged = (d: number) => st([0, d / 2, d]);
    expect(bridged(TOL)).toEqual(["CANONICAL"]);
    expect(bridged(TOL + 1e-7)).toEqual(["UNRESOLVED"]);
    expect(bridged(CAP - 1e-7)).toEqual(["UNRESOLVED"]);
    expect(bridged(CAP)).toEqual(["UNRESOLVED"]); // at the cap: still merged, flagged
    expect(bridged(CAP + 0.5 * EPS)).toEqual(["UNRESOLVED"]); // inside the tie epsilon
    // above the cap a linked chain is cut: use 4 values so every gap stays within the tolerance
    const over = st([0, (CAP + 1e-7) / 3, (2 * (CAP + 1e-7)) / 3, CAP + 1e-7]);
    expect(over.length).toBeGreaterThan(1);
    expect(over.every((x) => x === "SPLIT")).toBe(true);
    // gaps just over the tolerance are separate components
    expect(st([0, TOL + 1e-7, 2 * (TOL + 1e-7)])).toEqual([
      "CANONICAL",
      "CANONICAL",
      "CANONICAL",
    ]);
  });

  it("the thresholds survive translation (exact cap and exact tolerance stay on the inclusive side)", () => {
    for (let i = 0; i < 200; i++) {
      const t = i * 0.00037 + 1000.00001 * (i % 7);
      const c = canonicalizeAxis([t, t + 0.01, t + 0.02]);
      expect(c.clusters.map((k) => k.status)).toEqual(["UNRESOLVED"]);
      const d = canonicalizeAxis([t, t + 0.01]);
      expect(d.clusters.map((k) => k.status)).toEqual(["CANONICAL"]);
    }
  });

  it("cap boundary with a 5-value chain (every gap within the tolerance): exactly-at-cap is UNRESOLVED, above is SPLIT", () => {
    const capValue = CAP + EPS; // the exact inclusive limit, computed as the module computes it
    const chain = (d: number, off = 0) =>
      [0, d / 4, d / 2, (3 * d) / 4, d].map((v) => v + off);
    const kinds = (vals: number[]) => {
      const c = canonicalizeAxis(vals);
      return {
        n: c.clusters.length,
        st: [...new Set(c.clusters.map((k) => k.status))],
      };
    };
    // offset 0: the diameter is bit-identical to the limit, so the equality case is reachable
    const v = chain(capValue);
    expect(v[4] - v[0]).toBe(capValue);
    expect(kinds(v)).toEqual({ n: 1, st: ["UNRESOLVED"] }); // `>=` instead of `>` would SPLIT here
    expect(kinds(chain(CAP - EPS))).toEqual({ n: 1, st: ["UNRESOLVED"] });
    expect(kinds(chain(CAP))).toEqual({ n: 1, st: ["UNRESOLVED"] });
    expect(kinds(chain(CAP + 0.5 * EPS))).toEqual({ n: 1, st: ["UNRESOLVED"] });
    for (const d of [CAP + 1.5 * EPS, CAP + 2 * EPS])
      expect(kinds(chain(d)).st).toEqual(["SPLIT"]);
    // away from the exact tie, translation never changes the answer
    for (const off of [
      123.456,
      -123.456,
      1000.00001,
      -1000.00001,
      1e6 + 0.37,
      -1e6 - 0.37,
    ]) {
      expect(kinds(chain(CAP, off))).toEqual({ n: 1, st: ["UNRESOLVED"] });
      expect(kinds(chain(CAP + 0.5 * EPS, off))).toEqual({
        n: 1,
        st: ["UNRESOLVED"],
      });
      expect(kinds(chain(CAP + 2 * EPS, off)).st).toEqual(["SPLIT"]);
    }
  });

  it("a gap just over the tolerance is two components with nothing flagged", () => {
    const apart = canonicalizeAxis([0, 0.01, 0.02 + 1e-7]);
    expect(apart.clusters).toHaveLength(2);
    expect(apart.ambiguousComponents).toBe(0);
    expect(apart.allCanonical).toBe(true);
  });
});

describe("chain drift", () => {
  it("a chain of 0.008 steps is CANONICAL for 2 values, UNRESOLVED up to the cap, SPLIT beyond, and never unflagged", () => {
    for (let n = 2; n <= 30; n++) {
      const vals = Array.from({ length: n }, (_, k) => k * 0.008);
      const c = canonicalizeAxis(vals);
      const total = (n - 1) * 0.008;
      for (const k of c.clusters)
        expect(k.diameter).toBeLessThanOrEqual(CAP + EPS);
      if (total <= TOL + EPS) {
        expect(c.clusters.map((k) => k.status)).toEqual(["CANONICAL"]);
        expect(c.allCanonical).toBe(true);
      } else if (total <= CAP + EPS) {
        expect(c.clusters.map((k) => k.status)).toEqual(["UNRESOLVED"]);
        expect(c.unresolvedComponents).toBe(1);
      } else {
        expect(c.splitComponents).toBe(1);
        expect(c.clusters.every((k) => k.status === "SPLIT")).toBe(true);
        // every piece is a greedy window of at most 2 values (0.008 apart, third would be 0.016 > tol)
        expect(c.clusters.every((k) => k.members.length <= 2)).toBe(true);
        expect(c.clusters).toHaveLength(Math.ceil(n / 2));
      }
      for (const k of c.clusters)
        if (k.status === "CANONICAL")
          expect(k.diameter).toBeLessThanOrEqual(TOL + EPS);
    }
  });

  it("the representative drifts by less than the tolerance from every member (no unbounded drift)", () => {
    const vals = Array.from({ length: 200 }, (_, k) => k * 0.009);
    const c = canonicalizeAxis(vals);
    for (const k of c.clusters)
      for (const m of k.members)
        expect(Math.abs(m - k.representative)).toBeLessThanOrEqual(CAP + EPS);
  });
});

describe("close but physically distinct parallel lines", () => {
  it("lines just over the tolerance apart stay separate", () => {
    expect(
      canonicalizeAxis([0, 0.011, 0.5]).clusters.map((k) => k.members.length),
    ).toEqual([1, 1, 1]);
  });

  it("L2 (recorded): a bridging coordinate merges lines up to the cap apart, but the merge is FLAGGED", () => {
    // 0 and 0.02 may be distinct lines; the value at 0.01 bridges them.
    const c = canonicalizeAxis([0, 0.01, 0.02]);
    expect(c.clusters).toHaveLength(1);
    expect(c.idOf(0)).toBe(c.idOf(0.02));
    expect(c.clusters[0].status).toBe("UNRESOLVED");
    expect(c.allCanonical).toBe(false);
  });

  it("a linked chain wider than the cap is not merged silently: it is split and flagged", () => {
    const c = canonicalizeAxis([0, 0.01, 0.02, 0.03]);
    expect(c.splitComponents).toBe(1);
    expect(c.clusters.every((k) => k.status === "SPLIT")).toBe(true);
    expect(c.idOf(0)).not.toBe(c.idOf(0.03));
    expect(c.clusters.map((k) => k.members)).toEqual([
      [0, 0.01],
      [0.02, 0.03],
    ]);
  });

  it("values more than the tolerance apart are separate without any flag", () => {
    const c = canonicalizeAxis([0, 0.015, 0.03]);
    expect(c.clusters).toHaveLength(3);
    expect(c.ambiguousComponents).toBe(0);
  });

  it("two real walls 0.25 ft apart are never merged, however many stray values lie between", () => {
    const stray = Array.from({ length: 40 }, (_, k) => (k + 1) * 0.0059);
    const c = canonicalizeAxis([0, 0.25, ...stray.filter((s) => s < 0.2)]);
    expect(c.idOf(0)).not.toBe(c.idOf(0.25));
    for (const k of c.clusters)
      expect(k.diameter).toBeLessThanOrEqual(CAP + EPS);
    // the stray chain is wider than the cap, so it is cut and flagged, never CANONICAL
    for (const k of c.clusters)
      if (k.diameter > TOL + EPS) expect(k.status).not.toBe("CANONICAL");
    expect(c.allCanonical).toBe(false);
  });
});

describe("G6 lines 0.02 ft apart with independent +/-0.005 ft perturbations", () => {
  const D = 0.02;
  const R = 0.005;
  it("interior noise (strictly inside +/-R) never links the two lines, so nothing is even flagged", () => {
    // cross gap > D - 2R = tolerance, so single-link cannot join them (G5)
    const r = rng(6);
    for (let trial = 0; trial < 5000; trial++) {
      const n1 = 1 + Math.floor(r() * 5),
        n2 = 1 + Math.floor(r() * 5);
      const a = Array.from({ length: n1 }, () => (r() * 2 - 1) * (R - 1e-6));
      const b = Array.from(
        { length: n2 },
        () => D + (r() * 2 - 1) * (R - 1e-6),
      );
      const c = canonicalizeAxis([...a, ...b]);
      const idsA = new Set(a.map((v) => c.idOf(v)));
      const idsB = new Set(b.map((v) => c.idOf(v)));
      expect(
        [...idsA].some((i) => idsB.has(i)),
        `trial ${trial}`,
      ).toBe(false);
      expect(c.ambiguousComponents, `trial ${trial}`).toBe(0);
      expect(c.clusters, `trial ${trial}`).toHaveLength(2);
    }
  });

  it("G6: with D - 2r above the tolerance the lines are never even linked, at any noise incl. the extremes", () => {
    const D2 = D + 1e-6;
    for (const sa of [-R, 0, R])
      for (const sb of [-R, 0, R]) {
        const c = canonicalizeAxis([sa, D2 + sb]);
        expect(c.clusters).toHaveLength(2);
        expect(c.ambiguousComponents).toBe(0);
      }
  });

  it("L3 (recorded, IRREDUCIBLE): at the exact extremes (gap == tolerance) the two lines are reported CANONICAL", () => {
    // 0.005 and 0.015 are 0.01 apart: indistinguishable, in numbers, from one noisy line.
    const c = canonicalizeAxis([R, D - R]);
    expect(c.clusters).toHaveLength(1);
    expect(c.clusters[0].status).toBe("CANONICAL");
  });

  it("closed-interval +/-0.005 noise: any merge of the two lines is either flagged or wholly within the tolerance", () => {
    const r = rng(11);
    let merged = 0;
    for (let trial = 0; trial < 5000; trial++) {
      const pick = () => [-R, R, (r() * 2 - 1) * R][Math.floor(r() * 3)];
      const a = Array.from({ length: 1 + Math.floor(r() * 4) }, pick);
      const b = Array.from(
        { length: 1 + Math.floor(r() * 4) },
        () => D + pick(),
      );
      const c = canonicalizeAxis([...a, ...b]);
      for (const k of c.clusters) {
        const hasA = k.members.some((v) => v < D / 2);
        const hasB = k.members.some((v) => v > D / 2);
        if (hasA && hasB) {
          merged++;
          if (k.diameter > TOL + EPS) expect(k.status).not.toBe("CANONICAL");
          else expect(k.status).toBe("CANONICAL");
        }
      }
    }
    expect(merged).toBeGreaterThan(50);
  });
});

describe("reflection", () => {
  const mirror = (c: AxisCanonicalization) =>
    c.clusters
      .map((k) => ({
        rep: -k.representative,
        n: k.members.length,
        status: k.status,
      }))
      .reverse();
  const plain = (c: AxisCanonicalization) =>
    c.clusters.map((k) => ({
      rep: k.representative,
      n: k.members.length,
      status: k.status,
    }));

  it("unambiguous input: reflecting the axis mirrors the lines exactly (both axes are independent)", () => {
    const r = rng(7);
    let n = 0;
    for (let trial = 0; trial < 2000; trial++) {
      const base = randomSet(r);
      const c = canonicalizeAxis(base);
      if (c.ambiguousComponents > 0) continue;
      const m = canonicalizeAxis(base.map((v) => -v));
      const expected = mirror(c),
        got = plain(m);
      expect(got).toHaveLength(expected.length);
      got.forEach((g, i) => {
        expect(g.n).toBe(expected[i].n);
        expect(Math.abs(g.rep - expected[i].rep)).toBeLessThan(1e-9);
      });
      n++;
    }
    expect(n).toBeGreaterThan(500);
  });

  it("reflection of UNRESOLVED and CANONICAL input mirrors exactly, statuses included", () => {
    const r = rng(12);
    let unresolved = 0;
    for (let trial = 0; trial < 3000; trial++) {
      const base = randomSet(r);
      const c = canonicalizeAxis(base);
      if (c.splitComponents > 0) continue; // SPLIT is the recorded L1 exception
      const m = canonicalizeAxis(base.map((v) => -v));
      const expected = mirror(c),
        got = plain(m);
      expect(got).toHaveLength(expected.length);
      got.forEach((g, i) => {
        expect(g.status).toBe(expected[i].status);
        expect(g.n).toBe(expected[i].n);
        expect(Math.abs(g.rep - expected[i].rep)).toBeLessThan(1e-9);
      });
      unresolved += c.unresolvedComponents;
    }
    expect(unresolved).toBeGreaterThan(100);
    const m = canonicalizeAxis([0, 0.01, 0.02].map((v) => -v));
    expect(m.clusters.map((k) => k.status)).toEqual(["UNRESOLVED"]);
  });

  it("L1 (KNOWN LIMITATION, recorded): an ambiguous component re-splits differently when mirrored", () => {
    const base = [0, 0.008, 0.016, 0.024, 0.032];
    const c = canonicalizeAxis(base);
    const m = canonicalizeAxis(base.map((v) => -v));
    const forward = c.clusters.map((k) => k.members.length); // [2,2,1]
    const reflected = m.clusters.map((k) => k.members.length).reverse(); // mirrored back
    expect(forward).toEqual([2, 2, 1]);
    expect(reflected).toEqual([1, 2, 2]);
    expect(forward).not.toEqual(reflected); // the asymmetry is real
    // The mitigation S2 can rely on: both runs are FLAGGED, so a caller sees it.
    expect(c.splitComponents).toBe(1);
    expect(m.splitComponents).toBe(1);
    expect(c.clusters.every((k) => k.status === "SPLIT")).toBe(true);
    expect(m.clusters.every((k) => k.status === "SPLIT")).toBe(true);
  });
});

describe("large coordinate magnitudes", () => {
  it("keeps the partition at 1e6 and 1e9 ft offsets", () => {
    const base = [0, 0.004, 0.0099, 0.5, 0.5051, 7];
    const ref = structure(canonicalizeAxis(base), base);
    for (const t of [1e3, 1e6 + 0.37, 1e9, -1e9 + 0.25]) {
      const moved = base.map((v) => v + t);
      const c = canonicalizeAxis(moved);
      expect(structure(c, moved)).toBe(ref);
      expect(c.resolutionLimited).toBe(false);
    }
  });

  it("L4: reports resolutionLimited when doubles cannot resolve the tolerance", () => {
    expect(canonicalizeAxis([1e14, 1e14 + 1]).resolutionLimited).toBe(true);
    expect(canonicalizeAxis([1e9, 1e9 + 1]).resolutionLimited).toBe(false);
    expect(canonicalizeAxis([0.5, 1.5]).resolutionLimited).toBe(false);
  });
});

describe("duplicates, empty and invalid input", () => {
  it("empty input gives empty output", () => {
    const c = canonicalizeAxis([]);
    expect(c.lines).toEqual([]);
    expect(c.clusters).toEqual([]);
    expect(c.invalid).toEqual([]);
    expect(c.ambiguousComponents).toBe(0);
    expect(c.idOf(1)).toBeUndefined();
  });

  it("duplicates collapse to one member but keep all provenance, and do not move a line", () => {
    const once = canonicalizeAxis([3, 3.004]);
    const many = canonicalizeAxis([3, 3, 3, 3.004, 3.004, 3]);
    expect(many.lines).toEqual(once.lines);
    expect(many.clusters[0].members).toEqual([3, 3.004]);
    expect(many.clusters[0].inputIndices).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("-0 and 0 are the same value", () => {
    const c = canonicalizeAxis([0, -0, 0.004]);
    expect(c.clusters).toHaveLength(1);
    expect(c.clusters[0].members).toEqual([0, 0.004]);
    expect(c.idOf(-0)).toBe(c.idOf(0));
  });

  it("non-finite values are reported with their index and excluded, without disturbing the rest", () => {
    const vals = [1, Number.NaN, 1.004, Infinity, 5, -Infinity, 5.2];
    const c = canonicalizeAxis(vals);
    expect(c.invalid.map((x) => x.index)).toEqual([1, 3, 5]);
    expect(Number.isNaN(c.invalid[0].value)).toBe(true);
    expect(c.invalid[1].value).toBe(Infinity);
    expect(c.clusters.map((k) => k.members)).toEqual([[1, 1.004], [5], [5.2]]);
    expect(c.idOf(Number.NaN)).toBeUndefined();
    expect(c.idOf(Infinity)).toBeUndefined();
    const clean = canonicalizeAxis([1, 1.004, 5, 5.2]);
    expect(c.lines).toEqual(clean.lines);
  });

  it("all-invalid input behaves like empty input plus a report", () => {
    const c = canonicalizeAxis([Number.NaN, Infinity]);
    expect(c.clusters).toEqual([]);
    expect(c.invalid).toHaveLength(2);
  });

  it("non-number entries are reported as invalid, not thrown", () => {
    const c = canonicalizeAxis([
      1,
      "x" as unknown as number,
      undefined as unknown as number,
    ]);
    expect(c.invalid.map((x) => x.index)).toEqual([1, 2]);
    expect(c.clusters).toHaveLength(1);
  });

  it("rejects invalid OPTIONS loudly", () => {
    expect(() => canonicalizeAxis([1], { toleranceFt: -1 })).toThrow(
      RangeError,
    );
    expect(() => canonicalizeAxis([1], { toleranceFt: Number.NaN })).toThrow(
      RangeError,
    );
    expect(() => canonicalizeAxis([1], { maxDiameterFt: Infinity })).toThrow(
      RangeError,
    );
    expect(() => canonicalizeAxis([1], { tieEpsilonFt: -1e-9 })).toThrow(
      RangeError,
    );
    expect(() =>
      canonicalizeAxis([1], { toleranceFt: 0.05, maxDiameterFt: 0.01 }),
    ).toThrow(RangeError);
  });
});

describe("G7 deterministic provenance and ids", () => {
  it("ids are contiguous and ascending, members and inputIndices ascend, every finite index appears once", () => {
    const r = rng(8);
    for (let trial = 0; trial < 500; trial++) {
      const base = [...randomSet(r), ...randomSet(r).map((v) => v + 100)];
      const vals = shuffled([...base, base[0], base[0]], r);
      const c = canonicalizeAxis(vals);
      c.clusters.forEach((k, i) => {
        expect(k.id).toBe(i);
        expect(c.lines[i]).toBe(k.representative);
        expect([...k.members].sort((a, b) => a - b)).toEqual([...k.members]);
        expect([...k.inputIndices].sort((a, b) => a - b)).toEqual([
          ...k.inputIndices,
        ]);
        expect(k.min).toBe(k.members[0]);
        expect(k.max).toBe(k.members[k.members.length - 1]);
        if (i > 0) expect(k.min).toBeGreaterThan(c.clusters[i - 1].max);
      });
      const seen = c.clusters
        .flatMap((k) => [...k.inputIndices])
        .sort((a, b) => a - b);
      expect(seen).toEqual(vals.map((_, i) => i));
      vals.forEach((v, i) => {
        expect(c.clusters[c.idOf(v)!].inputIndices).toContain(i);
        expect(c.representativeOf(v)).toBe(c.lines[c.idOf(v)!]);
      });
    }
  });

  it("repeated calls are deep-equal (no hidden state)", () => {
    const vals = [4.001, 4, 9, 9.3, 4.02];
    const a = canonicalizeAxis(vals),
      b = canonicalizeAxis(vals);
    expect(JSON.stringify(a.clusters)).toBe(JSON.stringify(b.clusters));
  });

  it("an ambiguous component gets a stable componentId and diameter", () => {
    const vals = [0, 0.008, 0.016, 0.024, 10, 10.008, 10.016, 10.024];
    const c = canonicalizeAxis(vals);
    expect(c.ambiguousComponents).toBe(2);
    expect(c.splitComponents).toBe(2);
    expect(c.clusters.map((k) => k.ambiguity?.componentId)).toEqual([
      0, 0, 1, 1,
    ]);
    expect(c.clusters[0].ambiguity?.componentDiameter).toBeCloseTo(0.024, 12);
  });
});

describe("purity", () => {
  it("never mutates its input, and returns frozen data", () => {
    const vals = Object.freeze([3, 1, 2, 1.004]) as readonly number[];
    const snapshot = [...vals];
    const c = canonicalizeAxis(vals);
    expect([...vals]).toEqual(snapshot);
    expect(Object.isFrozen(c)).toBe(true);
    expect(Object.isFrozen(c.clusters)).toBe(true);
    expect(Object.isFrozen(c.clusters[0].members)).toBe(true);
    expect(Object.isFrozen(c.lines)).toBe(true);
  });

  it("does not mutate input segments", () => {
    const segs = Object.freeze([
      Object.freeze({ x1: 1, y1: 2, x2: 1.003, y2: 8 }),
      Object.freeze({ x1: 4, y1: 2, x2: 4, y2: 8 }),
    ]);
    expect(() => collectAxisValues(segs, "x")).not.toThrow();
    expect(segs[0].x2).toBe(1.003);
  });
});

describe("segment helpers", () => {
  it("a legacy-aligned wall contributes one midpoint value; any other segment contributes both ends", () => {
    expect(
      segmentAxisValues({ x1: 5.003, y1: 0, x2: 5.007, y2: 10 }, "x"),
    ).toEqual([5.005]);
    expect(
      segmentAxisValues({ x1: 5.007, y1: 10, x2: 5.003, y2: 0 }, "x"),
    ).toEqual([5.005]);
    expect(segmentAxisValues({ x1: 5, y1: 0, x2: 5.2, y2: 10 }, "x")).toEqual([
      5, 5.2,
    ]);
    expect(segmentAxisValues({ x1: 0, y1: 3, x2: 9, y2: 3.0049 }, "y")).toEqual(
      [3.00245],
    );
  });

  it("a segment skewed by exactly the aligned threshold is not treated as aligned (strict <, as the legacy rule)", () => {
    expect(segmentAxisValues({ x1: 0, y1: 0, x2: 0.01, y2: 5 }, "x")).toEqual([
      0, 0.01,
    ]);
  });

  it("non-finite segment coordinates flow through and are reported by canonicalizeAxis", () => {
    const vals = collectAxisValues(
      [{ x1: Number.NaN, y1: 0, x2: 1, y2: 5 }],
      "x",
    );
    expect(canonicalizeAxis(vals).invalid).toHaveLength(1);
  });
});

describe("scale smoke", () => {
  it("handles 100,000 values with every invariant intact", () => {
    const r = rng(9);
    const vals = Array.from(
      { length: 100_000 },
      () => Math.round(r() * 2000) * 0.5 + (r() - 0.5) * 0.008,
    );
    const c = canonicalizeAxis(vals);
    expect(c.clusters.length).toBeLessThanOrEqual(2001);
    for (const k of c.clusters)
      expect(k.diameter).toBeLessThanOrEqual(CAP + EPS);
    expect(c.clusters.reduce((s, k) => s + k.inputIndices.length, 0)).toBe(
      100_000,
    );
  });
});
