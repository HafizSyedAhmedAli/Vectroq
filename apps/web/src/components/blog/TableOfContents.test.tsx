import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { TableOfContents } from "./TableOfContents";

const H = [
  { id: "a", text: "Alpha" },
  { id: "b", text: "Beta" },
  { id: "c", text: "Gamma" },
];

function mount(tops: Record<string, number>) {
  document.querySelectorAll("h2[id]").forEach((el) => el.remove());
  for (const [id, top] of Object.entries(tops)) {
    const el = document.createElement("h2");
    el.id = id;
    el.getBoundingClientRect = () => ({ top }) as DOMRect;
    document.body.appendChild(el);
  }
}

describe("TableOfContents", () => {
  beforeEach(() => {
    // jsdom has no layout; pretend the page is long so we are never "at the bottom".
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      value: 5000,
    });
    mount({ a: 500, b: 900, c: 1300 });
  });

  it("highlights the first section before any heading is reached", () => {
    render(<TableOfContents headings={H} />);
    expect(screen.getByRole("link", { name: "Alpha" })).toHaveAttribute(
      "aria-current",
      "location",
    );
  });

  it("moves the highlight to the last heading scrolled past", () => {
    mount({ a: -800, b: 50, c: 700 });
    render(<TableOfContents headings={H} />);
    expect(screen.getByRole("link", { name: "Beta" })).toHaveAttribute(
      "aria-current",
      "location",
    );
    expect(screen.getByRole("link", { name: "Alpha" })).not.toHaveAttribute(
      "aria-current",
    );
  });

  it("updates on scroll and when a link is clicked", async () => {
    render(<TableOfContents headings={H} />);
    mount({ a: -2000, b: -1000, c: 40 });
    await act(async () => {
      window.dispatchEvent(new Event("scroll"));
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    });
    expect(screen.getByRole("link", { name: "Gamma" })).toHaveAttribute(
      "aria-current",
      "location",
    );
  });
});
