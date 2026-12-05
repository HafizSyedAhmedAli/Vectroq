// packages/cad-parser/src/axis-canon.ts
//
// Stage 3c-2c S1: a pure, isolated primitive for building canonical grid lines on ONE
// axis. NOTHING in the parser imports this module yet (see axis-canon.test.ts); it exists
// so the primitive can be specified and tested before any production path depends on it.
//
// WHY: the room grid snaps coordinates to an absolute 0.01 ft lattice (`key` in
// room-grid.ts), so whether two nearly equal coordinates become one grid line depends on
// where the drawing sits relative to that lattice. This module decides it from the
// DIFFERENCES between coordinates only, so a translated drawing gets the same lines.
//
// PROVISIONAL: the 0.01 ft link tolerance and the 0.02 ft diameter cap come from the
// Stage 3c-2c investigation on synthetic fixtures and two real mm plans. They are NOT
// validated against real architectural drawings. They are explicit options, never
// constants baked into the algorithm.
//
// WHAT A CLUSTER STATUS MEANS (the ambiguity contract)
//   Coordinates alone can never prove that two nearby values are one physical line or two:
//   a wall drawn 0.01 ft from another is, in numbers, the same as one wall with 0.01 ft of
//   noise. So the module never claims physical truth. It reports what the NUMBERS support:
//
//   CANONICAL   Every pair of members is within toleranceFt (diameter <= tolerance). The
//               members are one line BY DEFINITION OF THE TOLERANCE. This is a statement about
//               the numbers, not about the drawing; two walls exactly toleranceFt apart are
//               CANONICAL and the module cannot tell them from one noisy wall (limitation L3).
//   UNRESOLVED  The members are chained together by links of at most toleranceFt, but NOT every
//               pair is within it (tolerance < diameter <= maxDiameterFt). It is returned as ONE
//               merged cluster because splitting it would be an arbitrary guess, but it is
//               FLAGGED: it may be one noisy line or two distinct lines. [0, 0.01, 0.02] is this.
//   SPLIT       The linked chain is wider than maxDiameterFt, so it cannot be one line at the
//               configured bound. It is cut deterministically (greedy from the minimum); each
//               piece is within the tolerance, but WHERE it was cut is arbitrary, so every
//               piece is FLAGGED.
//   `ambiguity` is null if and only if the status is CANONICAL. A consumer that only wants
//   confident lines must filter on `status === "CANONICAL"` (or check `allCanonical`); there
//   is no path by which a flagged cluster looks like an ordinary one.
//
// ALGORITHM (input values are the numbers of ONE axis, any order, duplicates allowed)
//   1. Non-finite values are reported in `invalid` and excluded. -0 is treated as 0.
//   2. The distinct finite values are sorted ascending.
//   3. Single-link components: consecutive values whose gap is <= toleranceFt + tieEpsilonFt
//      are one component.
//   4. Each component is classified by its diameter (max - min):
//        <= tolerance (+ epsilon)        -> one CANONICAL cluster
//        <= maxDiameterFt (+ epsilon)    -> one UNRESOLVED cluster
//        >  maxDiameterFt (+ epsilon)    -> re-split greedily from its smallest value (a piece
//                                           takes every value within tolerance of its first
//                                           value) into SPLIT clusters
//   5. A cluster's representative is the mean of its DISTINCT values (so repeating a
//      coordinate does not move a line), computed as min + sum(v - min) / n for precision.
//   6. Cluster ids are 0..n-1 in ascending order of cluster minimum.
//
// GUARANTEES (each one is exercised by a property test in axis-canon.test.ts)
//   G1 Order independence: the result depends only on the SET of finite values, so any
//      permutation of the input, and reversing a segment, gives identical `lines`, ids,
//      members, statuses and representatives. (`inputIndices` names input positions, so it
//      permutes.)
//   G2 Translation invariance: adding the same offset to every value gives the same
//      partition, statuses and representatives plus that offset, up to floating-point
//      rounding of the offset. Only differences between values are ever compared. The one
//      exception is a gap or diameter within a few ulps of a threshold, where rounding of the
//      offset can flip a comparison; tieEpsilonFt makes an exact-threshold value land on the
//      inclusive side for the tested offsets.
//   G3 Diameter bound: every cluster has diameter <= maxDiameterFt + tieEpsilonFt; CANONICAL and
//      SPLIT clusters have diameter <= toleranceFt + tieEpsilonFt.
//   G4 No unflagged chain: a cluster whose members are not all pairwise within toleranceFt is
//      never CANONICAL (CANONICAL implies diameter <= tolerance, by construction and by
//      property test). This replaces the earlier, weaker claim about separation.
//   G5 Numeric gap between components: two adjacent clusters that come from different linked
//      components are more than toleranceFt + tieEpsilonFt apart. This says nothing about
//      physical walls. Adjacent SPLIT pieces of one component may be closer.
//   G6 Conditional non-linking: IF every value is within r of one of two lines D apart (an
//      ASSUMED noise bound the module cannot verify) AND D - 2r > toleranceFt + tieEpsilonFt,
//      THEN no component, hence no cluster, contains values from both lines. If the assumption
//      fails, or D - 2r <= tolerance, there is no such guarantee (see L3).
//   G7 Provenance: ids are contiguous and ascending, `members` ascend, `inputIndices` ascend,
//      and every finite input index appears in exactly one cluster.
//
// KNOWN LIMITATIONS (recorded, not hidden; each has a test that asserts the actual behavior)
//   L1 Reflection symmetry holds for CANONICAL and UNRESOLVED input. SPLIT is greedy from the
//      minimum, so mirroring a SPLIT component can give a different partition (both are flagged).
//   L2 UNRESOLVED clusters can merge distinct lines up to maxDiameterFt apart when a bridging
//      coordinate exists. They are returned merged and flagged, never as CANONICAL.
//   L3 Irreducible: if all values of a group are within the tolerance, the module reports
//      CANONICAL even if they came from two lines exactly D = toleranceFt (+ noise) apart.
//      Two lines 0.02 ft apart with +/-0.005 ft noise can land here (0.005 and 0.015). Numbers
//      alone cannot separate that from one noisy line.
//   L4 Beyond about 1e12 ft the doubles cannot resolve the tolerance; `resolutionLimited`
//      says so.

