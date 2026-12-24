// Test support, not a test. The one harness file that requests the S2b-1b-i
// capture; the name follows the scope guard in shadow-capture.test.ts.
import {
  parseDxf,
  type ParseOptions,
} from "../../../../cad-parser/src/parse-dxf";

export const captureForEvaluation = (text: string, options: ParseOptions) =>
  parseDxf(text, { ...options, captureShadowInputs: true }).shadowInputs;
