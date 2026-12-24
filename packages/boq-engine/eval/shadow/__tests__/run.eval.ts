// `pnpm eval:shadow` writes ../out/report.json and ../out/timings.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { loadInventory, runEvaluation, SHADOW_EVAL_DIR } from "./dataset";

it("writes the shadow evaluation report", () => {
  const { report, timings } = runEvaluation(loadInventory());
  const out = join(SHADOW_EVAL_DIR, "out");
  mkdirSync(out, { recursive: true });
  const write = (name: string, value: unknown) =>
    writeFileSync(join(out, name), `${JSON.stringify(value, null, 2)}\n`);
  write("report.json", report);
  write("timings.json", timings);
  console.table(
    report.results.map((r) => ({
      fixture: r.id,
      category: r.category,
      shadow: r.shadow?.status ?? r.baseline.status,
      legacyRooms: r.baseline.roomCount,
      shadowRooms: r.legacyVsShadow?.roomCount.shadow ?? null,
      groundTruth: r.groundTruth.status,
    })),
  );
  expect(report.results.length).toBeGreaterThan(0);
});