/** Explicit, provisional options. See the header: none of these values is validated. */
export interface AxisCanonOptions {
  /** ft. Two values closer than this (inclusive) are linked. PROVISIONAL. */
  toleranceFt: number;
  /** ft. A linked component wider than this is ambiguous and re-split. PROVISIONAL. */
  maxDiameterFt: number;
  /** ft. Added to both comparisons so an exact-tolerance gap survives float rounding. */
  tieEpsilonFt: number;
}

/** PROVISIONAL defaults taken from the 3c-2c investigation; callers may override each. */
export const AXIS_CANON_DEFAULTS: Readonly<AxisCanonOptions> = Object.freeze({
  toleranceFt: 0.01,
  maxDiameterFt: 0.02,
  tieEpsilonFt: 1e-9,
});

/** CANONICAL, UNRESOLVED or SPLIT: see "WHAT A CLUSTER STATUS MEANS" above. */
export type AxisClusterStatus = "CANONICAL" | "UNRESOLVED" | "SPLIT";

export interface AxisAmbiguity {
  /** Why the cluster is flagged. Never "CANONICAL". */
  kind: "UNRESOLVED" | "SPLIT";
  /** Component number (0.. in ascending order) among flagged components only. */
  componentId: number;
  /** Diameter of the whole linked component (before any split). */
  componentDiameter: number;
  /** Distinct values in the whole linked component. */
  componentValues: number;
}

export interface AxisCluster {
  /** 0..n-1, ascending with the cluster minimum. Also the index into `lines`. */
  readonly id: number;
  /** Canonical coordinate: mean of the distinct member values. */
  readonly representative: number;
  readonly min: number;
  readonly max: number;
  /** max - min. */
  readonly diameter: number;
  /** Distinct member values, ascending. */
  readonly members: readonly number[];
  /** Positions in the input array of every value (duplicates included), ascending. */
  readonly inputIndices: readonly number[];
  /** CANONICAL only when every pair of members is within toleranceFt. */
  readonly status: AxisClusterStatus;
  /** null if and only if status is CANONICAL. */
  readonly ambiguity: AxisAmbiguity | null;
}

/** True only for a cluster the numbers support as one line (all members pairwise within tolerance). */
export const isCanonical = (c: AxisCluster): boolean =>
  c.status === "CANONICAL";

