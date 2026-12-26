// Independent, manually verified room annotations. Format: ../README.md.
import { parseUnitChoice, unitDefFor } from "../../../../cad-parser/src/units";
import { overlaps, rectsArea, type Point } from "./geometry";

export const ANNOTATION_SCHEMA_VERSION = 2;
export const ROOM_TYPES = [
  "bathroom",
  "kitchen",
  "bedroom",
  "living_general",
  "other_unknown",
] as const;
export type TruthRoomType = (typeof ROOM_TYPES)[number];
export const CLASSIFICATIONS = [
  "room",
  "courtyard",
  "cavity",
  "site_boundary",
  "excluded",
] as const;
export const CONVENTIONS = ["centreline", "inner-face", "outer-face"] as const;
const CONFIDENCE = ["high", "medium", "low"] as const;

export const MAX_ANNOTATED_ROOMS = 500;
export const MAX_BOUNDARY_POINTS = 200;

export interface AnnotatedRoom {
  id: string;
  /** Drawing units, as drawn (before any scaling or rotation). */
  boundary: Point[];
  label: string | null;
  referenceAreaSqFt: number;
  classification: (typeof CLASSIFICATIONS)[number];
  /** Required when classification is "room", null otherwise. */
  roomType: TruthRoomType | null;
  confidence: (typeof CONFIDENCE)[number];
  notes: string;
}
export interface Annotation {
  schemaVersion: number;
  fixtureId: string;
  dxfSha256: string;
  independentOfParserOutput: true;
  /** Established by the reviewer from the drawing, not taken from a parser. */
  drawingUnit: string;
  measurementConvention: (typeof CONVENTIONS)[number];
  reviewer: { name: string; date: string };
  rooms: AnnotatedRoom[];
}

export type AnnotationOutcome =
  { ok: true; annotation: Annotation } | { ok: false; errors: string[] };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown) => typeof v === "string" && v.trim() !== "";
const has = (list: readonly string[], v: unknown) =>
  typeof v === "string" && list.includes(v);

export function feetPerUnitOf(unit: unknown): number | null {
  try {
    return unitDefFor(parseUnitChoice(unit)).feetPerUnit;
  } catch {
    return null;
  }
}

export function parseAnnotation(text: string): AnnotationOutcome {
  let a: unknown;
  try {
    a = JSON.parse(text);
  } catch {
    return { ok: false, errors: ["not valid JSON"] };
  }
  if (!isObj(a)) return { ok: false, errors: ["root must be an object"] };
  const errors: string[] = [];
  const need = (ok: boolean, message: string) => {
    if (!ok) errors.push(message);
  };
  need(
    a.schemaVersion === ANNOTATION_SCHEMA_VERSION,
    "schemaVersion must be 1",
  );
  need(isText(a.fixtureId), "fixtureId is required");
  need(
    typeof a.dxfSha256 === "string" && /^[0-9a-f]{64}$/.test(a.dxfSha256),
    "dxfSha256 must be 64 lowercase hex characters",
  );
  need(
    a.independentOfParserOutput === true,
    "independentOfParserOutput must be true",
  );
  need(feetPerUnitOf(a.drawingUnit) !== null, "drawingUnit is not supported");
  need(
    has(CONVENTIONS, a.measurementConvention),
    "invalid measurementConvention",
  );
  need(
    isObj(a.reviewer) && isText(a.reviewer.name) && isText(a.reviewer.date),
    "reviewer.name and reviewer.date are required",
  );
  if (!Array.isArray(a.rooms) || a.rooms.length > MAX_ANNOTATED_ROOMS) {
    errors.push(`rooms must be an array of at most ${MAX_ANNOTATED_ROOMS}`);
    return { ok: false, errors };
  }
  const ids = new Set<string>();
  a.rooms.forEach((r: unknown, i: number) => {
    const at = `rooms[${i}]`;
    if (!isObj(r)) return void errors.push(`${at} must be an object`);
    need(
      isText(r.id) && !ids.has(String(r.id)),
      `${at}.id missing or repeated`,
    );
    ids.add(String(r.id));
    need(
      Array.isArray(r.boundary) &&
        r.boundary.length >= 4 &&
        r.boundary.length <= MAX_BOUNDARY_POINTS &&
        r.boundary.every(
          (p) => isObj(p) && Number.isFinite(p.x) && Number.isFinite(p.y),
        ),
      `${at}.boundary needs 4 to ${MAX_BOUNDARY_POINTS} finite points`,
    );
    need(r.label === null || isText(r.label), `${at}.label: string or null`);
    need(
      Number.isFinite(r.referenceAreaSqFt) &&
        (r.referenceAreaSqFt as number) > 0,
      `${at}.referenceAreaSqFt must be positive`,
    );
    need(
      has(CLASSIFICATIONS, r.classification),
      `${at}.classification invalid`,
    );
    need(
      r.classification === "room"
        ? has(ROOM_TYPES, r.roomType)
        : r.roomType === null || r.roomType === undefined,
      `${at}.roomType is required for rooms and null otherwise`,
    );
    need(has(CONFIDENCE, r.confidence), `${at}.confidence invalid`);
    need(typeof r.notes === "string", `${at}.notes must be a string`);
  });
  return errors.length
    ? { ok: false, errors }
    : { ok: true, annotation: a as unknown as Annotation };
}

