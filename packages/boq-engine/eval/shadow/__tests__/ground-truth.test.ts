import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Room, RoomType } from "../../../../shared-types/src";
import { toParserFrame } from "./annotations";
import { evaluateFixture } from "./evaluate";
import { resolveIou, score, scoresFrom } from "./ground-truth";
import { entry, HOUSE } from "./synthetic";

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
type Box = [number, number, number, number];
const ref = (
  b: Box,
  classification = "room",
  roomType: string | null = "other_unknown",
  label: string | null = null,
) => ({
  id: `id-${b.join("-")}-${classification}`,
  label,
  boundary: box(...b),
  referenceAreaSqFt: (b[2] - b[0]) * (b[3] - b[1]),
  classification,
  roomType: classification === "room" ? roomType : null,
  confidence: "high",
  notes: "",
});
const truth = (rooms: unknown[]) => {
  const out = toParserFrame({ rooms } as never, 1, 0);
  if (!out.ok) throw new Error(out.errors.join());
  return out.rooms;
};
const det = (id: string, b: Box, type: RoomType = "general"): Room => ({
  id,
  name: "Room 1",
  type,
  area: (b[2] - b[0]) * (b[3] - b[1]),
  shapes: [box(...b)],
});

const A: Box = [0, 0, 10, 10];
const B: Box = [10, 0, 20, 10];
const two = truth([ref(A), ref(B)]);
const junk = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    det(`s${i}`, [30 + i * 2, 0, 30.5 + i * 2, 1]),
  );

describe("C1: empty sets", () => {
  it("scores zero detections as recall 0 and F1 0, precision undefined", () => {
    expect(score(two, [])).toMatchObject({
      precision: null,
      recall: 0,
      f1: 0,
      missed: 2,
    });
  });
  it("scores detections with no reference rooms as precision 0 and F1 0", () => {
    expect(score(truth([ref(A, "courtyard")]), [det("x", A)])).toMatchObject({
      precision: 0,
      recall: null,
      f1: 0,
    });
  });
  it("leaves everything undefined only when both sets are empty", () => {
    expect(score(truth([]), [])).toMatchObject({
      precision: null,
      recall: null,
      f1: null,
    });
    expect(scoresFrom(0, 5, 5).f1).toBe(0);
  });
});

describe("C2: slivers", () => {
  it("counts junk slivers as false positives", () => {
    const r = score(two, [det("a", A), det("b", B), ...junk(2)]);
    expect(r).toMatchObject({
      matched: 2,
      falsePositives: 2,
      precision: 0.5,
      recall: 1,
      slivers: { detected: 2, matched: 0, falsePositives: 2, ignored: 0 },
    });
  });
  it("matches an annotated small room once, without also counting it", () => {
    const tiny: Box = [30, 0, 30.5, 1];
    const r = score(truth([ref(A), ref(tiny)]), [det("a", A), det("t", tiny)]);
    expect(r).toMatchObject({
      matched: 2,
      falsePositives: 0,
      precision: 1,
      slivers: { detected: 1, matched: 1, falsePositives: 0 },
    });
  });
  it("accounts for every detection", () => {
    const r = score(truth([ref(A), ref([30, 0, 40, 10], "excluded")]), [
      det("a", A),
      det("x", [30, 0, 40, 10]),
      ...junk(1),
      det("n", B),
    ]);
    expect(r.matched + r.falsePositives + r.ignoredInExclusions).toBe(
      r.detectedRooms,
    );
  });
});

describe("exclusions", () => {
  it("never erases a detection that matches a genuine room", () => {
    const r = score(truth([ref(A), ref([0, 0, 6, 10], "excluded")]), [
      det("a", A),
    ]);
    expect(r).toMatchObject({ matched: 1, recall: 1, ignoredInExclusions: 0 });
    expect(r.reviewNotes.map((n) => n.code)).toEqual([
      "EXCLUSION_OVERLAPS_ROOM",
      "MATCHED_DETECTION_IN_EXCLUSION",
    ]);
  });
  it("keeps and flags an ambiguous unmatched detection", () => {
    const r = score(truth([ref(A), ref([0, 0, 8, 10], "excluded")]), [
      det("half", [0, 0, 6, 10]),
    ]);
    expect(r).toMatchObject({ falsePositives: 1, ignoredInExclusions: 0 });
    expect(r.reviewNotes.map((n) => n.code)).toContain(
      "AMBIGUOUS_EXCLUSION_DETECTION",
    );
  });
  it("uses the union of overlapping exclusions", () => {
    const r = score(
      truth([
        ref([30, 0, 34, 10], "excluded"),
        ref([32, 0, 36, 10], "excluded"),
      ]),
      // 6 of 10 ft covered by the union; 4 ft by either alone.
      [det("x", [30, 0, 40, 10])],
    );
    expect(r.ignoredInExclusions).toBe(1);
  });
  it.each(["courtyard", "cavity"])(
    "scores a room beside a %s normally",
    (kind) => {
      const r = score(truth([ref(A), ref(B, kind)]), [
        det("a", A),
        det("b", B),
      ]);
      expect(r).toMatchObject({
        matched: 1,
        falsePositives: 1,
        onNonRoom: { [kind]: 1 },
        reviewNotes: [],
      });
    },
  );
});

