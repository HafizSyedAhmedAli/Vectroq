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

/**
 * Number of cells roomsFromWallSegments() would allocate for `segs`, computed
 * from the unique key-rounded endpoint coordinates only. Pure, deterministic,
 * allocation-free with respect to the grid (it builds two Sets of at most
 * 2 * segs.length numbers), and it never mutates its input.
 *
 * Uses the SAME rule as the grid: `Set` of `key(x1), key(x2)` for X and of
 * `key(y1), key(y2)` for Y, with size - 1 intervals each. It does not check
 * axis alignment; the caller only builds a grid when every segment is axis-aligned.
 */
export function roomGridSize(segs: readonly Seg[]): RoomGridSize {
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const s of segs) {
    xs.add(key(s.x1));
    xs.add(key(s.x2));
    ys.add(key(s.y1));
    ys.add(key(s.y2));
  }
  const columns = Math.max(0, xs.size - 1);
  const rows = Math.max(0, ys.size - 1);
  return { columns, rows, cells: safeCellCount(columns, rows) };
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
