import { describe, expect, it } from "vitest";
import { estimateReadMinutes, markdownToBlocks } from "./markdown";

describe("markdownToBlocks", () => {
  it("skips the leading title and converts headings with slug ids", () => {
    expect(markdownToBlocks("# T\n\n## 1. Cost & Area\n\n### Sub")).toEqual([
      { type: "h2", id: "1-cost-and-area", text: "1. Cost & Area" },
      { type: "h3", text: "Sub" },
    ]);
  });

  it("joins consecutive lines into one paragraph and keeps **bold**", () => {
    expect(markdownToBlocks("a **b**\nc\n\nd")).toEqual([
      { type: "p", text: "a **b** c" },
      { type: "p", text: "d" },
    ]);
  });

  it("converts lists, ordered lists and checklists", () => {
    expect(
      markdownToBlocks("- a\n- b\n\n1. x\n2. y\n\n- [ ] one\n- [ ] two"),
    ).toEqual([
      { type: "ul", items: ["a", "b"] },
      { type: "ol", items: ["x", "y"] },
      { type: "checklist", items: ["one", "two"] },
    ]);
  });

  it("converts tables with right alignment", () => {
    expect(
      markdownToBlocks("| Item | Qty |\n| --- | ---: |\n| Brick | 10 |"),
    ).toEqual([
      {
        type: "table",
        headers: ["Item", "Qty"],
        align: ["left", "right"],
        rows: [["Brick", "10"]],
      },
    ]);
  });

  it("treats whole-line bold with = or → as a formula, else a paragraph", () => {
    expect(markdownToBlocks("**Area = L × W**\n\n**Just bold**")).toEqual([
      { type: "formula", text: "Area = L × W" },
      { type: "p", text: "**Just bold**" },
    ]);
  });

  it("supports callouts and CTAs", () => {
    expect(
      markdownToBlocks("> **Tip** Measure twice.\n\n:::cta Try it | Start now"),
    ).toEqual([
      { type: "callout", title: "Tip", text: "Measure twice." },
      { type: "cta", title: "Try it", text: "Start now" },
    ]);
  });

  it("handles CRLF input and empty input", () => {
    expect(markdownToBlocks("## A\r\n\r\ntext")).toHaveLength(2);
    expect(markdownToBlocks("")).toEqual([]);
  });
});

describe("images", () => {
  it("converts https and site-relative images with their alt text", () => {
    expect(
      markdownToBlocks("![Site plan](https://x.co/a.png)\n\n![](/blogs/b.png)"),
    ).toEqual([
      { type: "image", alt: "Site plan", src: "https://x.co/a.png" },
      { type: "image", alt: "", src: "/blogs/b.png" },
    ]);
  });

  it("does not turn unsafe sources into images", () => {
    for (const src of [
      "http://x.co/a.png",
      "javascript:alert(1)",
      "//evil.co/a.png",
      "data:image/png;base64,AA",
    ])
      expect(markdownToBlocks(`![x](${src})`)[0].type).toBe("p");
  });

  it("an image line ends the paragraph before it", () => {
    expect(
      markdownToBlocks("intro text\n![a](/x.png)").map((b) => b.type),
    ).toEqual(["p", "image"]);
  });
});

describe("estimateReadMinutes", () => {
  it("is at least 1 and scales with length", () => {
    expect(estimateReadMinutes("hi")).toBe(1);
    expect(estimateReadMinutes("word ".repeat(2300))).toBe(10);
  });
});
