// @vitest-environment node
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/blog/queries", () => ({
  listPublishedPosts: async () => [
    { slug: "first-post", date: "2026-12-09" },
    { slug: "second-post", date: "2026-12-10" },
  ],
}));
import sitemap from "./sitemap";
import robots from "./robots";
import { SITE_URL } from "@/lib/site";

describe("SEO files", () => {
  it("uses the www address by default", () => {
    expect(SITE_URL).toMatch(/^https?:\/\/[^/]+$/);
    if (!process.env.APP_URL) expect(SITE_URL).toBe("https://www.vectroq.com");
  });

  it("lists the public pages and every blog post, and nothing private", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls).toContain(`${SITE_URL}/blog`);
    for (const slug of ["first-post", "second-post"])
      expect(urls).toContain(`${SITE_URL}/blog/${slug}`);
    expect(urls.every((u) => u.startsWith(SITE_URL))).toBe(true);
    expect(
      urls.some((u) =>
        /\/(office|api|c|client)\b/.test(u.replace(SITE_URL, "")),
      ),
    ).toBe(false);
  });

  it("points robots.txt at the sitemap and blocks private areas", () => {
    const r = robots();
    expect(r.sitemap).toBe(`${SITE_URL}/sitemap.xml`);
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.disallow).toEqual(
      expect.arrayContaining(["/office", "/api/", "/c/", "/client/"]),
    );
  });
});
