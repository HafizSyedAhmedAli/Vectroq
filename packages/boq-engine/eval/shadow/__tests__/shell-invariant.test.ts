// If the shadow path ever returned different walls, the report must say so.
import { expect, it, vi } from "vitest";
import type * as Wrapper from "../../../../cad-parser/src/parse-dxf-shadow";
import { evaluateFixture } from "./evaluate";
import { entry, HOUSE } from "./synthetic";

vi.mock("../../../../cad-parser/src/parse-dxf-shadow", async (original) => {
  const real = await original<typeof Wrapper>();
  return {
    ...real,
    parseDxfWithShadow: (
      ...args: Parameters<typeof real.parseDxfWithShadow>
    ) => {
      const out = real.parseDxfWithShadow(...args);
      out.geometry.walls[0].length += 1;
      return out;
    },
  };
});

it("compares the walls the shadow path returned with the baseline's", () => {
  const { result } = evaluateFixture({
    entry: entry(),
    dxf: Buffer.from(HOUSE),
    annotationText: null,
  });
  expect(result.boq?.shadowPathShell).toBe("DIFFERENT");
  expect(result.boq?.wallDerived.wallFaceArea.changed).toBe(true);
});
