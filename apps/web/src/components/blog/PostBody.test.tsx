import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PostBody } from "./PostBody";
import { markdownToBlocks } from "@/lib/blog/markdown";

describe("PostBody", () => {
  it("renders every block type the converter can produce", () => {
    const md = [
      "## Heading",
      "### Sub",
      "Para with **bold**.",
      "- a\n- b",
      "1. x\n2. y",
      "- [ ] todo",
      "**Area = L × W**",
      "| H | N |\n| --- | ---: |\n| r | 1 |",
      "> **Tip** Be careful.",
      "![A plan](https://x.co/p.png)",
      ":::cta Try it | Now",
    ].join("\n\n");
    const { container } = render(<PostBody blocks={markdownToBlocks(md)} />);
    expect(container.querySelector("h2#heading")).toBeTruthy();
    expect(container.querySelector("h3")).toHaveTextContent("Sub");
    expect(container.querySelector("strong")).toHaveTextContent("bold");
    expect(container.querySelectorAll("ul").length).toBe(2);
    expect(container.querySelector("ol")).toBeTruthy();
    expect(container.querySelector("table")).toBeTruthy();
    expect(container.querySelector("td.text-right")).toBeTruthy();
    expect(container.textContent).toContain("Area = L × W");
    expect(container.textContent).toContain("Be careful.");
    expect(container.querySelector('a[href="/demo"]')).toBeTruthy();
    expect(
      container.querySelector('img[src="https://x.co/p.png"]'),
    ).toHaveAttribute("alt", "A plan");
    expect(container.querySelector("figcaption")).toHaveTextContent("A plan");
  });
});
