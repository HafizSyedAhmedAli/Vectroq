import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { evaluateFixture } from "./evaluate";
import { entry, HOUSE } from "./synthetic";

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const truthRoom = (
  id: string,
  label: string | null,
  b: [number, number, number, number],
  classification = "room",
) => ({
  id,
  label,
  boundary: box(...b),
  referenceAreaSqFt: (b[2] - b[0]) * (b[3] - b[1]),
  classification,
  confidence: "high",
  notes: "",
});
const annotation = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    schemaVersion: 1,
    fixtureId: "synthetic-house",
    dxfSha256: createHash("sha256").update(HOUSE).digest("hex"),
    independentOfParserOutput: true,
    measurementConvention: "centreline",
    reviewer: { name: "Test", date: "2026-12-24" },
    rooms: [
      truthRoom("living", "Living", [0, 0, 12, 16]),
      truthRoom("kitchen", "Kitchen", [12, 0, 24, 8]),
      truthRoom("bath", "Bath", [12, 8, 24, 16]),
    ],
    ...over,
  });
const truth = (annotationText: string | null, over = {}) =>
  evaluateFixture({ entry: entry(over), dxfText: HOUSE, annotationText }).result
    .groundTruth;

describe("independent ground truth", () => {
  it("is MISSING, never a pass, without an annotation", () => {
    expect(truth(null)).toMatchObject({
      status: "MISSING",
      legacy: null,
      shadow: null,
    });
  });

  it.each([
    ["bad JSON", "{"],
    ["not independent", annotation({ independentOfParserOutput: false })],
    ["stale drawing", annotation({ dxfSha256: "0".repeat(64) })],
    ["no reviewer", annotation({ reviewer: undefined })],
    [
      "diagonal boundary",
      annotation({
        rooms: [
          {
            ...truthRoom("a", null, [0, 0, 1, 1]),
            boundary: [
              { x: 0, y: 0 },
              { x: 10, y: 3 },
              { x: 10, y: 10 },
              { x: 0, y: 10 },
            ],
          },
        ],
      }),
    ],
    [
      "overlapping rooms",
      annotation({
        rooms: [
          truthRoom("a", null, [0, 0, 12, 16]),
          truthRoom("b", null, [6, 0, 18, 16]),
        ],
      }),
    ],
  ])("reports %s as INVALID", (_name, text) => {
    const r = truth(text);
    expect(r.status).toBe("INVALID");
    expect(r.problems.length).toBeGreaterThan(0);
    expect(r.legacy).toBeNull();
  });

  it("refuses to score across measurement conventions", () => {
    expect(truth(annotation(), { wallLinesRepresent: "unknown" }).status).toBe(
      "NOT_COMPARABLE",
    );
  });

  it("scores both parser outputs", () => {
    const r = truth(annotation());
    expect(r.status).toBe("SCORED");
    for (const side of [r.legacy, r.shadow])
      expect(side).toMatchObject({
        precision: 1,
        recall: 1,
        f1: 1,
        labels: { compared: 3, agreeing: 3 },
      });
  });

  it("counts a detected courtyard as a false positive and a miss as lost recall", () => {
    const r = truth(
      annotation({
        rooms: [
          truthRoom("living", "Living", [0, 0, 12, 16]),
          truthRoom("court", null, [12, 0, 24, 8], "courtyard"),
          truthRoom("bath", "Bath", [12, 8, 24, 16]),
          truthRoom("porch", null, [30, 0, 40, 10]),
        ],
      }),
    );
    expect(r.legacy).toMatchObject({
      truthRooms: 3,
      matched: 2,
      missed: 1,
      falsePositives: 1,
      onNonRoom: { courtyard: 1 },
    });
    expect(r.legacy?.precision).toBeCloseTo(2 / 3);
    expect(r.legacy?.recall).toBeCloseTo(2 / 3);
  });
});
