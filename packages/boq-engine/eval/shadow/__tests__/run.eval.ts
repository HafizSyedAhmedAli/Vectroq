// `pnpm eval:shadow` writes ../out/report.json and ../out/timings.json.
// Optional: EVAL_IOU=0.8 EVAL_IOU_SWEEP=0.6,0.7,0.9 EVAL_BOQ_ABS_TOL=0.1
// EVAL_BOQ_REL_TOL=0 EVAL_DETAILED=1 (adds labels, ids and paths, locally).
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadInventory, runEvaluation, SHADOW_EVAL_DIR } from "./dataset";

const num = (name: string) =>
  process.env[name] ? Number(process.env[name]) : undefined;

it("writes the shadow evaluation report", () => {
  const { entries, problems } = loadInventory();
  const tolerance = {
    absolute: num("EVAL_BOQ_ABS_TOL"),
    relative: num("EVAL_BOQ_REL_TOL"),
  };
  const { report, detailed, timings } = runEvaluation(
    entries,
    undefined,
    {
      iou: {
        primary: num("EVAL_IOU"),
        sweep: process.env.EVAL_IOU_SWEEP?.split(",").map(Number),
      },
      boqTolerance: Object.fromEntries(
        Object.entries(tolerance).filter(([, v]) => v !== undefined),
      ),
    },
    problems,
  );
  const out = join(SHADOW_EVAL_DIR, "out");
  mkdirSync(out, { recursive: true });
  const write = (name: string, value: unknown) =>
    writeFileSync(join(out, name), `${JSON.stringify(value, null, 2)}\n`);
  write("report.json", report);
  write("timings.json", timings);
  const local = "report.detailed.local.json";
  if (process.env.EVAL_DETAILED === "1") write(local, detailed);
  else rmSync(join(out, local), { force: true });
  console.table(
    report.results.map((r) => ({
      fixture: r.ref,
      input: r.input.drawing,
      shadow: r.shadow?.status ?? r.baseline.status,
      legacyRooms: r.baseline.roomCount,
      shadowRooms: r.legacyVsShadow?.roomCount.shadow ?? null,
      groundTruth: r.groundTruth.status,
    })),
  );
  // Fails the command, after writing, if any drawing was not evaluated.
  expect(report.results.length).toBeGreaterThan(0);
  expect(problems).toEqual([]);
  expect(report.results.filter((r) => r.input.drawing !== "OK")).toEqual([]);
});
