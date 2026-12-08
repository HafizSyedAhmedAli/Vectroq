// packages/cad-parser/src/room-grid-coordinates.ts
//
// Stage 3c-2c S2a: a PURE coordinate model for the Mode B room grid. It is NOT wired into
// anything: no parser, room-detection, BOQ or application path imports this module, and
// this stage changes no behavior.
//
// WHY A SEPARATE MODULE. axis-canon.ts (S1) clusters plain numbers. A room grid needs more:
// which segment and endpoint each number came from, whether two clusters that S1 correctly
// kept apart are still suspiciously close, whether a close pair is just the two ends of one
// near-axis wall's barrier band, and whether the resulting grid is small enough to build.
// The name sits beside room-grid.ts / axis-canon.ts because it models the grid's axes; it
// does not build a grid.
//
// THE CRITICAL RULE. A flagged cluster (UNRESOLVED / SPLIT) or a coordinate in a suspicious
// close pair is never exposed as a trusted number. Every coordinate carries its S1 status
// and its own `safeForCanonicalUse` flag; its numeric value is called `unsafeCandidate` on
// purpose (S2b-0: it was `candidate`) and is DIAGNOSTIC ONLY, as is `unsafeCandidateOf()`.
// Plain numbers to build with appear only in `canonicalLines`, which is null unless the
// WHOLE model is usable, in `safeCandidateOf()` and in `mapSegment()`/`mapSegments()`. All
// three fail closed plan-wide: an unusable model (any status but CANONICAL) yields none,
// even for a coordinate whose own cluster is clean.
//
// TWO SEPARATE QUESTIONS (kept apart on purpose)
//   1. Is this coordinate safe?   `AxisCoordinate.safeForCanonicalUse`
//   2. Can the plan use the grid?  `CoordinateModel.usable` / `.status` / `.fallbackReason`
//   A coordinate can be safe while the plan is not (a neighbouring cluster is suspicious, or
//   the grid is too large). The model never claims physical truth: coordinates alone cannot
//   tell measurement noise from two genuinely separate walls.
//
// WHAT FEEDS EACH AXIS (mirrors the existing grid, line-plan.ts gridRooms)
//   A segment whose two coordinates on an axis differ by LESS than ALIGNED_WITHIN_FT (the
//   legacy 0.01 ft axis test) lies on a grid line of that axis and contributes ONE value, the
//   midpoint (role ALIGNED_MID). Any other segment contributes both endpoints. For an
//   accepted near-axis wall (axis-gate classifyAxis NEAR_AXIS) the two coordinates on its
//   band axis are BAND_END values: they bound the wall's solid barrier band.
//
// STATUSES AND REASON CODES (structured; callers must not parse text)
//   status        usable  reasons (examples)
//   CANONICAL     yes     (none)
//   AMBIGUOUS     no      UNRESOLVED_CLUSTER, SPLIT_CLUSTER, SUSPICIOUS_CLOSE_PAIR,
//                         NEAR_AXIS_EXEMPTION_UNRESOLVED, RESOLUTION_LIMITED
//   INVALID       no      NON_FINITE_COORDINATE
//   TOO_LARGE     no      GRID_TOO_LARGE
//   INELIGIBLE    no      CONTEXT_MISSING, NOT_MODE_B, UNTRUSTED_UNIT, NO_SEGMENTS,
//                         OFF_AXIS_SEGMENT
//   Precedence when several apply: INELIGIBLE > INVALID > TOO_LARGE > AMBIGUOUS > CANONICAL.
//   `reasons` lists every code that applies; `fallbackReason` is the first one. An empty room
//   list is never a substitute for any of these.
//
// CLOSE PAIRS
//   S1 keeps clusters apart when their gap exceeds toleranceFt, but a gap only slightly above
//   it is exactly where noise and real walls cannot be told apart (one wall with +/-0.0075 ft
//   jitter can become two CANONICAL clusters 0.0115 ft apart; two walls exactly 0.01 ft apart
//   merge into one). So adjacent clusters whose gap is <= closePairThresholdFt are reported
//   as a SUSPICIOUS close pair. The threshold is PROVISIONAL; it defaults to S1's
//   maxDiameterFt (0.02 ft), must be >= toleranceFt, and is never used to merge anything.
//   Only ADJACENT clusters (sorted) are compared: if the nearest neighbour of a cluster is
//   farther than the threshold, every other cluster is too, so a sorted sweep is complete.
//   Three nearby lines give two pairs. Adjacent pieces of ONE UNRESOLVED/SPLIT component are
//   not repeated as close pairs: their ambiguity is already reported by the cluster status.
//
// NEAR-AXIS BAND-END EXEMPTION
//   The two ends of one near-axis wall's band are close by construction. A close pair is
//   EXEMPT (reported, not suspicious) only when EVERY pair of source values across the two
//   clusters that lies within the threshold is the two band ends of the SAME segment. Any
//   other nearby value (an ordinary wall, another near-axis wall, even one whose own band
//   overlaps) makes the pair suspicious. If the caller supplies segment provenance that is
//   inconsistent (wrong length, malformed entries), same-segment identity is not trusted and
//   a pair that would be exempt becomes EXEMPTION_UNRESOLVED, which makes the model AMBIGUOUS.
//   Omitting provenance is fine: identity then comes from the segment's position in `segs`.
//
// GRID SIZE
//   Computed from the canonical model's own line counts, before any grid would be allocated
//   (this module never allocates a grid). cells = (xLines - 1) * (yLines - 1), checked with
//   room-grid.ts safeCellCount against maxCells (default MAX_ROOM_GRID_CELLS).
//
// GUARANTEES (each has a test in room-grid-coordinates.test.ts)
//   M1 S1 statuses are preserved; `ambiguity` is non-null iff status is not CANONICAL.
//   M2 No flagged coordinate can be obtained as a trusted number.
//   M3 The geometric content (ids, candidates, statuses, members, close pairs) depends only on
//      the multiset of segments, not on segment order or endpoint direction. Fields that name
//      input positions (segIndex, endpoint index, source entries) necessarily follow the input.
//   M4 Cluster ids are the S1 ids (ascending cluster minimum), so they are geometric.
//   M5 Duplicate source values do not weight a candidate (S1 uses distinct values).
//   M6 Non-finite coordinates are reported with provenance, never silently dropped.
//   M7 Pure and immutable: inputs are not modified; the result is deeply frozen (every array and
//      object, including each invalidCoordinates / diagnostics entry, which are frozen copies).
//   M8 Malformed arguments fail explicitly: see buildCoordinateModel (TypeError for a non-array
//      `segs`, a non-object `segs[i]` or an invalid axis; malformed `sources` is reported and
//      never trusted).
//
// KNOWN LIMITATIONS
//   L1 All limitations of axis-canon.ts remain (L1-L4 there), including: two lines exactly
//      toleranceFt apart are CANONICAL and merged; SPLIT is not mirror-symmetric.
//   L2 Translation invariance holds except within a few ulps of a threshold.
//   L3 Cluster count <= key()-based count is NOT proven. Exactly, two clusters are separated by
//      more than toleranceFt, so in exact arithmetic their keys differ; in floating point the
//      division by 0.01 could in principle round two such values to one key at very large
//      magnitudes. No counterexample was found (randomized and boundary-targeted searches up to
//      1e11 ft, see the tests), but it is not assumed: the size guard uses this model's own
//      line counts.
//   L4 All defaults are provisional and untuned against real drawings.

