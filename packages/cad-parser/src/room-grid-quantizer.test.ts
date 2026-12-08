// Stage 3c-2c S2b-0: the injectable coordinate quantizer of the Mode B room grid.
//
// The default must be the old code (same function, same results); an injected quantizer must be
// used for EVERY coordinate operation of one call. Nothing here turns canonical coordinates on.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  detectRoomsFromWallSegments,
  roomsFromWallSegments,
  type Label,
  type Seg,
} from "./line-plan";
import {
  EPS,
  identityQuantizer,
  quantizeSegments,
  roomGridSizeOfQuantized,
  isRoomGridTooLargeError,
  key,
  legacyQuantizer,
  MAX_ROOM_GRID_CELLS,
  resolveCoordinateQuantizer,
  roomGridSize,
  type CoordinateQuantizer,
} from "./room-grid";

const S = (x1: number, y1: number, x2: number, y2: number): Seg => ({
  x1,
  y1,
  x2,
  y2,
});
const V = (x: number, y0: number, y1: number): Seg => S(x, y0, x, y1);
const H = (y: number, x0: number, x1: number): Seg => S(x0, y, x1, y);
const box = (w: number, h: number): Seg[] => [
  H(0, 0, w),
  H(h, 0, w),
  V(0, 0, h),
  V(w, 0, h),
];
const here = dirname(fileURLToPath(import.meta.url));

/** The formula `key` is defined by, spelled out so a change to `key` itself is caught. */
const oldKey = (n: number) => Math.round(n / 0.01) * 0.01;

/** 0.5 ft lattice: never equal to the 0.01 ft key for off-lattice input, so a stray key() shows. */
const half: CoordinateQuantizer = (v) => Math.round(v / 0.5) * 0.5;

function recording(inner: CoordinateQuantizer) {
  const calls: number[] = [];
  const q: CoordinateQuantizer = (v) => {
    calls.push(v);
    return inner(v);
  };
  return { q, calls };
}

