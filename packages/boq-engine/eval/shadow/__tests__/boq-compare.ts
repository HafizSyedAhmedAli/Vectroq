// BOQ comparison with the existing engine and ONE rate card per category.
// The "shadow" geometry is a throwaway clone: baseline walls and openings with
// shadow rooms. It is never returned, stored or serialised.
import {
  RATE_ITEM_TYPES,
  type Category,
  type Geometry,
  type RateCard,
  type RateItemType,
  type Room,
} from "../../../../shared-types/src";
import { calculateBoq } from "../../../src/calculate-boq";
import * as q from "../../../src/material-quantities";

/**
 * SYNTHETIC evaluation rates, not market prices. Distinct per item so that a
 * quantity moving between items changes the total.
 */
export const evalRateCard = (category: Category): RateCard => ({
  city: "EvalCity",
  category,
  taxPercent: 0,
  items: RATE_ITEM_TYPES.map((itemType, i) => ({
    itemType,
    unit: "sqft",
    unitRate: 100 + i,
  })),
});

export interface Delta {
  legacy: number;
  shadow: number;
  absolute: number;
  /** null when legacy is 0 and shadow is not. */
  percent: number | null;
}
export const delta = (legacy: number, shadow: number): Delta => ({
  legacy,
  shadow,
  absolute: shadow - legacy,
  percent:
    legacy === 0
      ? shadow === 0
        ? 0
        : null
      : ((shadow - legacy) / legacy) * 100,
});

const count = (g: Geometry, type: Room["type"]) =>
  g.rooms.filter((r) => r.type === type).length;

const ROOM_DERIVED = {
  floorArea: q.floorArea,
  wetRoomArea: q.wetRoomArea,
  dryRoomArea: q.dryRoomArea,
  bathroomCount: (g: Geometry) => count(g, "bathroom"),
  kitchenCount: (g: Geometry) => count(g, "kitchen"),
  generalRoomCount: (g: Geometry) => count(g, "general"),
  steelMaterialTons: (g: Geometry) => q.steelMaterialTons(g),
};

const WALL_DERIVED = {
  wallFaceArea: q.wallFaceArea,
  openingArea: q.openingArea,
  netWallArea: q.netWallArea,
  plasterArea: q.plasterArea,
  brickCount: (g: Geometry) => q.brickCount(g),
  cementBags: (g: Geometry) => q.cementBags(g),
  sandCft: (g: Geometry) => q.sandCft(g),
};

export function compareBoq(baseline: Geometry, shadowRooms: Room[]) {
  const legacy = structuredClone(baseline);
  const shadow: Geometry = {
    ...structuredClone(baseline),
    rooms: structuredClone(shadowRooms),
  };
  const table = <K extends string>(fns: Record<K, (g: Geometry) => number>) =>
    Object.fromEntries(
      (Object.keys(fns) as K[]).map((k) => [
        k,
        delta(fns[k](legacy), fns[k](shadow)),
      ]),
    ) as Record<K, Delta>;
  const wallDerived = table(WALL_DERIVED);
  return {
    quantities: table(ROOM_DERIVED),
    wallDerived,
    wallDerivedUnchanged: Object.values(wallDerived).every(
      (d) => d.absolute === 0,
    ),
    costs: (["A", "B", "C"] as const).map((category) => {
      const card = evalRateCard(category);
      const l = calculateBoq(legacy, card);
      const s = calculateBoq(shadow, card);
      const qty = (r: typeof l, t: RateItemType) =>
        r.lineItems.find((i) => i.itemType === t)?.quantity ?? 0;
      return {
        category,
        total: delta(l.total, s.total),
        changedItems: RATE_ITEM_TYPES.filter(
          (t) => qty(l, t) !== qty(s, t),
        ).map((t) => ({ itemType: t, ...delta(qty(l, t), qty(s, t)) })),
      };
    }),
  };
}
export type BoqComparison = ReturnType<typeof compareBoq>;