describe("C4: room types", () => {
  const C: Box = [20, 0, 30, 10];
  const D: Box = [30, 0, 40, 10];
  const t = truth([
    ref(A, "room", "bathroom"),
    ref(B, "room", "bedroom"),
    ref(C, "room", "kitchen"),
  ]);
  const r = score(t, [
    det("a", A, "general"),
    det("b", B, "kitchen"),
    det("x", D, "bathroom"),
  ]);

  it("builds a confusion matrix and reports the unmatched separately", () => {
    expect(r.roomTypes.confusion.bathroom.general).toBe(1);
    expect(r.roomTypes.confusion.bedroom.kitchen).toBe(1);
    expect(r.roomTypes.unmatchedReference.kitchen).toBe(1);
    expect(r.roomTypes.falsePositiveDetections.bathroom).toBe(1);
    expect(r.roomTypes.perClass.kitchen).toMatchObject({
      tp: 0,
      fp: 1,
      precision: 0,
    });
  });

  it("explains the wet-area and bathroom differences exactly", () => {
    const { reference, detected, wetAreaDifference, bathroomCountDifference } =
      r.boqRoomTotals;
    const sum = (o: Record<string, number>) =>
      Object.values(o).reduce((a, b) => a + b, 0);
    expect(sum(wetAreaDifference)).toBe(
      detected.wetRoomArea - reference.wetRoomArea,
    );
    expect(sum(bathroomCountDifference)).toBe(
      detected.bathroomCount - reference.bathroomCount,
    );
    expect(wetAreaDifference).toMatchObject({
      reclassifiedToWet: 100,
      reclassifiedToDry: -100,
      missedRooms: -100,
      falsePositives: 100,
    });
  });

  it("reports area error for matched rooms and what it leaves out", () => {
    expect(r.areaError).toMatchObject({
      matchedRooms: 2,
      meanAbsoluteSqFt: 0,
      notIncluded: { missedReferenceRooms: 1, falsePositiveDetections: 1 },
    });
  });
});

const annotation = (
  over: Record<string, unknown> = {},
  bytes: string | Buffer = HOUSE,
) =>
  JSON.stringify({
    schemaVersion: 2,
    fixtureId: "synthetic-house",
    dxfSha256: createHash("sha256").update(bytes).digest("hex"),
    independentOfParserOutput: true,
    drawingUnit: "foot",
    measurementConvention: "centreline",
    reviewer: { name: "Test", date: "2026-12-26" },
    rooms: [
      ref([0, 0, 12, 16], "room", "living_general", "Living"),
      ref([12, 0, 24, 8], "room", "kitchen", "Kitchen"),
      ref([12, 8, 24, 16], "room", "bathroom", "Bath"),
    ],
    ...over,
  });
const run = (
  annotationText: string | null,
  over = {},
  dxf = Buffer.from(HOUSE),
  options = {},
) =>
  evaluateFixture({ entry: entry(over), dxf, annotationText, options }).result;

describe("annotations end to end", () => {
  it("is MISSING, never a pass, without an annotation", () => {
    expect(run(null).groundTruth).toMatchObject({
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
    ["no unit", annotation({ drawingUnit: undefined })],
    ["a room without a type", annotation({ rooms: [ref(A, "room", null)] })],
    ["overlapping rooms", annotation({ rooms: [ref(A), ref([5, 0, 15, 10])] })],
    [
      "diagonal boundary",
      annotation({
        rooms: [
          {
            ...ref(A),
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
  ])("reports %s as INVALID", (_name, text) => {
    const r = run(text).groundTruth;
    expect(r.status).toBe("INVALID");
    expect(r.problems.length).toBeGreaterThan(0);
    expect(r.problems.join()).not.toContain("id-");
    expect(r.legacy).toBeNull();
  });

  it("refuses to score across conventions or units", () => {
    expect(
      run(annotation(), { wallLinesRepresent: "unknown" }).groundTruth.status,
    ).toBe("NOT_COMPARABLE");
    expect(
      run(annotation({ drawingUnit: "metre" })).groundTruth.problems,
    ).toEqual(["parser and annotation units disagree"]);
  });

  it("scores both outputs, says how they were aligned, and sweeps thresholds", () => {
    const r = run(annotation(), {}, undefined, {
      iou: { primary: 0.75, sweep: [0.6, 0.95] },
    }).groundTruth;
    expect(r.status).toBe("SCORED");
    expect(r.iouThreshold).toBe(0.75);
    expect(r.alignment).toEqual({
      unit: "annotation",
      rotation: "none",
      fullyIndependent: true,
    });
    expect(r.sensitivity.map((s) => s.threshold)).toEqual([0.6, 0.75, 0.95]);
    for (const side of [r.legacy, r.shadow])
      expect(side).toMatchObject({
        precision: 1,
        recall: 1,
        f1: 1,
        labels: { compared: 3, agreeing: 3 },
      });
  });

  it("changes the result with the threshold", () => {
    const t = truth([ref(A)]);
    const off = [det("a", [0, 0, 10, 7.5])];
    expect(score(t, off, 0.7).matched).toBe(1);
    expect(score(t, off, 0.8).matched).toBe(0);
    expect(() => resolveIou({ primary: 0.5 })).toThrow(RangeError);
  });

  it("C3: identifies a non-UTF-8 drawing by its bytes", () => {
    const bytes = Buffer.from(HOUSE.replace("Living", "Caf\u00e9"), "latin1");
    expect(bytes.equals(Buffer.from(bytes.toString("utf8")))).toBe(false);
    const r = run(annotation({}, bytes), {}, bytes);
    expect(r.dxfSha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(r.groundTruth.status).toBe("SCORED");
  });
});
