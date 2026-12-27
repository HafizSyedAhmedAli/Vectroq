// Blog types and pure helpers. Post content lives in the database (BlogPost
// table); see queries.ts for reads and scripts/import-blog-posts.ts to seed.

export const BLOG_CATEGORIES = [
  "Construction",
  "Estimation & BOQ",
  "CAD & 3D",
  "Business tips",
  "Product updates",
] as const;

export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

export type BlogBlock =
  | { type: "p"; text: string }
  | { type: "h2"; id: string; text: string }
  | { type: "h3"; text: string }
  | { type: "ul"; items: string[] }
  | { type: "ol"; items: string[] }
  | { type: "checklist"; items: string[] }
  | { type: "formula"; text: string }
  | {
      type: "table";
      headers: string[];
      rows: string[][];
      align?: ("left" | "right")[];
    }
  | { type: "image"; src: string; alt: string }
  | { type: "callout"; title: string; text: string }
  | { type: "cta"; title: string; text: string };

export type BlogPostSummary = {
  slug: string;
  title: string;
  excerpt: string;
  category: BlogCategory;
  date: string; // ISO yyyy-mm-dd
  readMinutes: number;
  author: string;
  featured?: boolean;
  /** Image path under public/, e.g. "/demo.jpg". Used in light and dark mode. */
  cover?: string;
  /** ISO timestamp of the last edit (used for dateModified and the sitemap). */
  modified?: string;
};

export type BlogPost = BlogPostSummary & { body: BlogBlock[] };

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Newest first. */
export function getAllPosts<T extends BlogPostSummary>(posts: T[]): T[] {
  return [...posts].sort((a, b) => b.date.localeCompare(a.date));
}

/** The post flagged `featured`, otherwise the newest. */
export function getFeaturedPost<T extends BlogPostSummary>(
  posts: T[],
): T | undefined {
  const all = getAllPosts(posts);
  return all.find((x) => x.featured) ?? all[0];
}

/** Same-category posts first, then the rest, newest first. */
export function getRelatedPosts<T extends BlogPostSummary>(
  post: BlogPostSummary,
  posts: T[],
  count = 3,
): T[] {
  const others = getAllPosts(posts).filter((x) => x.slug !== post.slug);
  const same = others.filter((x) => x.category === post.category);
  const rest = others.filter((x) => x.category !== post.category);
  return [...same, ...rest].slice(0, count);
}

export function getHeadings(post: BlogPost): { id: string; text: string }[] {
  return post.body.flatMap((b) =>
    b.type === "h2" ? [{ id: b.id, text: b.text }] : [],
  );
}

export function formatPostDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function filterPosts<T extends BlogPostSummary>(
  posts: T[],
  category: BlogCategory | "All",
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  return posts.filter(
    (x) =>
      (category === "All" || x.category === category) &&
      (q === "" ||
        x.title.toLowerCase().includes(q) ||
        x.excerpt.toLowerCase().includes(q)),
  );
}
