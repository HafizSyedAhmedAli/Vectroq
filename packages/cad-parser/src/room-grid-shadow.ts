// Stage 3c-2c S2b-1a: pure shadow evaluation of canonical-coordinate room detection.
//
// WHAT THIS IS. A function that takes the legacy Mode B segments, their provenance and the
// legacy room result, and reports how room detection on CANONICAL coordinates would differ.
// It runs the S2a model, requires a fully usable model, maps every segment all-or-nothing,
// builds independent canonical segment copies, detects rooms on them with `identityQuantizer`,
// compares, and DISCARDS the canonical rooms. Only bounded diagnostics come back.
//
// WHAT THIS IS NOT. It is not wired into parseDxf, any option, route or setting. The legacy
// room result is authoritative and is never read for anything but comparison, never modified,
// never replaced. Nothing here feeds geometry, BOQ, openings or the Stage 3c-1 planner.
//
// LIMITATION (do not claim otherwise): S2b-1a evaluates canonicalization AFTER legacy
// deduplication. It does not establish that the entire upstream deduplication pipeline
// (dedupeWithAliases keeps the first-seen representative of each 0.01 ft bucket) is phase- or
// entity-order-independent.
//
// NEAR-AXIS. Segments are mapped by the same model that supplies the grid lines, so a band's
// two end lines are canonical values of the same clusters (role BAND_END), and the canonical
// copies carry them as their own endpoints. With `identityQuantizer` the detector reads the
// copies' endpoints both as grid lines and as wall spans, so raw == canonical and the S2b-0
// "raw span vs quantized line" seam cannot reappear (every coordinate handed to the quantizer
// is verified to be one of the model's canonical lines first). No stale raw band coordinate is
// ever mixed in. If the canonical copies fail the detector's own axis gate the result is an
// explicit INELIGIBLE, never a guess.
//
// FAILURES. Every shadow-specific failure is returned as a status with a deterministic reason
// code. Nothing is rethrown, no partial canonical room is ever returned, and an error is
// recorded by its class name only (bounded), never by message or by any input value. Zero rooms
// never stands for failure.
import type { Room } from "@vectroq/shared-types";
import {
  analyzeAxisAlignment,
  detectRoomsFromWallSegments,
  type Label,
  type RoomDetection,
  type Seg,
} from "./line-plan";
import type { WallProvenance } from "./provenance";
import {
  buildCoordinateModel,
  type CoordinateModel,
  type CoordinateModelReasonCode,
  type CoordSegmentSource,
} from "./room-grid-coordinates";
import {
  identityQuantizer,
  isRoomGridTooLargeError,
  resolveMaxRoomGridCells,
} from "./room-grid";
import {
  compareRooms,
  type RoomComparison,
  type RoomComparisonFailureReason,
  type RoomComparisonOptions,
  type RoomComparisonOutcome,
} from "./room-comparison";

/** Default conservative input budget (mirrors the Stage 3c-1 planner's order of magnitude). */
export const DEFAULT_SHADOW_MAX_SEGMENTS = 10_000;

/**
 * The HARD segment ceiling. A caller may lower `maxSegments` but never raise it: a request above
 * this is refused (INVALID / SEGMENT_LIMIT_ABOVE_CEILING) before any input is read. It is not
 * clamped. The default equals the ceiling.
 */
export const SHADOW_SEGMENT_CEILING = DEFAULT_SHADOW_MAX_SEGMENTS;

export type RoomGridShadowStatus =
  | "COMPARED"
  | "DISABLED"
  | "INELIGIBLE"
  | "SKIPPED_SNAPPING_ENABLED"
  | "AMBIGUOUS"
  | "INVALID"
  | "TOO_LARGE"
  | "MAP_FAILED"
  | "OVER_BUDGET"
  | "ERROR";