export interface InvalidAxisValue {
  readonly index: number;
  readonly value: number;
}

export interface AxisCanonicalization {
  readonly options: Readonly<AxisCanonOptions>;
  /** Representatives, ascending; `lines[id]` is the canonical coordinate of cluster `id`. */
  readonly lines: readonly number[];
  readonly clusters: readonly AxisCluster[];
  /** Components merged into one UNRESOLVED cluster (tolerance < diameter <= maxDiameterFt). */
  readonly unresolvedComponents: number;
  /** Components wider than maxDiameterFt that were cut into SPLIT clusters. */
  readonly splitComponents: number;
  /** unresolvedComponents + splitComponents: how many places a consumer must not trust blindly. */
  readonly ambiguousComponents: number;
  /** True when every cluster is CANONICAL (no UNRESOLVED or SPLIT cluster). Invalid values are separate. */
  readonly allCanonical: boolean;
  /** Non-finite inputs, excluded from every cluster. */
  readonly invalid: readonly InvalidAxisValue[];
  /** True when the largest magnitude is too big for doubles to resolve toleranceFt reliably. */
  readonly resolutionLimited: boolean;
  /** Cluster id of an input value, or undefined for a value that was not in the input. */
  idOf(value: number): number | undefined;
  /** Canonical coordinate of an input value, or undefined for a value that was not in the input. */
  representativeOf(value: number): number | undefined;
}

function resolveOptions(
  opts: Partial<AxisCanonOptions> | undefined,
): Readonly<AxisCanonOptions> {
  const o = { ...AXIS_CANON_DEFAULTS, ...opts };
  const bad = (n: string, v: number) =>
    new RangeError(`${n} must be a finite number >= 0, received ${String(v)}`);
  if (!Number.isFinite(o.toleranceFt) || o.toleranceFt < 0)
    throw bad("toleranceFt", o.toleranceFt);
  if (!Number.isFinite(o.maxDiameterFt) || o.maxDiameterFt < 0)
    throw bad("maxDiameterFt", o.maxDiameterFt);
  if (!Number.isFinite(o.tieEpsilonFt) || o.tieEpsilonFt < 0)
    throw bad("tieEpsilonFt", o.tieEpsilonFt);
  if (o.maxDiameterFt < o.toleranceFt)
    throw new RangeError(
      `maxDiameterFt (${o.maxDiameterFt}) must be >= toleranceFt (${o.toleranceFt})`,
    );
  return Object.freeze(o);
}

/** Collapses -0 to 0 so both are one Map key and one value. */
const norm = (v: number): number => (v === 0 ? 0 : v);

/** Mean of ascending distinct values, computed from differences to keep precision at large magnitude. */
function meanOf(sorted: readonly number[]): number {
  const base = sorted[0];
  let sum = 0;
  for (const v of sorted) sum += v - base;
  return base + sum / sorted.length;
}

/**
 * Builds the canonical lines of one axis. Pure: never mutates `values`, returns frozen
 * data, and the result depends only on the set of finite values and `opts`.
 * Throws RangeError for invalid options; invalid VALUES are reported, never thrown.
 */