describe("C. quantizers", () => {
  it("legacyQuantizer IS key and reproduces the old formula bit for bit", () => {
    expect(legacyQuantizer).toBe(key);
    expect(EPS).toBe(0.01);
    let seed = 99;
    const rnd = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const samples = [
      0, -0, 0.005, 0.015, 0.025, 0.035, -0.005, -0.015, 0.0049999, 0.0050001,
      1, -1, 12.345, -12.345, 99.995, 1e6, -1e6, 1e11, 123456789.987654,
    ];
    for (let i = 0; i < 5000; i++)
      samples.push((rnd() * 2 - 1) * 10 ** Math.floor(rnd() * 8));
    for (const v of samples)
      expect(Object.is(legacyQuantizer(v), oldKey(v))).toBe(true);
  });

  it("values around the 0.01 ft boundaries land exactly where they always did", () => {
    for (let i = -300; i <= 300; i++) {
      for (const d of [-1e-9, 0, 1e-9]) {
        const v = i * 0.005 + d;
        expect(Object.is(legacyQuantizer(v), oldKey(v))).toBe(true);
      }
    }
    expect(legacyQuantizer(0.004)).toBe(0);
    expect(legacyQuantizer(0.006)).toBe(0.01);
    expect(Object.is(legacyQuantizer(-0.004), -0)).toBe(true); // legacy quirk preserved
  });

  it("legacy does not validate: non-finite input stays non-finite (unchanged behaviour)", () => {
    expect(Number.isNaN(legacyQuantizer(Number.NaN))).toBe(true);
    expect(legacyQuantizer(Number.POSITIVE_INFINITY)).toBe(
      Number.POSITIVE_INFINITY,
    );
  });

  it("identityQuantizer returns finite coordinates unchanged (same bits)", () => {
    for (const v of [
      0,
      1,
      -1,
      12.345678901234,
      -12.345678901234,
      0.1 + 0.2,
      1e15,
      -1e15,
      5e-324,
      Number.MAX_VALUE,
      -Number.MAX_VALUE,
      10.0075,
    ])
      expect(Object.is(identityQuantizer(v), v)).toBe(true);
  });

  it("identity keeps negative zero as -0, and a Set cannot make a second line from it", () => {
    expect(Object.is(identityQuantizer(-0), -0)).toBe(true);
    expect(new Set([identityQuantizer(-0), identityQuantizer(0)]).size).toBe(1);
  });

  it("identity rejects non-finite and non-number values and never turns them into coordinates", () => {
    for (const bad of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      "1",
      null,
      undefined,
      {},
      [],
      true,
    ] as unknown as number[])
      expect(() => identityQuantizer(bad)).toThrow(RangeError);
  });

  it("the default argument is the legacy quantizer", () => {
    expect(resolveCoordinateQuantizer()).toBe(legacyQuantizer);
    expect(resolveCoordinateQuantizer(undefined)).toBe(legacyQuantizer);
    const segs = [...box(20, 10), V(10.004, 0, 10), V(10.001, 0, 10)];
    expect(roomGridSize(segs)).toEqual(roomGridSize(segs, legacyQuantizer));
    expect(roomGridSize(segs).columns).toBe(
      roomGridSize(segs, legacyQuantizer).columns,
    );
    // and it is NOT identity: identity sees one more line here
    expect(roomGridSize(segs, identityQuantizer).columns).toBeGreaterThan(
      roomGridSize(segs).columns,
    );
  });

  it("an explicit identity quantizer is used as identity", () => {
    const { q, calls } = recording(identityQuantizer);
    const segs = [...box(20, 10), V(10.004, 0, 10)];
    roomGridSize(segs, q);
    expect(calls.length).toBe(4 * segs.length);
    expect(roomGridSize(segs, q).columns).toBe(2); // lines 0, 10.004, 20
  });

  it("a non-function quantizer is a TypeError, never ignored", () => {
    for (const bad of [
      null,
      0,
      1,
      "key",
      {},
      [],
    ] as unknown as CoordinateQuantizer[]) {
      expect(() => resolveCoordinateQuantizer(bad)).toThrow(TypeError);
      expect(() => roomGridSize(box(5, 5), bad)).toThrow(TypeError);
      expect(() =>
        roomsFromWallSegments(box(5, 5), [], { quantizer: bad }),
      ).toThrow(TypeError);
      expect(() =>
        detectRoomsFromWallSegments([], [], { quantizer: bad }),
      ).toThrow(TypeError);
    }
  });

  it("identity on a non-finite coordinate throws in the size calculation; the grid is never built", () => {
    const bad = [...box(10, 10), V(Number.NaN, 0, 10)];
    expect(() => roomGridSize(bad, identityQuantizer)).toThrow(RangeError);
    // the axis gate rejects such a plan before any grid exists, so no coordinate is invented
    expect(
      detectRoomsFromWallSegments(bad, [], { quantizer: identityQuantizer })
        .status,
    ).toBe("NOT_AXIS_ALIGNED");
  });

  it("there is no mutable global configuration", () => {
    for (const f of ["room-grid.ts", "line-plan.ts"]) {
      const src = readFileSync(join(here, f), "utf8");
      expect(src).not.toMatch(/^(let|var) /m);
      expect(src).not.toMatch(/globalThis|process\.env/);
    }
    // an injected call leaves the default untouched, in either order
    const segs = [...box(20, 10), V(10.2, 0, 10)];
    const before = JSON.stringify(roomsFromWallSegments(segs, []));
    roomsFromWallSegments(segs, [], { quantizer: half });
    roomsFromWallSegments(segs, [], { quantizer: identityQuantizer });
    expect(JSON.stringify(roomsFromWallSegments(segs, []))).toBe(before);
  });
});

