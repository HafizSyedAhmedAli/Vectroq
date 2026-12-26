import type { ShadowDiagnostic } from "../../../../cad-parser/src/parse-dxf-shadow";
import type { BoqComparison, Tolerance } from "./boq-compare";
import type { GroundTruthResult, IouOptions } from "./ground-truth";
import type { PairComparison } from "./compare-pair";

export const REPORT_SCHEMA_VERSION = 2 as const;

export interface EvalOptions {
  iou?: IouOptions;
  boqTolerance?: Partial<Tolerance>;
}

export type DrawingStatus =
  | "OK"
  | "ENTRY_REJECTED"
  | "DRAWING_PATH_REJECTED"
  | "DRAWING_MISSING"
  | "DRAWING_UNREADABLE"
  | "EVALUATION_ERROR";

export type Category = "synthetic" | "real-architectural";
export type WallLineMeaning =
  "centreline" | "inner-face" | "outer-face" | "unknown";

/** Facts the harness derives from the drawing. The inventory records them too. */
export interface DrawingFacts {
  entityCount: number;
  mode: "A" | "B" | null;
  unitTrusted: boolean;
  unitFeetPerUnit: number;
  shadowStatus: string;
  shadowReason: string | null;
  doors: boolean;
  windows: boolean;
  arcs: boolean;
  labels: boolean;
  rotationDeg: number;
  nearAxisSegments: number | null;
}

export interface FixtureEntry {
  id: string;
  /** Relative to the repository root. */
  path: string;
  category: Category;
  confirmedUnit?: string | number;
  wallLinesRepresent: WallLineMeaning;
  /** Only when known independently of any parser output. */
  expectedRoomCount: { value: number; source: string } | null;
  /** Relative to the repository root. */
  annotationPath: string | null;
  /** For people reading the inventory; not copied into reports. */
  knownLimitations: string[];
}

/** Deterministic: no timings, no memory, no absolute paths, no coordinates. */
export interface FixtureResult {
  id: string;
  path: string;
  category: Category;
  /** SHA-256 of the file's bytes; null if the drawing was not read. */
  dxfSha256: string | null;
  input: { drawing: DrawingStatus };
  baseline: {
    status: "PARSED" | "PARSE_FAILED" | "NOT_RUN";
    errorName: string | null;
    roomCount: number | null;
  };
  facts: DrawingFacts | null;
  shadow: {
    status: string;
    reason: string | null;
    errorName: string | null;
    segmentCount: number | null;
    /** Cells the legacy detector's grid needs for the captured segments. */
    legacyGridCells: number | null;
    /** Canonical coordinate clusters are the model's x and y lines. */
    model: ShadowDiagnostic["model"];
    nearAxis: ShadowDiagnostic["nearAxis"];
  } | null;
  /** A: legacy versus shadow. Agreement does NOT prove correctness. */
  legacyVsShadow: PairComparison | null;
  boq: BoqComparison | null;
  /** B: each parser output versus independent ground truth. */
  groundTruth: GroundTruthResult;
  expectedRoomCount: {
    value: number;
    source: string;
    legacyDelta: number | null;
    shadowDelta: number | null;
  } | null;
}

export interface Timing {
  id: string;
  legacyParseMs: number | null;
  /** Engine only; null when the engine was not invoked. */
  shadowEngineMs: number | null;
  /** parseDxfWithShadow end to end (parse + capture + shadow). */
  combinedMs: number | null;
  /** null unless Node runs with --expose-gc; indicative only. */
  retainedHeapDeltaBytes: number | null;
}
