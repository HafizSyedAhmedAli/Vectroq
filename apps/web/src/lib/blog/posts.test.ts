import { describe, it, expect } from "vitest";
import {
  BLOG_CATEGORIES,
  POSTS,
  filterPosts,
  getAllPosts,
  getFeaturedPost,
  getHeadings,
  getPost,
  getRelatedPosts,
  type BlogPost,
} from "./posts";

const mk = (slug: string, over: Partial<BlogPost> = {}): BlogPost => ({
  slug,
  title: `Title ${slug}`,
  excerpt: `Excerpt ${slug}`,
  category: "Construction",
  date: "2026-01-01",
  readMinutes: 3,
  author: "Test",
  body: [{ type: "h2", id: "one", text: "One" }],
  ...over,
});

const FIX = [
  mk("old", { date: "2026-01-01" }),
  mk("new", { date: "2026-03-01", category: "CAD & 3D" }),
  mk("mid", { date: "2026-02-01", featured: true }),
  mk("other", { date: "2026-02-15", category: "Product updates" }),
];

describe("blog posts", () => {
  it("ships posts with unique slugs and valid dates and categories", () => {
    const slugs = POSTS.map((x) => x.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const x of POSTS) {
      expect(x.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(BLOG_CATEGORIES).toContain(x.category);
      expect(x.readMinutes).toBeGreaterThan(0);
    }
  });

  it("has valid categories", () => {
    expect(BLOG_CATEGORIES.length).toBeGreaterThan(0);
  });

  it("sorts newest first", () => {
    expect(getAllPosts(FIX).map((p) => p.slug)).toEqual([
      "new",
      "other",
      "mid",
      "old",
    ]);
  });

  it("finds posts and the featured one", () => {
    expect(getPost("nope", FIX)).toBeUndefined();
    expect(getPost("mid", FIX)?.slug).toBe("mid");
    expect(getFeaturedPost(FIX)?.slug).toBe("mid");
    expect(getFeaturedPost([mk("a"), mk("b", { date: "2026-05-01" })])?.slug).toBe(
      "b",
    );
  });

  it("builds a table of contents from the h2 blocks", () => {
    expect(getHeadings(FIX[0])).toEqual([{ id: "one", text: "One" }]);
  });

  it("returns related posts without the post itself", () => {
    const related = getRelatedPosts(FIX[0], 3, FIX);
    expect(related).toHaveLength(3);
    expect(related.some((r) => r.slug === "old")).toBe(false);
  });

  it("filters by category and search text", () => {
    expect(filterPosts(FIX, "All", "")).toHaveLength(4);
    expect(filterPosts(FIX, "CAD & 3D", "").map((p) => p.slug)).toEqual(["new"]);
    expect(filterPosts(FIX, "All", "title other")).toHaveLength(1);
    expect(filterPosts(FIX, "All", "zzzz")).toHaveLength(0);
  });
});
