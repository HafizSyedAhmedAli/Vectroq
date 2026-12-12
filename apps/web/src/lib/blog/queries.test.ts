// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, findFirst } = vi.hoisted(() => ({
  findMany: vi.fn(),
  findFirst: vi.fn(),
}));
vi.mock("@vectroq/db", () => ({
  prisma: { blogPost: { findMany, findFirst } },
}));

import { getPublishedPost, listPublishedPosts, rowToSummary } from "./queries";

const row = {
  slug: "a",
  title: "A",
  excerpt: "E",
  category: "Construction",
  publishedAt: new Date("2026-12-09T09:00:00Z"),
  readMinutes: 4,
  author: "Vectroq Team",
  coverUrl: "/blogs/a.png",
  featured: true,
};

beforeEach(() => vi.clearAllMocks());

describe("blog queries", () => {
  it("maps rows to summaries", () => {
    expect(rowToSummary(row)).toEqual({
      slug: "a",
      title: "A",
      excerpt: "E",
      category: "Construction",
      date: "2026-12-09",
      readMinutes: 4,
      author: "Vectroq Team",
      featured: true,
      cover: "/blogs/a.png",
    });
    expect(rowToSummary({ ...row, coverUrl: null }).cover).toBeUndefined();
  });

  it("lists only published, already-live posts and never loads the body", async () => {
    findMany.mockResolvedValue([row]);
    const posts = await listPublishedPosts();
    expect(posts).toHaveLength(1);
    const arg = findMany.mock.calls[0][0];
    expect(arg.where.status).toBe("PUBLISHED");
    expect(arg.where.publishedAt.lte).toBeInstanceOf(Date);
    expect(arg.select.body).toBeUndefined();
  });

  it("returns a post with parsed blocks, and null when hidden or missing", async () => {
    findFirst.mockResolvedValueOnce({ ...row, body: "# A\n\n## One\n\nText" });
    const post = await getPublishedPost("a");
    expect(post?.body.map((b) => b.type)).toEqual(["h2", "p"]);
    expect(findFirst.mock.calls[0][0].where).toMatchObject({
      slug: "a",
      status: "PUBLISHED",
    });

    findFirst.mockResolvedValueOnce(null);
    expect(await getPublishedPost("draft-one")).toBeNull();
  });
});
