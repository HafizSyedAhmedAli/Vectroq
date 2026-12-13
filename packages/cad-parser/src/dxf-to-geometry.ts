// packages/cad-parser/src/dxf-to-geometry.ts
import type {
  ConstructionDefaults,
  Geometry,
  Opening,
  Room,
  RoomType,
  Wall,
} from "@vectroq/shared-types";
import { NEAR_AXIS_TOLERANCE_DEG } from "./axis-gate";
import {
  analyzeAxisAlignment,
  detectRoomsFromWallSegments,
  segmentsToWalls,
  type AxisAlignmentAnalysis,
  type NearAxisNotes,
  type Seg,
} from "./line-plan";
import type { WallProvenance } from "./provenance";
import { normalizeModeBSegments } from "./mode-b-walls";
import { Point2D, distance, pointInPolygon, polygonArea } from "./polygon";
import { snapToWall } from "./place-openings";
import { RawArc, swingFromArc } from "./door-swing";
import { buildModeAEdgeWalls, buildModeAWalls } from "./mode-a-walls";
import type { ParseReport } from "./report";
import { analyzeEndpointTopology, type TopologyLedger } from "./topology";
import {
  planRoomTopology,
  type RoomTopologyConfig,
  type RoomTopologyResult,
} from "./room-topology";
import {
  captureModeA,
  captureModeB,
  type ShadowCapture,
} from "./shadow-capture";

// --- Layer conventions this parser expects the CAD file to follow ---
// A client's actual drawings may use different layer names; treat these
// as the drawing convention to agree with each drafting team, not a fixed
// industry standard.
export const WALL_LAYER = "WALLS";
export const DOOR_LAYER = "DOORS";
export const WINDOW_LAYER = "WINDOWS";

// Assumptions, not measured values — same figures the reference
// geometry (packages/rate-cards) uses for its house archetype, so a real
// parsed drawing and the ballpark estimate stay on the same footing until
// real wall/opening heights are captured (DXF is inherently 2D — a plan
// view carries no height information at all).
export const WALL_HEIGHT_FT = 10;
export const WALL_THICKNESS_FT = 0.75; // 9 in exterior wall
export const PARTITION_THICKNESS_FT = 0.375; // 4.5 in interior partition
export const DOOR_HEIGHT_FT = 7;
export const WINDOW_HEIGHT_FT = 4;

export const DEFAULT_CONSTRUCTION: ConstructionDefaults = {
  wallHeightFt: WALL_HEIGHT_FT,
  exteriorWallThicknessFt: WALL_THICKNESS_FT,
  partitionThicknessFt: PARTITION_THICKNESS_FT,
  doorHeightFt: DOOR_HEIGHT_FT,
  windowHeightFt: WINDOW_HEIGHT_FT,
};

interface RawVertex {
  x: number;
  y: number;
}

interface RawPolylineEntity {
  type: "LWPOLYLINE";
  layer: string;
  vertices: RawVertex[];
}

interface RawLineEntity {
  type: "LINE";
  layer: string;
  vertices: RawVertex[]; // [start, end]
}

interface RawTextEntity {
  type: "TEXT";
  layer: string;
  startPoint: RawVertex;
  text: string;
}

interface RawOtherEntity {
  type: string;
  layer: string;
  [key: string]: unknown;
}

export type RawEntity =
  | RawPolylineEntity
  | RawLineEntity
  | RawTextEntity
  | RawArcEntity
  | RawOtherEntity;

interface RawArcEntity {
  type: "ARC";
  layer: string;
  center: RawVertex;
  radius: number;
  startAngle: number;
  endAngle: number;
}

export interface RawDxfDocument {
  entities: RawEntity[];
}

function detectRoomType(label: string): RoomType {
  if (/bath|washroom|toilet/i.test(label)) return "bathroom";
  if (/kitchen/i.test(label)) return "kitchen";
  return "general";
}

// Text labels often carry a trailing computed area ("Kitchen 240 sq ft") —
// strip it for the display name and let the polygon's own geometry be the
// source of truth for area, rather than trusting a number drafted by hand.
function cleanRoomName(label: string): string {
  return label.replace(/\s*\d+(\.\d+)?\s*sq\s*\.?\s*ft\.?\s*$/i, "").trim();
}

