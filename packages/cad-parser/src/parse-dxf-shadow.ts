// Stage 3c-2c S2b-1b-ii: the opt-in shadow WRAPPER.
//
// WHAT THIS IS. `parseDxfWithShadow` calls the ordinary `parseDxf`, and only when the caller asks
// (`shadow.enabled === true`) also requests the S2b-1b-i capture, runs the S2b-1a shadow
// evaluation on it, and returns the ordinary parse result plus a SEPARATE, bounded, deterministic
// diagnostic. It is the ONLY production module allowed to import the shadow implementation; the
// import-boundary guard enforces that, and also forbids any other production module from
// importing this wrapper.
//
// WHAT THIS IS NOT. It does not change `parseDxf`, any route, the package index, persistence or
// BOQ. The authoritative `geometry` and `meta` are the very objects `parseDxf` returned (same
// references, never touched). Canonical rooms and coordinates never leave the shadow engine; the
// diagnostic carries counts, areas and deltas only (no room names, no coordinates, no segments,
// no provenance). `shadowInputs` is removed from the returned result.
//
// CONTAINMENT. Genuine `parseDxf` errors propagate exactly as they do today. Everything after
// that point (reading the capture, running the engine, projecting its result) is shadow work: any
// failure there becomes a bounded `ERROR` diagnostic and the successful parse is still returned.
// A diagnostic never contains an exception message or any input value, only a class name.
//
// ELIGIBILITY AND PRECEDENCE (deterministic, first match wins):
//   invalid options > capture missing/malformed > capture failed > Mode A > untrusted unit >
//   snapping enabled > legacy detection not completed > resource ceilings > engine.
// The engine is invoked ONLY for a trusted, non-snapping Mode B capture whose legacy detection
// COMPLETED (a completed zero-room detection is valid input). Every earlier verdict is made here
// with the same reason codes the engine uses; the engine is not invoked and `attempted` is false.
// A detection that did not complete is never presented as "zero rooms".
//
// RESOURCE CEILINGS. A caller may lower a limit, never raise it. Hard ceilings: 10,000 segments
// (DEFAULT_SHADOW_MAX_SEGMENTS) and MAX_ROOM_GRID_CELLS cells. A value above a ceiling is refused
// with a typed INVALID verdict (SEGMENT_LIMIT_ABOVE_CEILING / ROOM_GRID_LIMIT_ABOVE_CEILING),
// never clamped; a value that is not a positive safe integer is INVALID_OPTIONS.
//
// `attempted` means exactly: the shadow engine was invoked. It does not mean a comparison ran;
// `status` and `reason` say what happened.
import { parseDxf, type ParseOptions, type ParseResult } from "./parse-dxf";
import { MAX_ROOM_GRID_CELLS } from "./room-grid";
import {
  DEFAULT_SHADOW_MAX_SEGMENTS,
  SHADOW_SEGMENT_CEILING,
  runRoomGridShadow,
  type RoomGridShadowInput,
  type RoomGridShadowOptions,
  type RoomGridShadowReason,
  type RoomGridShadowResult,
  type RoomGridShadowStatus,
} from "./room-grid-shadow";
import type { ShadowCapture } from "./shadow-capture";

export const SHADOW_DIAGNOSTIC_SCHEMA_VERSION = 1 as const;

/** Detail lists are never longer than this, whatever the engine returned. */
export const SHADOW_DIAGNOSTIC_MAX_DETAILS = 20;

export type ShadowWrapperReason =
  | RoomGridShadowReason
  | "LEGACY_DETECTION_NOT_DETECTED"
  | "CAPTURE_MISSING"
  | "CAPTURE_MALFORMED"
  | "CAPTURE_FAILED"
  | "ROOM_GRID_LIMIT_ABOVE_CEILING"
  | "PROJECTION_FAILED"
  | "WRAPPER_THREW";

export interface ParseDxfShadowConfig {
  /** The shadow runs only when this is exactly `true`. Default: off. */
  enabled?: boolean;
  /** Forwarded to the engine unchanged (positive safe integer; default 10,000). */
  maxSegments?: number;
  /** Forwarded to the engine unchanged (provisional diagnostic thresholds). */
  comparison?: RoomGridShadowOptions["comparison"];
}

