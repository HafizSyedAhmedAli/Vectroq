// Test support, not a test. The one harness file that requests the S2b-1b-i
// capture. shadow-capture.test.ts permits it by its exact path, so renaming or
// moving it, or adding a second requester, fails that guard.
import {
  parseDxf,
  type ParseOptions,
} from "../../../../cad-parser/src/parse-dxf";

export const captureForEvaluation = (text: string, options: ParseOptions) =>
  parseDxf(text, { ...options, captureShadowInputs: true }).shadowInputs;
