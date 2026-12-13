import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { q, getAuth, redirectTo } = vi.hoisted(() => ({
  q: {
    getPublishedPost: vi.fn(),
    getPostForPreview: vi.fn(),
    findRedirectSlug: vi.fn(),
    listPublishedPosts: vi.fn(async () => []),
  },
  getAuth: vi.fn(),
  redirectTo: vi.fn(),
}));
vi.mock("@/lib/blog/queries", () => q);
vi.mock("@/lib/auth/session", () => ({ getAuth }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  permanentRedirect: (to: string) => {
    redirectTo(to);
    throw new Error("REDIRECT");
  },
}));
vi.mock("@/components/blog/BlogChrome", () => ({
  BlogHeader: () => null,
  BlogFooter: () => null,
}));
vi.mock("@/components/blog/TableOfContents", () => ({
  TableOfContents: () => null,
}));
vi.mock("@/components/blog/ShareSaveButtons", () => ({
  ShareSaveButtons: () => null,
}));

import Page, { generateMetadata } from "./page";

const post = {
  slug: "hello",
  title: "Hello post",
  excerpt: "E",
  category: "Construction",
  date: "2026-12-10",
  readMinutes: 3,
  author: "Vectroq Team",
  body: [{ type: "p", text: "Body text" }],
};
const call = (slug = "hello") => Page({ params: Promise.resolve({ slug }) });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.PLATFORM_ADMIN_EMAILS = "boss@x.co";
  getAuth.mockResolvedValue(null);
  q.getPublishedPost.mockResolvedValue(null);
  q.getPostForPreview.mockResolvedValue(null);
  q.findRedirectSlug.mockResolvedValue(null);
});

describe("/blog/[slug]", () => {
  it("renders a public post without a preview banner", async () => {
    q.getPublishedPost.mockResolvedValue(post);
    render(await call());
    expect(screen.getByText("Body text")).toBeInTheDocument();
    expect(screen.queryByText(/Preview only/)).toBeNull();
    expect(getAuth).not.toHaveBeenCalled();
  });

  it("404s for visitors on a draft, and never loads it", async () => {
    getAuth.mockResolvedValue({ user: { email: "visitor@x.co" } });
    await expect(call()).rejects.toThrow("NOT_FOUND");
    expect(q.getPostForPreview).not.toHaveBeenCalled();
  });

  it("lets a platform admin preview a draft with a banner", async () => {
    getAuth.mockResolvedValue({ user: { email: "boss@x.co" } });
    q.getPostForPreview.mockResolvedValue(post);
    render(await call());
    expect(screen.getByText(/Preview only/)).toBeInTheDocument();
  });

  it("permanently redirects an old slug to the new one", async () => {
    q.findRedirectSlug.mockResolvedValue("hello-new");
    await expect(call("hello-old")).rejects.toThrow("REDIRECT");
    expect(redirectTo).toHaveBeenCalledWith("/blog/hello-new");
  });

  it("marks missing posts noindex", async () => {
    const m = await generateMetadata({
      params: Promise.resolve({ slug: "x" }),
    });
    expect(m.robots).toEqual({ index: false });
  });
});