import {
  AXIS_CANON_DEFAULTS,
  canonicalizeAxis,
  type AxisAmbiguity,
  type AxisCanonOptions,
  type AxisCanonicalization,
  type AxisClusterStatus,
} from "./axis-canon";
import { classifyAxis } from "./axis-gate";
import {
  EPS,
  MAX_ROOM_GRID_CELLS,
  resolveMaxRoomGridCells,
  safeCellCount,
} from "./room-grid";

/** Structural segment (same shape as line-plan Seg); declared here so the module stays standalone. */
export interface CoordSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Optional per-segment provenance, parallel to `segs`. Unavailable FIELDS are simply absent,
 * but when a `sources` array is supplied every ENTRY must be an object: an `undefined` entry or
 * a hole is malformed (SOURCE_ENTRY_INVALID, identity untrusted). To give no provenance, omit
 * `sources` altogether.
 */
export interface CoordSegmentSource {
  /** DXF entity index of the segment (or its representative). */
  entityIndex?: number;
  /** Raw indices of duplicates this segment absorbed (dedupeWithAliases), when known. */
  aliasRawIndices?: readonly number[];
}

/** Who is asking. Eligibility fails closed: anything but Mode B with a trusted unit is INELIGIBLE. */
export interface CoordinateModelContext {
  mode: "A" | "B";
  unitTrusted: boolean;
}

export interface CoordinateModelOptions {
  /** S1 options; every field is provisional and defaults to AXIS_CANON_DEFAULTS. */
  canon?: Partial<AxisCanonOptions>;
  /**
   * ft. Adjacent clusters whose gap is <= this are a close pair. PROVISIONAL. Defaults to the
   * (possibly overridden) canon.maxDiameterFt and must be >= canon.toleranceFt.
   */
  closePairThresholdFt?: number;
  /** Hard limit on grid cells. Defaults to MAX_ROOM_GRID_CELLS (100,000). */
  maxCells?: number;
}

export type CoordAxis = "x" | "y";

/** Why a source value exists. */
export type SourceRole =
  /** One of the two endpoint coordinates of a segment on this axis. */
  | "ENDPOINT"
  /** Midpoint of a segment lying on a grid line of this axis (legacy-aligned). */
  | "ALIGNED_MID"
  /** One end of an accepted near-axis wall's barrier band (pairs with the other end). */
  | "BAND_END";

/** One collected coordinate and where it came from. */
export interface AxisSource {
  readonly axis: CoordAxis;
  readonly value: number;
  /** Index of the segment in the supplied `segs` array. */
  readonly segIndex: number;
  /** 0 or 1 for an endpoint, "MID" for the midpoint of a legacy-aligned segment. */
  readonly endpoint: 0 | 1 | "MID";
  readonly role: SourceRole;
  /** DXF entity index, or null when unavailable or invalid. */
  readonly entityIndex: number | null;
  /** Absorbed duplicate raw indices, or null when unavailable or invalid. */
  readonly aliasRawIndices: readonly number[] | null;
}

/** A non-finite source value; it is reported, never silently dropped. */
export interface InvalidCoordinate {
  readonly axis: CoordAxis;
  readonly value: number;
  readonly segIndex: number;
  readonly endpoint: 0 | 1;
  readonly entityIndex: number | null;
}

/** One canonical candidate on one axis. */
export interface AxisCoordinate {
  readonly axis: CoordAxis;
  /** S1 cluster id; ascending with the cluster minimum, so it is geometric. */
  readonly id: number;
  /** S1 status. */
  readonly status: AxisClusterStatus;
  readonly ambiguity: AxisAmbiguity | null;
  /**
   * DIAGNOSTIC ONLY. The S1 representative of this cluster, present even when the cluster
   * (or the whole model) is unusable. It is named `unsafe...` so it cannot be mistaken for a
   * production coordinate: the only ways to obtain a coordinate to BUILD with are
   * `safeCandidateOf` (whole model usable AND this cluster safe) and `canonicalLines` /
   * `mapSegment` (both null / failed unless the whole model is usable).
   */
  readonly unsafeCandidate: number;
  readonly min: number;
  readonly max: number;
  readonly diameter: number;
  /** Distinct member values, ascending. */
  readonly members: readonly number[];
  /** Every source value in the cluster (duplicates kept), ordered by value, then segIndex, then endpoint. */
  readonly sources: readonly AxisSource[];
  /** CANONICAL and in no suspicious (or unresolved-exemption) close pair. */
  readonly safeForCanonicalUse: boolean;
}

export type ClosePairState =
  /** Not explained by one near-axis band: the model is AMBIGUOUS. */
  | "SUSPICIOUS"
  /** Only the two band ends of the same near-axis segment(s): reported, not suspicious. */
  | "EXEMPT_BAND_END"
  /** Would be exempt, but segment identity cannot be trusted: the model is AMBIGUOUS. */
  | "EXEMPTION_UNRESOLVED";

