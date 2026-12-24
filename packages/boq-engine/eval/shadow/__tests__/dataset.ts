// Loads the fixture inventory and runs it into a deterministic report.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateFixture } from "./evaluate";
import {
  REPORT_SCHEMA_VERSION,
  type FixtureEntry,
  type FixtureResult,
} from "./types";

export const SHADOW_EVAL_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
);
export const REPO_ROOT = resolve(SHADOW_EVAL_DIR, "../../../..");
const REAL_PREFIX = "packages/boq-engine/eval/shadow/data/real/";

const readEntries = (file: string): FixtureEntry[] =>
  existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).fixtures : [];

/** Committed entries are synthetic; real drawings stay in the ignored data/real/. */
export function loadInventory(dir = SHADOW_EVAL_DIR): FixtureEntry[] {
  const synthetic = readEntries(join(dir, "inventory.json"));
  const real = readEntries(join(dir, "data/real/inventory.json"));
  for (const e of synthetic)
    if (e.category !== "synthetic")
      throw new Error(`${e.id}: committed inventory is synthetic only`);
  for (const e of real)
    if (e.category !== "real-architectural" || !e.path.startsWith(REAL_PREFIX))
      throw new Error(`${e.id}: real drawings must live under ${REAL_PREFIX}`);
  const all = [...synthetic, ...real].sort((a, b) => a.id.localeCompare(b.id));
  if (new Set(all.map((e) => e.id)).size !== all.length)
    throw new Error("duplicate fixture id");
  return all;
}

export function runEvaluation(entries: FixtureEntry[], root = REPO_ROOT) {
  const runs = [...entries]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((entry) => {
      const annotation = entry.annotationPath
        ? join(root, entry.annotationPath)
        : null;
      return evaluateFixture({
        entry,
        dxfText: readFileSync(join(root, entry.path), "utf8"),
        annotationText:
          annotation && existsSync(annotation)
            ? readFileSync(annotation, "utf8")
            : null,
      });
    });
  const summary = (results: FixtureResult[]) => ({
    fixtures: results.length,
    compared: results.filter((r) => r.shadow?.status === "COMPARED").length,
    parseFailures: results.filter((r) => r.baseline.status === "PARSE_FAILED")
      .length,
    groundTruthScored: results.filter((r) => r.groundTruth.status === "SCORED")
      .length,
  });
  const results = runs.map((r) => r.result);
  return {
    report: {
      schemaVersion: REPORT_SCHEMA_VERSION,
      notice:
        "Legacy-versus-shadow agreement does not prove correctness. Synthetic fixtures are not real-world validation.",
      summary: {
        synthetic: summary(results.filter((r) => r.category === "synthetic")),
        realArchitectural: summary(
          results.filter((r) => r.category === "real-architectural"),
        ),
      },
      results,
    },
    timings: runs.map((r) => r.timing),
  };
}