// Accept WALL/WALLS, DOOR/DOORS, WINDOW/WINDOWS in any case.
function layerKind(layer: string): "wall" | "door" | "window" | null {
  const l = (layer ?? "").trim().toLowerCase();
  if (/^walls?$/.test(l)) return "wall";
  if (/^doors?$/.test(l)) return "door";
  if (/^windows?$/.test(l)) return "window";
  return null;
}

export interface DxfToGeometryContext {
  /** Optional. When given, shared-wall (Mode A) and wall-merge (Mode B) decisions are reported into it. */
  report?: ParseReport;
  /**
   * Opt-in. Mode B merges overlapping wall lines only when this is exactly
   * true, because the merge tolerances are in feet and are meaningless on
   * geometry whose unit is not established. false, undefined, or a missing
   * ctx all skip merging (the previous exact-duplicate removal). parseDxf()
   * passes `!unit.needsConfirmation`.
   */
  unitTrusted?: boolean;
  /**
   * Stage 3c-1a. Hard limit on Mode B room-grid cells; above it parsing throws
   * RoomGridTooLargeError. Defaults to MAX_ROOM_GRID_CELLS.
   */
  maxRoomGridCells?: number;
  /**
   * Stage 3c-1. Opt-in, default off. Only when exactly true AND unitTrusted is
   * true does Mode B detect rooms on a topology copy in which small unambiguous
   * L/T endpoint gaps are closed. Walls and openings never read that copy.
   */
  junctionSnapping?: boolean;
  /** Stage 3c-1. Internal calibration/test hooks for junction snapping. */
  roomTopology?: RoomTopologyConfig;
  /**
   * Stage 3c-2c S2b-1b-i. Only when exactly true, GeometryDetailed.shadowCapture carries an
   * independent copy of what the legacy Mode B room detector saw and produced. Read-only
   * observation: it changes no geometry, report, warning or stat, and any other value
   * (false, undefined, "true", 1) leaves the result exactly as before.
   */
  captureShadowInputs?: boolean;
}

export interface GeometryDetailed {
  geometry: Geometry;
  /**
   * Stage 3c-0 endpoint diagnostics. Defined only for Mode B with
   * unitTrusted === true and at least two usable wall segments. Read-only: no
   * part of the geometry was built from it.
   */
  topology?: TopologyLedger;
  /** Stage 3c-1. Defined only when junction snapping was requested and ran. */
  roomTopology?: RoomTopologyResult;
  /**
   * Stage 3c-2c S2b-1b-i. Defined only when `ctx.captureShadowInputs === true`. In memory only:
   * never part of the geometry, the report or any stored value.
   */
  shadowCapture?: ShadowCapture;
}

/** Public entry point. Signature and output unchanged. */
export function dxfToGeometry(
  dxf: RawDxfDocument,
  d: ConstructionDefaults = DEFAULT_CONSTRUCTION,
  ctx: DxfToGeometryContext = {},
): Geometry {
  return dxfToGeometryDetailed(dxf, d, ctx).geometry;
}

