// One drawing: ordinary parse (authoritative), opt-in shadow wrapper, comparisons.
//
// Canonical rooms are not exposed by the wrapper, so they are observed through the
// engine's `compare` hook (an existing test seam), cloned in memory, and dropped
// after scoring. No canonical coordinate is written to any result.
import { createHash } from "node:crypto";
import {
  parseDxf,
  type ParseOptions,
} from "../../../../cad-parser/src/parse-dxf";
import { parseDxfWithShadow } from "../../../../cad-parser/src/parse-dxf-shadow";
import {
  compareRooms,
  type RoomComparison,
} from "../../../../cad-parser/src/room-comparison";
import {
  MAX_ROOM_GRID_CELLS,
  roomGridSize,
} from "../../../../cad-parser/src/room-grid";
import { runRoomGridShadow } from "../../../../cad-parser/src/room-grid-shadow";
import type { Room } from "../../../../shared-types/src";
import { captureForEvaluation } from "./capture.test.support";
import { compareBoq } from "./boq-compare";
import { summarisePair } from "./compare-pair";
import { drawingPresence } from "./drawing";
import { evaluateGroundTruth, type GroundTruthStatus } from "./ground-truth";
import type {
  DrawingFacts,
  EvalOptions,
  FixtureEntry,
  FixtureResult,
  Timing,
} from "./types";

export interface EvaluateInput {
  entry: FixtureEntry;
  /** The file's bytes. They identify the drawing; decoding is only for parsing. */
  dxf: Buffer;
  annotationText: string | null;
  /** Why there is no annotation text. */
  annotationStatus?: GroundTruthStatus;
  /** Lowers the parser's ceilings. A higher grid-cell limit is refused. */
  limits?: { maxSegments?: number; maxRoomGridCells?: number };
  options?: EvalOptions;
}

/** Test seams. */
export interface EvaluateDeps {
  engine?: typeof runRoomGridShadow;
  now?: () => number;
}

const errorName = (e: unknown) =>
  e instanceof Error ? e.name.slice(0, 40) : "NonError";

const heap = () => {
  const gc = (globalThis as { gc?: () => void }).gc;
  if (!gc) return null;
  gc();
  return process.memoryUsage().heapUsed;
};

