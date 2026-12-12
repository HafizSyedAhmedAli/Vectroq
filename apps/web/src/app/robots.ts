import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// Private areas and client share links stay out of search results.
export const PRIVATE_PATHS = [
  "/api/",
  "/office",
  "/c/",
  "/client/",
  "/invite",
  "/reset-password",
  "/verify-email",
  "/embed",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
