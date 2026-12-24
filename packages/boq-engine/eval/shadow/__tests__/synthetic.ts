// Synthetic drawings for harness tests. NOT real-world validation.
import { dxfText } from "../../../../cad-parser/eval/golden/corpus";
import type { FixtureEntry } from "./types";

type P = [number, number];
export const FEET = 2;
export const wall = (a: P, b: P) => ({
  k: "line" as const,
  layer: "WALLS",
  a,
  b,
});
export const label = (p: P, text: string) => ({
  k: "text" as const,
  layer: "LABELS",
  p,
  text,
});
export const rect = (x0: number, y0: number, x1: number, y1: number) => [
  wall([x0, y0], [x1, y0]),
  wall([x1, y0], [x1, y1]),
  wall([x1, y1], [x0, y1]),
  wall([x0, y1], [x0, y0]),
];

export const HOUSE = dxfText(
  [
    ...rect(0, 0, 24, 16),
    wall([12, 0], [12, 16]),
    wall([12, 8], [24, 8]),
    label([6, 8], "Living"),
    label([18, 4], "Kitchen"),
    label([18, 12], "Bath"),
  ],
  0,
  FEET,
);
/** A two-room plan whose middle partition is `offsetFt` out of plumb over 16 ft. */
export const tilted = (offsetFt: number) =>
  dxfText([...rect(0, 0, 24, 16), wall([12, 0], [12 + offsetFt, 16])], 0, FEET);
export const NEAR_AXIS = tilted(0.02);
/** Legacy detects one room here and the shadow two. */
export const LEGACY_LOSES_ROOM = tilted(0.03);
/** The canonical model cannot resolve this offset. */
export const UNRESOLVED = tilted(0.05);
export const ZERO_ROOMS = dxfText(
  [wall([0, 0], [20, 0]), wall([0, 10], [20, 10])],
  0,
  FEET,
);

export const entry = (over: Partial<FixtureEntry> = {}): FixtureEntry => ({
  id: "synthetic-house",
  path: "unused",
  category: "synthetic",
  wallLinesRepresent: "centreline",
  expectedRoomCount: null,
  annotationPath: null,
  knownLimitations: [],
  ...over,
});

/** Beyond the 0.25 degree tolerance: the legacy detector skips room detection. */
export const SKEWED = dxfText(
  [...rect(0, 0, 24, 16), wall([12, 0], [12.1, 16])],
  0,
  FEET,
);