export type RoomGridShadowReason =
  | `MODEL_${CoordinateModelReasonCode}`
  | "MODEL_STATUS_UNSPECIFIED"
  | "SHADOW_NOT_ENABLED"
  | "NOT_MODE_B"
  | "UNTRUSTED_UNIT"
  | "SNAPPING_ENABLED"
  | "NO_SEGMENTS"
  | "INVALID_OPTIONS"
  | "SEGMENT_LIMIT_ABOVE_CEILING"
  | "INVALID_INPUT"
  | "INVALID_SEGMENT"
  | "SEGMENT_COUNT_OVER_LIMIT"
  | "PROVENANCE_MISSING"
  | "PROVENANCE_MALFORMED"
  | "PROVENANCE_ENTITY_MISSING"
  | "MODEL_BUILD_THREW"
  | "MAPPING_THREW"
  | "MAPPING_FAILED_MODEL_UNUSABLE"
  | "MAPPING_FAILED_SEGMENT_INDEX_INVALID"
  | "MAPPING_FAILED_SEGMENT_NOT_MAPPED"
  | "MAPPING_FAILED_COORDINATE_NOT_SAFE"
  | "MAPPING_FAILED_PROVENANCE_INVALID"
  | "MAPPING_RESULT_INCONSISTENT"
  | "CANONICAL_CONSTRUCTION_FAILED"
  | "NON_CANONICAL_COORDINATE"
  | "CANONICAL_GRID_TOO_LARGE"
  | "CANONICAL_NO_SEGMENTS"
  | "CANONICAL_NOT_AXIS_ALIGNED"
  | "QUANTIZER_REJECTED_COORDINATE"
  | "DETECTION_THREW"
  | "DETECTION_RESULT_INVALID"
  | "COMPARISON_THREW"
  | `COMPARISON_${RoomComparisonFailureReason}`;

export interface RoomGridShadowInput {
  /** Must be "B". */
  mode: "A" | "B";
  /** Must be true (the same condition under which legacy accepts near-axis walls). */
  unitTrusted: boolean;
  /** Must be false: the first implementation never compares against a snapped result. */
  snappingEnabled: boolean;
  /** The segments the LEGACY detector consumed (Mode B `legacySegs`), in legacy index order. */
  legacySegs: readonly Seg[];
  /** The legacy detector's rooms for exactly those segments. Authoritative; only read. */
  legacyRooms: readonly Room[];
  /** Mode B provenance (entityOfRaw, legacy[]). Required: no substitute is ever invented. */
  provenance: WallProvenance | undefined;
  labels: readonly Label[];
  /** The `nearAxis` option the legacy detector ran with. */
  nearAxis: boolean;
  /** The legacy cell limit (default MAX_ROOM_GRID_CELLS). Applies to model and detection. */
  maxRoomGridCells?: number;
}

/** Internal seams for tests. Production callers never pass `hooks`. */
export interface RoomGridShadowHooks {
  buildModel?: typeof buildCoordinateModel;
  detect?: (
    segs: Seg[],
    labels: Label[],
    opts: {
      maxCells: number;
      nearAxis: boolean;
      quantizer: typeof identityQuantizer;
    },
  ) => RoomDetection;
  compare?: (
    legacy: readonly Room[],
    canonical: readonly Room[],
    options?: RoomComparisonOptions,
  ) => RoomComparisonOutcome;
  /** Millisecond clock; default performance.now / Date.now. */
  now?: () => number;
}

export interface RoomGridShadowOptions {
  /** The shadow runs only when this is exactly `true`; anything else is DISABLED. */
  enabled?: boolean;
  /**
   * Positive safe integer; default 10,000, which is also the hard ceiling (SHADOW_SEGMENT_CEILING).
   * Invalid values are INVALID_OPTIONS; values above the ceiling are SEGMENT_LIMIT_ABOVE_CEILING.
   * Never silently disabled, never clamped.
   */
  maxSegments?: number;
  comparison?: RoomComparisonOptions;
  hooks?: RoomGridShadowHooks;
}

/** Bounded facts about the canonical model, never the model itself. */
export interface ShadowModelSummary {
  status: CoordinateModel["status"];
  xLines: number;
  yLines: number;
  cells: number;
}

export interface RoomGridShadowResult {
  status: RoomGridShadowStatus;
  /** null only for COMPARED / DISABLED-free success; deterministic code otherwise. */
  reason: RoomGridShadowReason | null;
  /** Class name of a caught error (<= 40 chars). Never a message or an input value. */
  errorName: string | null;
  segmentCount: number;
  segmentLimit: number;
  model: ShadowModelSummary | null;
  /** Near-axis segment counts seen by the gate on each side (COMPARED only). */
  nearAxis: { legacy: number; canonical: number } | null;
  /** Present only when status is COMPARED. */
  comparison: RoomComparison | null;
  /** NONDETERMINISTIC. Exclude from any equality check. */
  elapsedTimeMs: number;
}

const finite = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);
const isIdx = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