describe("D. one quantizer for the whole grid calculation", () => {
  // A 10 x 6 box split by an interior wall at x = 5.2. On the 0.5 ft lattice that wall sits on 5.0.
  const segs = [...box(10, 6), V(5.2, 0, 6)];
  const labels: Label[] = [
    { x: 2, y: 3, text: "Left" },
    { x: 5.1, y: 3, text: "Right" },
  ];
  const byName = (rs: ReturnType<typeof roomsFromWallSegments>) =>
    Object.fromEntries(rs.map((r) => [r.name, r.area]));

  it("legacy, identity and a test quantizer each give their own consistent lattice", () => {
    const own: Label[] = [
      { x: 2, y: 3, text: "Left" },
      { x: 5.3, y: 3, text: "Right" },
    ];
    expect(byName(roomsFromWallSegments(segs, own))).toEqual({
      Left: 31.2,
      Right: 28.8,
    });
    // identity: the wall is at 5.2, the label at 5.1 is still left of it
    const id = roomsFromWallSegments(
      segs,
      [
        { x: 2, y: 3, text: "A" },
        { x: 5.3, y: 3, text: "B" },
      ],
      {
        quantizer: identityQuantizer,
      },
    );
    expect(byName(id)).toEqual({ A: 31.2, B: 28.8 });
    // half: the wall is at 5.0, so a label at 5.1 is RIGHT of it (label lookup uses the same lines)
    const h = roomsFromWallSegments(segs, labels, { quantizer: half });
    expect(byName(h)).toEqual({ Left: 30, Right: 30 });
  });

  it("every operation uses the injected quantizer: collection, indexing and spans (no stray key())", () => {
    // If ANY step still used key(), indexOf(key(5.2)) = -1 on the 0.5 lattice and the grid breaks
    // (a wall that blocks nothing: one merged room, or an exception).
    const rooms = roomsFromWallSegments(segs, labels, { quantizer: half });
    expect(rooms).toHaveLength(2);
    expect(rooms.map((r) => r.area)).toEqual([30, 30]);
    // every vertex of every cell shape is ON the 0.5 lattice
    for (const r of rooms)
      for (const shape of r.shapes ?? [])
        for (const p of shape) {
          expect(p.x % 0.5).toBe(0);
          expect(p.y % 0.5).toBe(0);
        }
  });

  it("the quantizer runs exactly once per endpoint coordinate (4n calls) and the lookups read that snapshot", () => {
    const { q, calls } = recording(half);
    roomsFromWallSegments(segs, labels, { quantizer: q });
    expect(calls.length).toBe(4 * segs.length);
  });

  it("near-axis solid bands index the grid with the injected quantizer too", () => {
    // 0.1 degree wall. Legacy: two distinct end lines (a solid band). Half lattice: one line.
    const tilt = S(5.2, 0, 5.2175, 6); // both ends quantize to 5.0 (off-lattice start: a raw key() lookup would miss)
    const plan = [...box(10, 6), tilt];
    const lab: Label[] = [
      { x: 2, y: 3, text: "L" },
      { x: 8, y: 3, text: "R" },
    ];
    const legacy = detectRoomsFromWallSegments(plan, lab, { nearAxis: true });
    expect(legacy.status).toBe("DETECTED");
    const { q, calls } = recording(half);
    const h = detectRoomsFromWallSegments(plan, lab, {
      nearAxis: true,
      quantizer: q,
    });
    expect(h.status).toBe("DETECTED");
    if (h.status !== "DETECTED") return;
    // both ends fall on x = 5.0: the wall is a plain blocking line, two rooms of 5 x 6
    expect(h.rooms.map((r) => r.area)).toEqual([30, 30]);
    // once per endpoint coordinate: guard, lines and lookups all read one snapshot
    expect(calls.length).toBe(4 * plan.length);
    // and the legacy default still builds its band (area differs from the clean split)
    if (legacy.status === "DETECTED")
      expect(legacy.rooms.map((r) => r.area)).not.toEqual([30, 30]);
  });

  it("near-axis HORIZONTAL bands index the grid with the injected quantizer too", () => {
    const tilt = S(0, 3.2, 10, 3.2175);
    const plan = [...box(10, 6), tilt];
    const lab: Label[] = [
      { x: 5, y: 1, text: "S" },
      { x: 5, y: 5, text: "N" },
    ];
    const { q, calls } = recording(half);
    const h = detectRoomsFromWallSegments(plan, lab, {
      nearAxis: true,
      quantizer: q,
    });
    expect(h.status).toBe("DETECTED");
    if (h.status !== "DETECTED") return;
    expect(h.rooms.map((r) => r.area)).toEqual([30, 30]);
    expect(calls.length).toBe(4 * plan.length);
    // a mirrored legacy lookup would throw or merge the rooms; the injected lattice splits them
    expect(h.rooms.map((r) => r.name).sort()).toEqual(["N", "S"]);
  });

  it("label lookup is against the same grid lines as the cells", () => {
    const rooms = roomsFromWallSegments(
      segs,
      [{ x: 5.1, y: 3, text: "Only" }],
      { quantizer: half },
    );
    // the label sits right of the (lattice) wall: it names the right-hand room, which is #1
    expect(rooms.find((r) => r.name === "Only")?.area).toBe(30);
    const r = rooms.find((x) => x.name === "Only")!;
    expect(r.labelX).toBe(5.1);
  });

  it("the size guard uses the injected quantizer, not the legacy one", () => {
    // 400 x 300 lines 0.1 ft apart: legacy needs 399 * 299 = 119,301 cells (over the limit) ...
    const xs = Array.from({ length: 400 }, (_, i) => i * 0.1);
    const ys = Array.from({ length: 300 }, (_, j) => j * 0.1);
    const plan = [
      ...xs.map((x) => V(x, 0, 29.9)),
      ...ys.map((y) => H(y, 0, 39.9)),
    ];
    let thrown: unknown;
    try {
      roomsFromWallSegments(plan, []);
    } catch (e) {
      thrown = e;
    }
    expect(isRoomGridTooLargeError(thrown)).toBe(true);
    // ... a coarser injected lattice needs far fewer, and the SAME guard now passes
    const coarse: CoordinateQuantizer = (v) => Math.round(v / 0.2) * 0.2;
    expect(roomGridSize(plan, coarse).cells).toBeLessThan(MAX_ROOM_GRID_CELLS);
    expect(() =>
      roomsFromWallSegments(plan, [], { quantizer: coarse }),
    ).not.toThrow();
  });

  it("the cell guard still holds at exactly the limit and one over, with the identity quantizer", () => {
    const lattice = (nx: number, ny: number) => [
      ...Array.from({ length: nx }, (_, i) => V(i, 0, ny - 1)),
      ...Array.from({ length: ny }, (_, j) => H(j, 0, nx - 1)),
    ];
    const atLimit = lattice(251, 401); // 250 * 400 = 100,000
    expect(roomGridSize(atLimit, identityQuantizer).cells).toBe(
      MAX_ROOM_GRID_CELLS,
    );
    expect(() =>
      roomsFromWallSegments(atLimit, [], { quantizer: identityQuantizer }),
    ).not.toThrow();
    const over = lattice(12, 9092); // 11 * 9091 = 100,001
    expect(roomGridSize(over, identityQuantizer).cells).toBe(
      MAX_ROOM_GRID_CELLS + 1,
    );
    expect(() =>
      roomsFromWallSegments(over, [], { quantizer: identityQuantizer }),
    ).toThrow(/too complex/);
    let e: unknown;
    try {
      roomsFromWallSegments(over, [], { quantizer: identityQuantizer });
    } catch (x) {
      e = x;
    }
    expect(isRoomGridTooLargeError(e)).toBe(true);
    // the guard runs before any allocation, so a quantizer that would blow up later never runs
    expect(() =>
      roomsFromWallSegments(over, [], {
        quantizer: identityQuantizer,
        maxCells: 10,
      }),
    ).toThrow(/too complex/);
  });
});