export function dxfToGeometryDetailed(
  dxf: RawDxfDocument,
  d: ConstructionDefaults = DEFAULT_CONSTRUCTION,
  ctx: DxfToGeometryContext = {},
): GeometryDetailed {
  const roomPolylines = dxf.entities.filter(
    (e): e is RawPolylineEntity =>
      e.type === "LWPOLYLINE" && layerKind(e.layer) === "wall",
  );
  const labels = dxf.entities.filter(
    (e): e is RawTextEntity =>
      e.type === "TEXT" &&
      layerKind(e.layer) === null &&
      !/^dim/i.test(e.layer ?? ""),
  );
  const doorLines = dxf.entities.filter(
    (e): e is RawLineEntity =>
      e.type === "LINE" && layerKind(e.layer) === "door",
  );
  const windowLines = dxf.entities.filter(
    (e): e is RawLineEntity =>
      e.type === "LINE" && layerKind(e.layer) === "window",
  );

  const doorArcs: RawArc[] = dxf.entities
    .filter(
      (e): e is RawArcEntity =>
        e.type === "ARC" && layerKind(e.layer) === "door",
    )
    .map((e) => ({
      center: e.center,
      radius: e.radius,
      startAngle: e.startAngle,
      endAngle: e.endAngle,
    }));

  const wallLines = dxf.entities.filter(
    (e): e is RawLineEntity =>
      e.type === "LINE" && layerKind(e.layer) === "wall",
  );
  // DXF entity index of each WALLS line (provenance only; raw index = position here).
  const entityIndices: number[] = [];
  dxf.entities.forEach((e, i) => {
    if (e.type === "LINE" && layerKind(e.layer) === "wall")
      entityIndices.push(i);
  });

  // Drawings made of separate wall LINEs (most real plans) instead of one
  // closed polyline per room.
  if (roomPolylines.length === 0 && wallLines.length > 0) {
    // Each physical wall run is one wall (INV-2): overlapping LINEs are merged
    // (Stage 3a) only when the unit is explicitly trusted, as the tolerances are feet.
    const { wallSegs, legacySegs, provenance } = normalizeModeBSegments(
      wallLines.map((l) => ({
        x1: l.vertices[0].x,
        y1: l.vertices[0].y,
        x2: l.vertices[1].x,
        y2: l.vertices[1].y,
      })),
      {
        merge: ctx.unitTrusted === true,
        report: ctx.report,
        entityIndices,
      },
    );
    const walls = segmentsToWalls(
      wallSegs,
      d.wallHeightFt,
      d.exteriorWallThicknessFt,
      d.partitionThicknessFt,
    );
    // Openings snap to the walls exactly as the pipeline built them before
    // merging, so their position, angle and hinge never depend on which
    // contributor of a merged wall came first. (Mode A does the same.)
    const hostWalls = segmentsToWalls(
      legacySegs,
      d.wallHeightFt,
      d.exteriorWallThicknessFt,
      d.partitionThicknessFt,
    );
    const openings: Opening[] = [
      ...doorLines.map((l, i) =>
        toOpening(l, i, "door", d.doorHeightFt, hostWalls, doorArcs),
      ),
      ...windowLines.map((l, i) =>
        toOpening(l, i, "window", d.windowHeightFt, hostWalls, doorArcs),
      ),
    ];
    const roomLabels = labels.map((l) => ({
      x: l.startPoint.x,
      y: l.startPoint.y,
      text: l.text,
    }));
    if (ctx.junctionSnapping === true && ctx.unitTrusted === true) {
      // Stage 3c-1 (opt-in): analyse first, then plan rooms on a topology copy.
      // `walls` and `openings` above were built from wallSegs/legacySegs and are
      // not affected; legacySegs is never mutated.
      const topology = runTopologyDiagnostics(
        legacySegs,
        provenance,
        ctx.report,
        true,
      );
      const plan = planRoomTopology(
        legacySegs,
        roomLabels,
        topology,
        { unitTrusted: true },
        { ...ctx.roomTopology, maxRoomGridCells: ctx.maxRoomGridCells },
      );
      reportRoomTopology(plan, ctx.report);
      const snapAxis = analyzeAxisAlignment(legacySegs, { nearAxis: true });
      // The planner returns the as-drawn rooms for a near-axis plan (it never
      // snaps one). Re-running the same detection gives the diagnostics; it
      // cannot throw here because the planner already ran it with these limits.
      const snapDetection =
        snapAxis.aligned && snapAxis.nearAxis.length > 0
          ? detectRoomsFromWallSegments(legacySegs, roomLabels, {
              maxCells: ctx.maxRoomGridCells,
              nearAxis: true,
            })
          : undefined;
      reportAxisFindings(
        snapAxis,
        provenance,
        ctx.report,
        snapDetection?.status === "DETECTED" ? snapDetection.notes : undefined,
      );
      const geometry: Geometry = { walls, rooms: plan.rooms, openings };
      // S2b-1b-i: these rooms come from the snapping planner, not the plain legacy detector, so
      // they are NOT captured as legacy rooms. The capture says detection was not attempted.
      const snapCapture =
        ctx.captureShadowInputs === true
          ? captureModeB({
              unitTrusted: true,
              snappingEnabled: true,
              nearAxis: true,
              maxRoomGridCells: ctx.maxRoomGridCells,
              legacySegs,
              provenance,
              labels: roomLabels,
              detection: {
                status: "NOT_ATTEMPTED",
                reason: "SNAPPING_ENABLED",
              },
            })
          : undefined;
      return {
        geometry,
        ...(topology ? { topology } : {}),
        roomTopology: plan,
        ...(snapCapture ? { shadowCapture: snapCapture } : {}),
      };
    }
    // Room detection is unchanged by Stage 3a: it reads the pre-merge segments.
    const nearAxis = ctx.unitTrusted === true;
    const detection = detectRoomsFromWallSegments(legacySegs, roomLabels, {
      maxCells: ctx.maxRoomGridCells,
      nearAxis,
    });
    // S2b-1b-i: observe the finished legacy detection, before anything else reads it. The
    // capture holds independent copies; a detector that threw never reaches this line.
    const shadowCapture =
      ctx.captureShadowInputs === true
        ? captureModeB({
            unitTrusted: ctx.unitTrusted === true,
            snappingEnabled: ctx.junctionSnapping === true,
            nearAxis,
            maxRoomGridCells: ctx.maxRoomGridCells,
            legacySegs,
            provenance,
            labels: roomLabels,
            detection:
              detection.status === "DETECTED"
                ? { status: "DETECTED", rooms: detection.rooms }
                : { status: detection.status },
          })
        : undefined;
    // Stage 3c-2a/2b: findings are reported for trusted units only (an unconfirmed
    // unit leaves the plan on the pre-3c-2b strict gate, unchanged). Geometry is
    // never modified by either.
    if (nearAxis) {
      if (detection.status === "NOT_AXIS_ALIGNED")
        reportAxisFindings(detection.axis, provenance, ctx.report, undefined);
      else if (detection.status === "DETECTED" && detection.nearAxis.length > 0)
        reportAxisFindings(
          {
            aligned: true,
            toleranceFt: 0.01,
            toleranceDeg: NEAR_AXIS_TOLERANCE_DEG,
            rejected: [],
            nearAxis: detection.nearAxis,
          },
          provenance,
          ctx.report,
          detection.notes,
        );
    }
    const geometry: Geometry = {
      walls,
      rooms: detection.rooms,
      openings,
    };
    // Stage 3c-0: diagnostics only. Runs after everything above is built, on
    // cloned segments, and nothing it returns flows back into the geometry.
    const topology =
      ctx.unitTrusted === true
        ? runTopologyDiagnostics(legacySegs, provenance, ctx.report)
        : undefined;
    return {
      geometry,
      ...(topology ? { topology } : {}),
      ...(shadowCapture ? { shadowCapture } : {}),
    };
  }

  const rooms: Room[] = [];
  const outlines: Point2D[][] = [];

  roomPolylines.forEach((polyline, roomIndex) => {
    const vertices: Point2D[] = polyline.vertices.map((v) => ({
      x: v.x,
      y: v.y,
    }));
    outlines.push(vertices);

    // Rooms come from the original outline, never from the merged walls below.
    const label = labels.find((l) =>
      pointInPolygon({ x: l.startPoint.x, y: l.startPoint.y }, vertices),
    );

    const mean = vertices.reduce(
      (s, v) => ({
        x: s.x + v.x / vertices.length,
        y: s.y + v.y / vertices.length,
      }),
      { x: 0, y: 0 },
    );

    rooms.push({
      id: `room-${roomIndex}`,
      name: label ? cleanRoomName(label.text) : `Room ${roomIndex + 1}`,
      area: polygonArea(vertices),
      type: label ? detectRoomType(label.text) : "general",
      labelX: label ? label.startPoint.x : mean.x,
      labelY: label ? label.startPoint.y : mean.y,
      shapes: [vertices],
    });
  });

  // Each edge of a closed room outline is a wall. A wall shared by two rooms is
  // drawn by both outlines; buildModeAWalls represents each physical run once
  // (INV-2) and leaves every other wall exactly as before.
  const params = {
    height: d.wallHeightFt,
    thickness: d.exteriorWallThicknessFt,
  };
  const walls: Wall[] = buildModeAWalls(outlines, params, ctx.report);
  // Openings snap to the original per-edge walls (as before shared walls were
  // merged), so their placement and angle do not depend on the merge.
  const edgeWalls = buildModeAEdgeWalls(outlines, params);

  const openings: Opening[] = [
    ...doorLines.map((line, i) =>
      toOpening(line, i, "door", d.doorHeightFt, edgeWalls),
    ),
    ...windowLines.map((line, i) =>
      toOpening(line, i, "window", d.windowHeightFt, edgeWalls),
    ),
  ];

  return {
    geometry: { walls, rooms, openings },
    ...(ctx.captureShadowInputs === true
      ? {
          shadowCapture: captureModeA({
            unitTrusted: ctx.unitTrusted === true,
            snappingEnabled: ctx.junctionSnapping === true,
            maxRoomGridCells: ctx.maxRoomGridCells,
          }),
        }
      : {}),
  };
}

