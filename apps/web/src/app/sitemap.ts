import type { MetadataRoute } from "next";
import { listPublishedPosts } from "@/lib/blog/queries";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // If the database is unreachable, still serve the static pages.
  const posts = await listPublishedPosts().catch(() => []);
  return [
    { url: `${SITE_URL}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/blog`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/blog/all`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/demo`, changeFrequency: "monthly", priority: 0.6 },
    ...posts.map((p) => ({
      url: `${SITE_URL}/blog/${p.slug}`,
      lastModified: new Date(p.modified ?? `${p.date}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
  ];
}
