// apps/web/src/lib/parse-error-response.ts
//
// One place that turns an error thrown by parseDxf() into the 422 the CAD
// routes return. Behaviour for every error other than the room-grid limit is
// exactly what both routes did inline before Stage 3c-1a.
import { NextResponse } from "next/server";
import { isRoomGridTooLargeError } from "@vectroq/cad-parser";

export function parseErrorResponse(err: unknown): NextResponse {
  if (isRoomGridTooLargeError(err)) {
    // A dedicated, stable code so the client can tell "too complex" from
    // "malformed". Same status and `error` shape as every other parse failure.
    return NextResponse.json(
      {
        error: `Could not parse this DXF file: ${err.message}`,
        code: "ROOM_GRID_TOO_LARGE",
      },
      { status: 422 },
    );
  }
  return NextResponse.json(
    {
      error: `Could not parse this DXF file: ${err instanceof Error ? err.message : "unknown error"}`,
    },
    { status: 422 },
  );
}