/** Every ordinary parser option, unchanged; `captureShadowInputs` is the wrapper's to set. */
export interface ParseDxfWithShadowOptions extends Omit<
  ParseOptions,
  "captureShadowInputs"
> {
  shadow?: ParseDxfShadowConfig;
}

/** Counts, areas and deltas only. No names, no coordinates, no canonical geometry. */
export interface ShadowComparisonSummary {
  legacyRoomCount: number;
  canonicalRoomCount: number;
  roomCountDelta: number;
  legacyTotalArea: number;
  canonicalTotalArea: number;
  absoluteAreaDelta: number;
  /** null when the legacy total is 0. */
  relativeAreaDelta: number | null;
  matchedCount: number;
  matchedWithinTolerance: number;
  matchedOutsideTolerance: number;
  maxMatchedCentroidDistanceFt: number;
  maxMatchedAreaDeltaSqFt: number;
  unmatchedLegacyCount: number;
  unmatchedCanonicalCount: number;
  missingCount: number;
  newCount: number;
  splitCandidateCount: number;
  mergeCandidateCount: number;
  changedLegacyCount: number;
  changedCanonicalCount: number;
  legacySliverCount: number;
  canonicalSliverCount: number;
  labelDifferenceCount: number;
  /** The thresholds the engine actually used. */
  thresholds: {
    iouThreshold: number;
    centroidToleranceFt: number;
    areaRelTolerance: number;
    areaAbsToleranceSqFt: number;
    sliverAreaSqFt: number;
    materialOverlap: number;
    maxCompressedCells: number;
  };
  /** Each list holds at most SHADOW_DIAGNOSTIC_MAX_DETAILS entries; the counts above are exact. */
  details: {
    unmatchedLegacy: { kind: string; areaSqFt: number }[];
    unmatchedCanonical: { kind: string; areaSqFt: number }[];
    splitCandidates: { areaSqFt: number; partCount: number }[];
    mergeCandidates: { areaSqFt: number; partCount: number }[];
    slivers: { side: "LEGACY" | "CANONICAL"; areaSqFt: number }[];
    matchedOutsideTolerance: {
      iou: number;
      centroidDistanceFt: number;
      areaDeltaSqFt: number;
    }[];
  };
}

/** The deterministic diagnostic. Nothing in it depends on time or on run order. */
export interface ShadowDiagnostic {
  schemaVersion: typeof SHADOW_DIAGNOSTIC_SCHEMA_VERSION;
  /** True iff the shadow engine was invoked. */
  attempted: boolean;
  status: RoomGridShadowStatus;
  reason: ShadowWrapperReason | null;
  /** Class name of a caught error (<= 40 chars). Never a message. */
  errorName: string | null;
  /** The capture's legacy detection status, when a capture was read. */
  legacyDetection: string | null;
  segmentCount: number | null;
  segmentLimit: number | null;
  model: {
    status: string;
    xLines: number;
    yLines: number;
    cells: number;
  } | null;
  nearAxis: { legacy: number; canonical: number } | null;
  comparison: ShadowComparisonSummary | null;
}

/** Nondeterministic, kept apart from the diagnostic so it can never enter an equality check. */
export interface ShadowTiming {
  elapsedMs: number;
}

export type ParseDxfShadowResult = Omit<ParseResult, "shadowInputs"> & {
  shadow: ShadowDiagnostic;
  /** null unless the engine was invoked. */
  shadowTiming: ShadowTiming | null;
};

const errName = (e: unknown): string => {
  const n =
    typeof e === "object" && e !== null
      ? (e as { name?: unknown }).name
      : undefined;
  return typeof n === "string" ? n.slice(0, 40) : "NonError";
};

function diagnostic(
  status: RoomGridShadowStatus,
  reason: ShadowWrapperReason | null,
  extra: Partial<ShadowDiagnostic> = {},
): ShadowDiagnostic {
  return {
    schemaVersion: SHADOW_DIAGNOSTIC_SCHEMA_VERSION,
    attempted: false,
    status,
    reason,
    errorName: null,
    legacyDetection: null,
    segmentCount: null,
    segmentLimit: null,
    model: null,
    nearAxis: null,
    comparison: null,
    ...extra,
  };
}

