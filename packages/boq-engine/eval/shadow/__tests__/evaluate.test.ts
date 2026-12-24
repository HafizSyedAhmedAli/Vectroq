import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseDxf } from "../../../../cad-parser/src/parse-dxf";
import { runRoomGridShadow } from "../../../../cad-parser/src/room-grid-shadow";
import type { Room } from "../../../../shared-types/src";
import { calculateBoq } from "../../../src/calculate-boq";
import { compareBoq, evalRateCard } from "./boq-compare";
import { loadInventory, runEvaluation } from "./dataset";
import { evaluateFixture } from "./evaluate";
import {
  entry,
  HOUSE,
  LEGACY_LOSES_ROOM,
  NEAR_AXIS,
  SKEWED,
  UNRESOLVED,
  ZERO_ROOMS,
} from "./synthetic";

const run = (
  dxfText: string,
  over: Partial<Parameters<typeof evaluateFixture>[0]> = {},
  deps = {},
) =>
  evaluateFixture(
    { entry: entry(), dxfText, annotationText: null, ...over },
    deps,
  ).result;

describe("evaluation", () => {
  it("compares an eligible drawing", () => {
    const r = run(HOUSE);
    expect(r.shadow).toMatchObject({ status: "COMPARED", reason: null });
    expect(r.baseline.roomCount).toBe(3);
    expect(r.legacyVsShadow?.matched).toHaveLength(3);
    expect(r.legacyVsShadow?.roomCount.delta).toBe(0);
    expect(r.boq?.wallDerivedUnchanged).toBe(true);
    expect(r.boq?.costs.map((c) => c.total.absolute)).toEqual([0, 0, 0]);
  });

  it("is deterministic across repeated runs, with timings kept apart", () => {
    const first = JSON.stringify(run(NEAR_AXIS));
    expect(JSON.stringify(run(NEAR_AXIS))).toBe(first);
    expect(first).not.toMatch(/elapsed|Ms"|HeapDelta/);
    const inventory = loadInventory();
    expect(JSON.stringify(runEvaluation(inventory).report)).toBe(
      JSON.stringify(runEvaluation([...inventory].reverse()).report),
    );
  });

  it("reports near-axis walls", () => {
    const r = run(NEAR_AXIS);
    expect(r.facts?.nearAxisSegments).toBe(1);
    expect(r.shadow?.nearAxis?.legacy).toBe(1);
  });

  it("never presents skipped room detection as a zero-room comparison", () => {
    const r = run(SKEWED);
    expect(r.shadow).toMatchObject({
      status: "INELIGIBLE",
      reason: "LEGACY_DETECTION_NOT_DETECTED",
    });
    expect(r.legacyVsShadow).toBeNull();
  });

  it("reports a room the legacy detector loses (real pipeline)", () => {
    const r = run(LEGACY_LOSES_ROOM);
    expect(r.legacyVsShadow).toMatchObject({
      roomCount: { legacy: 1, shadow: 2, delta: 1 },
      newlyDetected: 1,
      missing: 0,
    });
    expect(r.boq?.quantities.floorArea.absolute).toBeGreaterThan(100);
    expect(r.boq?.wallDerivedUnchanged).toBe(true);
  });

  it("reports an unresolved cluster as AMBIGUOUS, not as a comparison", () => {
    const r = run(UNRESOLVED);
    expect(r.shadow).toMatchObject({
      status: "AMBIGUOUS",
      reason: "MODEL_UNRESOLVED_CLUSTER",
    });
    expect(r.facts?.nearAxisSegments).toBeGreaterThan(0);
    expect(r.legacyVsShadow).toBeNull();
    expect(r.boq).toBeNull();
  });

  it("keeps a valid zero-room result distinct from failure and ineligibility", () => {
    const zero = run(ZERO_ROOMS);
    expect(zero.baseline).toMatchObject({ status: "PARSED", roomCount: 0 });
    expect(zero.shadow?.status).toBe("COMPARED");
    expect(zero.legacyVsShadow?.roomCount).toMatchObject({
      legacy: 0,
      shadow: 0,
    });

    const ineligible = run(
      HOUSE.replace("$INSUNITS\n70\n2", "$INSUNITS\n70\n0"),
    );
    expect(ineligible.shadow).toMatchObject({
      status: "INELIGIBLE",
      reason: "UNTRUSTED_UNIT",
    });
    expect(ineligible.legacyVsShadow).toBeNull();
    expect(ineligible.boq).toBeNull();

    const failed = run("not a dxf");
    expect(failed.baseline).toMatchObject({
      status: "PARSE_FAILED",
      roomCount: null,
    });
    expect(failed.shadow).toBeNull();
  });

  it("reports resource-limit skips", () => {
    const segments = run(HOUSE, { limits: { maxSegments: 2 } });
    expect(segments.shadow?.status).toBe("OVER_BUDGET");
    expect(segments.legacyVsShadow).toBeNull();
    const cells = run(HOUSE, { limits: { maxRoomGridCells: 1 } });
    expect(cells.baseline).toMatchObject({
      status: "PARSE_FAILED",
      errorName: "RoomGridTooLargeError",
    });
  });

  it("reports a shadow failure without comparing anything", () => {
    const r = run(
      HOUSE,
      {},
      {
        engine: () => {
          throw new Error("boom");
        },
      },
    );
    expect(r.shadow).toMatchObject({
      status: "ERROR",
      reason: "HARNESS_ENGINE_THREW",
    });
    expect(r.baseline.roomCount).toBe(3);
    expect(r.legacyVsShadow).toBeNull();
  });

  it("rejects a second run that disagrees with the wrapper", () => {
    const r = run(
      HOUSE,
      {},
      {
        engine: ((input, options) => ({
          ...runRoomGridShadow(input, options),
          comparison: null,
        })) as typeof runRoomGridShadow,
      },
    );
    expect(r.shadow?.reason).toBe("HARNESS_INCONSISTENT");
    expect(r.boq).toBeNull();
  });
});

describe("isolation and BOQ", () => {
  const snapshot = () => {
    const { geometry } = parseDxf(HOUSE);
    return {
      geometry: JSON.stringify(geometry),
      boq: JSON.stringify(calculateBoq(geometry, evalRateCard("A"))),
    };
  };

  it("leaves production geometry and BOQ unchanged, even if shadow rooms are vandalised", () => {
    const before = snapshot();
    const r = run(
      HOUSE,
      {},
      {
        engine: ((input, options) =>
          runRoomGridShadow(input, {
            ...options,
            hooks: {
              compare: (legacy, canonical, o) => {
                const out = options!.hooks!.compare!(legacy, canonical, o);
                for (const room of [...legacy, ...canonical]) room.area = 1e9;
                return out;
              },
            },
          })) as typeof runRoomGridShadow,
      },
    );
    expect(r.shadow?.status).toBe("COMPARED");
    expect(snapshot()).toEqual(before);
    expect(r.boq?.quantities.floorArea.absolute).toBe(0);
    expect(createHash("sha256").update(HOUSE).digest("hex")).toBe(r.dxfSha256);
    expect(JSON.stringify(r)).not.toMatch(/"(shapes|x1|labelX)"/);
  });

  it("prices both room sets with one rate card and never mutates the baseline", () => {
    const { geometry } = parseDxf(HOUSE);
    const original = JSON.stringify(geometry);
    const bigger: Room[] = geometry.rooms.map((r) => ({
      ...r,
      area: r.area * 1.1,
    }));
    const c = compareBoq(geometry, bigger);
    expect(c.quantities.floorArea.percent).toBeCloseTo(10);
    expect(c.quantities.wetRoomArea.percent).toBeCloseTo(10);
    expect(c.quantities.bathroomCount.absolute).toBe(0);
    expect(c.quantities.kitchenCount.legacy).toBe(1);
    expect(c.wallDerivedUnchanged).toBe(true);
    expect(c.costs[0].total.absolute).toBeGreaterThan(0);
    expect(c.costs[0].changedItems.map((i) => i.itemType)).not.toContain(
      "masonry",
    );
    expect(JSON.stringify(geometry)).toBe(original);
  });
});