describe("E. default path is unchanged", () => {
  function rng(seed: number) {
    let s = seed >>> 0;
    return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  }
  const plans = (): { segs: Seg[]; labels: Label[] }[] => {
    const r = rng(2024);
    const out: { segs: Seg[]; labels: Label[] }[] = [];
    for (let t = 0; t < 60; t++) {
      const nx = 2 + Math.floor(r() * 5);
      const ny = 2 + Math.floor(r() * 5);
      const xs = Array.from({ length: nx }, (_, i) => i * 6 + r() * 0.012);
      const ys = Array.from({ length: ny }, (_, j) => j * 5 + r() * 0.012);
      const segs: Seg[] = [];
      for (const x of xs)
        segs.push(S(x, ys[0], x + (r() < 0.2 ? 0.0175 : 0), ys[ny - 1]));
      for (const y of ys) segs.push(S(xs[0], y, xs[nx - 1], y));
      if (t % 7 === 0) segs.push(segs[0]); // duplicate
      const labels: Label[] = xs
        .slice(0, -1)
        .map((x, i) => ({ x: x + 2, y: ys[0] + 2, text: `R${i}` }));
      out.push({ segs, labels });
    }
    return out;
  };

  it("omitted, undefined and explicit-legacy quantizers give identical results (deep equal)", () => {
    for (const { segs, labels } of plans())
      for (const nearAxis of [false, true]) {
        const base = detectRoomsFromWallSegments(segs, labels, { nearAxis });
        expect(
          detectRoomsFromWallSegments(segs, labels, {
            nearAxis,
            quantizer: undefined,
          }),
        ).toEqual(base);
        expect(
          detectRoomsFromWallSegments(segs, labels, {
            nearAxis,
            quantizer: legacyQuantizer,
          }),
        ).toEqual(base);
        expect(
          detectRoomsFromWallSegments(segs, labels, {
            nearAxis,
            quantizer: key,
          }),
        ).toEqual(base);
        expect(
          JSON.stringify(
            detectRoomsFromWallSegments(segs, labels, {
              nearAxis,
              quantizer: legacyQuantizer,
            }),
          ),
        ).toBe(JSON.stringify(base));
      }
  });

  it("an identity quantizer is a separate path and does not change the default", () => {
    for (const { segs, labels } of plans().slice(0, 10)) {
      const d = JSON.stringify(roomsFromWallSegments(segs, labels));
      roomsFromWallSegments(segs, labels, { quantizer: identityQuantizer });
      expect(JSON.stringify(roomsFromWallSegments(segs, labels))).toBe(d);
    }
  });

  it("on clean (already on-lattice) coordinates identity and legacy agree", () => {
    const clean = [...box(12, 8), V(4, 0, 8), H(3, 4, 12)];
    const labels: Label[] = [
      { x: 1, y: 1, text: "A" },
      { x: 8, y: 1, text: "B" },
      { x: 8, y: 6, text: "C" },
    ];
    expect(
      roomsFromWallSegments(clean, labels, { quantizer: identityQuantizer }),
    ).toEqual(roomsFromWallSegments(clean, labels));
  });

  it("the empty and unaligned paths ignore the quantizer", () => {
    expect(
      detectRoomsFromWallSegments([], [], { quantizer: identityQuantizer }),
    ).toEqual({
      status: "NO_SEGMENTS",
      rooms: [],
    });
    const d = detectRoomsFromWallSegments([S(0, 0, 5, 5)], [], {
      quantizer: identityQuantizer,
    });
    expect(d.status).toBe("NOT_AXIS_ALIGNED");
  });
});