export function canonicalizeAxis(
  values: readonly number[],
  opts?: Partial<AxisCanonOptions>,
): AxisCanonicalization {
  const options = resolveOptions(opts);
  const tol = options.toleranceFt + options.tieEpsilonFt;
  const cap = options.maxDiameterFt + options.tieEpsilonFt;

  const invalid: InvalidAxisValue[] = [];
  const indicesOf = new Map<number, number[]>();
  let maxAbs = 0;
  for (let i = 0; i < values.length; i++) {
    const raw = values[i];
    if (typeof raw !== "number" || !Number.isFinite(raw)) {
      invalid.push(Object.freeze({ index: i, value: raw }));
      continue;
    }
    const v = norm(raw);
    const list = indicesOf.get(v);
    if (list) list.push(i);
    else indicesOf.set(v, [i]);
    if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
  }
  const distinct = [...indicesOf.keys()].sort((a, b) => a - b);

  // Steps 3-4: components, classified by diameter; only the widest are re-split.
  const groups: { vals: number[]; amb: AxisAmbiguity | null }[] = [];
  let unresolvedComponents = 0;
  let splitComponents = 0;
  const flush = (comp: number[]) => {
    if (comp.length === 0) return;
    const diameter = comp[comp.length - 1] - comp[0];
    if (diameter <= tol) {
      groups.push({ vals: comp, amb: null });
      return;
    }
    const split = diameter > cap;
    const amb: AxisAmbiguity = {
      kind: split ? "SPLIT" : "UNRESOLVED",
      componentId: unresolvedComponents + splitComponents,
      componentDiameter: diameter,
      componentValues: comp.length,
    };
    if (split) splitComponents++;
    else unresolvedComponents++;
    if (!split) {
      groups.push({ vals: comp, amb });
      return;
    }
    let cur: number[] = [];
    for (const v of comp) {
      if (cur.length > 0 && v - cur[0] > tol) {
        groups.push({ vals: cur, amb });
        cur = [];
      }
      cur.push(v);
    }
    groups.push({ vals: cur, amb });
  };
  let comp: number[] = [];
  for (const v of distinct) {
    if (comp.length > 0 && v - comp[comp.length - 1] > tol) {
      flush(comp);
      comp = [];
    }
    comp.push(v);
  }
  flush(comp);

  const clusters: AxisCluster[] = groups.map((g, id) => {
    const members = g.vals;
    const inputIndices: number[] = [];
    for (const v of members) inputIndices.push(...indicesOf.get(v)!);
    inputIndices.sort((a, b) => a - b);
    const min = members[0];
    const max = members[members.length - 1];
    return Object.freeze({
      id,
      representative: meanOf(members),
      min,
      max,
      diameter: max - min,
      members: Object.freeze(members),
      inputIndices: Object.freeze(inputIndices),
      status: (g.amb ? g.amb.kind : "CANONICAL") as AxisClusterStatus,
      ambiguity: g.amb ? Object.freeze(g.amb) : null,
    });
  });

  const idByValue = new Map<number, number>();
  for (const c of clusters) for (const v of c.members) idByValue.set(v, c.id);
  const lines = Object.freeze(clusters.map((c) => c.representative));
  // Doubles near maxAbs are spaced 2^-52 * maxAbs apart; require the tolerance to span >= 100 of them.
  const resolutionLimited =
    maxAbs * Number.EPSILON * 100 > options.toleranceFt &&
    options.toleranceFt > 0;

  return Object.freeze({
    options,
    lines,
    clusters: Object.freeze(clusters),
    unresolvedComponents,
    splitComponents,
    ambiguousComponents: unresolvedComponents + splitComponents,
    allCanonical: unresolvedComponents + splitComponents === 0,
    invalid: Object.freeze(invalid),
    resolutionLimited,
    idOf: (value: number) =>
      typeof value === "number" ? idByValue.get(norm(value)) : undefined,
    representativeOf: (value: number) => {
      const id =
        typeof value === "number" ? idByValue.get(norm(value)) : undefined;
      return id === undefined ? undefined : lines[id];
    },
  });
}

/** Structural segment; this module deliberately imports nothing from the parser. */
export interface AxisSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The scalar values one segment contributes to an axis. Pure and reversal-safe.
 *
 * A segment whose two coordinates on `axis` differ by LESS than `alignedWithinFt` lies ON a
 * grid line of that axis (a vertical wall for x, a horizontal wall for y), so it contributes
 * ONE value, the midpoint (a + b is commutative in floating point, so reversing the segment
 * cannot change it). Every other segment contributes both endpoint coordinates.
 * `alignedWithinFt` is the legacy axis test (0.01 ft) and is PROVISIONAL like the rest.
 */
export function segmentAxisValues(
  seg: AxisSeg,
  axis: "x" | "y",
  alignedWithinFt: number = AXIS_CANON_DEFAULTS.toleranceFt,
): number[] {
  const a = axis === "x" ? seg.x1 : seg.y1;
  const b = axis === "x" ? seg.x2 : seg.y2;
  if (Math.abs(a - b) < alignedWithinFt) return [(a + b) / 2];
  return [a, b];
}

/** All values of `segs` on one axis, in input order (order is irrelevant to the result). */
export function collectAxisValues(
  segs: readonly AxisSeg[],
  axis: "x" | "y",
  alignedWithinFt?: number,
): number[] {
  const out: number[] = [];
  for (const s of segs)
    out.push(...segmentAxisValues(s, axis, alignedWithinFt));
  return out;
}
