// BOQ differences with the existing engine and ONE rate card per category.
// Both geometries are throwaway clones. A difference is not an accuracy result.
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
 * SYNTHETIC evaluation rates, not market prices. Cost differences, absolute and
 * percentage, depend on these rates.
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

/**
 * What each item's quantity is computed from in calculate-boq.ts. A test
 * perturbs rooms and walls separately to keep this table honest.
 */
export const ITEM_BASIS: Record<RateItemType, "rooms" | "walls" | "mixed"> = {
  masonry: "walls",
  plaster: "walls",
  shuttering: "rooms",
  steelFixing: "rooms",
  sanitary: "rooms",
  tileFixing: "rooms",
  marbleFixing: "rooms",
  woodwork: "walls",
  falseCeiling: "rooms",
  foundation: "rooms",
  rccRoof: "rooms",
  electrical: "rooms",
  paint: "mixed",
  brick: "walls",
  cement: "walls",
  sand: "walls",
  steelMaterial: "rooms",
};

/** A quantity counts as changed only above both tolerances. */
export interface Tolerance {
  absolute: number;
  relative: number;
}
export const DEFAULT_TOLERANCE: Tolerance = { absolute: 1e-6, relative: 1e-9 };

export function resolveTolerance(t: Partial<Tolerance> = {}): Tolerance {
  const out = { ...DEFAULT_TOLERANCE, ...t };
  if (!Object.values(out).every((v) => Number.isFinite(v) && v >= 0))
    throw new RangeError("BOQ tolerances must be finite and not negative");
  return out;
}

export interface Delta {
  legacy: number;
  shadow: number;
  absolute: number;
  /** null when legacy is 0 and shadow is not. */
  percent: number | null;
  changed: boolean;
}

export const delta = (
  legacy: number,
  shadow: number,
  tolerance: Tolerance = DEFAULT_TOLERANCE,
): Delta => {
  const absolute = shadow - legacy;
  return {
    legacy,
    shadow,
    absolute,
    percent:
      legacy === 0 ? (shadow === 0 ? 0 : null) : (absolute / legacy) * 100,
    changed:
      Math.abs(absolute) >
      Math.max(
        tolerance.absolute,
        tolerance.relative * Math.max(Math.abs(legacy), Math.abs(shadow)),
      ),
  };
};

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

/**
 * `legacyInput` is the baseline parse. `shadowInput` carries the walls and
 * openings the SHADOW PATH returned, with canonical rooms.
 */
export function compareBoq(
  legacyInput: Geometry,
  shadowInput: Geometry,
  options: Partial<Tolerance> = {},
) {
  const tolerance = resolveTolerance(options);
  const legacy = structuredClone(legacyInput);
  const shadow = structuredClone(shadowInput);
  const table = <K extends string>(fns: Record<K, (g: Geometry) => number>) =>
    Object.fromEntries(
      (Object.keys(fns) as K[]).map((k) => [
        k,
        delta(fns[k](legacy), fns[k](shadow), tolerance),
      ]),
    ) as Record<K, Delta>;
  const wallDerived = table(WALL_DERIVED);
  const sameShell =
    JSON.stringify([legacy.walls, legacy.openings]) ===
    JSON.stringify([shadow.walls, shadow.openings]);
  return {
    kind: "DIFFERENCE_NOT_ACCURACY" as const,
    tolerance,
    roomDerived: table(ROOM_DERIVED),
    wallDerived,
    /**
     * Compares the two parse paths' walls and openings. The shadow computes no
     * walls of its own, so nothing is claimed about canonical walls.
     */
    shadowPathShell: sameShell
      ? ("IDENTICAL" as const)
      : ("DIFFERENT" as const),
    costs: (["A", "B", "C"] as const).map((category) => {
      const card = evalRateCard(category);
      const l = calculateBoq(legacy, card);
      const s = calculateBoq(shadow, card);
      const qty = (r: typeof l, t: RateItemType) =>
        r.lineItems.find((i) => i.itemType === t)?.quantity ?? 0;
      const items = RATE_ITEM_TYPES.map((itemType) => ({
        itemType,
        basis: ITEM_BASIS[itemType],
        ...delta(qty(l, itemType), qty(s, itemType), tolerance),
      }));
      return {
        category,
        total: delta(l.total, s.total, tolerance),
        items,
        changedItems: items.filter((i) => i.changed).map((i) => i.itemType),
      };
    }),
  };
}
export type BoqComparison = ReturnType<typeof compareBoq>;
