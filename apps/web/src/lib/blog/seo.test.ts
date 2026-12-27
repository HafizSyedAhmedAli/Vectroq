// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SITE_URL } from "@/lib/site";
import {
  DEFAULT_OG_IMAGE,
  buildPostJsonLd,
  countWords,
  extractFaq,
  jsonLdString,
  metaDescription,
} from "./seo";
import { markdownToBlocks } from "./markdown";
import type { BlogPost } from "./posts";

const md = `## Intro

Some **bold** words here.

## Frequently Asked Questions

### What is a BOQ?

A BOQ lists work items.

It also has quantities.

### Is software accurate?

No tool *guarantees* accuracy.

## Conclusion

Done.`;

const post: BlogPost = {
  slug: "my-post",
  title: "My Post",
  excerpt: "Short excerpt.",
  category: "Estimation & BOQ",
  date: "2026-12-10",
  readMinutes: 3,
  author: "Vectroq Team",
  modified: "2026-12-12T10:00:00.000Z",
  body: markdownToBlocks(md),
};

describe("metaDescription", () => {
  it("leaves short text alone and strips markdown", () => {
    expect(metaDescription("A **bold** claim.")).toBe("A bold claim.");
  });
  it("cuts long text at a word boundary within 160 characters", () => {
    const out = metaDescription("word ".repeat(80));
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/wor…$/);
  });
});

describe("extractFaq", () => {
  it("returns each h3 question with its joined answer, stopping at the next h2", () => {
    expect(extractFaq(post.body)).toEqual([
      {
        question: "What is a BOQ?",
        answer: "A BOQ lists work items. It also has quantities.",
      },
      {
        question: "Is software accurate?",
        answer: "No tool guarantees accuracy.",
      },
    ]);
  });
  it("is empty when there is no FAQ section", () => {
    expect(extractFaq(markdownToBlocks("## A\n\n### B\n\ntext"))).toEqual([]);
  });
});

describe("buildPostJsonLd", () => {
  const g = buildPostJsonLd(post)["@graph"];
  it("describes the article with dates, image fallback and publisher", () => {
    const a = g[0] as Record<string, any>;
    expect(a["@type"]).toBe("Article");
    expect(a.datePublished).toBe("2026-12-10T09:00:00Z");
    expect(a.dateModified).toBe("2026-12-12T10:00:00.000Z");
    expect(a.image).toEqual([`${SITE_URL}${DEFAULT_OG_IMAGE}`]);
    expect(a.mainEntityOfPage["@id"]).toBe(`${SITE_URL}/blog/my-post`);
    expect(a.publisher.logo.url).toBe(`${SITE_URL}/logo.png`);
    expect(a.wordCount).toBe(countWords(post.body));
    expect(a.author.name).toBe("Vectroq");
  });
  it("adds a Home > Blog > post breadcrumb", () => {
    const b = g[1] as Record<string, any>;
    expect(b.itemListElement.map((i: any) => i.name)).toEqual([
      "Home",
      "Blog",
      "My Post",
    ]);
    expect(b.itemListElement[1].item).toBe(`${SITE_URL}/blog`);
  });
  it("adds FAQPage only when the post has 2+ questions", () => {
    expect(g.map((x: any) => x["@type"])).toEqual([
      "Article",
      "BreadcrumbList",
      "FAQPage",
    ]);
    const noFaq = buildPostJsonLd({
      ...post,
      body: markdownToBlocks("## A\n\ntext"),
    })["@graph"];
    expect(noFaq).toHaveLength(2);
  });
  it("uses an absolute cover and truncates headlines to 110 characters", () => {
    const j = buildPostJsonLd({
      ...post,
      cover: "/blogs/a.png",
      title: "x".repeat(200),
    })["@graph"][0] as any;
    expect(j.image[0]).toBe(`${SITE_URL}/blogs/a.png`);
    expect(j.headline).toHaveLength(110);
  });
});

describe("jsonLdString", () => {
  it("escapes < so content cannot close the script tag", () => {
    expect(jsonLdString({ a: "</script><b>" })).not.toContain("<");
  });
});
