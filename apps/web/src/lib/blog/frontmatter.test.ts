import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parsePostFile } from "./frontmatter";
import { markdownToBlocks } from "./markdown";

const ok = `---
slug: my-post
excerpt: "Hello: world"
category: Construction
date: 2026-12-01
cover: /blogs/x.png
featured: true
---
# My Post

Body.`;

describe("parsePostFile", () => {
  it("parses metadata and body", () => {
    const p = parsePostFile(ok);
    expect(p).toMatchObject({
      slug: "my-post",
      title: "My Post",
      excerpt: "Hello: world",
      category: "Construction",
      coverUrl: "/blogs/x.png",
      author: "Vectroq Team",
      featured: true,
      readMinutes: 1,
    });
    expect(p.publishedAt.toISOString().slice(0, 10)).toBe("2026-12-01");
  });

  it("rejects bad input with a clear message", () => {
    expect(() => parsePostFile("# no frontmatter")).toThrow(/frontmatter/);
    expect(() => parsePostFile(ok.replace("Construction", "Nope"))).toThrow(
      /unknown category/,
    );
    expect(() => parsePostFile(ok.replace("2026-12-01", "Dec 1"))).toThrow(
      /yyyy-mm-dd/,
    );
    expect(() => parsePostFile(ok.replace("# My Post", "Body"))).toThrow(
      /# Title/,
    );
  });

  it("every seed file in content/blog is valid and has headings", () => {
    const dir = join(process.cwd(), "content", "blog");
    const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThan(0);
    const slugs = new Set<string>();
    for (const f of files) {
      const p = parsePostFile(readFileSync(join(dir, f), "utf8"), f);
      expect(p.slug).toBe(f.replace(/\.md$/, ""));
      slugs.add(p.slug);
      expect(markdownToBlocks(p.body).some((b) => b.type === "h2")).toBe(true);
    }
    expect(slugs.size).toBe(files.length);
  });
});