/** Offending segments named in the warning; the rest are counted. */
export const MAX_AXIS_REJECTION_DETAILS = 3;

const AXIS_FT = (n: number) =>
  Number.isFinite(n) ? (Math.round(n * 1e4) / 1e4).toString() : "invalid";

const AXIS_DEG = (n: number) =>
  Number.isFinite(n) ? (Math.round(n * 1e4) / 1e4).toString() : "invalid";

/** "line-4 (DXF entity 4)" or "segment 7" when provenance is unavailable. */
function axisWho(index: number, provenance: WallProvenance) {
  const raw = provenance.legacy[index]?.rawRep ?? -1;
  const entity = raw >= 0 ? provenance.entityOfRaw[raw] : -1;
  return {
    raw,
    who:
      raw >= 0
        ? `line-${raw}${entity >= 0 ? ` (DXF entity ${entity})` : ""}`
        : `segment ${index}`,
  };
}

/** Worst first (largest deviation, invalid first), then lowest index: deterministic. */
function worstFirst<T extends { index: number; deviationDeg: number }>(
  items: readonly T[],
): T[] {
  const dev = (n: number) => (Number.isFinite(n) ? n : Infinity);
  return [...items].sort(
    (a, b) => dev(b.deviationDeg) - dev(a.deviationDeg) || a.index - b.index,
  );
}

