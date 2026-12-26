import { expect, it } from "vitest";
import { score } from "./ground-truth";
import { summarise } from "./report";
import type { FixtureResult } from "./types";
import { toParserFrame } from "./annotations";

it("keeps a fixture with no detections in every F1 average", () => {
  const box = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const truth = toParserFrame(
    {
      rooms: [
        {
          boundary: box,
          classification: "room",
          roomType: "kitchen",
          referenceAreaSqFt: 100,
          label: null,
        },
      ],
    } as never,
    1,
    0,
  );
  if (!truth.ok) throw new Error("fixture");
  const perfect = score(truth.rooms, [
    { id: "a", name: "a", type: "kitchen", area: 100, shapes: [box] },
  ]);
  const nothing = score(truth.rooms, []);
  const results = [perfect, nothing].map(
    (a) =>
      ({
        input: { drawing: "OK" },
        baseline: { status: "PARSED" },
        shadow: null,
        groundTruth: { status: "SCORED", legacy: a, shadow: a },
      }) as unknown as FixtureResult,
  );
  const { legacy } = summarise(results).accuracy;
  expect(legacy).toMatchObject({
    fixtures: 2,
    macroF1: 0.5,
    f1UndefinedFixtures: 0,
  });
  expect(legacy.micro.f1).toBeCloseTo(2 / 3);
});
