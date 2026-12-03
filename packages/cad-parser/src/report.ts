import type {
  ParseMeta,
  ParseSeverity,
  ParseUnitInfo,
  ParseWarning,
} from "@vectroq/shared-types";

/**
 * Bump when parsing behaviour changes. Nothing compares this string; it is only
 * recorded in ParseMeta.
 * 0.0.0-phase0  : Phase 0 (no behaviour change).
 * 0.2.0-stage3a : Phase 2 Mode A shared-wall merge (Stage 2) and Mode B
 *                 overlapping-wall-line merge (Stage 3a).
 * 0.2.0-stage3b : Phase 2 Stage 3b-0 (float-stable opening snap; eight window
 *                 positions corrected) and Stage 3b (plans drawn rotated are
 *                 rotated upright before geometry is built; the applied angle is
 *                 ParseMeta.rotationRad).
 * 0.3.0-stage3c1: Phase 2 Stage 3c-1 (opt-in, default-off Mode B junction
 *                 snapping for ROOM DETECTION only, plus the Stage 3c-1a room-grid
 *                 hard limit). With snapping off, output equals 0.2.0-stage3b.
 * 0.3.1-stage3c2a: Phase 2 Stage 3c-2a (diagnostic only): a Mode B plan whose room
 *                 detection is skipped because a wall segment is not axis-aligned
 *                 now carries ROOM_DETECTION_SKIPPED_NOT_AXIS_ALIGNED. No geometry
 *                 changes.
 * 0.3.2-stage3c2b: Phase 2 Stage 3c-2b: Mode B room detection (trusted units) accepts
 *                 walls within 0.25 degrees of horizontal/vertical instead of rejecting
 *                 the whole plan beyond 0.01 ft; they act as barrier bands in the room
 *                 grid. Strictly aligned plans and untrusted units are unchanged.
 */
export const PARSER_VERSION = "0.3.2-stage3c2b";

type EntityRef = ParseWarning["entity"];

/** Collects warnings and counters during one parse. */
export class ParseReport {
  private warnings: ParseWarning[] = [];
  private stats: Record<string, number> = {};

  add(
    severity: ParseSeverity,
    code: string,
    message: string,
    entity?: EntityRef,
  ) {
    this.warnings.push({
      code,
      severity,
      message,
      ...(entity ? { entity } : {}),
    });
  }
  info(code: string, message: string, entity?: EntityRef) {
    this.add("info", code, message, entity);
  }
  warning(code: string, message: string, entity?: EntityRef) {
    this.add("warning", code, message, entity);
  }
  error(code: string, message: string, entity?: EntityRef) {
    this.add("error", code, message, entity);
  }
  stat(key: string, value: number) {
    this.stats[key] = value;
  }
  hasErrors(): boolean {
    return this.warnings.some((w) => w.severity === "error");
  }
  toMeta(unit: ParseUnitInfo, extra: { rotationRad?: number } = {}): ParseMeta {
    return {
      parserVersion: PARSER_VERSION,
      unit: { ...unit },
      ...(extra.rotationRad !== undefined
        ? { rotationRad: extra.rotationRad }
        : {}),
      warnings: this.warnings.map((w) => ({ ...w })),
      stats: { ...this.stats },
    };
  }
}

export const hasErrors = (meta: Pick<ParseMeta, "warnings">): boolean =>
  meta.warnings.some((w) => w.severity === "error");
