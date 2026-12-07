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
} from "./posts";

describe("blog posts", () => {
  it("has unique slugs and valid categories and dates", () => {
    const slugs = POSTS.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const p of POSTS) {
      expect(BLOG_CATEGORIES).toContain(p.category);
      expect(p.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.readMinutes).toBeGreaterThan(0);
    }
  });

  it("sorts newest first", () => {
    const dates = getAllPosts().map((p) => p.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("finds posts and the featured one", () => {
    expect(getPost("nope")).toBeUndefined();
    expect(getFeaturedPost().featured).toBe(true);
  });

  it("builds a table of contents from the h2 blocks", () => {
    const post = getFeaturedPost();
    expect(getHeadings(post).map((h) => h.text)).toEqual([
      "Step 1: Upload Your DXF Plan",
      "Step 2: Review and Adjust",
      "Step 3: Get Your BOQ and Share",
    ]);
  });

  it("returns related posts without the post itself", () => {
    const post = getFeaturedPost();
    const related = getRelatedPosts(post);
    expect(related).toHaveLength(3);
    expect(related.some((r) => r.slug === post.slug)).toBe(false);
  });

  it("filters by category and search text", () => {
    const all = getAllPosts();
    expect(filterPosts(all, "All", "")).toHaveLength(all.length);
    expect(
      filterPosts(all, "CAD & 3D", "").every((p) => p.category === "CAD & 3D"),
    ).toBe(true);
    expect(filterPosts(all, "All", "dxf vs dwg")).toHaveLength(1);
    expect(filterPosts(all, "All", "zzzz")).toHaveLength(0);
  });
});
