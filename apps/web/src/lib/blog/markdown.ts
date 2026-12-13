import type { BlogBlock } from "./posts";
import { slugify } from "./posts";

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());

// ![alt](src): only https:// or site-relative /paths are allowed as the source.
const IMAGE_RE = /^!\[([^\]]*)\]\((https:\/\/[^\s)]+|\/(?!\/)[^\s)]+)\)$/;

const isSpecial = (l: string) => /^(#|\||- |\d+\. |!\[)/.test(l);

/**
 * Converts the Markdown subset used by Vectroq posts into render blocks.
 *
 *  `## x` h2 · `### x` h3 · `| a | b |` table (`---:` = right aligned)
 *  `- [ ] x` checklist · `- x` list · `1. x` ordered list
 *  whole line `**a = b**` (contains `=` or `→`) formula
 *  `![alt](https://…)` image · `> **Title** text` callout · `:::cta Title | text` call to action
 *  anything else: paragraph (consecutive lines are joined), `**bold**` inline
 *
 * A leading `# Title` line is ignored (the title is stored separately).
 */
export function markdownToBlocks(md: string): BlogBlock[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const blocks: BlogBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const l = lines[i].trimEnd();

    if (!l.trim() || (l.startsWith("# ") && blocks.length === 0)) {
      i++;
    } else if (l.startsWith("## ")) {
      const text = l.slice(3).trim();
      blocks.push({ type: "h2", id: slugify(text), text });
      i++;
    } else if (l.startsWith("### ")) {
      blocks.push({ type: "h3", text: l.slice(4).trim() });
      i++;
    } else if (l.startsWith("|")) {
      const rows: string[] = [];
      while (i < lines.length && lines[i].startsWith("|"))
        rows.push(lines[i++]);
      if (rows.length >= 2) {
        const headers = cells(rows[0]);
        const align = cells(rows[1]).map((s) =>
          s.endsWith(":") ? ("right" as const) : ("left" as const),
        );
        blocks.push({
          type: "table",
          headers,
          align,
          rows: rows.slice(2).map(cells),
        });
      } else {
        blocks.push({ type: "p", text: rows.join(" ") });
      }
    } else if (l.startsWith("- [ ] ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- [ ] "))
        items.push(lines[i++].slice(6).trim());
      blocks.push({ type: "checklist", items });
    } else if (l.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- "))
        items.push(lines[i++].slice(2).trim());
      blocks.push({ type: "ul", items });
    } else if (/^\d+\. /.test(l)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\. /.test(lines[i]))
        items.push(lines[i++].replace(/^\d+\. /, "").trim());
      blocks.push({ type: "ol", items });
    } else if (IMAGE_RE.test(l)) {
      const m = IMAGE_RE.exec(l)!;
      blocks.push({ type: "image", alt: m[1].trim(), src: m[2] });
      i++;
    } else if (l.startsWith(":::cta ")) {
      const [title, ...rest] = l.slice(7).split("|");
      blocks.push({
        type: "cta",
        title: title.trim(),
        text: rest.join("|").trim(),
      });
      i++;
    } else if (l.startsWith("> ")) {
      const m = /^> \*\*([^*]+)\*\*\s*(.*)$/.exec(l);
      blocks.push(
        m
          ? { type: "callout", title: m[1].trim(), text: m[2].trim() }
          : { type: "callout", title: "Note", text: l.slice(2).trim() },
      );
      i++;
    } else if (/^\*\*[^*]+\*\*$/.test(l) && /[=→]/.test(l)) {
      blocks.push({ type: "formula", text: l.slice(2, -2) });
      i++;
    } else {
      const para = [l.trim()];
      i++;
      while (i < lines.length && lines[i].trim() && !isSpecial(lines[i]))
        para.push(lines[i++].trim());
      blocks.push({ type: "p", text: para.join(" ") });
    }
  }
  return blocks;
}

/** Reading time in whole minutes (230 wpm), never less than 1. */
export function estimateReadMinutes(md: string): number {
  const words = (md.match(/\w+/g) ?? []).length;
  return Math.max(1, Math.round(words / 230));
}