/** Two ADJACENT clusters of one axis that S1 kept apart but that are closer than the threshold. */
export interface CoordinateClosePair {
  readonly axis: CoordAxis;
  readonly lowerId: number;
  readonly upperId: number;
  /** upper.min - lower.max (ft). */
  readonly gapFt: number;
  /** DIAGNOSTIC ONLY (see AxisCoordinate.unsafeCandidate). */
  readonly lowerUnsafeCandidate: number;
  readonly upperUnsafeCandidate: number;
  /** The source that defines the lower side of the gap (the largest value of the lower cluster). */
  readonly lowerEdge: AxisSource;
  /** The source that defines the upper side of the gap (the smallest value of the upper cluster). */
  readonly upperEdge: AxisSource;
  readonly state: ClosePairState;
  /** For EXEMPT_BAND_END / EXEMPTION_UNRESOLVED: the segment indices whose band ends explain the pair. */
  readonly bandSegIndices: readonly number[];
}

export type CoordinateModelStatus =
  "CANONICAL" | "AMBIGUOUS" | "INVALID" | "TOO_LARGE" | "INELIGIBLE";

export type CoordinateModelReasonCode =
  | "CONTEXT_MISSING"
  | "NOT_MODE_B"
  | "UNTRUSTED_UNIT"
  | "NO_SEGMENTS"
  | "OFF_AXIS_SEGMENT"
  | "NON_FINITE_COORDINATE"
  | "GRID_TOO_LARGE"
  | "UNRESOLVED_CLUSTER"
  | "SPLIT_CLUSTER"
  | "SUSPICIOUS_CLOSE_PAIR"
  | "NEAR_AXIS_EXEMPTION_UNRESOLVED"
  | "RESOLUTION_LIMITED";

export interface CoordinateModelReason {
  readonly code: CoordinateModelReasonCode;
  /** null when the reason is not tied to one axis. */
  readonly axis: CoordAxis | null;
  /** How many clusters / pairs / segments / coordinates triggered it. */
  readonly count: number;
}

export type CoordinateDiagnosticCode =
  | "SOURCE_LENGTH_MISMATCH"
  | "SOURCE_ENTITY_INDEX_INVALID"
  | "SOURCE_ALIAS_INVALID"
  | "SOURCE_ENTRY_INVALID"
  | "OFF_AXIS_SEGMENT";

/** Input-quality notes, ordered by (code, segIndex). Never carries free text. */
export interface CoordinateDiagnostic {
  readonly code: CoordinateDiagnosticCode;
  /** Segment the note is about; null when it concerns the whole input. */
  readonly segIndex: number | null;
}

export interface CanonicalGridSize {
  /** Grid lines on the x axis (cluster count). */
  readonly xLines: number;
  readonly yLines: number;
  /** xLines - 1 intervals (0 when fewer than two lines). */
  readonly columns: number;
  readonly rows: number;
  /** columns * rows, or Infinity when the product is not a safe integer. */
  readonly cells: number;
  readonly limit: number;
  readonly exceedsLimit: boolean;
}

export interface AxisCoordinateModel {
  readonly axis: CoordAxis;
  readonly coordinates: readonly AxisCoordinate[];
  /** Clusters that are UNRESOLVED or SPLIT (a subset of `coordinates`). */
  readonly ambiguous: readonly AxisCoordinate[];
  readonly closePairs: readonly CoordinateClosePair[];
  /** True when S1 says the doubles cannot resolve the tolerance at this magnitude. */
  readonly resolutionLimited: boolean;
}

/** Why a segment could not be mapped. Structured; callers must not parse text. */
export type SegmentMappingFailureReason =
  /** The WHOLE model is not usable (plan-wide policy: no segment maps from an unusable model). */
  | "MODEL_UNUSABLE"
  /** `segIndex` is not an integer in [0, segment count). */
  | "SEGMENT_INDEX_INVALID"
  /** The segment contributed no (or an inconsistent set of) coordinates to the model. */
  | "SEGMENT_NOT_MAPPED"
  /** A coordinate of the segment has no cluster, or its cluster is not safe. */
  | "COORDINATE_NOT_SAFE"
  /** The caller supplied malformed provenance for this segment (or for the whole input). */
  | "PROVENANCE_INVALID";

export interface SegmentMappingFailure {
  readonly ok: false;
  /** The requested index when it was a valid integer, else null. */
  readonly segIndex: number | null;
  readonly reason: SegmentMappingFailureReason;
}

/** One endpoint of a mapped segment: the canonical point and the clusters it came from. */
export interface MappedEndpoint {
  /** 0 = (x1, y1), 1 = (x2, y2) of the ORIGINAL segment (direction is never normalised). */
  readonly endpoint: 0 | 1;
  readonly x: number;
  readonly y: number;
  readonly xClusterId: number;
  readonly yClusterId: number;
}

export interface SegmentMappingSuccess {
  readonly ok: true;
  /** Index into the `segs` the model was built from. */
  readonly segIndex: number;
  /** Both endpoints, canonical. A success is never partial: every coordinate is mapped. */
  readonly endpoints: readonly [MappedEndpoint, MappedEndpoint];
  /** The same two points as a segment (x1,y1 = endpoint 0; x2,y2 = endpoint 1). A new object. */
  readonly segment: CoordSeg;
  /** Why each axis' value exists: ENDPOINT, ALIGNED_MID (both endpoints share one value) or BAND_END. */
  readonly roles: { readonly x: SourceRole; readonly y: SourceRole };
  /** The model's own source entries that support this mapping (1 for ALIGNED_MID, 2 otherwise, per axis). */
  readonly sources: {
    readonly x: readonly AxisSource[];
    readonly y: readonly AxisSource[];
  };
  /** Provenance exactly as supplied; null when it was not supplied. Never invented. */
  readonly entityIndex: number | null;
  readonly aliasRawIndices: readonly number[] | null;
}

export type SegmentMapping = SegmentMappingSuccess | SegmentMappingFailure;

/** All-or-nothing mapping of every segment. The first failure (lowest index) is returned alone. */
export type SegmentMappingBatch =
  | { readonly ok: true; readonly segments: readonly SegmentMappingSuccess[] }
  | SegmentMappingFailure;

