// Loads the fixture inventory and runs it into a deterministic report. A bad
// entry or drawing gets a status; it never stops the other drawings.
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateFixture } from "./evaluate";
import { resolveTolerance } from "./boq-compare";
import { resolveIou, type GroundTruthStatus } from "./ground-truth";
import { redact, summarise } from "./report";
import {
  REPORT_SCHEMA_VERSION,
  type Category,
  type DrawingStatus,
  type EvalOptions,
  type FixtureEntry,
  type FixtureResult,
  type Timing,
} from "./types";

export const SHADOW_EVAL_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const REPO_ROOT = resolve(SHADOW_EVAL_DIR, "../../../..");

const EVAL = "packages/boq-engine/eval/shadow/";
/** Where each kind of file may live, relative to the repository root. */
export const ALLOWED_DIRS = {
  synthetic: {
    drawing: [
      "packages/cad-parser/fixtures",
      "apps/web/public/samples",
      `${EVAL}data/synthetic`,
    ],
    annotation: [`${EVAL}data/synthetic`],
  },
  "real-architectural": {
    drawing: [`${EVAL}data/real`],
    annotation: [`${EVAL}data/real`],
  },
};

const within = (dir: string, file: string) => {
  const r = relative(dir, file);
  return r !== "" && r !== ".." && !r.startsWith(`..${sep}`) && !isAbsolute(r);
};

export type ReadOutcome =
  | { status: "OK"; bytes: Buffer }
  | { status: "PATH_REJECTED" | "MISSING" | "UNREADABLE" };

/** Reads a repo-relative path only if it, and its symlink target, stay inside. */
export function readContained(
  root: string,
  path: string,
  dirs: string[],
): ReadOutcome {
  if (!path || isAbsolute(path) || path.includes("\0"))
    return { status: "PATH_REJECTED" };
  const file = resolve(root, path);
  const allowed = dirs
    .map((d) => resolve(root, d))
    .filter((d) => within(d, file));
  if (!allowed.length) return { status: "PATH_REJECTED" };
  if (!existsSync(file)) return { status: "MISSING" };
  try {
    const real = realpathSync(file);
    if (!allowed.some((d) => within(realpathSync(d), real)))
      return { status: "PATH_REJECTED" };
    if (!statSync(real).isFile()) return { status: "UNREADABLE" };
    return { status: "OK", bytes: readFileSync(real) };
  } catch {
    return { status: "UNREADABLE" };
  }
}

export type LoadedEntry = FixtureEntry & { rejected?: true };

const isText = (v: unknown): v is string => typeof v === "string" && v !== "";

const validEntry = (e: Partial<FixtureEntry>, category: Category) =>
  isText(e.id) &&
  isText(e.path) &&
  e.category === category &&
  ["centreline", "inner-face", "outer-face", "unknown"].includes(
    e.wallLinesRepresent as string,
  ) &&
  (e.annotationPath === null || isText(e.annotationPath));

/** Committed entries are synthetic; real drawings stay in the ignored data/real/. */
export function loadInventory(dir = SHADOW_EVAL_DIR) {
  const problems: string[] = [];
  const read = (file: string, category: Category): LoadedEntry[] => {
    const path = join(dir, file);
    if (!existsSync(path)) return [];
    let list: unknown;
    try {
      list = JSON.parse(readFileSync(path, "utf8")).fixtures;
    } catch {
      list = null;
    }
    if (!Array.isArray(list)) {
      problems.push(`${category} inventory is not a readable fixture list`);
      return [];
    }
    return list.map((raw, i) => {
      const e = (raw ?? {}) as FixtureEntry;
      if (validEntry(e, category)) return e;
      return {
        id: isText(e.id) ? e.id : `${category}-entry-${i}`,
        path: "",
        category,
        wallLinesRepresent: "unknown",
        expectedRoomCount: null,
        annotationPath: null,
        knownLimitations: [],
        rejected: true,
      };
    });
  };
  const all = [
    ...read("inventory.json", "synthetic"),
    ...read("data/real/inventory.json", "real-architectural"),
  ];
  const seen = new Map<string, number>();
  for (const e of all) seen.set(e.id, (seen.get(e.id) ?? 0) + 1);
  const entries = all.map((e, i) =>
    seen.get(e.id)! > 1
      ? { ...e, id: `${e.id}#${i}`, rejected: true as const }
      : e,
  );
  return { entries, problems };
}