describe("F. Stage 3c-1 planner stays on the legacy lattice", () => {
  const src = readFileSync(join(here, "room-topology.ts"), "utf8")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");

  it("every room-detection and grid-size call in the planner names legacyQuantizer explicitly", () => {
    const detect = src.match(/roomsFromWallSegments\([^)]*\{[^}]*\}/gs) ?? [];
    expect(detect.length).toBe(2);
    for (const call of detect)
      expect(call).toContain("quantizer: legacyQuantizer");
    const sizes = src.match(/roomGridSize\([^)]*\)/g) ?? [];
    expect(sizes.length).toBe(2);
    for (const call of sizes) expect(call).toContain("legacyQuantizer");
  });

  it("the planner never accepts or forwards a caller-supplied quantizer", () => {
    expect(src).not.toMatch(
      /opts\.quantizer|config\.quantizer|input\.quantizer|identityQuantizer/,
    );
  });

  it("no production file enables the identity quantizer", () => {
    for (const f of [
      "dxf-to-geometry.ts",
      "parse-dxf.ts",
      "line-plan.ts",
      "room-topology.ts",
      "index.ts",
    ]) {
      const text = readFileSync(join(here, f), "utf8");
      expect(text).not.toContain("identityQuantizer");
    }
  });
});

describe("H. quantizer OUTPUTS are validated where they are obtained", () => {
  const plan = [...box(10, 6), V(5, 0, 6)];
  const labels: Label[] = [
    { x: 2, y: 3, text: "L" },
    { x: 8, y: 3, text: "R" },
  ];
  const bad: [string, CoordinateQuantizer, ErrorConstructor][] = [
    ["always NaN", () => Number.NaN, RangeError],
    ["NaN for one value", (v) => (v === 5 ? Number.NaN : v), RangeError],
    ["Infinity", (v) => (v === 5 ? Number.POSITIVE_INFINITY : v), RangeError],
    ["-Infinity", (v) => (v === 0 ? Number.NEGATIVE_INFINITY : v), RangeError],
    ["undefined", () => undefined as unknown as number, TypeError],
    ["null", () => null as unknown as number, TypeError],
    ["string", (v) => String(v) as unknown as number, TypeError],
    ["numeric string", () => "5" as unknown as number, TypeError],
    ["object", (v) => ({ v }) as unknown as number, TypeError],
    ["Number object", (v) => new Number(v) as unknown as number, TypeError],
    ["boolean", () => true as unknown as number, TypeError],
    ["BigInt", (v) => BigInt(Math.round(v)) as unknown as number, TypeError],
    ["symbol", () => Symbol("x") as unknown as number, TypeError],
    ["array", (v) => [v] as unknown as number, TypeError],
  ];

  for (const [name, q, err] of bad) {
    it(`${name}: throws ${err.name} before any geometry; never DETECTED with empty/wrong rooms`, () => {
      expect(() =>
        detectRoomsFromWallSegments(plan, labels, { quantizer: q }),
      ).toThrow(err);
      expect(() =>
        detectRoomsFromWallSegments(plan, labels, {
          quantizer: q,
          nearAxis: true,
        }),
      ).toThrow(err);
      expect(() =>
        roomsFromWallSegments(plan, labels, { quantizer: q }),
      ).toThrow(err);
      expect(() => roomGridSize(plan, q)).toThrow(err);
      expect(() => quantizeSegments(plan, q)).toThrow(err);
    });
  }

  it("the failure happens at the first bad value: nothing after it is quantized (fail-fast)", () => {
    const seen: number[] = [];
    const q: CoordinateQuantizer = (v) => {
      seen.push(v);
      return seen.length === 3 ? Number.NaN : v;
    };
    expect(() => quantizeSegments(plan, q)).toThrow(RangeError);
    expect(seen).toHaveLength(3);
  });

  it("error messages name the segment and field, not the offending value", () => {
    try {
      quantizeSegments(plan, () => ({ secret: "x" }) as unknown as number);
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toMatch(/object for x1 of segment 0/);
      expect((e as Error).message).not.toMatch(/secret/);
    }
    expect(() =>
      quantizeSegments(plan, (v) => (v === 6 ? Number.NaN : v)),
    ).toThrow(/NaN for y1 of segment 1/);
  });

  it("a quantizer that itself throws propagates its own error", () => {
    expect(() =>
      detectRoomsFromWallSegments(plan, labels, {
        quantizer: () => {
          throw new Error("boom");
        },
      }),
    ).toThrow("boom");
  });

  it("valid results are untouched: legacy exactly, identity including -0", () => {
    const qs = quantizeSegments(
      [S(-0, 0.004, 12.345, -0.004)],
      legacyQuantizer,
    );
    expect(Object.is(qs[0].x1, oldKey(-0))).toBe(true);
    expect(Object.is(qs[0].y1, oldKey(0.004))).toBe(true);
    expect(Object.is(qs[0].x2, oldKey(12.345))).toBe(true);
    expect(Object.is(qs[0].y2, oldKey(-0.004))).toBe(true);
    const id = quantizeSegments([S(-0, 1, 2, 3)], identityQuantizer);
    expect(Object.is(id[0].x1, -0)).toBe(true);
    expect(roomGridSize([S(-0, 0, 0, 1)], identityQuantizer).columns).toBe(0); // -0 and 0 are one line
  });

  it("invalid output is rejected on the empty / unaligned paths only because they never quantize", () => {
    expect(
      detectRoomsFromWallSegments([], [], { quantizer: () => Number.NaN })
        .status,
    ).toBe("NO_SEGMENTS");
    expect(
      detectRoomsFromWallSegments([S(0, 0, 5, 5)], [], {
        quantizer: () => Number.NaN,
      }).status,
    ).toBe("NOT_AXIS_ALIGNED");
  });
});