const num = (n: unknown): number => {
  if (typeof n !== "number" || !Number.isFinite(n)) throw new TypeError("n");
  return n;
};
const numOrNull = (n: unknown): number | null => (n === null ? null : num(n));
const cap = <T, U>(xs: readonly T[], f: (x: T) => U): U[] => {
  if (!Array.isArray(xs)) throw new TypeError("list");
  return xs.slice(0, SHADOW_DIAGNOSTIC_MAX_DETAILS).map(f);
};

/** Reads the engine's comparison into counts, areas and deltas. Throws on anything malformed. */
function summarise(
  c: NonNullable<RoomGridShadowResult["comparison"]>,
): ShadowComparisonSummary {
  const t = c.thresholds;
  return {
    legacyRoomCount: num(c.legacyRoomCount),
    canonicalRoomCount: num(c.canonicalRoomCount),
    roomCountDelta: num(c.roomCountDelta),
    legacyTotalArea: num(c.legacyTotalArea),
    canonicalTotalArea: num(c.canonicalTotalArea),
    absoluteAreaDelta: num(c.absoluteAreaDelta),
    relativeAreaDelta: numOrNull(c.relativeAreaDelta),
    matchedCount: num(c.matchedCount),
    matchedWithinTolerance: num(c.matchedWithinTolerance),
    matchedOutsideTolerance: num(c.matchedOutsideTolerance),
    maxMatchedCentroidDistanceFt: num(c.maxMatchedCentroidDistanceFt),
    maxMatchedAreaDeltaSqFt: num(c.maxMatchedAreaDeltaSqFt),
    unmatchedLegacyCount: num(c.unmatchedLegacyCount),
    unmatchedCanonicalCount: num(c.unmatchedCanonicalCount),
    missingCount: num(c.missingCount),
    newCount: num(c.newCount),
    splitCandidateCount: num(c.splitCandidateCount),
    mergeCandidateCount: num(c.mergeCandidateCount),
    changedLegacyCount: num(c.changedLegacyCount),
    changedCanonicalCount: num(c.changedCanonicalCount),
    legacySliverCount: num(c.legacySliverCount),
    canonicalSliverCount: num(c.canonicalSliverCount),
    labelDifferenceCount: num(c.labelDifferenceCount),
    thresholds: {
      iouThreshold: num(t.iouThreshold),
      centroidToleranceFt: num(t.centroidToleranceFt),
      areaRelTolerance: num(t.areaRelTolerance),
      areaAbsToleranceSqFt: num(t.areaAbsToleranceSqFt),
      sliverAreaSqFt: num(t.sliverAreaSqFt),
      materialOverlap: num(t.materialOverlap),
      maxCompressedCells: num(t.maxCompressedCells),
    },
    details: {
      unmatchedLegacy: cap(c.unmatchedLegacy, (u) => ({
        kind: String(u.kind).slice(0, 20),
        areaSqFt: num(u.room.area),
      })),
      unmatchedCanonical: cap(c.unmatchedCanonical, (u) => ({
        kind: String(u.kind).slice(0, 20),
        areaSqFt: num(u.room.area),
      })),
      splitCandidates: cap(c.splitCandidates, (g) => ({
        areaSqFt: num(g.room.area),
        partCount: num(g.partCount),
      })),
      mergeCandidates: cap(c.mergeCandidates, (g) => ({
        areaSqFt: num(g.room.area),
        partCount: num(g.partCount),
      })),
      slivers: cap(c.slivers, (s) => ({
        side: s.side === "CANONICAL" ? "CANONICAL" : "LEGACY",
        areaSqFt: num(s.room.area),
      })),
      matchedOutsideTolerance: cap(c.matchedOutsideToleranceDetails, (m) => ({
        iou: num(m.iou),
        centroidDistanceFt: num(m.centroidDistanceFt),
        areaDeltaSqFt: num(m.areaDeltaSqFt),
      })),
    },
  };
}