export interface CoordinateModel {
  readonly status: CoordinateModelStatus;
  /** True only when status is CANONICAL: the grid may be built from `canonicalLines`. */
  readonly usable: boolean;
  /** Every reason that applies, in a fixed order; empty when usable. */
  readonly reasons: readonly CoordinateModelReason[];
  /** The first reason, or null when usable: why a caller must fall back plan-wide. */
  readonly fallbackReason: CoordinateModelReason | null;
  readonly x: AxisCoordinateModel;
  readonly y: AxisCoordinateModel;
  /** Plain numbers: non-null ONLY when the whole model is usable. */
  readonly canonicalLines: {
    readonly x: readonly number[];
    readonly y: readonly number[];
  } | null;
  /** All ambiguous clusters of both axes (x first, then y). */
  readonly ambiguousClusters: readonly AxisCoordinate[];
  /** Close pairs that make the model AMBIGUOUS (state SUSPICIOUS or EXEMPTION_UNRESOLVED). */
  readonly suspiciousClosePairs: readonly CoordinateClosePair[];
  /** Close pairs explained by one near-axis band (state EXEMPT_BAND_END). */
  readonly bandExemptions: readonly CoordinateClosePair[];
  readonly invalidCoordinates: readonly InvalidCoordinate[];
  readonly grid: CanonicalGridSize;
  readonly diagnostics: readonly CoordinateDiagnostic[];
  readonly options: {
    readonly canon: Readonly<AxisCanonOptions>;
    readonly closePairThresholdFt: number;
    readonly maxCells: number;
  };
  /** Cluster id of a value on an axis (undefined for a value not collected). Carries no trust. Throws TypeError for an axis other than "x" / "y". */
  idOf(axis: CoordAxis, value: number): number | undefined;
  /**
   * The coordinate to BUILD with for a value, or undefined. Returns a number ONLY when (1) the
   * whole model is usable (plan-wide policy), (2) the value is one that was collected, and
   * (3) its cluster is CANONICAL and in no suspicious close pair. Undefined (the explicit
   * failure) for every other status, an unknown, non-finite or non-number value. Throws
   * TypeError for an axis other than "x" / "y".
   */
  safeCandidateOf(axis: CoordAxis, value: number): number | undefined;
  /**
   * DIAGNOSTIC ONLY: the S1 representative of the value's cluster, whatever its status and
   * whatever the model's status. Never use it as a production coordinate. Undefined for a
   * value that was not collected. Throws TypeError for an invalid axis.
   */
  unsafeCandidateOf(axis: CoordAxis, value: number): number | undefined;
  /**
   * Maps ONE input segment (by its index in the `segs` the model was built from) onto the
   * canonical coordinates. Fails, never partially succeeds: see SegmentMappingFailureReason.
   * The whole-model usability check runs first. Pure and deterministic; the returned objects
   * are frozen and never alias mutable model state. A malformed index is a failure result,
   * not an exception.
   */
  mapSegment(segIndex: number): SegmentMapping;
  /** mapSegment for every segment, all or nothing (first failure by index is returned). */
  mapSegments(): SegmentMappingBatch;
}

/** The legacy axis test of the existing grid (room-grid EPS, 0.01 ft). */
export const ALIGNED_WITHIN_FT = EPS;

const REASON_ORDER: readonly CoordinateModelReasonCode[] = [
  "CONTEXT_MISSING",
  "NOT_MODE_B",
  "UNTRUSTED_UNIT",
  "NO_SEGMENTS",
  "OFF_AXIS_SEGMENT",
  "NON_FINITE_COORDINATE",
  "GRID_TOO_LARGE",
  "UNRESOLVED_CLUSTER",
  "SPLIT_CLUSTER",
  "SUSPICIOUS_CLOSE_PAIR",
  "NEAR_AXIS_EXEMPTION_UNRESOLVED",
  "RESOLUTION_LIMITED",
];
const STATUS_OF: Readonly<
  Record<CoordinateModelReasonCode, CoordinateModelStatus>
> = {
  CONTEXT_MISSING: "INELIGIBLE",
  NOT_MODE_B: "INELIGIBLE",
  UNTRUSTED_UNIT: "INELIGIBLE",
  NO_SEGMENTS: "INELIGIBLE",
  OFF_AXIS_SEGMENT: "INELIGIBLE",
  NON_FINITE_COORDINATE: "INVALID",
  GRID_TOO_LARGE: "TOO_LARGE",
  UNRESOLVED_CLUSTER: "AMBIGUOUS",
  SPLIT_CLUSTER: "AMBIGUOUS",
  SUSPICIOUS_CLOSE_PAIR: "AMBIGUOUS",
  NEAR_AXIS_EXEMPTION_UNRESOLVED: "AMBIGUOUS",
  RESOLUTION_LIMITED: "AMBIGUOUS",
};
const STATUS_PRECEDENCE: readonly CoordinateModelStatus[] = [
  "INELIGIBLE",
  "INVALID",
  "TOO_LARGE",
  "AMBIGUOUS",
  "CANONICAL",
];

/**
 * Pure grid-size calculation from canonical line counts. columns/rows are lines - 1 (0 when
 * fewer than two lines), cells is the safe product (Infinity if it is not a safe integer or a
 * count is not a non-negative safe integer), and the limit check never throws for a count.
 * No grid is allocated by this function or by this module.
 */
export function canonicalGridSize(
  xLines: number,
  yLines: number,
  limit: number = MAX_ROOM_GRID_CELLS,
): CanonicalGridSize {
  const valid = (n: number) => Number.isSafeInteger(n) && n >= 0;
  const columns = valid(xLines) ? Math.max(0, xLines - 1) : Number.NaN;
  const rows = valid(yLines) ? Math.max(0, yLines - 1) : Number.NaN;
  const cells = safeCellCount(columns, rows);
  return Object.freeze({
    xLines,
    yLines,
    columns,
    rows,
    cells,
    limit,
    exceedsLimit: cells > limit,
  });
}

function resolveOptions(opts: CoordinateModelOptions | undefined) {
  const canon = Object.freeze({
    ...AXIS_CANON_DEFAULTS,
    ...(opts?.canon ?? {}),
  }) as Readonly<AxisCanonOptions>;
  const closePairThresholdFt =
    opts?.closePairThresholdFt ?? canon.maxDiameterFt;
  if (!Number.isFinite(closePairThresholdFt) || closePairThresholdFt < 0)
    throw new RangeError(
      `closePairThresholdFt must be a finite number >= 0, received ${String(closePairThresholdFt)}`,
    );
  if (closePairThresholdFt < canon.toleranceFt)
    throw new RangeError(
      `closePairThresholdFt (${closePairThresholdFt}) must be >= toleranceFt (${canon.toleranceFt})`,
    );
  return {
    canon,
    closePairThresholdFt,
    maxCells: resolveMaxRoomGridCells(opts?.maxCells),
  };
}

