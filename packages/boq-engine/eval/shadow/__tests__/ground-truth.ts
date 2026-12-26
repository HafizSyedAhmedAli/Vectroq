// B: parser output versus independent ground truth.
import type { Geometry, Room, RoomType } from "../../../../shared-types/src";
import { compareRooms } from "../../../../cad-parser/src/room-comparison";
import * as q from "../../../src/material-quantities";
import {
  feetPerUnitOf,
  parseAnnotation,
  ROOM_TYPES,
  toParserFrame,
  type TruthRoom,
  type TruthRoomType,
} from "./annotations";
import { matchRooms, overlaps, rectsArea, roomRects } from "./geometry";
import type { WallLineMeaning } from "./types";

/** Provisional scoring thresholds for this harness only, not tolerances. */
export const DEFAULT_IOU = 0.8;
export const DEFAULT_IOU_SWEEP = [0.6, 0.7, 0.8, 0.9];
/** A detection under this area is a sliver. It still counts in precision. */
export const SLIVER_SQFT = 1;
/** An unmatched detection is ignored if exclusions cover more than this share... */
const EXCLUDED_SHARE = 0.5;
/** ...and reference rooms cover no more than this share. Otherwise: ambiguous. */
const ROOM_SHARE = 0.1;

export interface IouOptions {
  primary?: number;
  sweep?: number[];
}

/** Above 0.5 so that one-to-one matching is exact. */
export function resolveIou(options: IouOptions = {}) {
  const primary = options.primary ?? DEFAULT_IOU;
  const sweep = [
    ...new Set([...(options.sweep ?? DEFAULT_IOU_SWEEP), primary]),
  ].sort((a, b) => a - b);
  if (!sweep.every((t) => Number.isFinite(t) && t > 0.5 && t <= 1))
    throw new RangeError("IoU thresholds must be above 0.5 and at most 1");
  return { primary, sweep };
}

export type GroundTruthStatus =
  | "MISSING"
  | "ANNOTATION_PATH_REJECTED"
  | "ANNOTATION_FILE_MISSING"
  | "ANNOTATION_UNREADABLE"
  | "INVALID"
  | "NOT_COMPARABLE"
  | "SCORED";

export interface Scores {
  matched: number;
  /** null = undefined (no scored detections). A genuine zero is 0. */
  precision: number | null;
  /** null = undefined (no reference rooms). */
  recall: number | null;
  /** 2·matched / (reference + detections); null only when both are empty. */
  f1: number | null;
}

/** The one definition of precision, recall and F1, also used for aggregates. */
export function scoresFrom(
  matched: number,
  reference: number,
  detections: number,
): Scores {
  return {
    matched,
    precision: detections === 0 ? null : matched / detections,
    recall: reference === 0 ? null : matched / reference,
    f1:
      reference + detections === 0
        ? null
        : (2 * matched) / (reference + detections),
  };
}

export interface ReviewNote {
  code:
    | "EXCLUSION_OVERLAPS_ROOM"
    | "MATCHED_DETECTION_IN_EXCLUSION"
    | "AMBIGUOUS_EXCLUSION_DETECTION";
  referenceRoom: number | null;
  detectionId: string | null;
  share: number;
}

type ParserType = RoomType;
const PARSER_TYPES: ParserType[] = ["bathroom", "kitchen", "general"];
export const toParserType = (t: TruthRoomType): ParserType =>
  t === "bathroom" || t === "kitchen" ? t : "general";
const isWet = (t: ParserType) => t !== "general";

