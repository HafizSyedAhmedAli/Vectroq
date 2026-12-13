// packages/cad-parser/src/parse-dxf.ts
import type {
  ConstructionDefaults,
  Geometry,
  ParseMeta,
} from "@vectroq/shared-types";
import DxfParser from "dxf-parser";
import { dxfToGeometryDetailed, type RawEntity } from "./dxf-to-geometry";
import type { TopologyLedger } from "./topology";
import type { RoomTopologyConfig, RoomTopologyResult } from "./room-topology";
import { normalizeOrientation } from "./normalize-orientation";
import { ParseReport } from "./report";
import type { ShadowCapture } from "./shadow-capture";
import { resolveUnits, type UnitChoice } from "./units";

// $INSUNITS code -> feet per drawing unit
const FEET_PER_UNIT: Record<number, number> = {
  1: 1 / 12, // inch
  2: 1, // foot
  4: 0.00328084, // mm
  5: 0.0328084, // cm
  6: 3.28084, // m
};

/**
 * COMPATIBILITY WRAPPER, unchanged on purpose (audit probes U1-U3 pin it).
 * Feet per drawing unit. Header wins; if absent, a drawing more than 500
 * units across is assumed to be millimetres. That guess is unreliable (it takes
 * the largest absolute coordinate, so metre/cm/offset drawings are misread).
 * parseDxf() no longer uses it: it calls resolveUnits() from ./units, which
 * reports ambiguity and needs user confirmation. Do not use this for new code.
 * @deprecated use resolveUnits()
 */
export function feetPerUnit(insunits: unknown, maxExtent: number): number {
  const code = typeof insunits === "number" ? insunits : 0;
  if (FEET_PER_UNIT[code]) return FEET_PER_UNIT[code];
  return maxExtent > 500 ? FEET_PER_UNIT[4] : 1;
}

function scaleEntity(e: any, k: number): RawEntity {
  const pt = (p: any) => (p ? { ...p, x: p.x * k, y: p.y * k } : p);
  return {
    ...e,
    vertices: e.vertices?.map(pt),
    startPoint: pt(e.startPoint),
    center: pt(e.center),
    radius: typeof e.radius === "number" ? e.radius * k : e.radius,
  } as RawEntity;
}

export interface ParseOptions {
  construction?: ConstructionDefaults;
  /**
   * A unit the user selected or confirmed (name or $INSUNITS code). It wins
   * over the header and over any suggestion, and is the unit used to convert.
   */
  confirmedUnit?: UnitChoice;
  /**
   * Hard limit on Mode B room-grid cells (default MAX_ROOM_GRID_CELLS). A plan
   * above it makes parseDxf() throw RoomGridTooLargeError.
   */
  maxRoomGridCells?: number;
  /**
   * Stage 3c-1. Opt-in, default off. Detects Mode B rooms on a topology copy in
   * which small unambiguous L/T endpoint gaps are closed. Requires a trusted
   * unit. Never changes walls or openings. Not enabled by any production route.
   */
  junctionSnapping?: boolean;
  /** Stage 3c-1 internal calibration/test hooks. */
  roomTopology?: RoomTopologyConfig;
  /**
   * Stage 3c-2c S2b-1b-i. Internal seam, default off; only exactly `true` enables it. Makes
   * ParseResult.shadowInputs carry an independent in-memory copy of what the legacy Mode B room
   * detector saw and produced. It runs no shadow evaluation, adds no warning or stat, and
   * leaves geometry and meta byte-identical. Not enabled by any production route.
   */
  captureShadowInputs?: boolean;
}

export interface ParseResult {
  geometry: Geometry;
  meta: ParseMeta;
  /**
   * Stage 3c-0 endpoint diagnostics (in memory only, never persisted).
   * Undefined for Mode A, untrusted units, and plans with fewer than two usable wall lines.
   */
  topology?: TopologyLedger;
  /** Stage 3c-1 planner result (in memory only). Defined only when junctionSnapping ran. */
  roomTopology?: RoomTopologyResult;
  /**
   * Stage 3c-2c S2b-1b-i (in memory only, never persisted, never part of geometry or meta).
   * Defined only when ParseOptions.captureShadowInputs was exactly true.
   */
  shadowInputs?: ShadowCapture;
}

/**
 * Parses a DXF into geometry plus a parse report.
 * Units (Phase 1): resolved by resolveUnits(). If meta.unit.needsConfirmation
 * is true (and not confirmed) the geometry is PROVISIONAL, built from a
 * suggested unit, and must not feed a trusted BOQ. Pass opts.confirmedUnit to
 * convert with the user's choice. Everything after unit scaling is unchanged.
 */
export function parseDxf(
  dxfText: string,
  opts: ParseOptions = {},
): ParseResult {
  const report = new ParseReport();
  const parser = new DxfParser();
  const dxf = parser.parseSync(dxfText);
  if (!dxf) {
    throw new Error(
      "dxf-parser returned no result — the file may be malformed or empty.",
    );
  }
  const entities = (dxf.entities ?? []) as any[];
  // MTEXT carries its anchor in `position`; treat it like TEXT.
  const normalised = entities.map((e) =>
    e.type === "MTEXT"
      ? {
          ...e,
          type: "TEXT",
          startPoint: e.position,
          text: String(e.text ?? "").replace(/\\P/g, " "),
        }
      : e,
  );
  const { unit, warnings } = resolveUnits({
    header: (dxf.header as any) ?? undefined,
    entities: normalised,
    confirmed: opts.confirmedUnit,
  });
  for (const w of warnings) report.add(w.severity, w.code, w.message);
  const k = unit.feetPerUnit;
  // Stage 3b: rotate the (feet) entities upright before any wall, room or
  // opening is built; Mode A and Mode B both read the normalized entities.
  const { entities: oriented, rotationRad } = normalizeOrientation(
    normalised.map((e) => scaleEntity(e, k)),
    report,
  );
  const { geometry, topology, roomTopology, shadowCapture } =
    dxfToGeometryDetailed({ entities: oriented }, opts.construction, {
      report,
      unitTrusted: !unit.needsConfirmation,
      maxRoomGridCells: opts.maxRoomGridCells,
      junctionSnapping: opts.junctionSnapping,
      roomTopology: opts.roomTopology,
      captureShadowInputs: opts.captureShadowInputs,
    });

  report.stat("entities", entities.length);
  report.stat("walls", geometry.walls.length);
  report.stat("rooms", geometry.rooms.length);
  report.stat("openings", geometry.openings.length);

  const meta = report.toMeta(unit, { rotationRad });
  return {
    geometry,
    meta,
    ...(topology ? { topology } : {}),
    ...(roomTopology ? { roomTopology } : {}),
    ...(shadowCapture ? { shadowInputs: shadowCapture } : {}),
  };
}

/** Backward-compatible entry point. Unchanged signature and output. */
export function parseDxfToGeometry(
  dxfText: string,
  construction?: ConstructionDefaults,
): Geometry {
  return parseDxf(dxfText, { construction }).geometry;
}