describe("I. one snapshot: the guard and the grid cannot disagree", () => {
  const lattice = (nx: number, ny: number): Seg[] => [
    ...Array.from({ length: nx }, (_, i) => V(i, 0, ny - 1)),
    ...Array.from({ length: ny }, (_, j) => H(j, 0, nx - 1)),
  ];

  it("the audit's bypass is closed: guard-sees-nothing, grid-sees-everything is impossible", () => {
    const over = lattice(12, 9092); // 11 * 9091 = 100,001 cells
    let calls = 0;
    const n = over.length;
    // collapses everything for the first 4n calls (what the old guard consumed), identity after
    const sneaky: CoordinateQuantizer = (v) => (++calls <= 4 * n ? 0 : v);
    // New behaviour: those first 4n calls ARE the snapshot, so the plan collapses to 0 cells for
    // BOTH the guard and the grid. Nothing is allocated; nothing exceeds the limit.
    const r = roomsFromWallSegments(over, [], { quantizer: sneaky });
    expect(r).toEqual([]);
    expect(calls).toBe(4 * n); // never called a second time
  });

  it("an impure quantizer that grows the plan after the guard point still cannot exceed the limit", () => {
    const over = lattice(12, 9092);
    let calls = 0;
    // identity for the first half of the calls, then distinct values: whichever way it
    // behaves, the guard counts exactly the values the grid is built from.
    const drift: CoordinateQuantizer = (v) =>
      ++calls > 2 * over.length ? v + 0.25 : v;
    const qs = quantizeSegments(over, drift);
    const size = roomGridSizeOfQuantized(qs);
    let thrown: unknown;
    try {
      roomsFromWallSegments(over, [], {
        quantizer: ((c) => (v: number) =>
          ++c.n > 2 * over.length ? v + 0.25 : v)({ n: 0 }),
      });
    } catch (e) {
      thrown = e;
    }
    if (size.cells > MAX_ROOM_GRID_CELLS)
      expect(isRoomGridTooLargeError(thrown)).toBe(true);
    else expect(thrown).toBeUndefined();
    expect(size.cells).toBeGreaterThan(MAX_ROOM_GRID_CELLS); // this fixture does exceed it
    expect(isRoomGridTooLargeError(thrown)).toBe(true);
  });

  it("a quantizer that returns different values for the same input is deterministic per call order", () => {
    // returns v on odd calls and v + 100 on even calls
    const mk = () => {
      let c = 0;
      return ((v: number) =>
        ++c % 2 === 0 ? v + 100 : v) as CoordinateQuantizer;
    };
    const plan = [...box(10, 6), V(5, 0, 6)];
    const a = JSON.stringify(quantizeSegments(plan, mk()));
    const b = JSON.stringify(quantizeSegments(plan, mk()));
    expect(a).toBe(b);
    // and the grid built from it is the grid the snapshot describes, whatever it is
    const q1 = mk();
    const snap = quantizeSegments(plan, mk());
    const size = roomGridSizeOfQuantized(snap);
    expect(roomGridSize(plan, mk())).toEqual(size);
    expect(() =>
      roomsFromWallSegments(plan, [], { quantizer: q1 }),
    ).not.toThrow();
  });

  it("repeated coordinates never produce a missing grid index (no -1 lookups) with an impure quantizer", () => {
    // every call returns a fresh value: each occurrence of the "same" coordinate becomes its own
    // line, but every lookup still finds the line built from that very occurrence
    let c = 0;
    const fresh: CoordinateQuantizer = (v) => v + ++c * 1e-3;
    const plan = [...box(10, 6), V(5, 0, 6), V(5, 0, 6)];
    expect(() =>
      roomsFromWallSegments(plan, [], { quantizer: fresh }),
    ).not.toThrow();
  });

  it("the 100,000 / 100,001 boundary is exact for the default and the identity quantizer", () => {
    const exact = lattice(251, 401); // 250 * 400
    const over = lattice(12, 9092); // 11 * 9091
    for (const quantizer of [undefined, identityQuantizer]) {
      expect(roomGridSize(exact, quantizer).cells).toBe(MAX_ROOM_GRID_CELLS);
      expect(() =>
        roomsFromWallSegments(exact, [], { quantizer }),
      ).not.toThrow();
      expect(roomGridSize(over, quantizer).cells).toBe(MAX_ROOM_GRID_CELLS + 1);
      let e: unknown;
      try {
        roomsFromWallSegments(over, [], { quantizer });
      } catch (x) {
        e = x;
      }
      expect(isRoomGridTooLargeError(e)).toBe(true);
      expect(e).toMatchObject({ limit: MAX_ROOM_GRID_CELLS });
    }
  });

  it("the guard rejects before any allocation: the quantizer is called 4n times and no more", () => {
    const over = lattice(12, 9092);
    const { q, calls } = recording(identityQuantizer);
    expect(() => roomsFromWallSegments(over, [], { quantizer: q })).toThrow(
      /too complex/,
    );
    expect(calls).toHaveLength(4 * over.length);
  });

  it("there is no shared state between operations: two interleaved calls do not affect each other", () => {
    const plan = [...box(10, 6), V(5, 0, 6)];
    const want = JSON.stringify(
      roomsFromWallSegments(plan, [{ x: 2, y: 3, text: "L" }], {
        quantizer: half,
      }),
    );
    for (let i = 0; i < 3; i++) {
      roomsFromWallSegments([...box(20, 6), V(7.3, 0, 6)], [], {
        quantizer: identityQuantizer,
      });
      expect(
        JSON.stringify(
          roomsFromWallSegments(plan, [{ x: 2, y: 3, text: "L" }], {
            quantizer: half,
          }),
        ),
      ).toBe(want);
    }
  });
});

