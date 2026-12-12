/**
 * Seeds / updates blog posts in the database from apps/web/content/blog/*.md.
 * Safe to re-run: posts are upserted by slug and published immediately.
 *
 *   pnpm --filter web import-blog            (uses DATABASE_URL)
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "@vectroq/db";
import { parsePostFile } from "../src/lib/blog/frontmatter";

async function main() {
  const dir = join(__dirname, "..", "content", "blog");
  const files = readdirSync(dir).filter((f) => f.endsWith(".md"));
  for (const f of files) {
    const p = parsePostFile(readFileSync(join(dir, f), "utf8"), f);
    const data = { ...p, status: "PUBLISHED" };
    await prisma.blogPost.upsert({
      where: { slug: p.slug },
      create: data,
      update: data,
    });
    console.log(`✓ ${p.slug} (${p.readMinutes} min)`);
  }
  console.log(`${files.length} post(s) imported.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
