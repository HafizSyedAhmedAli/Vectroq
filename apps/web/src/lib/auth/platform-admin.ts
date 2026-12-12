import { NextResponse } from "next/server";
import type { AuthContext } from "./session";

/** Emails in PLATFORM_ADMIN_EMAILS (comma-separated), lower-cased. */
export function platformAdmins(): string[] {
  return (process.env.PLATFORM_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isPlatformAdmin(email: string): boolean {
  return platformAdmins().includes(email.trim().toLowerCase());
}

/**
 * Call after `guard("OWNER")` succeeds. Returns a 404 response for anyone who
 * is not a platform admin, so the admin API does not reveal that it exists.
 */
export function denyUnlessPlatformAdmin(
  auth: AuthContext,
): NextResponse | null {
  if (isPlatformAdmin(auth.user.email)) return null;
  return NextResponse.json({ error: "Not found." }, { status: 404 });
}
