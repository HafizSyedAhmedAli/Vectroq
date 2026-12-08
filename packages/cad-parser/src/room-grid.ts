// packages/cad-parser/src/room-grid.ts
//
// Stage 3c-1a: pre-allocation safety guard for the Mode B room grid.
//
// roomsFromWallSegments() cuts the plane into a grid whose lines are the unique
// key-rounded wall endpoint coordinates, then allocates per-cell union-find
// state and per-edge flag arrays. Memory and time grow with
// (uniqueX - 1) * (uniqueY - 1), and the 10 MB upload cap does not bound that
// number. This module counts the cells WITHOUT allocating the grid and defines
// the typed error thrown when the count exceeds the limit.
//
// `EPS` and `key` live here so the guard and the grid share ONE definition of
// "same grid line": they cannot drift apart.

import type { Seg } from "./line-plan";

/** ft. Grid resolution; two coordinates within it can land on one grid line. */
export const EPS = 0.01;

/** Rounds a coordinate to the room-grid key (0.01 ft). */
export const key = (n: number): number => Math.round(n / EPS) * EPS;

/**
 * Stage 3c-2c S2b-0: how a coordinate becomes a grid line. The room grid, its size guard
 * and every grid lookup take ONE of these and use it for all of their coordinate keys, so a
 * single calculation can never mix two lattices.
 *
 * Contract: pure, deterministic, no state, and equal inputs give equal outputs. It is
 * passed explicitly (never read from module state), and nothing in this stage selects
 * anything but `legacyQuantizer` in production.
 */
export type CoordinateQuantizer = (value: number) => number;

/**
 * The existing 0.01 ft rule. It IS `key` (same function object), so the default path is
 * the old code, not a copy of it. Like `key`, it does not validate: `NaN` stays `NaN`.
 */
export const legacyQuantizer: CoordinateQuantizer = key;

/**
 * Returns a finite coordinate unchanged, for coordinates that are already canonical.
 * A non-finite or non-number value throws RangeError (same convention as
 * resolveMaxRoomGridCells): it is never turned into a coordinate. -0 is returned as -0;
 * Set / Map keys and `===` treat it as 0, so it cannot create a second grid line.
 */
export const identityQuantizer: CoordinateQuantizer = (value: number) => {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new RangeError(
      `identityQuantizer: coordinate must be a finite number, received ${String(value)}`,
    );
  return value;
};

/**
 * Applies the default and rejects a non-function. `undefined` means "legacy"; anything else
 * that is not a function is a caller bug (TypeError), never silently ignored.
 */
export function resolveCoordinateQuantizer(
  quantizer?: CoordinateQuantizer,
): CoordinateQuantizer {
  if (quantizer === undefined) return legacyQuantizer;
  if (typeof quantizer !== "function")
    throw new TypeError(
      `quantizer must be a function (value: number) => number, received ${quantizer === null ? "null" : typeof quantizer}`,
    );
  return quantizer;
}

/** Default hard limit on room-grid cells. Above this, parsing fails loudly. */
export const MAX_ROOM_GRID_CELLS = 100_000;

export const ROOM_GRID_TOO_LARGE = "ROOM_GRID_TOO_LARGE" as const;

/**
 * Thrown when the room grid a plan needs is larger than the configured limit.
 * Deliberately NOT converted into `rooms = []`: an empty room list prices as a
 * plan with no floor area (every floor-based BOQ line item is dropped), which
 * would be a silent under-estimate.
 */
export class RoomGridTooLargeError extends Error {
  readonly code = ROOM_GRID_TOO_LARGE;
  /** Cells the grid would need; Infinity if the product is not a safe integer. */
  readonly cells: number;
  readonly limit: number;
  readonly columns: number;
  readonly rows: number;

  constructor(size: RoomGridSize, limit: number) {
    const cellText = Number.isFinite(size.cells)
      ? size.cells.toLocaleString("en-US")
      : "an unrepresentable number of";
    super(
      `This drawing is too complex to process: its wall layout needs ${cellText} room-grid cells (${size.columns} x ${size.rows}), ` +
        `above the limit of ${limit.toLocaleString("en-US")}. ` +
        "Remove stray or duplicated wall lines (for example hatching, furniture or dimension lines drawn on the wall layer) and upload again.",
    );
    this.name = "RoomGridTooLargeError";
    this.cells = size.cells;
    this.limit = limit;
    this.columns = size.columns;
    this.rows = size.rows;
    Object.setPrototypeOf(this, RoomGridTooLargeError.prototype);
  }
}

/** True for the dedicated grid-limit error (also across duplicated module instances). */
export function isRoomGridTooLargeError(
  err: unknown,
): err is RoomGridTooLargeError {
  return (
    err instanceof RoomGridTooLargeError ||
    (typeof err === "object" &&
      err !== null &&
      (err as { code?: unknown }).code === ROOM_GRID_TOO_LARGE &&
      (err as { name?: unknown }).name === "RoomGridTooLargeError")
  );
}

export interface RoomGridSize {
  /** Unique key-rounded X coordinates minus one (0 when there are fewer than two). */
  columns: number;
  /** Unique key-rounded Y coordinates minus one (0 when there are fewer than two). */
  rows: number;
  /** columns * rows, or Infinity if that product would not be a safe integer. */
  cells: number;
}