const isIndex = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0;

/** Short, safe description of a runtime value for error messages (never the value itself). */
const describeValue = (v: unknown): string =>
  v === null ? "null" : Array.isArray(v) ? "an array" : typeof v;

/**
 * Structural validation of the public arguments (caller bugs, like invalid OPTIONS): a
 * non-array `segs`, or any `segs[i]` that is not an object (null, undefined, a hole in a sparse
 * array, a number, ...), throws a TypeError naming the argument and the index. Nothing is
 * skipped or dropped. Value-level problems inside a segment object (missing, non-numeric or
 * non-finite coordinates) are NOT thrown: they are reported as NON_FINITE_COORDINATE.
 */
function assertSegments(segs: unknown): asserts segs is readonly CoordSeg[] {
  if (!Array.isArray(segs))
    throw new TypeError(
      `buildCoordinateModel: segs must be an array, received ${describeValue(segs)}`,
    );
  for (let i = 0; i < segs.length; i++) {
    const s: unknown = segs[i];
    if (typeof s !== "object" || s === null)
      throw new TypeError(
        `buildCoordinateModel: segs[${i}] must be an object with x1, y1, x2, y2, received ${describeValue(s)}`,
      );
  }
}

/** An axis argument must be exactly "x" or "y"; anything else is a caller bug. */
function assertAxis(axis: unknown, fn: string): asserts axis is CoordAxis {
  if (axis !== "x" && axis !== "y")
    throw new TypeError(
      `${fn}: axis must be "x" or "y", received ${typeof axis === "string" ? JSON.stringify(axis) : describeValue(axis)}`,
    );
}

interface Prov {
  entityIndex: number | null;
  aliasRawIndices: readonly number[] | null;
}

function provenanceFor(
  sources: readonly (CoordSegmentSource | undefined)[] | undefined,
  count: number,
  diagnostics: CoordinateDiagnostic[],
): { prov: Prov[]; identityTrusted: boolean } {
  const none: Prov = { entityIndex: null, aliasRawIndices: null };
  const prov: Prov[] = Array.from({ length: count }, () => none);
  if (sources === undefined) return { prov, identityTrusted: true };
  if (!Array.isArray(sources) || sources.length !== count) {
    diagnostics.push({ code: "SOURCE_LENGTH_MISMATCH", segIndex: null });
    return { prov, identityTrusted: false };
  }
  let trusted = true;
  // An indexed loop, not forEach: forEach skips the holes of a sparse array.
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i];
    // Once `sources` is supplied, EVERY entry must be an object. An explicit `undefined`, a
    // hole, null, a number, a string or an array is malformed: it is never skipped and never
    // read as "no provenance". It makes segment identity untrusted, exactly like an invalid
    // entity index or alias list. (Omitting `sources` altogether is the only "no provenance".)
    const raw: unknown = s; // a hole reads as undefined, so it is caught here too
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      diagnostics.push({ code: "SOURCE_ENTRY_INVALID", segIndex: i });
      trusted = false;
      continue;
    }
    let entityIndex: number | null = null;
    let aliasRawIndices: readonly number[] | null = null;
    if (s.entityIndex !== undefined) {
      if (isIndex(s.entityIndex)) entityIndex = s.entityIndex;
      else {
        diagnostics.push({ code: "SOURCE_ENTITY_INDEX_INVALID", segIndex: i });
        trusted = false;
      }
    }
    if (s.aliasRawIndices !== undefined) {
      if (Array.isArray(s.aliasRawIndices) && s.aliasRawIndices.every(isIndex))
        aliasRawIndices = Object.freeze([...s.aliasRawIndices]);
      else {
        diagnostics.push({ code: "SOURCE_ALIAS_INVALID", segIndex: i });
        trusted = false;
      }
    }
    prov[i] = { entityIndex, aliasRawIndices };
  }
  return { prov, identityTrusted: trusted };
}

const EMPTY_AXIS = (axis: CoordAxis): AxisCoordinateModel =>
  Object.freeze({
    axis,
    coordinates: Object.freeze([]),
    ambiguous: Object.freeze([]),
    closePairs: Object.freeze([]),
    resolutionLimited: false,
  });

/** The collected sources of one segment, per axis (1 ALIGNED_MID, or endpoint 0 then 1). */
interface SegSources {
  x: AxisSource[];
  y: AxisSource[];
}

const SOURCE_DIAGNOSTICS: ReadonlySet<CoordinateDiagnosticCode> = new Set([
  "SOURCE_LENGTH_MISMATCH",
  "SOURCE_ENTITY_INDEX_INVALID",
  "SOURCE_ALIAS_INVALID",
  "SOURCE_ENTRY_INVALID",
]);