/** Projects the engine result; throws if it is not the shape the engine promises. */
function project(
  r: RoomGridShadowResult,
  legacyDetection: string,
): ShadowDiagnostic {
  const compared = r.status === "COMPARED";
  if (compared !== (r.comparison !== null)) throw new TypeError("shape");
  return diagnostic(r.status, r.reason, {
    attempted: true,
    errorName:
      typeof r.errorName === "string" ? r.errorName.slice(0, 40) : null,
    legacyDetection,
    segmentCount: num(r.segmentCount),
    segmentLimit: num(r.segmentLimit),
    model: r.model
      ? {
          status: String(r.model.status).slice(0, 40),
          xLines: num(r.model.xLines),
          yLines: num(r.model.yLines),
          cells: num(r.model.cells),
        }
      : null,
    nearAxis: r.nearAxis
      ? { legacy: num(r.nearAxis.legacy), canonical: num(r.nearAxis.canonical) }
      : null,
    comparison: r.comparison ? summarise(r.comparison) : null,
  });
}

const isBool = (v: unknown): v is boolean => typeof v === "boolean";

/** Structural sanity of the capture itself; the engine validates the plan data in depth. */
function captureProblem(c: unknown): "MISSING" | "MALFORMED" | null {
  if (c === undefined || c === null) return "MISSING";
  if (typeof c !== "object") return "MALFORMED";
  const k = c as Partial<ShadowCapture>;
  const d = k.legacyDetection as { status?: unknown } | undefined;
  if (
    k.version !== 1 ||
    (k.mode !== "A" && k.mode !== "B") ||
    !isBool(k.unitTrusted) ||
    !isBool(k.snappingEnabled) ||
    !isBool(k.nearAxis) ||
    !Array.isArray(k.legacySegs) ||
    !Array.isArray(k.labels) ||
    typeof d !== "object" ||
    d === null ||
    typeof d.status !== "string"
  )
    return "MALFORMED";
  return null;
}

/**
 * Parses a DXF exactly as `parseDxf` does and, only when `options.shadow.enabled === true`,
 * attaches a bounded shadow diagnostic. See the file header for the contract.
 */
export function parseDxfWithShadow(
  text: string,
  options: ParseDxfWithShadowOptions = {},
): ParseDxfShadowResult {
  const { shadow, ...parseOptions } = options ?? {};
  const enabled = shadow?.enabled === true;

  // Not enabled: an ordinary parse. No capture is requested and the engine is never reached.
  // (A stray captureShadowInputs on a JS caller's options is never forwarded either way.)
  const { captureShadowInputs: _ignored, ...base } =
    parseOptions as ParseOptions;
  if (!enabled) {
    return {
      ...parseDxf(text, base),
      shadow: diagnostic("DISABLED", "SHADOW_NOT_ENABLED"),
      shadowTiming: null,
    };
  }

  // Genuine parser failures propagate untouched: this call is outside every try block.
  const parsed = parseDxf(text, { ...base, captureShadowInputs: true });
  const { shadowInputs, ...authoritative } = parsed;

  let invoked = false;
  let timing: ShadowTiming | null = null;
  let diag: ShadowDiagnostic;
  try {
    diag = evaluate(
      shadowInputs,
      shadow,
      () => (invoked = true),
      (t) => {
        timing = t;
      },
    );
  } catch (e) {
    diag = diagnostic("ERROR", "WRAPPER_THREW", {
      attempted: invoked,
      errorName: errName(e),
    });
  }
  return { ...authoritative, shadow: diag, shadowTiming: timing };
}

