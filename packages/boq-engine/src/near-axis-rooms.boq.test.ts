// Phase 2 Stage 3c-2b follow-up: what accepting slightly tilted walls in Mode B room
// detection does to the BOQ. Walls and openings never change. Before 3c-2b the strict
// axis gate rejected the WHOLE room plan when any wall was off axis, so every
// room-derived quantity (floor area, wet and dry areas, bathroom count) was zero and
// those items were absent from the BOQ. Now the rooms are detected, so those items
// appear. The "old" side below is the strict gate: an unconfirmed unit never uses the
// near-axis rule.
import { describe, expect, it } from "vitest";
import { dxfToGeometry, ParseReport } from "@vectroq/cad-parser";
import type { Geometry, RateCard, RateItemType } from "@vectroq/shared-types";
import { RATE_ITEM_TYPES } from "@vectroq/shared-types";
import {
  calculateBoq,
  dryRoomArea,
  floorArea,
  netWallArea,
  plasterArea,
  steelMaterialTons,
  wetRoomArea,
} from "./index";

type P = [number, number];
const T = (len: number, deg: number) => len * Math.tan((deg * Math.PI) / 180);
const W = (a: P, b: P) => ({
  type: "LINE",
  layer: "WALLS",
  vertices: [
    { x: a[0], y: a[1] },
    { x: b[0], y: b[1] },
  ],
});
const TXT = (text: string, x: number, y: number) => ({
  type: "TEXT",
  layer: "TEXT",
  text,
  startPoint: { x, y },
});

// A 40 x 30 ft house. Three interior partitions are drawn 0.2 degrees off vertical or
// horizontal (a 0.1 ft end offset over about 30 ft), as in a slightly rotated CAD drawing.
// Left room (bath), bottom-right (bedroom), top-middle (kitchen), top-right (lounge).
const PLAN = [
  W([0, 0], [40, 0]),
  W([40, 0], [40, 30]),
  W([40, 30], [0, 30]),
  W([0, 30], [0, 0]),
  W([14, 0], [14 + T(30, 0.2), 30]),
  W([14, 15], [40, 15 + T(26, 0.2)]),
  W([27, 15], [27 + T(15, 0.2), 30]),
  TXT("BATH", 5, 10),
  TXT("BEDROOM", 30, 5),
  TXT("KITCHEN", 20, 22),
  TXT("LOUNGE", 33, 22),
];
const OUTLINE_AREA = 40 * 30;

const geometry = (trusted: boolean): Geometry =>
  dxfToGeometry({ entities: PLAN } as never, undefined, {
    report: new ParseReport(),
    unitTrusted: trusted,
  });

// Category A: marble in living areas, tiles in kitchens and bathrooms.
const card: RateCard = {
  city: "Test",
  category: "A",
  taxPercent: 0,
  items: RATE_ITEM_TYPES.map((t) => ({
    itemType: t,
    unitRate: 10,
    unit: "sqft" as const,
  })),
};
const qty = (g: Geometry, t: RateItemType) =>
  calculateBoq(g, card).lineItems.find((l) => l.itemType === t)?.quantity;

const ROOM_DERIVED: RateItemType[] = [
  "shuttering",
  "steelFixing",
  "sanitary",
  "tileFixing",
  "marbleFixing",
  "falseCeiling",
  "foundation",
  "rccRoof",
  "electrical",
  "steelMaterial",
];
const WALL_DERIVED: RateItemType[] = [
  "masonry",
  "plaster",
  "brick",
  "cement",
  "sand",
  "woodwork",
];

