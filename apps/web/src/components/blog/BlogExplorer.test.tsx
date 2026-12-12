import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BlogExplorer } from "./BlogExplorer";
import type { BlogCategory, BlogPostSummary } from "@/lib/blog/posts";

const CATS: BlogCategory[] = [
  "Construction",
  "Estimation & BOQ",
  "CAD & 3D",
  "Business tips",
  "Product updates",
];
const POSTS: BlogPostSummary[] = Array.from({ length: 10 }, (_, i) => ({
  slug: `p${i}`,
  title: i === 3 ? "Rate library guide" : `Post ${i}`,
  excerpt: "Excerpt",
  category: i === 9 ? "Product updates" : CATS[i % 4],
  date: `2026-01-${String(i + 10)}`,
  readMinutes: 3,
  author: "Test",
}));
const getAllPosts = () => POSTS;

describe("BlogExplorer", () => {
  it("paginates", async () => {
    render(<BlogExplorer posts={getAllPosts()} pageSize={4} />);
    expect(screen.getAllByRole("article")).toHaveLength(4);
    await userEvent.click(screen.getByRole("button", { name: "Page 2" }));
    expect(screen.getAllByRole("article")).toHaveLength(4);
    await userEvent.click(screen.getByRole("button", { name: "Page 3" }));
    expect(screen.getAllByRole("article")).toHaveLength(2);
  });

  it("filters by category", async () => {
    render(<BlogExplorer posts={getAllPosts()} pageSize={9} />);
    await userEvent.click(
      screen.getByRole("button", { name: "Product updates" }),
    );
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("searches and shows an empty state", async () => {
    render(<BlogExplorer posts={getAllPosts()} pageSize={9} />);
    await userEvent.type(screen.getByRole("searchbox"), "rate library");
    expect(screen.getAllByRole("article")).toHaveLength(1);
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "zzzz");
    expect(screen.getByText(/No articles match/)).toBeInTheDocument();
  });
});