function finish(
  base: {
    options: CoordinateModel["options"];
    x: AxisCoordinateModel;
    y: AxisCoordinateModel;
    invalidCoordinates: InvalidCoordinate[];
    diagnostics: CoordinateDiagnostic[];
    counts: Map<string, number>;
    grid: CanonicalGridSize;
  },
  lookups: {
    safeOf: (axis: CoordAxis, value: number) => number | undefined;
    unsafeOf: (axis: CoordAxis, value: number) => number | undefined;
    idOf: (axis: CoordAxis, value: number) => number | undefined;
    segSources: readonly (SegSources | undefined)[];
  },
): CoordinateModel {
  const { safeOf, unsafeOf, idOf, segSources } = lookups;
  const reasons: CoordinateModelReason[] = [];
  for (const code of REASON_ORDER)
    for (const axis of [null, "x", "y"] as const) {
      const n = base.counts.get(`${code}|${axis ?? ""}`);
      if (n) reasons.push(Object.freeze({ code, axis, count: n }));
    }
  let status: CoordinateModelStatus = "CANONICAL";
  for (const s of STATUS_PRECEDENCE)
    if (reasons.some((r) => STATUS_OF[r.code] === s)) {
      status = s;
      break;
    }
  const usable = status === "CANONICAL";
  const all = [...base.x.coordinates, ...base.y.coordinates];
  const pairs = [...base.x.closePairs, ...base.y.closePairs];
  const diagnostics = Object.freeze(
    [...base.diagnostics]
      .sort(
        (a, b) =>
          (a.code < b.code ? -1 : a.code > b.code ? 1 : 0) ||
          (a.segIndex ?? -1) - (b.segIndex ?? -1),
      )
      .map((d) => Object.freeze({ ...d })),
  );
  const mapSegmentOf = (segIndex: unknown): SegmentMapping => {
    const fail = (reason: SegmentMappingFailureReason): SegmentMappingFailure =>
      Object.freeze({
        ok: false as const,
        segIndex: isIndex(segIndex) ? segIndex : null,
        reason,
      });
    // The whole-model check comes first: no segment maps from an unusable model.
    if (!usable) return fail("MODEL_UNUSABLE");
    if (!isIndex(segIndex) || segIndex >= segSources.length)
      return fail("SEGMENT_INDEX_INVALID");
    // Malformed provenance is rejected, never skipped and never read as "none".
    if (
      diagnostics.some(
        (d) =>
          SOURCE_DIAGNOSTICS.has(d.code) &&
          (d.segIndex === null || d.segIndex === segIndex),
      )
    )
      return fail("PROVENANCE_INVALID");
    const rec = segSources[segIndex];
    if (rec === undefined) return fail("SEGMENT_NOT_MAPPED");
    const axes: Record<
      CoordAxis,
      { ids: [number, number]; vals: [number, number]; srcs: AxisSource[] }
    > = {} as never;
    for (const axis of ["x", "y"] as const) {
      const srcs = rec[axis];
      const shapeOk =
        (srcs.length === 1 &&
          srcs[0].endpoint === "MID" &&
          srcs[0].role === "ALIGNED_MID") ||
        (srcs.length === 2 &&
          srcs[0].endpoint === 0 &&
          srcs[1].endpoint === 1 &&
          srcs[0].role === srcs[1].role &&
          srcs[0].role !== "ALIGNED_MID");
      if (!shapeOk) return fail("SEGMENT_NOT_MAPPED");
      const raw: [number, number] =
        srcs.length === 1
          ? [srcs[0].value, srcs[0].value]
          : [srcs[0].value, srcs[1].value];
      const vals: [number, number] = [0, 0];
      const ids: [number, number] = [0, 0];
      for (const e of [0, 1] as const) {
        const id = idOf(axis, raw[e]);
        const v = safeOf(axis, raw[e]);
        if (id === undefined || v === undefined)
          return fail("COORDINATE_NOT_SAFE");
        ids[e] = id;
        vals[e] = v;
      }
      axes[axis] = { ids, vals, srcs };
    }
    const endpoint = (e: 0 | 1): MappedEndpoint =>
      Object.freeze({
        endpoint: e,
        x: axes.x.vals[e],
        y: axes.y.vals[e],
        xClusterId: axes.x.ids[e],
        yClusterId: axes.y.ids[e],
      });
    const e0 = endpoint(0),
      e1 = endpoint(1);
    const first = axes.x.srcs[0];
    return Object.freeze({
      ok: true as const,
      segIndex,
      endpoints: Object.freeze([e0, e1]) as readonly [
        MappedEndpoint,
        MappedEndpoint,
      ],
      segment: Object.freeze({ x1: e0.x, y1: e0.y, x2: e1.x, y2: e1.y }),
      roles: Object.freeze({
        x: axes.x.srcs[0].role,
        y: axes.y.srcs[0].role,
      }),
      sources: Object.freeze({
        x: Object.freeze([...axes.x.srcs]),
        y: Object.freeze([...axes.y.srcs]),
      }),
      entityIndex: first.entityIndex,
      aliasRawIndices: first.aliasRawIndices,
    });
  };
  const model: CoordinateModel = {
    status,
    usable,
    reasons: Object.freeze(reasons),
    fallbackReason: usable ? null : reasons[0],
    x: base.x,
    y: base.y,
    canonicalLines: usable
      ? Object.freeze({
          x: Object.freeze(base.x.coordinates.map((c) => c.unsafeCandidate)),
          y: Object.freeze(base.y.coordinates.map((c) => c.unsafeCandidate)),
        })
      : null,
    ambiguousClusters: Object.freeze(
      all.filter((c) => c.status !== "CANONICAL"),
    ),
    suspiciousClosePairs: Object.freeze(
      pairs.filter((p) => p.state !== "EXEMPT_BAND_END"),
    ),
    bandExemptions: Object.freeze(
      pairs.filter((p) => p.state === "EXEMPT_BAND_END"),
    ),
    // Entries are frozen COPIES: the model never exposes an internal mutable object.
    invalidCoordinates: Object.freeze(
      base.invalidCoordinates.map((c) => Object.freeze({ ...c })),
    ),
    grid: base.grid,
    diagnostics,
    options: base.options,
    idOf: (axis: CoordAxis, value: number) => {
      assertAxis(axis, "idOf");
      return idOf(axis, value);
    },
    // Plan-wide policy: a coordinate of an unusable model is never safe, even when its own
    // cluster is clean (a neighbour may be ambiguous, or the grid too large).
    safeCandidateOf: (axis: CoordAxis, value: number) => {
      assertAxis(axis, "safeCandidateOf");
      return usable ? safeOf(axis, value) : undefined;
    },
    unsafeCandidateOf: (axis: CoordAxis, value: number) => {
      assertAxis(axis, "unsafeCandidateOf");
      return unsafeOf(axis, value);
    },
    mapSegment: (segIndex: number) => mapSegmentOf(segIndex),
    mapSegments: () => {
      // Checked here too: an ineligible model collected no segments, so the loop below
      // would otherwise "succeed" with an empty list.
      if (!usable) return mapSegmentOf(-1) as SegmentMappingFailure;
      const out: SegmentMappingSuccess[] = [];
      for (let i = 0; i < segSources.length; i++) {
        const r = mapSegmentOf(i);
        if (!r.ok) return r;
        out.push(r);
      }
      return Object.freeze({ ok: true as const, segments: Object.freeze(out) });
    },
  };
  return Object.freeze(model);
}