const zeros = <K extends string>(keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;

const roomTotals = (rooms: Room[]) => {
  const g: Geometry = { walls: [], openings: [], rooms };
  return {
    floorArea: q.floorArea(g),
    wetRoomArea: q.wetRoomArea(g),
    dryRoomArea: q.dryRoomArea(g),
    bathroomCount: rooms.filter((r) => r.type === "bathroom").length,
    kitchenCount: rooms.filter((r) => r.type === "kitchen").length,
  };
};

const asRoom = (t: TruthRoom): Room => ({
  id: `ref-${t.index}`,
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
const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

/** Share of `rects` covered by the union of `others` (which may overlap). */
const coverage = (rects: TruthRoom["rects"], others: TruthRoom["rects"]) => {
  const area = rectsArea(rects);
  if (!others.length || !(area > 0)) return 0;
  const [o] = overlaps([rects], [others]);
  return o ? o.area / area : 0;
};

export function score(
  truth: TruthRoom[],
  detected: Room[],
  threshold: number = DEFAULT_IOU,
) {
  const real = truth.filter((t) => t.classification === "room");
  const excludedRects = truth
    .filter((t) => t.classification === "excluded")
    .flatMap((t) => t.rects);
  const realRects = real.flatMap((t) => t.rects);
  const notes: ReviewNote[] = [];
  for (const t of real) {
    const share = coverage(t.rects, excludedRects);
    if (share * rectsArea(t.rects) > 0.5)
      notes.push({
        code: "EXCLUSION_OVERLAPS_ROOM",
        referenceRoom: t.index,
        detectionId: null,
        share,
      });
  }

  // Match first: an exclusion can never remove a detection that matches a room.
  const realRooms = real.map(asRoom);
  const matches = matchRooms(realRooms, detected, threshold, 0);
  const matchOf = new Map(matches.map((m) => [m.b, m.a]));
  const ignored = new Set<number>();
  detected.forEach((d, i) => {
    const rects = roomRects(d);
    const excluded = coverage(rects, excludedRects);
    if (excluded <= EXCLUDED_SHARE) return;
    const ambiguous = coverage(rects, realRects) > ROOM_SHARE;
    if (matchOf.has(i))
      notes.push({
        code: "MATCHED_DETECTION_IN_EXCLUSION",
        referenceRoom: real[matchOf.get(i)!].index,
        detectionId: d.id,
        share: excluded,
      });
    else if (ambiguous)
      notes.push({
        code: "AMBIGUOUS_EXCLUSION_DETECTION",
        referenceRoom: null,
        detectionId: d.id,
        share: excluded,
      });
    else ignored.add(i);
  });

  const scored = detected.filter((_, i) => !ignored.has(i));
  const falsePositive = detected.flatMap((_, i) =>
    matchOf.has(i) || ignored.has(i) ? [] : [i],
  );
  const missed = real.flatMap((_, i) =>
    matches.some((m) => m.a === i) ? [] : [i],
  );
  const graph = compareRooms(realRooms, scored, { iouThreshold: threshold });
  if (!graph.ok) throw new Error(graph.reason);

  const onNonRoom: Record<string, number> = {};
  for (const i of falsePositive) {
    const rects = roomRects(detected[i]);
    const hit = truth.find(
      (t) =>
        t.classification !== "room" &&
        t.classification !== "excluded" &&
        coverage(rects, t.rects) > 0.5,
    );
    if (hit)
      onNonRoom[hit.classification] = (onNonRoom[hit.classification] ?? 0) + 1;
  }

  const isSliver = (i: number) => detected[i].area < SLIVER_SQFT;
  const slivers = detected.flatMap((_, i) => (isSliver(i) ? [i] : []));

  const labelled = matches.filter((m) => real[m.a].label !== null);
  const areaRows = matches.map((m) => {
    const ref = real[m.a].referenceAreaSqFt;
    const area = detected[m.b].area;
    return {
      referenceRoom: real[m.a].index,
      truthId: real[m.a].id,
      referenceAreaSqFt: ref,
      detectedAreaSqFt: area,
      deltaSqFt: area - ref,
      percent: ((area - ref) / ref) * 100,
    };
  });

  // ---- room types (the annotation's, never inferred from parser output) ----
  const confusion = Object.fromEntries(
    ROOM_TYPES.map((t) => [t, zeros(PARSER_TYPES)]),
  ) as Record<TruthRoomType, Record<ParserType, number>>;
  const unmatchedReference = zeros(ROOM_TYPES);
  const falsePositiveTypes = zeros(PARSER_TYPES);
  const wet = {
    matchedAreaError: 0,
    reclassifiedToWet: 0,
    reclassifiedToDry: 0,
    missedRooms: 0,
    falsePositives: 0,
  };
  const baths = {
    reclassifiedToBathroom: 0,
    reclassifiedFromBathroom: 0,
    missedRooms: 0,
    falsePositives: 0,
  };
  for (const m of matches) {
    const t = real[m.a];
    const d = detected[m.b];
    const ref = toParserType(t.roomType!);
    confusion[t.roomType!][d.type]++;
    if (isWet(ref) && isWet(d.type))
      wet.matchedAreaError += d.area - t.referenceAreaSqFt;
    else if (isWet(d.type)) wet.reclassifiedToWet += d.area;
    else if (isWet(ref)) wet.reclassifiedToDry -= t.referenceAreaSqFt;
    if (ref !== "bathroom" && d.type === "bathroom")
      baths.reclassifiedToBathroom++;
    if (ref === "bathroom" && d.type !== "bathroom")
      baths.reclassifiedFromBathroom--;
  }
  for (const i of missed) {
    const t = real[i];
    unmatchedReference[t.roomType!]++;
    if (isWet(toParserType(t.roomType!)))
      wet.missedRooms -= t.referenceAreaSqFt;
    if (t.roomType === "bathroom") baths.missedRooms--;
  }
  for (const i of falsePositive) {
    const d = detected[i];
    falsePositiveTypes[d.type]++;
    if (isWet(d.type)) wet.falsePositives += d.area;
    if (d.type === "bathroom") baths.falsePositives++;
  }
  const perClass = Object.fromEntries(
    PARSER_TYPES.map((p) => {
      let tp = 0,
        fp = 0,
        fn = 0;
      for (const m of matches) {
        const ref = toParserType(real[m.a].roomType!);
        const got = detected[m.b].type;
        if (ref === p && got === p) tp++;
        else if (got === p) fp++;
        else if (ref === p) fn++;
      }
      return [p, { tp, fp, fn, ...scoresFrom(tp, tp + fn, tp + fp) }];
    }),
  );

  return {
    referenceRooms: real.length,
    detectedRooms: detected.length,
    scoredDetections: scored.length,
    ignoredInExclusions: ignored.size,
    missed: missed.length,
    falsePositives: falsePositive.length,
    ...scoresFrom(matches.length, real.length, scored.length),
    onNonRoom,
    splits: graph.comparison.splitCandidateCount,
    merges: graph.comparison.mergeCandidateCount,
    slivers: {
      detected: slivers.length,
      matched: slivers.filter((i) => matchOf.has(i)).length,
      falsePositives: slivers.filter((i) => !matchOf.has(i) && !ignored.has(i))
        .length,
      ignored: slivers.filter((i) => ignored.has(i)).length,
    },
    labels: {
      compared: labelled.length,
      agreeing: labelled.filter(
        (m) => norm(real[m.a].label!) === norm(detected[m.b].name),
      ).length,
    },
    areaError: {
      matchedRooms: areaRows.length,
      meanAbsoluteSqFt: mean(areaRows.map((r) => Math.abs(r.deltaSqFt))),
      meanAbsolutePercent: mean(areaRows.map((r) => Math.abs(r.percent))),
      rooms: areaRows,
      notIncluded: {
        missedReferenceRooms: missed.length,
        falsePositiveDetections: falsePositive.length,
        ignoredInExclusions: ignored.size,
      },
    },
    roomTypes: {
      /** Matched rooms only: rows are annotated types, columns parser types. */
      confusion,
      perClass,
      unmatchedReference,
      falsePositiveDetections: falsePositiveTypes,
    },
    /** Reference quantities come from the reviewer's areas and types. */
    boqRoomTotals: {
      reference: roomTotals(
        real.map((t) => ({
          ...asRoom(t),
          type: toParserType(t.roomType!),
          area: t.referenceAreaSqFt,
        })),
      ),
      detected: roomTotals(scored),
      /** Each set of parts sums to detected minus reference. */
      wetAreaDifference: wet,
      bathroomCountDifference: baths,
    },
    reviewNotes: notes,
  };
}
export type Accuracy = ReturnType<typeof score>;

export interface GroundTruthResult {
  status: GroundTruthStatus;
  problems: string[];
  warnings: string[];
  iouThreshold: number;
  /** How the annotation was brought into the parser's frame. */
  alignment: {
    unit: "annotation";
    rotation: "none" | "parser-derived";
    fullyIndependent: boolean;
  } | null;
  legacy: Accuracy | null;
  shadow: Accuracy | null;
  sensitivity: {
    threshold: number;
    legacy: Scores;
    shadow: Scores | null;
  }[];
}

export function evaluateGroundTruth(input: {
  annotationText: string | null;
  /** Why there is no text; ignored when there is. */
  annotationStatus?: GroundTruthStatus;
  fixtureId: string;
  dxfSha256: string;
  wallLinesRepresent: WallLineMeaning;
  unitTrusted: boolean;
  feetPerUnit: number;
  rotationRad: number;
  legacyRooms: Room[] | null;
  shadowRooms: Room[] | null;
  iou?: IouOptions;
}): GroundTruthResult {
  const { primary, sweep } = resolveIou(input.iou);
  const result = (
    status: GroundTruthStatus,
    problems: string[] = [],
  ): GroundTruthResult => ({
    status,
    problems,
    warnings: [],
    iouThreshold: primary,
    alignment: null,
    legacy: null,
    shadow: null,
    sensitivity: [],
  });
  if (input.annotationText === null)
    return result(input.annotationStatus ?? "MISSING");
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
  const feetPerUnit = feetPerUnitOf(a.drawingUnit)!;
  if (Math.abs(feetPerUnit - input.feetPerUnit) > 1e-9 * feetPerUnit)
    return result("NOT_COMPARABLE", ["parser and annotation units disagree"]);
  if (a.measurementConvention !== input.wallLinesRepresent)
    return result("NOT_COMPARABLE", [
      `annotation is ${a.measurementConvention}; drawing wall lines are ${input.wallLinesRepresent}`,
    ]);
  const truth = toParserFrame(a, feetPerUnit, input.rotationRad);
  if (!truth.ok) return result("INVALID", truth.errors);
  const { legacyRooms, shadowRooms } = input;
  try {
    const at = (threshold: number) => {
      const pick = (s: Accuracy): Scores => ({
        matched: s.matched,
        precision: s.precision,
        recall: s.recall,
        f1: s.f1,
      });
      return {
        threshold,
        legacy: pick(score(truth.rooms, legacyRooms, threshold)),
        shadow: shadowRooms
          ? pick(score(truth.rooms, shadowRooms, threshold))
          : null,
      };
    };
    return {
      ...result("SCORED"),
      warnings: truth.rooms
        .filter(
          (r) =>
            Math.abs(r.boundaryAreaSqFt - r.referenceAreaSqFt) >
            0.02 * r.referenceAreaSqFt,
        )
        .map(
          (r) =>
            `rooms[${r.index}]: reference area differs from boundary by over 2%`,
        ),
      alignment: {
        unit: "annotation",
        rotation: input.rotationRad === 0 ? "none" : "parser-derived",
        fullyIndependent: input.rotationRad === 0,
      },
      legacy: score(truth.rooms, legacyRooms, primary),
      shadow: shadowRooms ? score(truth.rooms, shadowRooms, primary) : null,
      sensitivity: sweep.map(at),
    };
  } catch (e) {
    return result("NOT_COMPARABLE", [
      `scoring failed: ${(e as Error).name}`.slice(0, 80),
    ]);
  }
}
