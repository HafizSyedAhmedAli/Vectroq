// The default report carries no room labels, and no identifiers for real
// drawings. It is built field by field from the detailed result.
import type { Accuracy } from "./ground-truth";
import { scoresFrom } from "./ground-truth";
import type { FixtureResult } from "./types";

const redactAccuracy = (a: Accuracy | null) =>
  a && {
    ...a,
    areaError: {
      ...a.areaError,
      rooms: a.areaError.rooms.map(({ truthId: _id, ...row }) => row),
    },
  };

export function redact(r: FixtureResult, ref: string) {
  const synthetic = r.category === "synthetic";
  return {
    ref,
    category: r.category,
    ...(synthetic ? { id: r.id, path: r.path, dxfSha256: r.dxfSha256 } : {}),
    input: r.input,
    baseline: r.baseline,
    facts: r.facts,
    shadow: r.shadow,
    legacyVsShadow: r.legacyVsShadow && {
      ...r.legacyVsShadow,
      matched: r.legacyVsShadow.matched.map(
        ({ legacyName, shadowName, ...m }) => ({
          ...m,
          nameChanged: legacyName !== shadowName,
        }),
      ),
    },
    boq: r.boq,
    groundTruth: {
      ...r.groundTruth,
      legacy: redactAccuracy(r.groundTruth.legacy),
      shadow: redactAccuracy(r.groundTruth.shadow),
    },
    expectedRoomCount: r.expectedRoomCount && {
      value: r.expectedRoomCount.value,
      legacyDelta: r.expectedRoomCount.legacyDelta,
      shadowDelta: r.expectedRoomCount.shadowDelta,
    },
  };
}

function side(list: Accuracy[]) {
  const sum = (f: (a: Accuracy) => number) =>
    list.reduce((n, a) => n + f(a), 0);
  const f1s = list.flatMap((a) => (a.f1 === null ? [] : [a.f1]));
  return {
    fixtures: list.length,
    micro: scoresFrom(
      sum((a) => a.matched),
      sum((a) => a.referenceRooms),
      sum((a) => a.scoredDetections),
    ),
    macroF1: f1s.length ? f1s.reduce((a, b) => a + b, 0) / f1s.length : null,
    f1UndefinedFixtures: list.length - f1s.length,
  };
}

export function summarise(results: FixtureResult[]) {
  const scored = results.filter((r) => r.groundTruth.status === "SCORED");
  const paired = scored.filter((r) => r.groundTruth.shadow);
  return {
    fixtures: results.length,
    inputFailures: results.filter((r) => r.input.drawing !== "OK").length,
    parseFailures: results.filter((r) => r.baseline.status === "PARSE_FAILED")
      .length,
    compared: results.filter((r) => r.shadow?.status === "COMPARED").length,
    accuracy: {
      scored: scored.length,
      /** Annotated or meant to be, but absent from every average below. */
      annotatedButNotScored: results.filter(
        (r) => !["SCORED", "MISSING"].includes(r.groundTruth.status),
      ).length,
      legacy: side(scored.map((r) => r.groundTruth.legacy!)),
      shadow: side(paired.map((r) => r.groundTruth.shadow!)),
      /** Legacy over the same fixtures as `shadow`; compare these two. */
      legacyOnShadowFixtures: side(paired.map((r) => r.groundTruth.legacy!)),
    },
  };
}