export function evaluateFixture(
  input: EvaluateInput,
  deps: EvaluateDeps = {},
): { result: FixtureResult; timing: Timing } {
  const { entry } = input;
  if ((input.limits?.maxRoomGridCells ?? 0) > MAX_ROOM_GRID_CELLS)
    throw new RangeError("maxRoomGridCells may only be lowered");
  // Same decoding as the upload route (File.text()).
  const dxfText = input.dxf.toString("utf8");
  const engine = deps.engine ?? runRoomGridShadow;
  const now = deps.now ?? (() => performance.now());
  const sha = createHash("sha256").update(input.dxf).digest("hex");
  const options: ParseOptions = {
    ...(entry.confirmedUnit !== undefined
      ? { confirmedUnit: entry.confirmedUnit as ParseOptions["confirmedUnit"] }
      : {}),
    ...(input.limits?.maxRoomGridCells !== undefined
      ? { maxRoomGridCells: input.limits.maxRoomGridCells }
      : {}),
  };
  const timing: Timing = {
    id: entry.id,
    legacyParseMs: null,
    shadowEngineMs: null,
    combinedMs: null,
    retainedHeapDeltaBytes: null,
  };
  const truthFor = (
    over: Partial<Parameters<typeof evaluateGroundTruth>[0]> = {},
  ) =>
    evaluateGroundTruth({
      annotationText: input.annotationText,
      annotationStatus: input.annotationStatus,
      iou: input.options?.iou,
      fixtureId: entry.id,
      dxfSha256: sha,
      wallLinesRepresent: entry.wallLinesRepresent,
      unitTrusted: false,
      feetPerUnit: 1,
      rotationRad: 0,
      legacyRooms: null,
      shadowRooms: null,
      ...over,
    });
  const result: FixtureResult = {
    id: entry.id,
    path: entry.path,
    category: entry.category,
    dxfSha256: sha,
    input: { drawing: "OK" },
    baseline: { status: "PARSE_FAILED", errorName: null, roomCount: null },
    facts: null,
    shadow: null,
    legacyVsShadow: null,
    boq: null,
    groundTruth: truthFor(),
    expectedRoomCount: entry.expectedRoomCount && {
      ...entry.expectedRoomCount,
      legacyDelta: null,
      shadowDelta: null,
    },
  };

  // 1. Authoritative baseline.
  let baseline: ReturnType<typeof parseDxf>;
  const before = heap();
  try {
    const t = now();
    baseline = parseDxf(dxfText, options);
    timing.legacyParseMs = now() - t;
  } catch (e) {
    result.baseline.errorName = errorName(e);
    return { result, timing };
  }
  const legacyRooms = baseline.geometry.rooms;
  result.baseline = {
    status: "PARSED",
    errorName: null,
    roomCount: legacyRooms.length,
  };

  // 2. Opt-in shadow wrapper.
  const t = now();
  const wrapped = parseDxfWithShadow(dxfText, {
    ...options,
    shadow: { enabled: true, maxSegments: input.limits?.maxSegments },
  });
  timing.combinedMs = now() - t;
  timing.shadowEngineMs = wrapped.shadowTiming?.elapsedMs ?? null;
  const after = heap();
  if (before !== null && after !== null)
    timing.retainedHeapDeltaBytes = after - before;
  const diag = wrapped.shadow;

  // 3. A separate capture, to observe the canonical rooms.
  const capture = captureForEvaluation(dxfText, options);
  let status: string = diag.status;
  let reason: string | null = diag.reason;
  let failure: string | null = diag.errorName;
  let shadowRooms: Room[] | null = null;
  let comparison: RoomComparison | null = null;
  const det = capture?.legacyDetection;
  if (diag.status === "COMPARED" && capture && det?.status === "DETECTED") {
    try {
      const run = engine(
        {
          mode: capture.mode,
          unitTrusted: capture.unitTrusted,
          snappingEnabled: capture.snappingEnabled,
          legacySegs: capture.legacySegs,
          legacyRooms: det.rooms,
          provenance: capture.provenance,
          labels: capture.labels,
          nearAxis: capture.nearAxis,
          maxRoomGridCells: capture.maxRoomGridCells,
        },
        {
          enabled: true,
          maxSegments: input.limits?.maxSegments,
          hooks: {
            compare: (legacy, canonical, o) => {
              shadowRooms = structuredClone(canonical) as Room[];
              return compareRooms(legacy, canonical, o);
            },
          },
        },
      );
      comparison = run.comparison;
      const same =
        run.status === "COMPARED" &&
        run.comparison?.canonicalRoomCount ===
          diag.comparison?.canonicalRoomCount &&
        run.comparison?.canonicalTotalArea ===
          diag.comparison?.canonicalTotalArea;
      if (!same) {
        status = "ERROR";
        reason = "HARNESS_INCONSISTENT";
        failure = run.errorName;
      }
    } catch (e) {
      status = "ERROR";
      reason = "HARNESS_ENGINE_THREW";
      failure = errorName(e);
    }
    if (status !== "COMPARED") {
      shadowRooms = null;
      comparison = null;
    }
  }
  const rooms = shadowRooms as Room[] | null;

  result.shadow = {
    status,
    reason,
    errorName: failure,
    segmentCount: diag.segmentCount,
    legacyGridCells:
      capture?.mode === "B" && capture.legacySegs.length
        ? roomGridSize(capture.legacySegs).cells
        : null,
    model: diag.model,
    nearAxis: diag.nearAxis,
  };
  const { entityCount, ...presence } = drawingPresence(dxfText);
  const unit = baseline.meta.unit;
  const rotationRad = baseline.meta.rotationRad ?? 0;
  const facts: DrawingFacts = {
    entityCount,
    mode: capture?.mode ?? null,
    unitTrusted: !unit.needsConfirmation,
    unitFeetPerUnit: unit.feetPerUnit,
    shadowStatus: status,
    shadowReason: reason,
    ...presence,
    rotationDeg: Math.round(((rotationRad * 180) / Math.PI) * 1e4) / 1e4,
    // The legacy parser's own count, so it exists even when the shadow declines.
    nearAxisSegments:
      det?.status === "DETECTED"
        ? Number(baseline.meta.stats.roomGridNearAxisSegments ?? 0)
        : null,
  };
  result.facts = facts;
  if (rooms && comparison) {
    result.legacyVsShadow = summarisePair(legacyRooms, rooms, comparison);
    result.boq = compareBoq(
      baseline.geometry,
      { ...wrapped.geometry, rooms },
      input.options?.boqTolerance,
    );
  }
  result.groundTruth = truthFor({
    unitTrusted: facts.unitTrusted,
    feetPerUnit: unit.feetPerUnit,
    rotationRad,
    legacyRooms,
    shadowRooms: rooms,
  });
  if (result.expectedRoomCount) {
    const n = result.expectedRoomCount.value;
    result.expectedRoomCount.legacyDelta = legacyRooms.length - n;
    result.expectedRoomCount.shadowDelta = rooms ? rooms.length - n : null;
  }
  return { result, timing };
}
