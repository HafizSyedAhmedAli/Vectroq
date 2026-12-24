// A: legacy versus shadow. Counts come from compareRooms; per-room rows from matchRooms.
import type { Room } from "../../../../shared-types/src";
import type { RoomComparison } from "../../../../cad-parser/src/room-comparison";
import { matchRooms } from "./geometry";

export function summarisePair(
  legacy: Room[],
  shadow: Room[],
  c: RoomComparison,
) {
  const matches = matchRooms(legacy, shadow, c.thresholds.iouThreshold);
  return {
    roomCount: {
      legacy: c.legacyRoomCount,
      shadow: c.canonicalRoomCount,
      delta: c.roomCountDelta,
    },
    totalArea: {
      legacy: c.legacyTotalArea,
      shadow: c.canonicalTotalArea,
      absoluteDelta: c.absoluteAreaDelta,
      relativeDelta: c.relativeAreaDelta,
    },
    matched: matches.map((m) => ({
      legacyId: legacy[m.a].id,
      shadowId: shadow[m.b].id,
      iou: m.iou,
      areaDeltaSqFt: shadow[m.b].area - legacy[m.a].area,
      legacyName: legacy[m.a].name,
      shadowName: shadow[m.b].name,
      typeChanged: legacy[m.a].type !== shadow[m.b].type,
    })),
    missing: c.missingCount,
    newlyDetected: c.newCount,
    splits: c.splitCandidateCount,
    merges: c.mergeCandidateCount,
    boundaryChanged: {
      legacy: c.changedLegacyCount,
      shadow: c.changedCanonicalCount,
    },
    slivers: { legacy: c.legacySliverCount, shadow: c.canonicalSliverCount },
    labelDifferences: c.labelDifferenceCount,
    thresholds: c.thresholds,
  };
}
export type PairComparison = ReturnType<typeof summarisePair>;