/**
 * Builds the coordinate model. Pure: reads `segs` and `sources`, never mutates them, keeps no
 * state.
 *
 * MALFORMED INPUT (explicit contract; checked before any eligibility decision)
 *   - Invalid OPTIONS throw RangeError (a caller bug).
 *   - `segs` that is not an array, or any `segs[i]` that is not an object (null, undefined, a
 *     hole in a sparse array, a number, ...), throws TypeError naming `segs` / `segs[i]`.
 *     Nothing is skipped, dropped or defaulted; no model is returned.
 *   - A segment OBJECT with missing, non-numeric or non-finite coordinates does not throw: it
 *     is reported (invalidCoordinates, NON_FINITE_COORDINATE, status INVALID).
 *   - Malformed `sources` never throws and never becomes a trusted exemption: a non-array or
 *     wrong-length `sources`, a non-object entry (null, number, array), an invalid entity index
 *     or an invalid alias list marks segment identity untrusted, reported as a diagnostic, and
 *     a close pair that would be a band-end exemption becomes EXEMPTION_UNRESOLVED (AMBIGUOUS).
 *     Once `sources` is supplied, an explicit `undefined` entry or a hole in a sparse array is
 *     malformed too (SOURCE_ENTRY_INVALID, identity untrusted). Only an entirely omitted
 *     `sources` means "no provenance" and stays trusted.
 *   - `idOf` / `safeCandidateOf` on the result throw TypeError for an axis other than "x"/"y",
 *     for every model including ineligible ones. An unknown value returns undefined.
 * Every array and object in the result, including each `invalidCoordinates` and `diagnostics`
 * entry, is frozen.
 */
export function buildCoordinateModel(
  segs: readonly CoordSeg[],
  context: CoordinateModelContext | undefined,
  opts?: CoordinateModelOptions,
  sources?: readonly (CoordSegmentSource | undefined)[],
): CoordinateModel {
  const options = resolveOptions(opts);
  assertSegments(segs);
  const counts = new Map<string, number>();
  const bump = (
    code: CoordinateModelReasonCode,
    axis: CoordAxis | null,
    n = 1,
  ) => {
    const k = `${code}|${axis ?? ""}`;
    counts.set(k, (counts.get(k) ?? 0) + n);
  };
  const diagnostics: CoordinateDiagnostic[] = [];
  const grid0 = canonicalGridSize(0, 0, options.maxCells);
  const emptyBase = {
    options: Object.freeze({
      canon: options.canon,
      closePairThresholdFt: options.closePairThresholdFt,
      maxCells: options.maxCells,
    }),
    x: EMPTY_AXIS("x"),
    y: EMPTY_AXIS("y"),
    invalidCoordinates: [] as InvalidCoordinate[],
    diagnostics,
    counts,
    grid: grid0,
  };
  const none = () => undefined;
  const noLookups = {
    safeOf: none,
    unsafeOf: none,
    idOf: none,
    segSources: [] as (SegSources | undefined)[],
  };

  // Fail closed: eligibility is decided before any segment is looked at.
  if (context === undefined || context === null) bump("CONTEXT_MISSING", null);
  else {
    if (context.mode !== "B") bump("NOT_MODE_B", null);
    if (context.unitTrusted !== true) bump("UNTRUSTED_UNIT", null);
  }
  if (counts.size > 0) return finish(emptyBase, noLookups);
  if (segs.length === 0) {
    bump("NO_SEGMENTS", null);
    return finish(emptyBase, noLookups);
  }

  const { prov, identityTrusted } = provenanceFor(
    sources,
    segs.length,
    diagnostics,
  );

  // Collect every coordinate with provenance. Non-finite values are recorded, not dropped.
  const collected: Record<CoordAxis, AxisSource[]> = { x: [], y: [] };
  const invalid: InvalidCoordinate[] = [];
  segs.forEach((s, i) => {
    const p = prov[i];
    const vals: Record<CoordAxis, [number, number]> = {
      x: [s.x1, s.x2],
      y: [s.y1, s.y2],
    };
    let finite = true;
    for (const axis of ["x", "y"] as const)
      vals[axis].forEach((v, e) => {
        if (typeof v !== "number" || !Number.isFinite(v)) {
          finite = false;
          invalid.push({
            axis,
            value: v,
            segIndex: i,
            endpoint: e as 0 | 1,
            entityIndex: p.entityIndex,
          });
        }
      });
    if (!finite) return;
    const cls = classifyAxis(s);
    if (cls.kind === "DIAGONAL" || cls.kind === "INVALID") {
      bump("OFF_AXIS_SEGMENT", null);
      diagnostics.push({ code: "OFF_AXIS_SEGMENT", segIndex: i });
    }
    const bandAxis: CoordAxis | null =
      cls.kind === "NEAR_AXIS" ? (cls.axis === "V" ? "x" : "y") : null;
    for (const axis of ["x", "y"] as const) {
      const [a, b] = vals[axis];
      const make = (
        value: number,
        endpoint: 0 | 1 | "MID",
        role: SourceRole,
      ): AxisSource =>
        Object.freeze({
          axis,
          value,
          segIndex: i,
          endpoint,
          role,
          entityIndex: p.entityIndex,
          aliasRawIndices: p.aliasRawIndices,
        });
      if (Math.abs(a - b) < ALIGNED_WITHIN_FT)
        collected[axis].push(make((a + b) / 2, "MID", "ALIGNED_MID"));
      else {
        const role: SourceRole = axis === bandAxis ? "BAND_END" : "ENDPOINT";
        collected[axis].push(make(a, 0, role), make(b, 1, role));
      }
    }
  });
  if (invalid.length > 0) bump("NON_FINITE_COORDINATE", null, invalid.length);

  const canon = {
    x: canonicalizeAxis(
      collected.x.map((s) => s.value),
      options.canon,
    ),
    y: canonicalizeAxis(
      collected.y.map((s) => s.value),
      options.canon,
    ),
  };
  const axisModels = {
    x: buildAxis("x", collected.x, canon.x, options, identityTrusted),
    y: buildAxis("y", collected.y, canon.y, options, identityTrusted),
  };

  for (const axis of ["x", "y"] as const) {
    const m = axisModels[axis];
    const un = new Set<number>(),
      sp = new Set<number>();
    for (const c of m.ambiguous)
      (c.ambiguity!.kind === "SPLIT" ? sp : un).add(c.ambiguity!.componentId);
    if (un.size) bump("UNRESOLVED_CLUSTER", axis, un.size);
    if (sp.size) bump("SPLIT_CLUSTER", axis, sp.size);
    const susp = m.closePairs.filter((p) => p.state === "SUSPICIOUS").length;
    const unres = m.closePairs.filter(
      (p) => p.state === "EXEMPTION_UNRESOLVED",
    ).length;
    if (susp) bump("SUSPICIOUS_CLOSE_PAIR", axis, susp);
    if (unres) bump("NEAR_AXIS_EXEMPTION_UNRESOLVED", axis, unres);
    if (m.resolutionLimited) bump("RESOLUTION_LIMITED", axis);
  }

  const grid = canonicalGridSize(
    axisModels.x.coordinates.length,
    axisModels.y.coordinates.length,
    options.maxCells,
  );
  if (grid.exceedsLimit) bump("GRID_TOO_LARGE", null);

  const safeOf = (axis: CoordAxis, value: number): number | undefined => {
    const id = canon[axis].idOf(value);
    if (id === undefined) return undefined;
    const c = axisModels[axis].coordinates[id];
    return c.safeForCanonicalUse ? c.unsafeCandidate : undefined;
  };
  const idOf = (axis: CoordAxis, value: number) => canon[axis].idOf(value);
  const unsafeOf = (axis: CoordAxis, value: number): number | undefined => {
    const id = canon[axis].idOf(value);
    return id === undefined
      ? undefined
      : axisModels[axis].coordinates[id].unsafeCandidate;
  };
  const segSources = segs.map((): SegSources | undefined => undefined);
  for (const axis of ["x", "y"] as const)
    for (const src of collected[axis]) {
      const rec = (segSources[src.segIndex] ??= { x: [], y: [] });
      rec[axis].push(src);
    }

  return finish(
    {
      options: emptyBase.options,
      x: axisModels.x,
      y: axisModels.y,
      invalidCoordinates: invalid,
      diagnostics,
      counts,
      grid,
    },
    { safeOf, unsafeOf, idOf, segSources },
  );
}

