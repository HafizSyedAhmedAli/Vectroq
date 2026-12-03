// packages/cad-parser/src/axis-gate.ts
// Phase 2 Stage 3c-2b: scale-aware axis classification for Mode B room detection.
//
// PURE CLASSIFICATION. Nothing here moves, rotates, shortens or extends a wall.
// The caller decides what to do with the answer (the room grid treats a NEAR_AXIS
// segment as a solid barrier band; see gridRooms in line-plan.ts).
import { EPS } from "./room-grid";
import type { Seg } from "./line-plan";

/**
 * Largest angular deviation from horizontal/vertical (degrees) that the room
 * grid accepts for a segment that is not already within EPS of an axis.
 *
 * Why 0.25 degrees (measured, see the Stage 3c-2b report):
 *  - The grid has to represent a tilted wall by the band of cells between its two
 *    end grid lines, so a room beside it loses up to (wall length x end offset) of
 *    area. Over 480 scratch fixtures (20x4, 20x15 and 60x60 ft rooms, every corner,
 *    both tilt signs) the worst room-area error was 0.87% at 0.1 degrees, 2.4% at
 *    0.25, 4.3% at 0.5, 9.6% at 1 and 21% at 2.
 *  - Below this angle no fixture lost a room, and none produced a phantom room.
 *  - It is half of the Stage 3a collinear-merge tolerance (0.5 degrees), so the
 *    room grid never accepts a wall the wall merger would treat as a different line.
 * It is a classification threshold, not a snapping distance.
 */
export const NEAR_AXIS_TOLERANCE_DEG = 0.25;

export type AxisKind =
  /** Within EPS (0.01 ft) of an axis: the pre-3c-2b rule, behaviour unchanged. */
  | "ALIGNED"
  /** Not within EPS, but within NEAR_AXIS_TOLERANCE_DEG of an axis. */
  | "NEAR_AXIS"
  /** Genuinely diagonal: unsupported by the axis-grid detector. */
  | "DIAGONAL"
  /** A coordinate is not a finite number. */
  | "INVALID";

export interface AxisClass {
  kind: AxisKind;
  /** The axis the segment lies along; undefined for DIAGONAL and INVALID. */
  axis?: "H" | "V";
  dxFt: number;
  dyFt: number;
  lengthFt: number;
  /** Degrees from the nearest horizontal or vertical axis; NaN when INVALID. */
  deviationDeg: number;
  /** Perpendicular offset between the two ends (ft): min(|dx|, |dy|). NaN when INVALID. */
  offsetFt: number;
}

/**
 * Classifies one segment. Direction-independent (swapping the endpoints gives
 * the same result), order-independent, and free of divisions, so zero-length
 * and very short segments are stable. Comparisons use differences of the
 * coordinates, so at very large magnitudes the precision of the input doubles
 * (about 1e-7 ft at 1e9 ft) limits how finely the offset can be measured.
 */
export function classifyAxis(
  s: Seg,
  toleranceDeg: number = NEAR_AXIS_TOLERANCE_DEG,
): AxisClass {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  if (!Number.isFinite(dx) || !Number.isFinite(dy))
    return {
      kind: "INVALID",
      dxFt: dx,
      dyFt: dy,
      lengthFt: Number.NaN,
      deviationDeg: Number.NaN,
      offsetFt: Number.NaN,
    };
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  const offsetFt = Math.min(adx, ady);
  const major = Math.max(adx, ady);
  const base = {
    dxFt: dx,
    dyFt: dy,
    lengthFt: Math.hypot(dx, dy),
    deviationDeg: (Math.atan2(offsetFt, major) * 180) / Math.PI,
    offsetFt,
  };
  // Pre-3c-2b rule, evaluated exactly as before (vertical wins a tie).
  if (adx < EPS) return { kind: "ALIGNED", axis: "V", ...base };
  if (ady < EPS) return { kind: "ALIGNED", axis: "H", ...base };
  if (offsetFt <= Math.tan((toleranceDeg * Math.PI) / 180) * major)
    return { kind: "NEAR_AXIS", axis: ady > adx ? "V" : "H", ...base };
  return { kind: "DIAGONAL", ...base };
}

