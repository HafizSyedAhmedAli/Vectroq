import { SITE_URL } from "@/lib/site";
import type { BlogBlock, BlogPost } from "./posts";

/** Used when a post has no cover image, so shares still get a picture. */
export const DEFAULT_OG_IMAGE = "/demo.jpg";

export const absoluteUrl = (path: string) =>
  /^https?:\/\//.test(path) ? path : `${SITE_URL}${path}`;

const stripMd = (t: string) =>
  t.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1");

/** Meta description: at most 160 characters, cut at a word boundary. */
export function metaDescription(text: string, max = 160): string {
  const t = stripMd(text).replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 80 ? cut.lastIndexOf(" ") : cut.length).replace(/[,;:.\s]+$/, "")}…`;
}

const blockText = (b: BlogBlock): string => {
  switch (b.type) {
    case "p":
    case "h2":
    case "h3":
    case "formula":
      return b.text;
    case "ul":
    case "ol":
    case "checklist":
      return b.items.join(" ");
    case "callout":
      return `${b.title} ${b.text}`;
    case "table":
      return [...b.headers, ...b.rows.flat()].join(" ");
    case "image":
      return b.alt;
    default:
      return "";
  }
};

export function countWords(blocks: BlogBlock[]): number {
  return blocks
    .map((b) => stripMd(blockText(b)))
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length;
}

export type FaqItem = { question: string; answer: string };

/**
 * Pulls Q&A pairs from a "Frequently Asked Questions" section: each h3 is a
 * question and the paragraphs/lists until the next heading are its answer.
 */
export function extractFaq(blocks: BlogBlock[]): FaqItem[] {
  const start = blocks.findIndex(
    (b) =>
      b.type === "h2" && /frequently asked questions|^faqs?$/i.test(b.text),
  );
  if (start < 0) return [];
  const items: FaqItem[] = [];
  let current: { question: string; parts: string[] } | null = null;
  const flush = () => {
    if (current && current.parts.length)
      items.push({
        question: stripMd(current.question),
        answer: current.parts.join(" "),
      });
    current = null;
  };
  for (const b of blocks.slice(start + 1)) {
    if (b.type === "h2") break;
    if (b.type === "h3") {
      flush();
      current = { question: b.text, parts: [] };
    } else if (current && ["p", "ul", "ol"].includes(b.type)) {
      current.parts.push(stripMd(blockText(b)));
    }
  }
  flush();
  return items;
}

/** Article + BreadcrumbList (+ FAQPage when the post has an FAQ section). */
export function buildPostJsonLd(post: BlogPost) {
  const url = absoluteUrl(`/blog/${post.slug}`);
  const image = absoluteUrl(post.cover ?? DEFAULT_OG_IMAGE);
  const published = `${post.date}T09:00:00Z`;
  const faq = extractFaq(post.body);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        headline: post.title.slice(0, 110),
        description: metaDescription(post.excerpt, 300),
        image: [image],
        datePublished: published,
        dateModified: post.modified ?? published,
        articleSection: post.category,
        wordCount: countWords(post.body),
        inLanguage: "en",
        author: {
          "@type": "Organization",
          name: post.author === "Vectroq Team" ? "Vectroq" : post.author,
          url: SITE_URL,
        },
        publisher: {
          "@type": "Organization",
          name: "Vectroq",
          url: SITE_URL,
          logo: { "@type": "ImageObject", url: absoluteUrl("/logo.png") },
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: `${SITE_URL}/`,
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Blog",
            item: `${SITE_URL}/blog`,
          },
          { "@type": "ListItem", position: 3, name: post.title, item: url },
        ],
      },
      ...(faq.length >= 2
        ? [
            {
              "@type": "FAQPage",
              mainEntity: faq.map((f) => ({
                "@type": "Question",
                name: f.question,
                acceptedAnswer: { "@type": "Answer", text: f.answer },
              })),
            },
          ]
        : []),
    ],
  };
}

/** JSON for a <script type="application/ld+json">; "<" is escaped so it can't close the tag. */
export const jsonLdString = (data: unknown) =>
  JSON.stringify(data).replace(/</g, "\\u003c");
