// Stage 3c-1: what opt-in junction snapping does to the room-derived BOQ quantities.
// Rooms feed floorArea, wetRoomArea, dryRoomArea and bathroomCount, and calculateBoq drops
// every line item whose quantity is 0, so a changed room list changes the priced items.
// Wall-derived quantities must never move. Snapping OFF must equal the previous behaviour.
import { describe, expect, it } from "vitest";
import { dxfToGeometry } from "@vectroq/cad-parser";
import type { Geometry, RateCard } from "@vectroq/shared-types";
import { RATE_ITEM_TYPES } from "@vectroq/shared-types";
import {
  brickCount,
  calculateBoq,
  dryRoomArea,
  floorArea,
  netWallArea,
  plasterArea,
  wallFaceArea,
  wetRoomArea,
} from "./index";

type P = [number, number];
const line = (layer: string, a: P, b: P) => ({
  type: "LINE",
  layer,
  vertices: [
    { x: a[0], y: a[1] },
    { x: b[0], y: b[1] },
  ],
});
const W = (a: P, b: P) => line("WALLS", a, b);
const LBL = (x: number, y: number, text: string) => ({
  type: "TEXT",
  layer: "LABELS",
  startPoint: { x, y },
  text,
});
const box = (topEnd = 20) => [
  W([0, 0], [20, 0]),
  W([20, 0], [20, 10]),
  W([topEnd, 10], [0, 10]),
  W([0, 10], [0, 0]),
];
const part = (x: number, gap: number) => W([x, 0], [x, 10 - gap]);

const RATE = 10;
const CARD = {
  city: "X",
  category: "standard",
  items: RATE_ITEM_TYPES.map((itemType) => ({
    itemType,
    unit: "sqft",
    unitRate: RATE,
  })),
} as unknown as RateCard;
// "standard" gets marble in living areas, tiles only in wet rooms.
const CFG = { marbleCategories: ["standard"] } as never;

const geo = (entities: unknown[], snap: boolean): Geometry =>
  dxfToGeometry({ entities } as never, undefined, {
    unitTrusted: true,
    junctionSnapping: snap,
  });
const boq = (g: Geometry) => calculateBoq(g, CARD, 0, CFG);
const qty = (g: Geometry) =>
  Object.fromEntries(boq(g).lineItems.map((i) => [i.itemType, i.quantity]));
const baths = (g: Geometry) =>
  g.rooms.filter((r) => r.type === "bathroom").length;
const room = (g: Geometry) =>
  g.rooms.map((r) => [r.name, r.type, r.area] as const);
const wallQuantities = (g: Geometry) => ({
  wallFaceArea: wallFaceArea(g),
  netWallArea: netWallArea(g),
  plasterArea: plasterArea(g),
  brickCount: brickCount(g),
});