const ROLE_RANK: Record<SourceRole, number> = {
  ALIGNED_MID: 0,
  ENDPOINT: 1,
  BAND_END: 2,
};
/** Value first, then role (geometric), then input position as the last tie-break. */
const bySource = (a: AxisSource, b: AxisSource): number =>
  a.value - b.value ||
  ROLE_RANK[a.role] - ROLE_RANK[b.role] ||
  a.segIndex - b.segIndex ||
  Number(a.endpoint === "MID" ? 2 : a.endpoint) -
    Number(b.endpoint === "MID" ? 2 : b.endpoint);

function buildAxis(
  axis: CoordAxis,
  collected: readonly AxisSource[],
  canon: AxisCanonicalization,
  options: ReturnType<typeof resolveOptions>,
  identityTrusted: boolean,
): AxisCoordinateModel {
  const thr = options.closePairThresholdFt + options.canon.tieEpsilonFt;
  // Close pairs first (needs sources per cluster), then each coordinate's safety.
  const coords: AxisCoordinate[] = canon.clusters.map((k) => {
    const srcs = k.inputIndices.map((ix) => collected[ix]).sort(bySource);
    return {
      axis,
      id: k.id,
      status: k.status,
      ambiguity: k.ambiguity,
      unsafeCandidate: k.representative,
      min: k.min,
      max: k.max,
      diameter: k.diameter,
      members: k.members,
      sources: Object.freeze(srcs),
      safeForCanonicalUse: false,
    };
  });

  const pairs: CoordinateClosePair[] = [];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1],
      b = coords[i];
    const gap = b.min - a.max;
    if (!(gap <= thr)) continue;
    // Pieces of one ambiguous component are already explained by their status.
    if (
      a.ambiguity !== null &&
      b.ambiguity !== null &&
      a.ambiguity.componentId === b.ambiguity.componentId
    )
      continue;
    const bandSegs = explainedByBand(a.sources, b.sources, thr);
    const state: ClosePairState =
      bandSegs === null
        ? "SUSPICIOUS"
        : identityTrusted
          ? "EXEMPT_BAND_END"
          : "EXEMPTION_UNRESOLVED";
    pairs.push(
      Object.freeze({
        axis,
        lowerId: a.id,
        upperId: b.id,
        gapFt: gap,
        lowerUnsafeCandidate: a.unsafeCandidate,
        upperUnsafeCandidate: b.unsafeCandidate,
        lowerEdge: a.sources[a.sources.length - 1],
        upperEdge: b.sources[0],
        state,
        bandSegIndices: Object.freeze(bandSegs ?? []),
      }),
    );
  }

  const unsafe = new Set<number>();
  for (const p of pairs)
    if (p.state !== "EXEMPT_BAND_END") {
      unsafe.add(p.lowerId);
      unsafe.add(p.upperId);
    }
  const frozen = coords.map((c) =>
    Object.freeze({
      ...c,
      safeForCanonicalUse: c.status === "CANONICAL" && !unsafe.has(c.id),
    }),
  );
  return Object.freeze({
    axis,
    coordinates: Object.freeze(frozen),
    ambiguous: Object.freeze(frozen.filter((c) => c.status !== "CANONICAL")),
    closePairs: Object.freeze(pairs),
    resolutionLimited: canon.resolutionLimited,
  });
}

/**
 * Returns the sorted segment indices whose band ends explain this close pair, or null when
 * the pair is NOT fully explained. Explained means: every pair of source values (one in the
 * lower cluster, one in the upper) that lies within the threshold is the two BAND_END values
 * of the same segment. A band end has exactly one partner, so the scan is O(|upper|) and
 * stops at the first unrelated neighbour.
 */
function explainedByBand(
  lower: readonly AxisSource[],
  upper: readonly AxisSource[],
  thr: number,
): number[] | null {
  const lowerMax = lower[lower.length - 1].value;
  const segs = new Set<number>();
  for (const q of upper) {
    if (q.value - lowerMax > thr) break;
    for (let j = lower.length - 1; j >= 0; j--) {
      const p = lower[j];
      if (q.value - p.value > thr) break;
      const partner =
        p.role === "BAND_END" &&
        q.role === "BAND_END" &&
        p.segIndex === q.segIndex;
      if (!partner) return null;
      segs.add(p.segIndex);
    }
  }
  return segs.size === 0 ? null : [...segs].sort((a, b) => a - b);
}
