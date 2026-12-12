import { cache } from "react";
import { prisma } from "@vectroq/db";
import { markdownToBlocks } from "./markdown";
import type { BlogCategory, BlogPost, BlogPostSummary } from "./posts";

// Only PUBLISHED posts with a publish date in the past are ever public.
// Drafts (and scheduled-for-later posts) behave as if they do not exist.
const visible = () => ({
  status: "PUBLISHED",
  publishedAt: { not: null, lte: new Date() },
});

type Row = {
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  publishedAt: Date | null;
  readMinutes: number;
  author: string;
  coverUrl: string | null;
  featured: boolean;
};

export function rowToSummary(r: Row): BlogPostSummary {
  return {
    slug: r.slug,
    title: r.title,
    excerpt: r.excerpt,
    category: r.category as BlogCategory,
    date: (r.publishedAt ?? new Date(0)).toISOString().slice(0, 10),
    readMinutes: r.readMinutes,
    author: r.author,
    featured: r.featured,
    cover: r.coverUrl ?? undefined,
  };
}

const summarySelect = {
  slug: true,
  title: true,
  excerpt: true,
  category: true,
  publishedAt: true,
  readMinutes: true,
  author: true,
  coverUrl: true,
  featured: true,
} as const;

/** All published posts, newest first. The (large) body is not loaded. */
export const listPublishedPosts = cache(
  async (): Promise<BlogPostSummary[]> => {
    const rows = await prisma.blogPost.findMany({
      where: visible(),
      orderBy: { publishedAt: "desc" },
      select: summarySelect,
    });
    return rows.map(rowToSummary);
  },
);

/** One published post with its Markdown body converted to render blocks. */
export const getPublishedPost = cache(
  async (slug: string): Promise<BlogPost | null> => {
    const row = await prisma.blogPost.findFirst({
      where: { slug, ...visible() },
    });
    if (!row) return null;
    return { ...rowToSummary(row), body: markdownToBlocks(row.body) };
  },
);
