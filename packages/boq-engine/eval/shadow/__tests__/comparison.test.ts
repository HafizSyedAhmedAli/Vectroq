import { describe, expect, it } from "vitest";
import { compareRooms } from "../../../../cad-parser/src/room-comparison";
import type { Room } from "../../../../shared-types/src";
import { summarisePair } from "./compare-pair";

const room = (id: string, x0: number, x1: number, name = id): Room => ({
  id,
  name,
  type: "general",
  area: (x1 - x0) * 10,
  shapes: [
    [
      { x: x0, y: 0 },
      { x: x1, y: 0 },
      { x: x1, y: 10 },
      { x: x0, y: 10 },
    ],
  ],
});

const pair = (legacy: Room[], shadow: Room[]) => {
  const out = compareRooms(legacy, shadow);
  if (!out.ok) throw new Error(out.reason);
  return summarisePair(legacy, shadow, out.comparison);
};

describe("legacy versus shadow reporting", () => {
  it("reports splits and merges", () => {
    const one = [room("a", 0, 20)];
    const two = [room("b", 0, 10), room("c", 10, 20)];
    expect(pair(one, two)).toMatchObject({ splits: 1, merges: 0 });
    expect(pair(two, one)).toMatchObject({ splits: 0, merges: 1 });
  });

  it("reports missing, new, sliver and label differences", () => {
    const r = pair(
      [room("a", 0, 10, "Kitchen"), room("b", 20, 30)],
      [room("a", 0, 10, "Bath"), room("c", 40, 50), room("s", 60, 60.05)],
    );
    expect(r).toMatchObject({
      missing: 1,
      newlyDetected: 1,
      labelDifferences: 1,
      slivers: { legacy: 0, shadow: 1 },
    });
    expect(r.matched).toEqual([
      expect.objectContaining({ legacyId: "a", areaDeltaSqFt: 0 }),
    ]);
  });

  it("lists every match, beyond the comparison's 20-entry detail cap", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      room(`r${i}`, i * 20, i * 20 + 10),
    );
    expect(pair(many, many).matched).toHaveLength(30);
  });
});
