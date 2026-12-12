import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));
vi.mock("@/lib/org", () => ({ requirePage: vi.fn() }));
vi.mock("@vectroq/db", () => ({
  prisma: { blogPost: { findMany: vi.fn(), findUnique: vi.fn() } },
}));

import { prisma } from "@vectroq/db";
import { requirePage } from "@/lib/org";
import ListPage from "./page";
import EditPage from "./[id]/page";

const as = (email: string) =>
  (requirePage as any).mockResolvedValue({ user: { email } });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.PLATFORM_ADMIN_EMAILS = "boss@x.co";
});

describe("blog admin pages", () => {
  it("are 404 for everyone except platform admins", async () => {
    as("owner@company.co");
    await expect(ListPage()).rejects.toThrow("NOT_FOUND");
    await expect(
      EditPage({ params: Promise.resolve({ id: "new" }) }),
    ).rejects.toThrow("NOT_FOUND");
    expect(prisma.blogPost.findMany).not.toHaveBeenCalled();
  });

  it("list shows drafts and published posts to an admin", async () => {
    as("boss@x.co");
    (prisma.blogPost.findMany as any).mockResolvedValue([
      {
        id: "1",
        slug: "a",
        title: "Alpha",
        category: "Construction",
        status: "PUBLISHED",
        publishedAt: new Date("2026-12-09T09:00:00Z"),
        featured: true,
      },
      {
        id: "2",
        slug: "b",
        title: "Beta",
        category: "CAD & 3D",
        status: "DRAFT",
        publishedAt: null,
        featured: false,
      },
    ]);
    render(await ListPage());
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Published")).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /New post/ })).toHaveAttribute(
      "href",
      "/office/admin/blog/new",
    );
  });

  it("edit page 404s for an unknown id", async () => {
    as("boss@x.co");
    (prisma.blogPost.findUnique as any).mockResolvedValue(null);
    await expect(
      EditPage({ params: Promise.resolve({ id: "missing" }) }),
    ).rejects.toThrow("NOT_FOUND");
  });
});
