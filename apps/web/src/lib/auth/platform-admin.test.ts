// @vitest-environment node
import { afterEach, describe, expect, it } from "vitest";
import { isPlatformAdmin } from "./platform-admin";

const SAVED = process.env.PLATFORM_ADMIN_EMAILS;
afterEach(() => {
  if (SAVED === undefined) delete process.env.PLATFORM_ADMIN_EMAILS;
  else process.env.PLATFORM_ADMIN_EMAILS = SAVED;
});

describe("isPlatformAdmin", () => {
  it("matches case-insensitively and ignores spaces", () => {
    process.env.PLATFORM_ADMIN_EMAILS = "boss@x.co, Admin@X.co";
    expect(isPlatformAdmin("ADMIN@x.co")).toBe(true);
    expect(isPlatformAdmin(" boss@x.co ")).toBe(true);
    expect(isPlatformAdmin("other@x.co")).toBe(false);
  });
  it("nobody is admin when the variable is empty or unset", () => {
    process.env.PLATFORM_ADMIN_EMAILS = "";
    expect(isPlatformAdmin("")).toBe(false);
    delete process.env.PLATFORM_ADMIN_EMAILS;
    expect(isPlatformAdmin("boss@x.co")).toBe(false);
  });
});