describe("G. KNOWN SEAM: wall spans are raw bounds against quantized lines", () => {
  const lab: Label[] = [
    { x: 2, y: 3, text: "L" },
    { x: 8, y: 3, text: "R" },
  ];
  const withWall = (wall: Seg) => [...box(10, 6), wall];

  it("a coarse quantizer on RAW non-canonical segments leaves a wall that does not block", () => {
    // 0.2 and 5.8 quantize to 0 and 6, so the wall sits on the box lines, but its raw span does not cover them
    const raw = roomsFromWallSegments(withWall(V(5, 0.2, 5.8)), lab, {
      quantizer: half,
    });
    expect(raw.map((r) => r.area)).toEqual([60]); // rooms merged: UNSAFE
    // the same wall with canonical (pre-quantized) endpoints blocks as intended
    const canonical = roomsFromWallSegments(withWall(V(5, 0, 6)), lab, {
      quantizer: half,
    });
    expect(canonical.map((r) => r.area)).toEqual([30, 30]);
  });

  it("the same raw wall is no safer under the legacy default (it is a real 0.2 ft gap there)", () => {
    expect(
      roomsFromWallSegments(withWall(V(5, 0.2, 5.8)), lab).map((r) => r.area),
    ).toEqual([60]);
  });

  it("identity on already-canonical segments is consistent: raw == line", () => {
    const r = roomsFromWallSegments(withWall(V(5, 0, 6)), lab, {
      quantizer: identityQuantizer,
    });
    expect(r.map((x) => x.area)).toEqual([30, 30]);
  });
});