/**
 * Stage 3c-2a / 3c-2b: at most ONE aggregate message about the axis gate.
 *  - Segments the gate rejected (genuinely diagonal or invalid): the
 *    ROOM_DETECTION_SKIPPED_NOT_AXIS_ALIGNED warning (rooms are empty).
 *  - Otherwise, when detection ran and accepted near-axis segments: an INFO
 *    ROOM_GRID_NEAR_AXIS_WALLS_APPROXIMATED, because the grid represents those
 *    walls as barrier bands and nearby room areas are approximate.
 * Silent for plans with neither. Never modifies geometry.
 */
function reportAxisFindings(
  axis: AxisAlignmentAnalysis,
  provenance: WallProvenance,
  report: ParseReport | undefined,
  /** Set only when detection ran with the relaxed gate; undefined otherwise. */
  notes: NearAxisNotes | undefined,
) {
  if (!report) return;
  const tol =
    axis.toleranceDeg === undefined
      ? `${axis.toleranceFt} ft`
      : `${axis.toleranceDeg} degrees (or ${axis.toleranceFt} ft)`;
  if (!axis.aligned) {
    const named = worstFirst(axis.rejected)
      .slice(0, MAX_AXIS_REJECTION_DETAILS)
      .map((r) => {
        const w = axisWho(r.index, provenance);
        return {
          raw: w.raw,
          text: `${w.who}: dx ${AXIS_FT(r.dxFt)} ft, dy ${AXIS_FT(r.dyFt)} ft, length ${AXIS_FT(r.lengthFt)} ft, ${
            Number.isFinite(r.deviationDeg)
              ? `${AXIS_DEG(r.deviationDeg)} degrees off axis`
              : "invalid coordinates"
          }`,
        };
      });
    const more = axis.rejected.length - named.length;
    report.stat("roomDetectionAxisRejectedSegments", axis.rejected.length);
    report.warning(
      "ROOM_DETECTION_SKIPPED_NOT_AXIS_ALIGNED",
      `Room detection was skipped: ${axis.rejected.length} wall segment(s) are not axis-aligned (a segment must be within ${tol} of horizontal or vertical). Detected rooms are empty, so room areas and room-derived quantities (floor area, wet and dry areas, bathroom count) may be missing or incomplete. Walls and openings are unaffected. Worst: ${named.map((n) => n.text).join("; ")}${more > 0 ? `; and ${more} more` : ""}.`,
      named[0].raw >= 0
        ? { kind: "wall", id: `line-${named[0].raw}` }
        : undefined,
    );
    return;
  }
  if (!notes || axis.nearAxis.length === 0) return;
  const named = worstFirst(axis.nearAxis)
    .slice(0, MAX_AXIS_REJECTION_DETAILS)
    .map((n) => {
      const w = axisWho(n.index, provenance);
      return {
        raw: w.raw,
        text: `${w.who}: ${AXIS_DEG(n.deviationDeg)} degrees off ${n.axis === "V" ? "vertical" : "horizontal"}, end offset ${AXIS_FT(n.offsetFt)} ft over ${AXIS_FT(n.lengthFt)} ft`,
      };
    });
  const more = axis.nearAxis.length - named.length;
  const widest = Math.max(...axis.nearAxis.map((n) => n.offsetFt));
  const found =
    notes.roomCount > 0
      ? `${notes.roomCount} room(s) were detected. Check them against the drawing: room areas beside these walls are approximate, and each such wall removes a band up to ${AXIS_FT(widest)} ft wide along its length`
      : `no rooms were detected, so room-derived quantities are still empty (the plan may be open or have gaps, or a narrow space may have been covered by a band)`;
  report.stat("roomGridNearAxisSegments", axis.nearAxis.length);
  report.info(
    "ROOM_GRID_NEAR_AXIS_WALLS_APPROXIMATED",
    `${axis.nearAxis.length} wall segment(s) are slightly off horizontal or vertical (within ${axis.toleranceDeg} degrees), so the room grid approximated them as barrier bands; ${found}. Earlier versions rejected the whole room plan for such walls, so room-derived quantities (floor area, wet and dry areas, bathroom count) can now appear in the BOQ and differ from earlier results. Physical walls and openings are unchanged. Worst: ${named.map((n) => n.text).join("; ")}${more > 0 ? `; and ${more} more` : ""}.`,
    named[0].raw >= 0
      ? { kind: "wall", id: `line-${named[0].raw}` }
      : undefined,
  );

  if (notes.narrowSpaces.length > 0) {
    // Smallest clear gap first, then lowest indices: deterministic.
    const ranked = [...notes.narrowSpaces].sort(
      (p, q) =>
        q.bandShare - p.bandShare ||
        p.index - q.index ||
        p.otherIndex - q.otherIndex,
    );
    const top = ranked.slice(0, MAX_AXIS_REJECTION_DETAILS).map((n) => {
      const a = axisWho(n.index, provenance);
      const b = axisWho(n.otherIndex, provenance);
      return {
        raw: a.raw,
        text: `${a.who} and ${b.who}: about ${AXIS_FT(n.nominalFt)} ft apart over ${AXIS_FT(n.overlapFt)} ft, band ${AXIS_FT(n.bandFt)} ft wide, ${n.clearFt > 0 ? `${AXIS_FT(n.clearFt)} ft clear` : "no clear gap"}`,
      };
    });
    report.stat("roomGridNarrowSpaces", notes.narrowSpaces.length);
    report.warning(
      "ROOM_GRID_NEAR_AXIS_NARROW_SPACE",
      `${notes.narrowSpaces.length} pair(s) of facing walls are close enough that the barrier band of a slightly tilted wall takes a large share of the space between them, so a narrow room or corridor there may be missed or its area understated. No room was invented or resized. Worst: ${top.map((t) => t.text).join("; ")}${notes.narrowSpaces.length > top.length ? `; and ${notes.narrowSpaces.length - top.length} more` : ""}.`,
      top[0].raw >= 0 ? { kind: "wall", id: `line-${top[0].raw}` } : undefined,
    );
  }

  const unresolved = notes.bandLabels.filter((l) => l.outcome === "UNRESOLVED");
  const assigned = notes.bandLabels.length - unresolved.length;
  if (assigned > 0) report.stat("roomLabelsAssignedFromBand", assigned);
  if (unresolved.length > 0) {
    const shown = unresolved
      .slice(0, MAX_AXIS_REJECTION_DETAILS)
      .map(
        (l) => `"${l.text.slice(0, 40)}" at (${AXIS_FT(l.x)}, ${AXIS_FT(l.y)})`,
      );
    report.stat("roomLabelsInBandUnresolved", unresolved.length);
    report.warning(
      "ROOM_LABEL_IN_NEAR_AXIS_BAND",
      `${unresolved.length} room label(s) lie inside the barrier band of a slightly tilted wall and could not be matched to exactly one room, so they were not used to name or type a room (it may appear as a general room): ${shown.join("; ")}${unresolved.length > shown.length ? `; and ${unresolved.length - shown.length} more` : ""}. Move the label into the room.`,
    );
  }
}

