// Stage 3c-1: the candidate-over-budget fallback.
//
// Snapping moves a wall end onto an existing grid line, so the candidate grid never has
// more cells than the as-drawn grid and this branch cannot be reached with real inputs.
// It is exercised here by mocking roomGridSize (a test double, no production change) so
// that the SNAPPED segment set reports an over-budget size while the as-drawn set stays
// within the budget.
import { describe, expect, it, vi } from "vitest";

const calls: { snapped: boolean; cells: number }[] = [];
vi.mock("./room-grid", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./room-grid")>();
  return {
    ...actual,
    roomGridSize: (
      segs: { x1: number; x2: number; y1: number; y2: number }[],
    ) => {
      // the snapped partition runs the full height: (10,0) -> (10,10)
      const snapped = segs.some(
        (s) => s.x1 === 10 && s.x2 === 10 && s.y1 === 0 && s.y2 === 10,
      );
      const size = snapped
        ? { columns: 1000, rows: 1000, cells: 1_000_000 }
        : actual.roomGridSize(segs);
      calls.push({ snapped, cells: size.cells });
      return size;
    },
  };
});

import { roomsFromWallSegments, type Seg } from "./line-plan";
import { normalizeModeBSegments } from "./mode-b-walls";
import { planRoomTopology } from "./room-topology";
import { analyzeEndpointTopology } from "./topology";

const seg = (x1: number, y1: number, x2: number, y2: number): Seg => ({
  x1,
  y1,
  x2,
  y2,
});
const plan = [
  seg(0, 0, 20, 0),
  seg(20, 0, 20, 10),
  seg(20, 10, 0, 10),
  seg(0, 10, 0, 0),
  seg(10, 0, 10, 9.96), // 0.04 ft short of the top wall
];

describe("candidate over the snapping budget", () => {
  const { legacySegs, provenance } = normalizeModeBSegments(plan, {
    merge: true,
  });
  const ledger = analyzeEndpointTopology(legacySegs, provenance);

  it("rejects the candidate, applies nothing and returns exactly the as-drawn rooms", () => {
    calls.length = 0;
    const asDrawn = roomsFromWallSegments(legacySegs, []);
    expect(asDrawn).toHaveLength(1); // the partition dangles: one 200 sq ft room
    const p = planRoomTopology(legacySegs, [], ledger, { unitTrusted: true });

    expect(p.status).toBe("CANDIDATE_OVER_BUDGET");
    expect(p.applied).toEqual([]);
    expect(p.rooms).toEqual(asDrawn);
    expect(p.rooms.map((r) => r.area)).toEqual([200]); // not the 100 + 100 split
    expect(p.budget.asDrawnCells).toBeLessThanOrEqual(p.budget.limit);
    expect(p.budget.candidateCells).toBe(1_000_000);
    expect(p.budget.candidateCells).toBeGreaterThan(p.budget.limit);
  });

  it("never lets the candidate reach room detection: no partial result escapes", () => {
    calls.length = 0;
    // room detection runs the 100,000-cell guard on whatever it is given, and the mocked
    // candidate size (1,000,000) would make it throw: it must not even be asked.
    expect(() =>
      planRoomTopology(legacySegs, [], ledger, { unitTrusted: true }),
    ).not.toThrow();
    const candidateCalls = calls.filter((c) => c.snapped);
    expect(candidateCalls).toHaveLength(1); // the budget check only
    expect(
      calls.filter((c) => !c.snapped).every((c) => c.cells <= 10_000),
    ).toBe(true);
  });

  it("the input segments and ledger are untouched", () => {
    const before = JSON.stringify([legacySegs, ledger.decisions]);
    planRoomTopology(legacySegs, [], ledger, { unitTrusted: true });
    expect(JSON.stringify([legacySegs, ledger.decisions])).toBe(before);
  });
});
