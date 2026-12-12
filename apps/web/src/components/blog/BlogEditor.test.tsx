import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn(), refresh: vi.fn() }),
}));

import { BlogEditor, type EditorPost } from "./BlogEditor";

const blank: EditorPost = {
  id: null,
  slug: "",
  title: "",
  excerpt: "",
  category: "Construction",
  status: "DRAFT",
  publishedAt: "",
  coverUrl: "",
  featured: false,
  body: "",
};

const fetchMock = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", fetchMock);
});

describe("BlogEditor", () => {
  it("fills the slug from the title and shows a live preview", async () => {
    const user = userEvent.setup();
    render(<BlogEditor initial={blank} />);
    await user.type(screen.getByLabelText("Title"), "Hello World & Co");
    expect(screen.getByLabelText(/URL slug/)).toHaveValue("hello-world-and-co");
    await user.type(
      screen.getByLabelText(/Body/),
      "## Intro{enter}{enter}Some **bold** text",
    );
    const preview = screen.getByTestId("preview");
    expect(preview.querySelector("h2")).toHaveTextContent("Intro");
    expect(preview.querySelector("strong")).toHaveTextContent("bold");
  });

  it("stops auto-filling the slug once it was edited by hand", async () => {
    const user = userEvent.setup();
    render(<BlogEditor initial={blank} />);
    await user.type(screen.getByLabelText(/URL slug/), "custom");
    await user.type(screen.getByLabelText("Title"), "Other");
    expect(screen.getByLabelText(/URL slug/)).toHaveValue("custom");
  });

  it("creates the post with POST and moves to its edit page", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        post: {
          id: "abc",
          status: "PUBLISHED",
          publishedAt: "2026-12-12T09:00:00.000Z",
        },
      }),
    });
    const user = userEvent.setup();
    render(
      <BlogEditor
        initial={{ ...blank, title: "T", slug: "t", excerpt: "E", body: "x" }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/office/admin/blog/abc"),
    );
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/admin/blog");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toMatchObject({
      status: "PUBLISHED",
      slug: "t",
    });
  });

  it("shows the server's error and uses PATCH for existing posts", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: "A post with this slug already exists." }),
    });
    const user = userEvent.setup();
    render(
      <BlogEditor initial={{ ...blank, id: "p9", slug: "t", title: "T" }} />,
    );
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      /already exists/,
    );
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/blog/p9");
    expect(fetchMock.mock.calls[0][1].method).toBe("PATCH");
  });

  it("locks the slug while the post is published", () => {
    render(
      <BlogEditor
        initial={{
          ...blank,
          id: "p9",
          slug: "t",
          status: "PUBLISHED",
          publishedAt: "2026-12-01",
        }}
      />,
    );
    expect(screen.getByLabelText(/URL slug/)).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Unpublish/ }),
    ).toBeInTheDocument();
  });
});