describe("room-derived BOQ with junction snapping", () => {
  it("repaired leaky box: no rooms before, one 200 sq ft room after; floor-based items appear", () => {
    const e = box(19.96);
    const off = geo(e, false);
    const on = geo(e, true);

    expect(off.rooms).toEqual([]);
    expect([
      floorArea(off),
      wetRoomArea(off),
      dryRoomArea(off),
      baths(off),
    ]).toEqual([0, 0, 0, 0]);
    expect([
      floorArea(on),
      wetRoomArea(on),
      dryRoomArea(on),
      baths(on),
    ]).toEqual([200, 0, 200, 0]);

    // disappearance of 0-quantity items before the repair
    expect(Object.keys(qty(off)).sort()).toEqual([
      "brick",
      "cement",
      "masonry",
      "paint",
      "plaster",
      "sand",
    ]);
    expect(Object.keys(qty(on)).sort()).toEqual(
      [
        "brick",
        "cement",
        "electrical",
        "falseCeiling",
        "foundation",
        "marbleFixing",
        "masonry",
        "paint",
        "plaster",
        "rccRoof",
        "sand",
        "shuttering",
        "steelFixing",
        "steelMaterial",
      ].sort(),
    );
    const q = qty(on);
    expect(q.shuttering).toBe(200);
    expect(q.foundation).toBe(200);
    expect(q.rccRoof).toBe(200);
    expect(q.electrical).toBe(200);
    expect(q.falseCeiling).toBe(200); // dry area
    expect(q.marbleFixing).toBe(200); // dry area
    expect(q.paint).toBeCloseTo(1399.2, 9); // plaster 1199.2 + floor 200
    expect(qty(off).paint).toBeCloseTo(1199.2, 9);
    expect(q.steelFixing).toBeCloseTo(0.8, 9);
    // total: +200 x 6 area items (+ paint 200) at 10 each, + 0.8 t steel fixing and material
    expect(boq(on).total - boq(off).total).toBeCloseTo(
      RATE * (200 * 7 + 0.8 * 2),
      6,
    );
    expect(boq(off).total).toBeCloseTo(34818.45, 6);
    expect(boq(on).total).toBeCloseTo(48834.45, 6);
    // wall-derived quantities and the walls themselves do not move
    expect(on.walls).toEqual(off.walls);
    expect(wallQuantities(on)).toEqual(wallQuantities(off));
    expect(q.masonry).toBeCloseTo(599.6, 9);
  });

  it("legitimate split with bathroom/kitchen labels: wet/dry areas and bathroom count change", () => {
    const e = [
      ...box(),
      part(8, 0.04),
      part(14, 0.04),
      LBL(4, 5, "BEDROOM"),
      LBL(11, 5, "KITCHEN"),
      LBL(17, 5, "BATH"),
    ];
    const off = geo(e, false);
    const on = geo(e, true);
    expect(room(off)).toEqual([["Bedroom", "general", 200]]);
    expect(room(on)).toEqual([
      ["Bedroom", "general", 80],
      ["Kitchen", "kitchen", 60],
      ["Bath", "bathroom", 60],
    ]);
    expect([
      floorArea(off),
      wetRoomArea(off),
      dryRoomArea(off),
      baths(off),
    ]).toEqual([200, 0, 200, 0]);
    expect([
      floorArea(on),
      wetRoomArea(on),
      dryRoomArea(on),
      baths(on),
    ]).toEqual([200, 120, 80, 1]);

    const a = qty(off);
    const b = qty(on);
    // appear
    expect(a.tileFixing).toBeUndefined();
    expect(a.sanitary).toBeUndefined();
    expect(b.tileFixing).toBe(120); // wet rooms only
    expect(b.sanitary).toBe(1); // one bathroom, the kitchen is not a bathroom
    // change
    expect(a.marbleFixing).toBe(200);
    expect(b.marbleFixing).toBe(80);
    expect(a.falseCeiling).toBe(200);
    expect(b.falseCeiling).toBe(80);
    // unchanged: the total floor area is the same, so these do not move
    for (const k of [
      "shuttering",
      "foundation",
      "rccRoof",
      "electrical",
      "paint",
      "masonry",
      "plaster",
    ] as const)
      expect(b[k], k).toBe(a[k]);
    // 120 tile + 1 sanitary - 120 marble - 120 false ceiling = -119 units at 10
    expect(boq(on).total - boq(off).total).toBeCloseTo(
      RATE * (120 + 1 - 120 - 120),
      6,
    );
    expect(on.walls).toEqual(off.walls);
    expect(wallQuantities(on)).toEqual(wallQuantities(off));
  });

  it("an unlabeled sliver is rolled back: every quantity and the total are unchanged", () => {
    const e = [...box(), part(0.5, 0.04)];
    const off = geo(e, false);
    const on = geo(e, true);
    expect(on.rooms).toEqual(off.rooms);
    expect(room(on)).toEqual([["Room 1", "general", 200]]);
    expect(qty(on)).toEqual(qty(off));
    expect(boq(on).total).toBe(boq(off).total);
  });

  it("a pre-existing sliver stays in the room list and the BOQ does not move", () => {
    const sliver = [
      W([1, 1], [1.5, 1]),
      W([1.5, 1], [1.5, 9]),
      W([1.5, 9], [1, 9]),
      W([1, 9], [1, 1]),
    ];
    const e = [...box(), ...sliver, part(10, 0.04)];
    const off = geo(e, false);
    const on = geo(e, true);
    expect(off.rooms.map((r) => r.area).sort((x, y) => x - y)).toEqual([
      4, 196,
    ]);
    expect(on.rooms.map((r) => r.area).sort((x, y) => x - y)).toEqual([
      4, 96, 100,
    ]);
    expect(on.rooms.some((r) => r.area === 4)).toBe(true); // the drawn sliver is kept
    expect(floorArea(on)).toBe(floorArea(off));
    expect(qty(on)).toEqual(qty(off));
    expect(boq(on).total).toBe(boq(off).total);
  });

  it("a cavity wider than the thin-room threshold IS accepted, and that moves the BOQ (known limit)", () => {
    // A 2 ft strip is indistinguishable from a narrow room, so it is kept. With a
    // BATH label inside it, the whole 200 sq ft 'bathroom' becomes a 20 sq ft one.
    const e = [...box(), part(2, 0.04), LBL(1, 5, "BATH")];
    const off = geo(e, false);
    const on = geo(e, true);
    expect(room(off)).toEqual([["Bath", "bathroom", 200]]);
    expect(room(on)).toEqual([
      ["Bath", "bathroom", 20],
      ["Room 2", "general", 180],
    ]);
    expect([wetRoomArea(off), dryRoomArea(off), baths(off)]).toEqual([
      200, 0, 1,
    ]);
    expect([wetRoomArea(on), dryRoomArea(on), baths(on)]).toEqual([20, 180, 1]);
    expect(qty(off).tileFixing).toBe(200);
    expect(qty(on).tileFixing).toBe(20);
    expect(qty(off).marbleFixing).toBeUndefined();
    expect(qty(on).marbleFixing).toBe(180);
    expect(qty(on).falseCeiling).toBe(180);
    expect(boq(on).total - boq(off).total).toBeCloseTo(
      RATE * (20 - 200 + 180 + 180),
      6,
    );
  });

  it("snapping disabled (omitted, false, or untrusted unit) prices exactly as before", () => {
    const e = [
      ...box(),
      part(8, 0.04),
      part(14, 0.04),
      LBL(4, 5, "BEDROOM"),
      LBL(17, 5, "BATH"),
    ];
    const omitted = dxfToGeometry({ entities: e } as never, undefined, {
      unitTrusted: true,
    });
    const off = geo(e, false);
    const untrusted = dxfToGeometry({ entities: e } as never, undefined, {
      unitTrusted: false,
      junctionSnapping: true,
    });
    expect(off).toEqual(omitted);
    expect(boq(off).total).toBe(boq(omitted).total);
    expect(untrusted.rooms).toEqual(off.rooms);
    expect(boq(untrusted).total).toBe(boq(off).total);
  });
});
