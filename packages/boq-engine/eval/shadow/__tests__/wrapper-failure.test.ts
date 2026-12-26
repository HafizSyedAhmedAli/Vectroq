// A failure inside the production wrapper's own engine call.
import { expect, it, vi } from "vitest";
import { evaluateFixture } from "./evaluate";
import { entry, HOUSE } from "./synthetic";

vi.mock("../../../../cad-parser/src/room-grid-shadow", async (original) => ({
  ...(await original<object>()),
  runRoomGridShadow: () => {
    throw new TypeError("boom");
  },
}));

it("reports a wrapper shadow failure and keeps the baseline", () => {
  const { result } = evaluateFixture({
    entry: entry(),
    dxf: Buffer.from(HOUSE),
    annotationText: null,
  });
  expect(result.shadow).toMatchObject({
    status: "ERROR",
    reason: "WRAPPER_THREW",
    errorName: "TypeError",
  });
  expect(result.baseline).toMatchObject({ status: "PARSED", roomCount: 3 });
  expect(result.legacyVsShadow).toBeNull();
  expect(result.boq).toBeNull();
});
