import { describe, expect, it } from "vitest";
import { parseDxf } from "../../../../cad-parser/src/parse-dxf";
import type { Geometry } from "../../../../shared-types/src";
import { calculateBoq } from "../../../src/calculate-boq";
import { compareBoq, delta, evalRateCard, ITEM_BASIS } from "./boq-compare";
import { HOUSE } from "./synthetic";

const base = (): Geometry => parseDxf(HOUSE).geometry;
const scaleRooms = (g: Geometry, k: number): Geometry => ({
  ...g,
  rooms: g.rooms.map((r) => ({ ...r, area: r.area * k })),
});

/** Item types whose calculateBoq quantity moves when the geometry changes. */
const moved = (a: Geometry, b: Geometry) => {
  const out = new Set<string>();
  for (const category of ["A", "B", "C"] as const) {
    const card = evalRateCard(category);
    const qty = (g: Geometry) =>
      new Map(
        calculateBoq(g, card).lineItems.map((i) => [i.itemType, i.quantity]),
      );
    const x = qty(a);
    const y = qty(b);
    for (const k of new Set([...x.keys(), ...y.keys()]))
      if (x.get(k) !== y.get(k)) out.add(k);
  }
  return out;
};

describe("BOQ comparison", () => {
  it("ITEM_BASIS matches what calculateBoq actually reads", () => {
    const g = base();
    // More rooms area, one extra bathroom: only room inputs change.
    const rooms: Geometry = {
      ...scaleRooms(g, 2),
    };
    rooms.rooms.push({ id: "b", name: "b", type: "bathroom", area: 40 });
    const walls: Geometry = {
      ...g,
      walls: g.walls.map((w) => ({ ...w, length: w.length * 2 })),
      openings: [{ id: "d", type: "door", width: 3, height: 7 }],
    };
    const byRooms = moved(g, rooms);
    const byWalls = moved(g, walls);
    for (const [item, basis] of Object.entries(ITEM_BASIS)) {
      expect([item, byRooms.has(item)]).toEqual([item, basis !== "walls"]);
      expect([item, byWalls.has(item)]).toEqual([item, basis !== "rooms"]);
    }
  });

  it("prices both sides with one rate card and never mutates the inputs", () => {
    const g = base();
    const original = JSON.stringify(g);
    const c = compareBoq(g, scaleRooms(g, 1.1));
    expect(c.kind).toBe("DIFFERENCE_NOT_ACCURACY");
    expect(c.roomDerived.floorArea.percent).toBeCloseTo(10);
    expect(c.roomDerived.wetRoomArea.percent).toBeCloseTo(10);
    expect(c.roomDerived.steelMaterialTons.changed).toBe(true);
    expect(c.roomDerived.bathroomCount.absolute).toBe(0);
    expect(c.roomDerived.kitchenCount.legacy).toBe(1);
    expect(c.shadowPathShell).toBe("IDENTICAL");
    expect(c.costs[0].changedItems).toEqual(
      expect.arrayContaining(["marbleFixing", "tileFixing", "falseCeiling"]),
    );
    expect(c.costs[0].changedItems).not.toContain("masonry");
    expect(JSON.stringify(g)).toBe(original);
  });

  it("detects a shadow path whose walls differ", () => {
    const g = base();
    const altered = structuredClone(g);
    altered.walls[0].length += 1;
    const c = compareBoq(g, altered);
    expect(c.shadowPathShell).toBe("DIFFERENT");
    expect(c.wallDerived.wallFaceArea.changed).toBe(true);
  });

  it("applies the tolerance to what counts as changed", () => {
    expect(delta(100, 100 + 1e-9).changed).toBe(false);
    expect(delta(100, 100.05).changed).toBe(true);
    expect(delta(100, 100.05, { absolute: 0.1, relative: 0 }).changed).toBe(
      false,
    );
    const g = base();
    const c = compareBoq(g, scaleRooms(g, 1 + 1e-12));
    expect(c.costs.flatMap((x) => x.changedItems)).toEqual([]);
    expect(() => compareBoq(g, g, { absolute: -1 })).toThrow(RangeError);
  });
});
