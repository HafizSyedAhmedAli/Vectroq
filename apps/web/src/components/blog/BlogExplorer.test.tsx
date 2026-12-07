import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BlogExplorer } from "./BlogExplorer";
import { getAllPosts } from "@/lib/blog/posts";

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
