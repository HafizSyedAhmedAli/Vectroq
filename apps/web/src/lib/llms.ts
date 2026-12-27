import { SITE_URL } from "@/lib/site";
import { metaDescription } from "@/lib/blog/seo";
import type { BlogPostSummary } from "@/lib/blog/posts";

/**
 * Builds /llms.txt (https://llmstxt.org): a short, Markdown map of the site
 * for AI assistants. Blog posts are listed by category, newest first.
 */
export function buildLlmsTxt(posts: BlogPostSummary[]): string {
  const lines: string[] = [
    "# Vectroq",
    "",
    "> Vectroq turns a floor plan into a priced Bill of Quantities (BOQ) and an illustrative 3D view in minutes. It is built for construction companies, contractors, quantity surveyors and estimators.",
    "",
    "How it works: a user uploads a supported ASCII DXF drawing, reviews and corrects the detected geometry, then calculates a BOQ using their company's own rates and estimation rules. Teams can brand their account, generate branded PDF reports and share time-limited links with clients. The 3D view is for visual inspection only: it is not an engineering-approved model and is not used to calculate quantities. Vectroq supports estimators and does not replace professional review.",
    "",
    "## Product",
    "",
    `- [Home](${SITE_URL}/): What Vectroq does and who it is for`,
    `- [Live demo](${SITE_URL}/demo): Try the floor plan to BOQ workflow`,
    "",
    "## Blog",
    "",
    `- [All articles](${SITE_URL}/blog/all): Guides on construction estimating, BOQs, quantity takeoff and running a contracting business`,
  ];

  const sorted = [...posts].sort((a, b) => b.date.localeCompare(a.date));
  const categories = [...new Set(sorted.map((p) => p.category))];
  for (const category of categories) {
    lines.push("", `### ${category}`, "");
    for (const p of sorted.filter((x) => x.category === category))
      lines.push(
        `- [${p.title}](${SITE_URL}/blog/${p.slug}): ${metaDescription(p.excerpt, 200)}`,
      );
  }

  lines.push(
    "",
    "## Optional",
    "",
    `- [Sitemap](${SITE_URL}/sitemap.xml): Every public page`,
    "",
  );
  return lines.join("\n");
}