describe("BOQ for a slightly tilted trusted-unit Mode B plan", () => {
  const before = geometry(false); // strict gate: the plan is rejected
  const after = geometry(true); // near-axis gate: rooms are detected

  it("before: no rooms, so every room-derived item is absent (the previous result)", () => {
    expect(before.rooms).toHaveLength(0);
    expect(floorArea(before)).toBe(0);
    expect(wetRoomArea(before)).toBe(0);
    expect(dryRoomArea(before)).toBe(0);
    for (const t of ROOM_DERIVED)
      expect(qty(before, t), `${t} before`).toBeUndefined();
  });

  it("after: the four rooms are detected with the expected, slightly reduced, areas", () => {
    expect(after.rooms).toHaveLength(4);
    const byType = (ty: string) => after.rooms.filter((r) => r.type === ty);
    expect(byType("bathroom")).toHaveLength(1);
    expect(byType("kitchen")).toHaveLength(1);
    expect(byType("general")).toHaveLength(2);
    const total = floorArea(after);
    // the rooms tile the 40 x 30 outline; each tilted partition removes a band of
    // roughly (length x 0.1 ft), about 0.5% in total, and the area never exceeds the outline
    expect(total).toBeLessThanOrEqual(OUTLINE_AREA);
    expect(total).toBeGreaterThan(OUTLINE_AREA * 0.99);
  });

  it("after: wet, dry and bathroom quantities follow the detected rooms", () => {
    const bath = after.rooms.find((r) => r.type === "bathroom")!.area;
    const kitchen = after.rooms.find((r) => r.type === "kitchen")!.area;
    expect(wetRoomArea(after)).toBeCloseTo(bath + kitchen, 9);
    expect(dryRoomArea(after)).toBeCloseTo(
      floorArea(after) - bath - kitchen,
      9,
    );
    expect(wetRoomArea(after) + dryRoomArea(after)).toBeCloseTo(
      floorArea(after),
      9,
    );
    expect(qty(after, "sanitary")).toBe(1);
  });

  it("after: the BOQ now contains the room-derived items with the expected quantities", () => {
    const f = floorArea(after);
    const wet = wetRoomArea(after);
    const dry = dryRoomArea(after);
    expect(qty(after, "shuttering")).toBeCloseTo(f, 9);
    expect(qty(after, "foundation")).toBeCloseTo(f, 9);
    expect(qty(after, "rccRoof")).toBeCloseTo(f, 9);
    expect(qty(after, "electrical")).toBeCloseTo(f, 9);
    expect(qty(after, "tileFixing")).toBeCloseTo(wet, 9); // category A: wet rooms only
    expect(qty(after, "marbleFixing")).toBeCloseTo(dry, 9);
    expect(qty(after, "falseCeiling")).toBeCloseTo(dry, 9);
    expect(qty(after, "steelMaterial")).toBeCloseTo(
      steelMaterialTons(after),
      9,
    );
    expect(qty(after, "steelFixing")).toBeCloseTo(steelMaterialTons(after), 9);
    for (const t of ROOM_DERIVED)
      expect(qty(after, t), `${t} after`).toBeGreaterThan(0);
    // paint = both wall faces + ceilings, so only its ceiling part is new
    expect(qty(after, "paint")! - qty(before, "paint")!).toBeCloseTo(f, 9);
  });

  it("walls and openings are identical, so wall-derived items do not change", () => {
    expect(after.walls).toEqual(before.walls);
    expect(after.openings).toEqual(before.openings);
    expect(netWallArea(after)).toBe(netWallArea(before));
    expect(plasterArea(after)).toBe(plasterArea(before));
    for (const t of WALL_DERIVED) expect(qty(after, t), t).toBe(qty(before, t));
  });

  it("the total rises by exactly the priced room-derived items (nothing else moved)", () => {
    const b = calculateBoq(before, card);
    const a = calculateBoq(after, card);
    const added = ROOM_DERIVED.reduce((s, t) => {
      const li = a.lineItems.find((l) => l.itemType === t)!;
      return s + li.subtotal;
    }, 0);
    const paintDelta =
      a.lineItems.find((l) => l.itemType === "paint")!.subtotal -
      b.lineItems.find((l) => l.itemType === "paint")!.subtotal;
    expect(a.subtotal - b.subtotal).toBeCloseTo(added + paintDelta, 6);
    expect(a.total).toBeGreaterThan(b.total);
  });
});

describe("an aligned plan is priced exactly as before", () => {
  it("is identical with and without the near-axis rule (unit trusted or not)", () => {
    const aligned = [
      W([0, 0], [20, 0]),
      W([20, 0], [20, 15]),
      W([20, 15], [0, 15]),
      W([0, 15], [0, 0]),
      TXT("BATH", 5, 5),
    ];
    const run = (trusted: boolean) =>
      dxfToGeometry({ entities: aligned } as never, undefined, {
        report: new ParseReport(),
        unitTrusted: trusted,
      });
    expect(run(true).rooms).toEqual(run(false).rooms);
    expect(calculateBoq(run(true), card)).toEqual(
      calculateBoq(run(false), card),
    );
  });
});
