// Stage 3c-2c S2b-1b-i: the shadow INPUT CAPTURE seam.
//
// WHAT THIS IS. A narrow, plain-data snapshot of what the LEGACY Mode B room detector saw and
// produced, taken at the moment it ran, so a later, isolated stage (S2b-1b-ii) can hand it to the
// shadow evaluator. Everything in it is an independent deep copy: nothing is shared with the
// parser's own segments, provenance, labels or rooms, so whoever holds a capture can neither
// observe nor cause a later change to production geometry.
//
// WHAT THIS IS NOT. It does not import, call or know about the shadow evaluator or the room
// comparison; it is not a diagnostic, warning or statistic; it is not part of ParseMeta or
// Geometry and is never persisted. It carries no physical walls and no openings. It exists only
// when the caller passes `captureShadowInputs: true`.
//
// LEGACY DETECTION STATUS. `legacyDetection` keeps three situations apart that a bare room list
// would blur:
//   DETECTED        the legacy detector completed; `rooms` is its result (possibly EMPTY: a
//                   plan with zero rooms is a successful detection).
//   NOT_AXIS_ALIGNED / NO_SEGMENTS
//                   the legacy detector completed WITHOUT detecting rooms (it skipped); no room
//                   list is carried, so an empty list can never be mistaken for "zero rooms".
//   NOT_ATTEMPTED   the plain legacy detector never ran on this path (Mode A, or the opt-in
//                   junction-snapping planner produced the rooms).
//   CAPTURE_FAILED  copying failed; nothing from the plan is carried.
// A legacy detector that THROWS (e.g. RoomGridTooLargeError) fails the whole parse as it always
// has, so no result, and therefore no capture, exists.
import type { Room } from "@vectroq/shared-types";
import type { Label, Seg } from "./line-plan";
import type { WallProvenance } from "./provenance";

export const SHADOW_CAPTURE_VERSION = 1 as const;

export type ShadowCaptureLegacyDetection =
  | { status: "DETECTED"; rooms: Room[] }
  | { status: "NOT_AXIS_ALIGNED" }
  | { status: "NO_SEGMENTS" }
  | { status: "NOT_ATTEMPTED"; reason: "MODE_A" | "SNAPPING_ENABLED" }
  | { status: "CAPTURE_FAILED"; errorName: string };

export interface ShadowCapture {
  version: typeof SHADOW_CAPTURE_VERSION;
  mode: "A" | "B";
  /** `ctx.unitTrusted === true`. */
  unitTrusted: boolean;
  /** `ctx.junctionSnapping === true` (requested), whether or not the unit made it applicable. */
  snappingEnabled: boolean;
  /** The `nearAxis` option the legacy detector ran with (Mode B); false otherwise. */
  nearAxis: boolean;
  /** The caller's cell limit as given (undefined = the default), not a resolved number. */
  maxRoomGridCells: number | undefined;
  /** Mode B `legacySegs`, in legacy index order, as fresh objects. Empty unless Mode B. */
  legacySegs: Seg[];
  /** Mode B provenance, deep-copied (indices and ids only). Undefined unless Mode B. */
  provenance: WallProvenance | undefined;
  /** The labels the legacy detector was given, as fresh objects. Empty unless Mode B. */
  labels: Label[];
  legacyDetection: ShadowCaptureLegacyDetection;
}

/** What the legacy detector reported, in the shapes a caller already has. */
export type CapturedLegacyDetection =
  | { status: "DETECTED"; rooms: readonly Room[] }
  | { status: "NOT_AXIS_ALIGNED" }
  | { status: "NO_SEGMENTS" }
  | { status: "NOT_ATTEMPTED"; reason: "SNAPPING_ENABLED" };

export interface ModeBCaptureInput {
  unitTrusted: boolean;
  snappingEnabled: boolean;
  nearAxis: boolean;
  maxRoomGridCells: number | undefined;
  legacySegs: readonly Seg[];
  provenance: WallProvenance;
  labels: readonly Label[];
  detection: CapturedLegacyDetection;
}

const errName = (e: unknown): string => {
  const n =
    typeof e === "object" && e !== null
      ? (e as { name?: unknown }).name
      : undefined;
  return typeof n === "string" ? n.slice(0, 40) : "NonError";
};

/** The shell shared by every capture; flags are plain booleans/number so they cannot throw. */
function shell(
  mode: "A" | "B",
  unitTrusted: boolean,
  snappingEnabled: boolean,
  nearAxis: boolean,
  maxRoomGridCells: number | undefined,
  legacyDetection: ShadowCaptureLegacyDetection,
): ShadowCapture {
  return {
    version: SHADOW_CAPTURE_VERSION,
    mode,
    unitTrusted,
    snappingEnabled,
    nearAxis,
    maxRoomGridCells,
    legacySegs: [],
    provenance: undefined,
    labels: [],
    legacyDetection,
  };
}

/** Mode A: nothing from Mode B exists, so nothing is captured but the flags. */
export function captureModeA(input: {
  unitTrusted: boolean;
  snappingEnabled: boolean;
  maxRoomGridCells: number | undefined;
}): ShadowCapture {
  return shell(
    "A",
    input.unitTrusted,
    input.snappingEnabled,
    false,
    input.maxRoomGridCells,
    { status: "NOT_ATTEMPTED", reason: "MODE_A" },
  );
}

/**
 * Mode B capture. Never throws: a failure to copy yields a CAPTURE_FAILED capture carrying no
 * plan data, so enabling the capture can never make a parse fail.
 */
export function captureModeB(input: ModeBCaptureInput): ShadowCapture {
  try {
    const d = input.detection;
    let legacyDetection: ShadowCaptureLegacyDetection;
    if (d.status === "DETECTED") {
      // A completed detection must hand over a real room list; anything else is not a success.
      if (!Array.isArray(d.rooms)) throw new TypeError("rooms is not an array");
      legacyDetection = {
        status: "DETECTED",
        rooms: structuredClone(d.rooms) as Room[],
      };
    } else if (d.status === "NOT_ATTEMPTED") {
      legacyDetection = { status: "NOT_ATTEMPTED", reason: d.reason };
    } else {
      legacyDetection = { status: d.status };
    }
    const out = shell(
      "B",
      input.unitTrusted,
      input.snappingEnabled,
      input.nearAxis,
      input.maxRoomGridCells,
      legacyDetection,
    );
    // Explicit field copies: no object (or extra property) from the parser is shared.
    out.legacySegs = input.legacySegs.map((s) => ({
      x1: s.x1,
      y1: s.y1,
      x2: s.x2,
      y2: s.y2,
    }));
    out.provenance = structuredClone(input.provenance);
    out.labels = input.labels.map((l) => ({ x: l.x, y: l.y, text: l.text }));
    return out;
  } catch (e) {
    return shell(
      "B",
      input.unitTrusted === true,
      input.snappingEnabled === true,
      false,
      undefined,
      { status: "CAPTURE_FAILED", errorName: errName(e) },
    );
  }
}
