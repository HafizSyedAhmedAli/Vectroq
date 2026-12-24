import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["eval/shadow/__tests__/run.eval.ts"] },
});