class Stop extends Error {
  constructor(
    readonly status: RoomGridShadowStatus,
    readonly reason: RoomGridShadowReason,
    readonly errorName: string | null = null,
    readonly model: ShadowModelSummary | null = null,
  ) {
    super(reason);
  }
}

const errName = (e: unknown): string => {
  const n =
    typeof e === "object" && e !== null
      ? (e as { name?: unknown }).name
      : undefined;
  return typeof n === "string" ? n.slice(0, 40) : "NonError";
};

function clock(h?: RoomGridShadowHooks): () => number {
  if (h?.now) return h.now;
  return typeof performance !== "undefined"
    ? () => performance.now()
    : () => Date.now();
}

/**
 * Runs the shadow evaluation. Never mutates an input, never throws, never returns partial
 * canonical geometry. See the file header for the contract.
 */
export function runRoomGridShadow(
  input: RoomGridShadowInput,
  options: RoomGridShadowOptions = {},
): RoomGridShadowResult {
  let now: () => number;
  try {
    now = clock(options?.hooks);
  } catch {
    now = () => 0;
  }
  const t0 = safeNow(now);
  let limit = DEFAULT_SHADOW_MAX_SEGMENTS;
  let count = 0;
  const done = (
    r: Partial<RoomGridShadowResult> & Pick<RoomGridShadowResult, "status">,
  ): RoomGridShadowResult => ({
    reason: null,
    errorName: null,
    segmentCount: count,
    segmentLimit: limit,
    model: null,
    nearAxis: null,
    comparison: null,
    ...r,
    elapsedTimeMs: Math.max(0, safeNow(now) - t0),
  });
  try {
    return done(
      evaluate(input, options, (n, l) => {
        count = n;
        limit = l;
      }),
    );
  } catch (e) {
    if (e instanceof Stop)
      return done({
        status: e.status,
        reason: e.reason,
        errorName: e.errorName,
        model: e.model,
      });
    // Anything unforeseen is still contained and categorised.
    return done({
      status: "ERROR",
      reason: "DETECTION_THREW",
      errorName: errName(e),
    });
  }
}

function safeNow(now: () => number): number {
  try {
    const v = now();
    return finite(v) ? v : 0;
  } catch {
    return 0;
  }
}

type Core = Pick<
  RoomGridShadowResult,
  "status" | "reason" | "model" | "nearAxis" | "comparison"
>;

