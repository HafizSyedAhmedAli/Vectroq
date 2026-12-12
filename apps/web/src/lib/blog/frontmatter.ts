import { BLOG_CATEGORIES, type BlogCategory } from "./posts";
import { estimateReadMinutes } from "./markdown";

export type ParsedPostFile = {
  slug: string;
  title: string;
  excerpt: string;
  category: BlogCategory;
  publishedAt: Date;
  coverUrl: string | null;
  author: string;
  featured: boolean;
  readMinutes: number;
  body: string;
};

/**
 * Parses a seed file: a `---` frontmatter block of `key: value` lines
 * (values may be JSON-quoted), followed by Markdown whose first line is
 * `# Title`. Throws a descriptive error on anything missing or invalid.
 */
export function parsePostFile(raw: string, filename = "file"): ParsedPostFile {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(
    raw.replace(/\r\n?/g, "\n"),
  );
  if (!m) throw new Error(`${filename}: missing --- frontmatter block`);
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) {
    const i = line.indexOf(":");
    if (i < 1) continue;
    let v = line.slice(i + 1).trim();
    if (v.startsWith('"')) v = JSON.parse(v) as string;
    meta[line.slice(0, i).trim()] = v;
  }
  const body = m[2].trim();
  const title = /^# (.+)$/m.exec(body.split("\n")[0] ?? "")?.[1]?.trim();
  if (!title) throw new Error(`${filename}: body must start with "# Title"`);
  for (const k of ["slug", "excerpt", "category", "date"])
    if (!meta[k]) throw new Error(`${filename}: missing "${k}"`);
  if (!(BLOG_CATEGORIES as readonly string[]).includes(meta.category))
    throw new Error(`${filename}: unknown category "${meta.category}"`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.date))
    throw new Error(`${filename}: date must be yyyy-mm-dd`);
  return {
    slug: meta.slug,
    title,
    excerpt: meta.excerpt,
    category: meta.category as BlogCategory,
    publishedAt: new Date(`${meta.date}T09:00:00Z`),
    coverUrl: meta.cover || null,
    author: meta.author || "Vectroq Team",
    featured: meta.featured === "true",
    readMinutes: estimateReadMinutes(body),
    body,
  };
}
