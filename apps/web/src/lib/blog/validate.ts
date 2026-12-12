import { BLOG_CATEGORIES, type BlogCategory } from "./posts";
import { estimateReadMinutes } from "./markdown";

export type PostInput = {
  slug?: string;
  title?: string;
  excerpt?: string;
  category?: BlogCategory;
  body?: string;
  coverUrl?: string | null;
  featured?: boolean;
  status?: "DRAFT" | "PUBLISHED";
  publishedAt?: Date | null;
  readMinutes?: number;
};

export type Parsed =
  { ok: true; data: PostInput } | { ok: false; error: string };

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Slugs that would clash with real routes under /blog.
const RESERVED_SLUGS = ["all", "new", "feed", "rss"];

const isStr = (v: unknown): v is string => typeof v === "string";

/**
 * Validates a create/update payload. With `partial` (PATCH) every field is
 * optional; without it (POST) title, slug, excerpt, category and body are
 * required. Unknown fields are ignored. readMinutes is always derived.
 */
export function parsePostInput(raw: unknown, partial: boolean): Parsed {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { ok: false, error: "Send a JSON object." };
  const r = raw as Record<string, unknown>;
  const d: PostInput = {};
  const need = (k: string) => !partial && r[k] === undefined;

  for (const k of ["title", "slug", "excerpt", "category", "body"])
    if (need(k)) return { ok: false, error: `"${k}" is required.` };

  if (r.title !== undefined) {
    if (!isStr(r.title) || !r.title.trim() || r.title.length > 200)
      return { ok: false, error: "Title must be 1-200 characters." };
    d.title = r.title.trim();
  }
  if (r.slug !== undefined) {
    if (
      !isStr(r.slug) ||
      r.slug.length > 100 ||
      !SLUG_RE.test(r.slug) ||
      RESERVED_SLUGS.includes(r.slug)
    )
      return {
        ok: false,
        error:
          "Slug must be lowercase letters, numbers and single hyphens (not a reserved word).",
      };
    d.slug = r.slug;
  }
  if (r.excerpt !== undefined) {
    if (!isStr(r.excerpt) || !r.excerpt.trim() || r.excerpt.length > 320)
      return { ok: false, error: "Excerpt must be 1-320 characters." };
    d.excerpt = r.excerpt.trim();
  }
  if (r.category !== undefined) {
    if (
      !isStr(r.category) ||
      !(BLOG_CATEGORIES as readonly string[]).includes(r.category)
    )
      return { ok: false, error: "Unknown category." };
    d.category = r.category as BlogCategory;
  }
  if (r.body !== undefined) {
    if (!isStr(r.body) || !r.body.trim() || r.body.length > 200_000)
      return { ok: false, error: "Body must be 1-200,000 characters." };
    d.body = r.body.replace(/\r\n?/g, "\n");
    d.readMinutes = estimateReadMinutes(d.body);
  }
  if (r.coverUrl !== undefined) {
    if (r.coverUrl === null || r.coverUrl === "") d.coverUrl = null;
    else if (
      isStr(r.coverUrl) &&
      r.coverUrl.length <= 500 &&
      (/^\/(?!\/)[\w./-]+$/.test(r.coverUrl) ||
        /^https:\/\/\S+$/.test(r.coverUrl))
    )
      d.coverUrl = r.coverUrl;
    else
      return {
        ok: false,
        error: "Cover must be an https:// URL or a /path under public/.",
      };
  }
  if (r.featured !== undefined) {
    if (typeof r.featured !== "boolean")
      return { ok: false, error: "featured must be true or false." };
    d.featured = r.featured;
  }
  if (r.status !== undefined) {
    if (r.status !== "DRAFT" && r.status !== "PUBLISHED")
      return { ok: false, error: "Status must be DRAFT or PUBLISHED." };
    d.status = r.status;
  }
  if (r.publishedAt !== undefined) {
    if (r.publishedAt === null || r.publishedAt === "") d.publishedAt = null;
    else {
      const t = isStr(r.publishedAt) ? new Date(r.publishedAt) : null;
      if (!t || Number.isNaN(t.getTime()))
        return { ok: false, error: "publishedAt must be a valid date." };
      d.publishedAt = t;
    }
  }
  return { ok: true, data: d };
}
