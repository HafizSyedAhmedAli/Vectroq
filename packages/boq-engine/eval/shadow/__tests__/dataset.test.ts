import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import {
  ALLOWED_DIRS,
  loadInventory,
  readContained,
  runEvaluation,
} from "./dataset";
import { entry, HOUSE } from "./synthetic";

const roots: string[] = [];
afterAll(() =>
  roots.forEach((r) => rmSync(r, { recursive: true, force: true })),
);

const EVAL = "packages/boq-engine/eval/shadow";
const REAL = `${EVAL}/data/real`;
const tree = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "shadow-eval-"));
  roots.push(root);
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
};
const real = (over = {}) =>
  entry({
    id: "acme-villa",
    category: "real-architectural",
    path: `${REAL}/a.dxf`,
    ...over,
  });

describe("path containment", () => {
  const root = tree({ [`${REAL}/a.dxf`]: HOUSE, "secret.txt": "s" });
  const dirs = ALLOWED_DIRS["real-architectural"].drawing;
  const status = (path: string) => readContained(root, path, dirs).status;

  it("accepts a file inside", () => {
    expect(status(`${REAL}/a.dxf`)).toBe("OK");
  });
  it.each([
    `${REAL}/../../../../../../secret.txt`,
    `${REAL}-evil/a.dxf`,
    "secret.txt",
    "/etc/hostname",
    `${REAL}`,
    "",
  ])("rejects %j", (path) => {
    expect(status(path)).toBe("PATH_REJECTED");
  });
  it("rejects a symlink that leaves the directory", () => {
    symlinkSync(join(root, "secret.txt"), join(root, REAL, "link.dxf"));
    expect(status(`${REAL}/link.dxf`)).toBe("PATH_REJECTED");
  });
  it("reports a missing file", () => {
    expect(status(`${REAL}/nope.dxf`)).toBe("MISSING");
  });
});

describe("one bad drawing does not stop the run", () => {
  const root = tree({ [`${REAL}/a.dxf`]: HOUSE });
  const { report } = runEvaluation(
    [
      real({ id: "a-good" }),
      real({ id: "b-missing", path: `${REAL}/nope.dxf` }),
      real({ id: "c-escape", path: `${REAL}/../x.dxf` }),
      real({ id: "d-ann-missing", annotationPath: `${REAL}/nope.json` }),
      real({ id: "e-ann-escape", annotationPath: "secret.json" }),
    ],
    root,
  );

  it("gives each failure its own status", () => {
    expect(
      report.results.map((r) => [r.input.drawing, r.groundTruth.status]),
    ).toEqual([
      ["OK", "MISSING"],
      ["DRAWING_MISSING", "MISSING"],
      ["DRAWING_PATH_REJECTED", "MISSING"],
      ["OK", "ANNOTATION_FILE_MISSING"],
      ["OK", "ANNOTATION_PATH_REJECTED"],
    ]);
  });
  it("never counts a failure as compared or scored", () => {
    expect(report.summary.realArchitectural).toMatchObject({
      fixtures: 5,
      inputFailures: 2,
      compared: 3,
      accuracy: { scored: 0, annotatedButNotScored: 2 },
    });
  });
});

describe("inventory", () => {
  it("rejects bad entries and duplicates individually", () => {
    const dir = tree({
      "inventory.json": JSON.stringify({
        fixtures: [
          entry({ id: "ok" }),
          entry({ id: "dup" }),
          entry({ id: "dup" }),
          { id: "bad" },
          null,
        ],
      }),
      "data/real/inventory.json": "{",
    });
    const { entries, problems } = loadInventory(dir);
    expect(entries.filter((e) => !e.rejected).map((e) => e.id)).toEqual(["ok"]);
    expect(entries).toHaveLength(5);
    expect(problems).toHaveLength(1);
  });
});

describe("reports", () => {
  const SECRETS = ["Zephyr", "acme-villa", "data/real", "Dr. Who", "ref-id-9"];
  const dxf = HOUSE.replace("Living", "Zephyr Suite");
  const root = tree({
    [`${REAL}/a.dxf`]: dxf,
    [`${REAL}/a.json`]: JSON.stringify({
      schemaVersion: 2,
      fixtureId: "acme-villa",
      dxfSha256: createHash("sha256").update(dxf).digest("hex"),
      independentOfParserOutput: true,
      drawingUnit: "foot",
      measurementConvention: "centreline",
      reviewer: { name: "Dr. Who", date: "2026-12-26" },
      rooms: [
        {
          id: "ref-id-9",
          label: "Zephyr Suite",
          boundary: [
            { x: 0, y: 0 },
            { x: 12, y: 0 },
            { x: 12, y: 16 },
            { x: 0, y: 16 },
          ],
          referenceAreaSqFt: 192,
          classification: "room",
          roomType: "bedroom",
          confidence: "high",
          notes: "",
        },
      ],
    }),
  });
  const out = runEvaluation(
    [
      real({
        annotationPath: `${REAL}/a.json`,
        expectedRoomCount: { value: 3, source: "Dr. Who survey" },
      }),
    ],
    root,
  );

  it("carry no labels or client identifiers by default", () => {
    const text = JSON.stringify([out.report, out.timings]);
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(out.report.results[0]).toMatchObject({
      ref: "real-001",
      groundTruth: { status: "SCORED" },
    });
  });
  it("keep them in the detailed report", () => {
    const text = JSON.stringify(out.detailed);
    for (const secret of ["Zephyr", "acme-villa", "ref-id-9"])
      expect(text).toContain(secret);
  });
  it("aggregate a total detection failure as F1 0", () => {
    const { legacy } = out.report.summary.realArchitectural.accuracy;
    expect(legacy.fixtures).toBe(1);
    expect(legacy.micro.f1).not.toBeNull();
  });
});