function evaluate(
  capture: ShadowCapture | undefined,
  shadow: ParseDxfShadowConfig | undefined,
  markInvoked: () => void,
  setTiming: (t: ShadowTiming) => void,
): ShadowDiagnostic {
  // Resource ceilings (S2b-1b-ii audit). A caller may LOWER a limit, never raise it: the hard
  // ceilings are the engine's own defaults, 10,000 segments and MAX_ROOM_GRID_CELLS cells. A
  // value above a ceiling is refused with a typed INVALID verdict (never clamped, never run).
  // A value that is not a positive safe integer is INVALID_OPTIONS, as in the engine.
  const requested = shadow?.maxSegments;
  if (requested !== undefined) {
    if (!Number.isSafeInteger(requested) || requested < 1)
      return diagnostic("INVALID", "INVALID_OPTIONS", {
        segmentLimit: DEFAULT_SHADOW_MAX_SEGMENTS,
      });
    if (requested > SHADOW_SEGMENT_CEILING)
      return diagnostic("INVALID", "SEGMENT_LIMIT_ABOVE_CEILING", {
        segmentLimit: DEFAULT_SHADOW_MAX_SEGMENTS,
      });
  }
  const segmentLimit = requested ?? DEFAULT_SHADOW_MAX_SEGMENTS;

  const problem = captureProblem(capture);
  if (problem === "MISSING") return diagnostic("INVALID", "CAPTURE_MISSING");
  if (problem === "MALFORMED")
    return diagnostic("INVALID", "CAPTURE_MALFORMED");
  const c = capture as ShadowCapture;
  const det = c.legacyDetection;

  // A capture that could not be copied is reported, never compared.
  if (det.status === "CAPTURE_FAILED")
    return diagnostic("ERROR", "CAPTURE_FAILED", {
      legacyDetection: det.status,
      errorName:
        typeof det.errorName === "string" ? det.errorName.slice(0, 40) : null,
    });

  const options: RoomGridShadowOptions = { enabled: true };
  if (shadow?.maxSegments !== undefined)
    options.maxSegments = shadow.maxSegments;
  if (shadow?.comparison !== undefined) options.comparison = shadow.comparison;

  const run = (legacyRooms: RoomGridShadowInput["legacyRooms"]) => {
    markInvoked();
    const r = runRoomGridShadow(
      {
        mode: c.mode,
        unitTrusted: c.unitTrusted,
        snappingEnabled: c.snappingEnabled,
        legacySegs: c.legacySegs,
        legacyRooms,
        provenance: c.provenance,
        labels: c.labels,
        nearAxis: c.nearAxis,
        ...(c.maxRoomGridCells !== undefined
          ? { maxRoomGridCells: c.maxRoomGridCells }
          : {}),
      },
      options,
    );
    if (r && typeof r === "object" && Number.isFinite(r.elapsedTimeMs))
      setTiming({ elapsedMs: r.elapsedTimeMs });
    return r;
  };
  const projectOrFail = (r: RoomGridShadowResult): ShadowDiagnostic => {
    try {
      return project(r, det.status);
    } catch (e) {
      return diagnostic("ERROR", "PROJECTION_FAILED", {
        attempted: true,
        errorName: errName(e),
        legacyDetection: det.status,
      });
    }
  };

  // Eligibility precedence (deterministic, first match wins), mirroring the engine's own order:
  //   options > capture missing/malformed > capture failed > Mode A > untrusted unit > snapping
  //   > legacy detection not completed > resource ceilings > engine.
  // The engine is invoked ONLY for a trusted, non-snapping Mode B capture whose legacy detection
  // completed (zero rooms included). Every earlier verdict is made here, engine not invoked,
  // attempted false, and legacyDetection reports what the capture really holds.
  const skipped = (
    status: RoomGridShadowStatus,
    reason: ShadowWrapperReason,
  ): ShadowDiagnostic =>
    diagnostic(status, reason, {
      legacyDetection: det.status,
      segmentCount: c.legacySegs.length,
      segmentLimit,
    });
  if (c.mode !== "B") return skipped("INELIGIBLE", "NOT_MODE_B");
  if (!c.unitTrusted) return skipped("INELIGIBLE", "UNTRUSTED_UNIT");
  if (c.snappingEnabled)
    return skipped("SKIPPED_SNAPPING_ENABLED", "SNAPPING_ENABLED");

  // Mode B, trusted unit, no snapping: the legacy detector must have COMPLETED.
  if (det.status !== "DETECTED") {
    if (det.status === "NOT_ATTEMPTED")
      return diagnostic("INVALID", "CAPTURE_MALFORMED", {
        legacyDetection: det.status,
      });
    return diagnostic("INELIGIBLE", "LEGACY_DETECTION_NOT_DETECTED", {
      legacyDetection: det.status,
    });
  }
  if (
    c.maxRoomGridCells !== undefined &&
    Number.isFinite(c.maxRoomGridCells) &&
    c.maxRoomGridCells > MAX_ROOM_GRID_CELLS
  )
    return skipped("INVALID", "ROOM_GRID_LIMIT_ABOVE_CEILING");
  // A completed detection with ZERO rooms is valid input. Anything but a real list is not.
  if (!Array.isArray(det.rooms))
    return diagnostic("INVALID", "CAPTURE_MALFORMED", {
      legacyDetection: det.status,
    });
  return projectOrFail(run(det.rooms));
}
