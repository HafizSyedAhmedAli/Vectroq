// B: parser output versus independent ground truth.
import type { Room } from "../../../../shared-types/src";
import { compareRooms } from "../../../../cad-parser/src/room-comparison";
import { parseAnnotation, toParserFrame, type TruthRoom } from "./annotations";
import { matchRooms, overlaps, rectsArea, roomRects } from "./geometry";
import type { WallLineMeaning } from "./types";

/** A scoring threshold for this harness only; above 0.5 so matching is exact. */
export const TRUTH_IOU_THRESHOLD = 0.8;

export type GroundTruthStatus =
  "MISSING" | "INVALID" | "NOT_COMPARABLE" | "SCORED";

export interface Accuracy {
  truthRooms: number;
  scoredDetections: number;
  matched: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  missed: number;
  falsePositives: number;
  /** False positives that mostly cover a courtyard, cavity or site boundary. */
  onNonRoom: Record<string, number>;
  splits: number;
  merges: number;
  slivers: number;
  labels: { compared: number; agreeing: number };
  areaDeviations: {
    truthId: string;
    referenceAreaSqFt: number;
    detectedAreaSqFt: number;
    deltaSqFt: number;
    percent: number;
  }[];
}

export interface GroundTruthResult {
  status: GroundTruthStatus;
  problems: string[];
  warnings: string[];
  iouThreshold: number;
  legacy: Accuracy | null;
  shadow: Accuracy | null;
}

const asRoom = (t: TruthRoom): Room => ({
  id: t.id,
  name: t.label ?? "Room 0",
  area: t.boundaryAreaSqFt,
  type: "general",
  shapes: t.rects.map(([x0, y0, x1, y1]) => [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ]),
});

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

export function score(truth: TruthRoom[], detected: Room[]): Accuracy {
  const share = (d: Room, t: TruthRoom) => {
    const rects = roomRects(d);
    const [o] = overlaps([rects], [t.rects]);
    return o ? o.area / rectsArea(rects) : 0;
  };
  const excluded = truth.filter((t) => t.classification === "excluded");
  const considered = detected.filter(
    (d) => !excluded.some((t) => share(d, t) > 0.5),
  );
  const real = truth.filter((t) => t.classification === "room");
  const realRooms = real.map(asRoom);
  const out = compareRooms(realRooms, considered, {
    iouThreshold: TRUTH_IOU_THRESHOLD,
  });
  if (!out.ok) throw new Error(out.reason);
  const c = out.comparison;
  const matches = matchRooms(realRooms, considered, TRUTH_IOU_THRESHOLD);
  const truthCount = real.length;
  const detections = c.canonicalRoomCount - c.canonicalSliverCount;
  const ratio = (n: number, d: number) => (d === 0 ? null : n / d);
  const precision = ratio(matches.length, detections);
  const recall = ratio(matches.length, truthCount);
  const matchedDetections = new Set(matches.map((m) => m.b));
  const onNonRoom: Record<string, number> = {};
  considered.forEach((d, i) => {
    if (matchedDetections.has(i)) return;
    const hit = truth.find(
      (t) =>
        t.classification !== "room" &&
        t.classification !== "excluded" &&
        share(d, t) > 0.5,
    );
    if (hit)
      onNonRoom[hit.classification] = (onNonRoom[hit.classification] ?? 0) + 1;
  });
  const labelled = matches.filter((m) => real[m.a].label !== null);
  return {
    truthRooms: truthCount,
    scoredDetections: detections,
    matched: matches.length,
    precision,
    recall,
    f1:
      precision === null || recall === null
        ? null
        : precision + recall === 0
          ? 0
          : (2 * precision * recall) / (precision + recall),
    missed: truthCount - matches.length,
    falsePositives: detections - matches.length,
    onNonRoom,
    splits: c.splitCandidateCount,
    merges: c.mergeCandidateCount,
    slivers: c.canonicalSliverCount,
    labels: {
      compared: labelled.length,
      agreeing: labelled.filter(
        (m) => norm(real[m.a].label!) === norm(considered[m.b].name),
      ).length,
    },
    areaDeviations: matches.map((m) => {
      const ref = real[m.a].referenceAreaSqFt;
      const area = considered[m.b].area;
      return {
        truthId: real[m.a].id,
        referenceAreaSqFt: ref,
        detectedAreaSqFt: area,
        deltaSqFt: area - ref,
        percent: ((area - ref) / ref) * 100,
      };
    }),
  };
}

export function evaluateGroundTruth(input: {
  annotationText: string | null;
  fixtureId: string;
  dxfSha256: string;
  wallLinesRepresent: WallLineMeaning;
  unitTrusted: boolean;
  feetPerUnit: number;
  rotationRad: number;
  legacyRooms: Room[] | null;
  shadowRooms: Room[] | null;
}): GroundTruthResult {
  const result = (
    status: GroundTruthStatus,
    problems: string[] = [],
  ): GroundTruthResult => ({
    status,
    problems,
    warnings: [],
    iouThreshold: TRUTH_IOU_THRESHOLD,
    legacy: null,
    shadow: null,
  });
  if (input.annotationText === null) return result("MISSING");
  const parsed = parseAnnotation(input.annotationText);
  if (!parsed.ok) return result("INVALID", parsed.errors);
  const a = parsed.annotation;
  if (a.fixtureId !== input.fixtureId)
    return result("INVALID", ["fixtureId does not match"]);
  if (a.dxfSha256 !== input.dxfSha256)
    return result("INVALID", ["dxfSha256 does not match the drawing"]);
  if (input.legacyRooms === null)
    return result("NOT_COMPARABLE", ["no parser output"]);
  if (!input.unitTrusted)
    return result("NOT_COMPARABLE", ["drawing unit is not trusted"]);
  if (a.measurementConvention !== input.wallLinesRepresent)
    return result("NOT_COMPARABLE", [
      `annotation is ${a.measurementConvention}; drawing wall lines are ${input.wallLinesRepresent}`,
    ]);
  const truth = toParserFrame(a, input.feetPerUnit, input.rotationRad);
  if (!truth.ok) return result("INVALID", truth.errors);
  try {
    return {
      ...result("SCORED"),
      warnings: truth.rooms
        .filter(
          (r) =>
            Math.abs(r.boundaryAreaSqFt - r.referenceAreaSqFt) >
            0.02 * r.referenceAreaSqFt,
        )
        .map((r) => `${r.id}: reference area differs from boundary by over 2%`),
      legacy: score(truth.rooms, input.legacyRooms),
      shadow: input.shadowRooms ? score(truth.rooms, input.shadowRooms) : null,
    };
  } catch (e) {
    return result("NOT_COMPARABLE", [
      `scoring failed: ${(e as Error).message}`.slice(0, 80),
    ]);
  }
}