function evaluate(
  input: RoomGridShadowInput,
  options: RoomGridShadowOptions,
  note: (count: number, limit: number) => void,
): Core {
  const hooks = options?.hooks ?? {};
  if (options?.enabled !== true)
    throw new Stop("DISABLED", "SHADOW_NOT_ENABLED");

  // ---- options (never silently disabled) ----
  let limit = DEFAULT_SHADOW_MAX_SEGMENTS;
  if (options.maxSegments !== undefined) {
    if (!Number.isSafeInteger(options.maxSegments) || options.maxSegments < 1)
      throw new Stop("INVALID", "INVALID_OPTIONS");
    if (options.maxSegments > SHADOW_SEGMENT_CEILING)
      throw new Stop("INVALID", "SEGMENT_LIMIT_ABOVE_CEILING");
    limit = options.maxSegments;
  }
  if (typeof input !== "object" || input === null)
    throw new Stop("INVALID", "INVALID_INPUT");
  const segsIn = input.legacySegs;
  note(Array.isArray(segsIn) ? segsIn.length : 0, limit);

  // ---- eligibility, in a fixed order ----
  if (input.mode !== "B") throw new Stop("INELIGIBLE", "NOT_MODE_B");
  if (input.unitTrusted !== true)
    throw new Stop("INELIGIBLE", "UNTRUSTED_UNIT");
  if (input.snappingEnabled !== false)
    throw new Stop("SKIPPED_SNAPPING_ENABLED", "SNAPPING_ENABLED");

  let maxCells: number;
  try {
    maxCells = resolveMaxRoomGridCells(input.maxRoomGridCells);
  } catch {
    throw new Stop("INVALID", "INVALID_OPTIONS", "RangeError");
  }
  if (
    !Array.isArray(segsIn) ||
    !Array.isArray(input.legacyRooms) ||
    !Array.isArray(input.labels)
  )
    throw new Stop("INVALID", "INVALID_INPUT");
  if (typeof input.nearAxis !== "boolean")
    throw new Stop("INVALID", "INVALID_INPUT");
  if (segsIn.length === 0) throw new Stop("INELIGIBLE", "NO_SEGMENTS");
  if (segsIn.length > limit)
    throw new Stop("OVER_BUDGET", "SEGMENT_COUNT_OVER_LIMIT");
  const legacySegs = segsIn as readonly Seg[];
  for (let i = 0; i < legacySegs.length; i++) {
    const s = legacySegs[i] as Seg | undefined;
    if (
      typeof s !== "object" ||
      s === null ||
      !finite(s.x1) ||
      !finite(s.y1) ||
      !finite(s.x2) ||
      !finite(s.y2)
    )
      throw new Stop("INVALID", "INVALID_SEGMENT");
  }

  // ---- provenance -> S2a sources (nothing is invented) ----
  const sources = sourcesOf(legacySegs.length, input.provenance);

  // ---- S2a model: must be fully usable ----
  const build = hooks.buildModel ?? buildCoordinateModel;
  let model: CoordinateModel;
  try {
    model = build(
      legacySegs,
      { mode: "B", unitTrusted: true },
      { maxCells },
      sources,
    );
  } catch (e) {
    throw new Stop("ERROR", "MODEL_BUILD_THREW", errName(e));
  }
  const summary: ShadowModelSummary = {
    status: model.status,
    xLines: model.grid.xLines,
    yLines: model.grid.yLines,
    cells: model.grid.cells,
  };
  const fail = (
    s: RoomGridShadowStatus,
    r: RoomGridShadowReason,
    en: string | null = null,
  ) => new Stop(s, r, en, summary);
  if (!model.usable || model.canonicalLines === null) {
    const code = model.fallbackReason?.code;
    const reason: RoomGridShadowReason = code
      ? `MODEL_${code}`
      : "MODEL_STATUS_UNSPECIFIED";
    const status: RoomGridShadowStatus =
      model.status === "AMBIGUOUS"
        ? "AMBIGUOUS"
        : model.status === "TOO_LARGE"
          ? "TOO_LARGE"
          : model.status === "INVALID"
            ? "INVALID"
            : "INELIGIBLE";
    throw fail(status, reason);
  }

  // ---- all-or-nothing mapping, then independent canonical copies ----
  let batch: ReturnType<CoordinateModel["mapSegments"]>;
  try {
    batch = model.mapSegments();
  } catch (e) {
    throw fail("ERROR", "MAPPING_THREW", errName(e));
  }
  if (!batch.ok)
    throw fail(
      batch.reason === "PROVENANCE_INVALID" ? "INVALID" : "MAP_FAILED",
      `MAPPING_FAILED_${batch.reason}` as RoomGridShadowReason,
    );
  if (batch.segments.length !== legacySegs.length)
    throw fail("MAP_FAILED", "MAPPING_RESULT_INCONSISTENT");

  const lines = model.canonicalLines;
  const xSet = new Set(lines.x),
    ySet = new Set(lines.y);
  const copies: Seg[] = [];
  for (let i = 0; i < batch.segments.length; i++) {
    const m = batch.segments[i];
    const src = sources[i];
    const a = m.endpoints[0],
      b = m.endpoints[1];
    // Identity of the mapping: same index, same endpoints in the same order, same provenance.
    if (
      m.segIndex !== i ||
      a.endpoint !== 0 ||
      b.endpoint !== 1 ||
      m.entityIndex !== src.entityIndex ||
      !sameList(m.aliasRawIndices, src.aliasRawIndices ?? null)
    )
      throw fail("MAP_FAILED", "MAPPING_RESULT_INCONSISTENT");
    if (![a.x, a.y, b.x, b.y].every(finite))
      throw fail("INVALID", "CANONICAL_CONSTRUCTION_FAILED");
    // Every coordinate the identity quantizer will see is a canonical line of this model.
    if (!xSet.has(a.x) || !xSet.has(b.x) || !ySet.has(a.y) || !ySet.has(b.y))
      throw fail("INVALID", "NON_CANONICAL_COORDINATE");
    // A fresh plain object per segment; endpoint 0 = (x1,y1), endpoint 1 = (x2,y2).
    copies.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y });
  }

  // ---- independent canonical detection (identity quantizer, canonical copies only) ----
  const detect = hooks.detect ?? detectRoomsFromWallSegments;
  const labelsCopy: Label[] = (input.labels as readonly Label[]).map((l) => ({
    x: l.x,
    y: l.y,
    text: l.text,
  }));
  let detection: RoomDetection;
  try {
    detection = detect(copies, labelsCopy, {
      maxCells,
      nearAxis: input.nearAxis,
      quantizer: identityQuantizer,
    });
  } catch (e) {
    if (isRoomGridTooLargeError(e))
      throw fail("TOO_LARGE", "CANONICAL_GRID_TOO_LARGE", errName(e));
    if (e instanceof RangeError || e instanceof TypeError)
      throw fail("INVALID", "QUANTIZER_REJECTED_COORDINATE", errName(e));
    throw fail("ERROR", "DETECTION_THREW", errName(e));
  }
  if (typeof detection !== "object" || detection === null)
    throw fail("ERROR", "DETECTION_RESULT_INVALID");
  if (detection.status === "NO_SEGMENTS")
    throw fail("INELIGIBLE", "CANONICAL_NO_SEGMENTS");
  if (detection.status === "NOT_AXIS_ALIGNED")
    throw fail("INELIGIBLE", "CANONICAL_NOT_AXIS_ALIGNED");
  if (detection.status !== "DETECTED" || !Array.isArray(detection.rooms))
    throw fail("ERROR", "DETECTION_RESULT_INVALID");

  // ---- near-axis facts (counts only) ----
  let nearAxis: Core["nearAxis"] = null;
  try {
    nearAxis = {
      legacy: analyzeAxisAlignment(legacySegs as Seg[], {
        nearAxis: input.nearAxis,
      }).nearAxis.length,
      canonical: detection.nearAxis.length,
    };
  } catch {
    nearAxis = null;
  }

  // ---- compare, then discard the canonical rooms ----
  const compare = hooks.compare ?? compareRooms;
  let outcome: RoomComparisonOutcome;
  try {
    outcome = compare(input.legacyRooms, detection.rooms, options.comparison);
  } catch (e) {
    throw fail("ERROR", "COMPARISON_THREW", errName(e));
  }
  if (typeof outcome !== "object" || outcome === null)
    throw fail("ERROR", "COMPARISON_THREW");
  if (!outcome.ok)
    throw fail(
      outcome.reason === "COMPARISON_OVER_BUDGET" ? "OVER_BUDGET" : "INVALID",
      `COMPARISON_${outcome.reason}` as RoomGridShadowReason,
    );
  return {
    status: "COMPARED",
    reason: null,
    model: summary,
    nearAxis,
    comparison: outcome.comparison,
  };
}