/** Allowed deviation from horizontal or vertical after conversion to feet. */
const AXIS_TOLERANCE_FT = 0.1;
const OVERLAP_TOLERANCE_SQFT = 0.5;

export interface TruthRoom extends AnnotatedRoom {
  /** Position in annotation.rooms; reports use this instead of the id. */
  index: number;
  rects: [number, number, number, number][];
  boundaryAreaSqFt: number;
}

const inside = (x: number, y: number, p: Point[]) => {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (
      p[i].y > y !== p[j].y > y &&
      x < ((p[j].x - p[i].x) * (y - p[i].y)) / (p[j].y - p[i].y) + p[i].x
    )
      hit = !hit;
  return hit;
};

/**
 * Moves drawing-unit boundaries into the parser's frame (feet, then the same
 * rotation about the origin) and splits each into rectangles. Only the unit and
 * rotation come from the parser; no room geometry does.
 */
export function toParserFrame(
  annotation: Annotation,
  feetPerUnit: number,
  rotationRad: number,
): { ok: true; rooms: TruthRoom[] } | { ok: false; errors: string[] } {
  const c = Math.cos(rotationRad);
  const s = Math.sin(rotationRad);
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  const errors: string[] = [];
  const rooms: TruthRoom[] = [];
  for (const [index, room] of annotation.rooms.entries()) {
    const at = `rooms[${index}]`;
    const pts = room.boundary.map((p) => ({
      x: round((c * p.x - s * p.y) * feetPerUnit),
      y: round((s * p.x + c * p.y) * feetPerUnit),
    }));
    let skewed = false;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      if (Math.abs(a.x - b.x) <= AXIS_TOLERANCE_FT) b.x = a.x;
      else if (Math.abs(a.y - b.y) <= AXIS_TOLERANCE_FT) b.y = a.y;
      else skewed = true;
    });
    // Closing the loop can move the first point again; re-check every edge.
    skewed ||= pts.some((a, i) => {
      const b = pts[(i + 1) % pts.length];
      return a.x !== b.x && a.y !== b.y;
    });
    if (skewed) {
      errors.push(`${at}: boundary is not rectilinear`);
      continue;
    }
    const xs = [...new Set(pts.map((p) => p.x))].sort((a, b) => a - b);
    const ys = [...new Set(pts.map((p) => p.y))].sort((a, b) => a - b);
    const rects: TruthRoom["rects"] = [];
    for (let i = 0; i + 1 < xs.length; i++)
      for (let j = 0; j + 1 < ys.length; j++)
        if (inside((xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2, pts))
          rects.push([xs[i], ys[j], xs[i + 1], ys[j + 1]]);
    const shoelace =
      Math.abs(
        pts.reduce((sum, a, i) => {
          const b = pts[(i + 1) % pts.length];
          return sum + a.x * b.y - b.x * a.y;
        }, 0),
      ) / 2;
    const area = rectsArea(rects);
    if (!(area > 0) || Math.abs(area - shoelace) > 1e-3) {
      errors.push(`${at}: boundary is degenerate or self-intersecting`);
      continue;
    }
    rooms.push({ ...room, index, rects, boundaryAreaSqFt: area });
  }
  if (!errors.length) {
    // "excluded" areas may overlap anything; all others must be disjoint.
    const solid = rooms.filter((r) => r.classification !== "excluded");
    for (let i = 0; i < solid.length; i++)
      for (let j = i + 1; j < solid.length; j++)
        for (const o of overlaps([solid[i].rects], [solid[j].rects]))
          if (o.area > OVERLAP_TOLERANCE_SQFT)
            errors.push(
              `rooms[${solid[i].index}] overlaps rooms[${solid[j].index}]`,
            );
  }
  return errors.length ? { ok: false, errors } : { ok: true, rooms };
}