const notRun = (
  entry: LoadedEntry,
  drawing: DrawingStatus,
): { result: FixtureResult; timing: Timing } => ({
  result: {
    id: entry.id,
    path: entry.path,
    category: entry.category,
    dxfSha256: null,
    input: { drawing },
    baseline: { status: "NOT_RUN", errorName: null, roomCount: null },
    facts: null,
    shadow: null,
    legacyVsShadow: null,
    boq: null,
    groundTruth: {
      status: entry.annotationPath ? "NOT_COMPARABLE" : "MISSING",
      problems: entry.annotationPath ? ["drawing was not evaluated"] : [],
      warnings: [],
      iouThreshold: resolveIou().primary,
      alignment: null,
      legacy: null,
      shadow: null,
      sensitivity: [],
    },
    expectedRoomCount: null,
  },
  timing: {
    id: entry.id,
    legacyParseMs: null,
    shadowEngineMs: null,
    combinedMs: null,
    retainedHeapDeltaBytes: null,
  },
});

const ANNOTATION_FAILURE: Record<string, GroundTruthStatus> = {
  PATH_REJECTED: "ANNOTATION_PATH_REJECTED",
  MISSING: "ANNOTATION_FILE_MISSING",
  UNREADABLE: "ANNOTATION_UNREADABLE",
};

function runOne(entry: LoadedEntry, root: string, options: EvalOptions) {
  if (entry.rejected) return notRun(entry, "ENTRY_REJECTED");
  const dirs = ALLOWED_DIRS[entry.category];
  const drawing = readContained(root, entry.path, dirs.drawing);
  if (drawing.status !== "OK")
    return notRun(entry, `DRAWING_${drawing.status}`);
  const annotation = entry.annotationPath
    ? readContained(root, entry.annotationPath, dirs.annotation)
    : null;
  try {
    return evaluateFixture({
      entry,
      dxf: drawing.bytes,
      annotationText:
        annotation?.status === "OK" ? annotation.bytes.toString("utf8") : null,
      annotationStatus:
        annotation && annotation.status !== "OK"
          ? ANNOTATION_FAILURE[annotation.status]
          : undefined,
      options,
    });
  } catch {
    return notRun(entry, "EVALUATION_ERROR");
  }
}

export function runEvaluation(
  entries: LoadedEntry[],
  root = REPO_ROOT,
  options: EvalOptions = {},
  problems: string[] = [],
) {
  // Bad options are a caller error, not a per-drawing failure.
  resolveIou(options.iou);
  resolveTolerance(options.boqTolerance);
  const sorted = [...entries].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const runs = sorted.map((entry) => runOne(entry, root, options));
  let real = 0;
  const refs = sorted.map((e) =>
    e.category === "synthetic"
      ? e.id
      : `real-${String(++real).padStart(3, "0")}`,
  );
  const results = runs.map((r) => r.result);
  const header = {
    schemaVersion: REPORT_SCHEMA_VERSION,
    notice:
      "Legacy-versus-shadow and BOQ differences do not prove correctness. Synthetic fixtures are not real-world validation.",
    inventoryProblems: problems,
    summary: {
      synthetic: summarise(results.filter((r) => r.category === "synthetic")),
      realArchitectural: summarise(
        results.filter((r) => r.category === "real-architectural"),
      ),
    },
  };
  return {
    report: { ...header, results: results.map((r, i) => redact(r, refs[i])) },
    /** Contains labels, ids and paths. Written only on request. */
    detailed: {
      ...header,
      results: results.map((r, i) => ({ ref: refs[i], ...r })),
    },
    timings: runs.map((r, i) => ({ ...r.timing, id: refs[i] })),
  };
}