/** One segment's endpoints after quantization. Every field is a finite number. */
export interface QuantizedSeg {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/**
 * Obtains ONE quantized coordinate and validates it at the point it is obtained. The
 * quantizer's type is a promise, not a guarantee: a result that is not a finite number never
 * leaves this function. TypeError for a non-number (string, boolean, null, undefined, object,
 * BigInt, ...), RangeError for a non-finite number (NaN, Infinity, -Infinity). Nothing is
 * coerced. The message names the segment and field, never the offending value's contents.
 */
function quantizedCoordinate(
  q: CoordinateQuantizer,
  raw: number,
  segIndex: number,
  field: "x1" | "y1" | "x2" | "y2",
): number {
  const out: unknown = q(raw);
  if (typeof out !== "number")
    throw new TypeError(
      `coordinate quantizer must return a number, returned ${out === null ? "null" : typeof out} for ${field} of segment ${segIndex}`,
    );
  if (!Number.isFinite(out))
    throw new RangeError(
      `coordinate quantizer must return a finite number, returned ${String(out)} for ${field} of segment ${segIndex}`,
    );
  return out;
}

/**
 * THE quantization snapshot of one room-grid operation. Calls the quantizer EXACTLY ONCE per
 * endpoint coordinate (4 * segs.length calls, in the order x1, y1, x2, y2 of segment 0, then
 * segment 1, ...), validates every result, and returns the values. The cell-count guard, the
 * grid lines and every wall-to-line lookup of that operation read THESE values and never call
 * the quantizer again, so no two parts of one operation can observe different quantized
 * values, whether or not the quantizer is pure. (If it is not pure, the result is still
 * well-defined: it is the sequence of values returned in that call order.) No state outlives
 * the call: no module-level cache.
 */
export function quantizeSegments(
  segs: readonly Seg[],
  quantizer?: CoordinateQuantizer,
): readonly QuantizedSeg[] {
  const q = resolveCoordinateQuantizer(quantizer);
  const out: QuantizedSeg[] = [];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const x1 = quantizedCoordinate(q, s.x1, i, "x1");
    const y1 = quantizedCoordinate(q, s.y1, i, "y1");
    const x2 = quantizedCoordinate(q, s.x2, i, "x2");
    const y2 = quantizedCoordinate(q, s.y2, i, "y2");
    out.push({ x1, y1, x2, y2 });
  }
  return out;
}

/**
 * Cell count of an already-quantized plan: `Set` of x1, x2 for X and of y1, y2 for Y, with
 * size - 1 intervals each. Pure, never mutates, builds two Sets of at most 2 * n numbers and
 * allocates no grid. This is the guard's input; gridRooms builds its lines from the SAME array.
 */
export function roomGridSizeOfQuantized(
  qs: readonly QuantizedSeg[],
): RoomGridSize {
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const s of qs) {
    xs.add(s.x1);
    xs.add(s.x2);
    ys.add(s.y1);
    ys.add(s.y2);
  }
  const columns = Math.max(0, xs.size - 1);
  const rows = Math.max(0, ys.size - 1);
  return { columns, rows, cells: safeCellCount(columns, rows) };
}

/**
 * Number of cells roomsFromWallSegments() would allocate for `segs`, computed from the unique
 * quantized endpoint coordinates only (`quantizer`, default the legacy `key`). It quantizes
 * once (quantizeSegments) and counts that snapshot. It does not check axis alignment; the
 * caller only builds a grid when every segment is axis-aligned. An invalid quantizer result
 * throws (see quantizeSegments).
 */
export function roomGridSize(
  segs: readonly Seg[],
  quantizer?: CoordinateQuantizer,
): RoomGridSize {
  return roomGridSizeOfQuantized(quantizeSegments(segs, quantizer));
}

/**
 * columns * rows without ever producing an unsafe integer. Zero when either
 * dimension is zero. Infinity (so any finite limit rejects it) when a dimension
 * is not a non-negative safe integer, or when the product would exceed
 * Number.MAX_SAFE_INTEGER. The product is compared by division BEFORE it is
 * formed, so no unsafe intermediate value exists.
 */
export function safeCellCount(columns: number, rows: number): number {
  if (
    !Number.isSafeInteger(columns) ||
    !Number.isSafeInteger(rows) ||
    columns < 0 ||
    rows < 0
  ) {
    return Number.POSITIVE_INFINITY;
  }
  if (columns === 0 || rows === 0) return 0;
  return rows > Math.floor(Number.MAX_SAFE_INTEGER / columns)
    ? Number.POSITIVE_INFINITY
    : columns * rows;
}

/** A usable limit is a positive safe integer; anything else is a caller bug. */
export function resolveMaxRoomGridCells(limit?: number): number {
  if (limit === undefined) return MAX_ROOM_GRID_CELLS;
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError(
      `maxRoomGridCells must be a positive safe integer, received ${String(limit)}`,
    );
  }
  return limit;
}

/** Throws RoomGridTooLargeError when `size` is above `limit`. Never allocates. */
export function assertRoomGridWithinLimit(
  size: RoomGridSize,
  limit: number = MAX_ROOM_GRID_CELLS,
): void {
  if (size.cells > limit) throw new RoomGridTooLargeError(size, limit);
}