/**
 * Stage 3c-2b follow-up: two facing walls (at least one near-axis) whose barrier
 * bands together take a large share of the distance between them. The grid then
 * loses a matching share of the space between the walls, and when the bands
 * overlap the space can vanish. Calibrated on 473 valid scratch rooms (widths 1 to
 * 8 ft, lengths 10 to 300 ft, 0.05 to 0.25 degrees, four tilt patterns): at a
 * share of 0.3 or more, every flagged room lost at least 10% of its area, and no
 * unflagged room lost more than 14.9%.
 */
export interface NarrowSpace {
  /** The near-axis wall (index into the analysed segments). */
  index: number;
  /** The facing wall (aligned, or another near-axis wall). */
  otherIndex: number;
  axis: "H" | "V";
  /** Distance between the two walls' mid lines (ft). */
  nominalFt: number;
  /** Gap left between the two bands (ft); zero or negative when they overlap. */
  clearFt: number;
  /** Width of the near-axis wall's band (ft). */
  bandFt: number;
  /** Both bands' widths divided by nominalFt. */
  bandShare: number;
  /** Length over which the two walls face each other (ft). */
  overlapFt: number;
}

/** Spaces narrower than this are not rooms, so they are never reported. */
export const NARROW_SPACE_MIN_NOMINAL_FT = 0.5;
/** Report when the two bands together take at least this share of the space. */
export const NARROW_SPACE_BAND_SHARE = 0.3;

/** Pure and read-only. Deterministic: ordered by (index, otherIndex). */
export function findNarrowSpaces(segs: readonly Seg[]): NarrowSpace[] {
  const cls = segs.map((s) => classifyAxis(s));
  const iv = segs.map((s, i) => {
    const v = cls[i].axis === "V";
    const [a1, a2, b1, b2] = v
      ? [s.x1, s.x2, s.y1, s.y2]
      : [s.y1, s.y2, s.x1, s.x2];
    return {
      lo: Math.min(a1, a2),
      hi: Math.max(a1, a2),
      spanLo: Math.min(b1, b2),
      spanHi: Math.max(b1, b2),
    };
  });
  const out: NarrowSpace[] = [];
  for (let i = 0; i < segs.length; i++) {
    if (cls[i].kind !== "NEAR_AXIS") continue;
    for (let j = 0; j < segs.length; j++) {
      if (j === i) continue;
      const k = cls[j].kind;
      if (k !== "ALIGNED" && k !== "NEAR_AXIS") continue;
      if (cls[j].axis !== cls[i].axis) continue;
      if (k === "NEAR_AXIS" && j < i) continue; // report a pair once
      const a = iv[i],
        b = iv[j];
      const overlap =
        Math.min(a.spanHi, b.spanHi) - Math.max(a.spanLo, b.spanLo);
      if (!(overlap > EPS)) continue;
      const ca = (a.lo + a.hi) / 2,
        cb = (b.lo + b.hi) / 2;
      const nominal = Math.abs(ca - cb);
      if (!(nominal >= NARROW_SPACE_MIN_NOMINAL_FT)) continue;
      const wa = a.hi - a.lo,
        wb = k === "NEAR_AXIS" ? b.hi - b.lo : 0;
      const share = (wa + wb) / nominal;
      if (!(share >= NARROW_SPACE_BAND_SHARE)) continue;
      out.push({
        index: i,
        otherIndex: j,
        axis: cls[i].axis!,
        nominalFt: nominal,
        clearFt: nominal - (wa + wb) / 2,
        bandFt: wa,
        bandShare: share,
        overlapFt: overlap,
      });
    }
  }
  return out;
}
