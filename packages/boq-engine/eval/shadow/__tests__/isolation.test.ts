import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";
import { REPO_ROOT, SHADOW_EVAL_DIR } from "./dataset";

const SKIP = new Set(["node_modules", "dist", ".next", ".git", "coverage"]);
const IMPORT = /(?:from|import|require)\s*\(?\s*["'`]([^"'`]+)["'`]/g;

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (path === SHADOW_EVAL_DIR) continue;
    if (statSync(path).isDirectory()) yield* sources(path);
    else if (/\.[cm]?[jt]sx?$/.test(name)) yield path;
  }
}

it("no file outside the harness imports it", () => {
  const files = ["apps", "packages"].flatMap((d) => [
    ...sources(join(REPO_ROOT, d)),
  ]);
  expect(files.length).toBeGreaterThan(50);
  const offenders = files.filter((file) =>
    [...readFileSync(file, "utf8").matchAll(IMPORT)].some((m) =>
      /eval\/shadow(\/|$)/.test(m[1]),
    ),
  );
  expect(offenders.map((f) => relative(REPO_ROOT, f))).toEqual([]);
});