function sameList(
  a: readonly number[] | null,
  b: readonly number[] | null,
): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** One S2a source per legacy segment, or a Stop. Entity -1 (caller gave no entity indices) is missing. */
function sourcesOf(
  n: number,
  p: WallProvenance | undefined,
): CoordSegmentSource[] {
  if (p === undefined || p === null)
    throw new Stop("INVALID", "PROVENANCE_MISSING");
  if (
    typeof p !== "object" ||
    !Array.isArray(p.legacy) ||
    !Array.isArray(p.entityOfRaw)
  )
    throw new Stop("INVALID", "PROVENANCE_MALFORMED");
  if (p.legacy.length !== n) throw new Stop("INVALID", "PROVENANCE_MALFORMED");
  const rawCount = p.entityOfRaw.length;
  const out: CoordSegmentSource[] = [];
  for (let i = 0; i < n; i++) {
    const e = p.legacy[i] as WallProvenance["legacy"][number] | undefined;
    if (typeof e !== "object" || e === null || e.id !== i)
      throw new Stop("INVALID", "PROVENANCE_MALFORMED");
    if (!isIdx(e.rawRep) || e.rawRep >= rawCount)
      throw new Stop("INVALID", "PROVENANCE_MALFORMED");
    const entity = p.entityOfRaw[e.rawRep];
    if (entity === -1) throw new Stop("INVALID", "PROVENANCE_ENTITY_MISSING");
    if (!isIdx(entity)) throw new Stop("INVALID", "PROVENANCE_MALFORMED");
    if (
      !Array.isArray(e.rawAliases) ||
      !e.rawAliases.every((a) => isIdx(a) && a < rawCount)
    )
      throw new Stop("INVALID", "PROVENANCE_MALFORMED");
    out.push({ entityIndex: entity, aliasRawIndices: [...e.rawAliases] });
  }
  return out;
}