function reportRoomTopology(plan: RoomTopologyResult, report?: ParseReport) {
  if (!report) return;
  if (plan.applied.length > 0) {
    report.stat("roomJunctionsSnapped", plan.applied.length);
    report.info(
      "ROOM_JUNCTIONS_SNAPPED",
      `${plan.applied.length} wall end(s) that nearly met another wall were treated as connected for ROOM DETECTION only. Walls, openings and wall quantities are unchanged.`,
    );
  }
  if (plan.rolledBack.length > 0)
    report.stat("roomJunctionSnapsRolledBack", plan.rolledBack.length);
  if (
    plan.status === "AS_DRAWN_OVER_BUDGET" ||
    plan.status === "CANDIDATE_OVER_BUDGET" ||
    plan.status === "FALLBACK_ITERATION_CAP" ||
    plan.status === "FALLBACK_ATTRIBUTION" ||
    plan.status === "FALLBACK_SHAPE"
  )
    report.stat("roomJunctionSnappingSkipped", 1);
}

/**
 * Runs the Stage 3c-0 analyzer and, when it found near-misses, adds ONE
 * aggregate info warning. Counts exclude satisfied endpoints and ordinary free
 * ends. Failure of a diagnostic must never fail the parse.
 */
function runTopologyDiagnostics(
  legacySegs: Seg[],
  provenance: WallProvenance,
  report?: ParseReport,
  /** True only when opt-in junction snapping will build the rooms (Stage 3c-1). */
  roomsMayChange = false,
): TopologyLedger | undefined {
  const eligible = legacySegs.filter(
    (s) =>
      Number.isFinite(s.x1 + s.y1 + s.x2 + s.y2) &&
      (s.x1 !== s.x2 || s.y1 !== s.y2),
  );
  if (eligible.length < 2) return undefined;
  let ledger: TopologyLedger;
  try {
    ledger = analyzeEndpointTopology(
      legacySegs.map((s) => ({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 })),
      provenance,
      {},
    );
  } catch {
    report?.stat("wallTopologyAnalysisFailed", 1);
    return undefined;
  }
  const { unique, ambiguous, reportOnly } = ledger.counts;
  if (report && unique + ambiguous + reportOnly > 0) {
    report.info(
      "WALL_ENDPOINT_NEAR_MISSES",
      `Wall ends that nearly meet another wall: ${unique} with one possible connection, ${ambiguous} ambiguous, ${reportOnly} report-only. ${
        roomsMayChange
          ? "These counts do not move or connect any physical wall and do not change openings. Junction snapping is enabled, so room detection may treat eligible small gaps as connected."
          : "Diagnostics only: no walls were moved or connected and room, opening and quantity results are unchanged."
      }`,
    );
  }
  return ledger;
}

function toOpening(
  line: RawLineEntity,
  index: number,
  type: Opening["type"],
  height: number,
  walls: Wall[],
  arcs: RawArc[] = [],
): Opening {
  const [start, end] = line.vertices;
  const closed =
    type === "door" ? swingFromArc(start, end, arcs)?.closed : undefined;
  const placed = snapToWall(start, end, walls, closed);

  // Only doors swing; a window never carries hinge data.
  if (type === "window") {
    const { hingeX: _hx, hingeY: _hy, openAngle: _oa, ...rest } = placed;
    return {
      id: `${type}-${index}`,
      type,
      width: distance(start, end),
      height,
      ...rest,
    };
  }
  return {
    id: `${type}-${index}`,
    type,
    width: distance(start, end),
    height,
    ...placed,
  };
}
