// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { SITE_URL } from "@/lib/site";
import { buildLlmsTxt } from "./llms";

const posts = [
  {
    slug: "a",
    title: "Post A",
    excerpt: "About **A**.",
    category: "Construction",
    date: "2026-12-01",
    readMinutes: 3,
    author: "Vectroq Team",
  },
  {
    slug: "b",
    title: "Post B",
    excerpt: "About B.",
    category: "Estimation & BOQ",
    date: "2026-12-10",
    readMinutes: 3,
    author: "Vectroq Team",
  },
  {
    slug: "c",
    title: "Post C",
    excerpt: "About C.",
    category: "Construction",
    date: "2026-12-05",
    readMinutes: 3,
    author: "Vectroq Team",
  },
] as never[];

describe("buildLlmsTxt", () => {
  const txt = buildLlmsTxt(posts);
  it("follows the llms.txt layout: H1, blockquote summary, H2 sections", () => {
    const lines = txt.split("\n");
    expect(lines[0]).toBe("# Vectroq");
    expect(lines[2].startsWith("> ")).toBe(true);
    expect(txt).toContain("\n## Product\n");
    expect(txt).toContain("\n## Blog\n");
    expect(txt).toContain("\n## Optional\n");
  });
  it("links every post with an absolute URL and a clean description", () => {
    expect(txt).toContain(`- [Post A](${SITE_URL}/blog/a): About A.`);
    expect(txt).toContain(`(${SITE_URL}/blog/b)`);
    expect(txt).not.toContain("**");
  });
  it("groups by category and lists newest first within each", () => {
    expect(txt.indexOf("### Construction")).toBeGreaterThan(-1);
    expect(txt.indexOf("Post C")).toBeLessThan(txt.indexOf("Post A"));
  });
  it("states the product's limits honestly (DXF only, 3D not for quantities)", () => {
    expect(txt).toMatch(/ASCII DXF/);
    expect(txt).toMatch(/not used to calculate quantities/);
  });
  it("works with no posts", () => {
    expect(buildLlmsTxt([])).toContain("# Vectroq");
  });
});

describe("GET /llms.txt", () => {
  it("serves plain text, and still works when the database is down", async () => {
    vi.resetModules();
    vi.doMock("@/lib/blog/queries", () => ({
      listPublishedPosts: async () => {
        throw new Error("db down");
      },
    }));
    const { GET } = await import("@/app/llms.txt/route");
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/plain/);
    expect(await res.text()).toContain("# Vectroq");
  });
});
