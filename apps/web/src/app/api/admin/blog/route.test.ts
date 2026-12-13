// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db, guardMock } = vi.hoisted(() => {
  const blogPost = {
    findMany: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
  };
  const blogSlugRedirect = { deleteMany: vi.fn(), upsert: vi.fn() };
  const prisma = {
    blogPost,
    blogSlugRedirect,
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) =>
      fn({ blogPost, blogSlugRedirect }),
    ),
  };
  return { db: prisma, guardMock: vi.fn() };
});
vi.mock("@vectroq/db", () => ({ prisma: db }));
vi.mock("@/lib/auth/guard", () => ({ guard: guardMock }));
vi.mock("@vercel/blob", () => ({
  put: vi.fn(async () => ({ url: "https://blob.example/cover.png" })),
}));
vi.mock("@/lib/upload-guard", () => ({
  checkFileContent: vi.fn(async () => null),
}));

import { NextResponse } from "next/server";
import { GET, POST } from "./route";
import { DELETE, GET as GET_ONE, PATCH } from "./[id]/route";
import { POST as UPLOAD } from "./cover/route";

const as = (email: string) =>
  guardMock.mockResolvedValue({
    ok: true,
    auth: { user: { email }, role: "OWNER", org: { id: "o1" } },
  });
const json = (body: unknown, method = "POST") =>
  new Request("http://x/api/admin/blog", {
    method,
    body: JSON.stringify(body),
  }) as never;
const ctx = (id = "p1") => ({ params: Promise.resolve({ id }) });
const valid = {
  title: "T",
  slug: "t",
  excerpt: "E",
  category: "Construction",
  body: "## A\n\ntext",
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.PLATFORM_ADMIN_EMAILS = "boss@x.co";
  as("boss@x.co");
});

describe("access control", () => {
  it("passes the guard's response through when signed out or not an owner", async () => {
    guardMock.mockResolvedValue({
      ok: false,
      res: NextResponse.json({ error: "Sign in required." }, { status: 401 }),
    });
    expect((await GET()).status).toBe(401);
    expect((await POST(json(valid))).status).toBe(401);
  });

  it("returns 404 to owners who are not platform admins, on every route", async () => {
    as("owner@company.co");
    expect((await GET()).status).toBe(404);
    expect((await POST(json(valid))).status).toBe(404);
    expect((await GET_ONE({} as never, ctx())).status).toBe(404);
    expect((await PATCH(json({}, "PATCH"), ctx())).status).toBe(404);
    expect((await DELETE({} as never, ctx())).status).toBe(404);
    expect(
      (await UPLOAD({ formData: async () => new FormData() } as never)).status,
    ).toBe(404);
    expect(db.blogPost.create).not.toHaveBeenCalled();
    expect(db.blogPost.delete).not.toHaveBeenCalled();
  });
});

describe("POST /api/admin/blog", () => {
  it("creates a draft with no publish date and records the author", async () => {
    db.blogPost.create.mockResolvedValue({ id: "p1" });
    const res = await POST(json(valid));
    expect(res.status).toBe(201);
    const data = db.blogPost.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      status: "DRAFT",
      publishedAt: null,
      createdBy: "boss@x.co",
      readMinutes: 1,
    });
  });

  it("publishing sets the date to now and featuring clears the old featured post", async () => {
    db.blogPost.create.mockResolvedValue({ id: "p1" });
    await POST(json({ ...valid, status: "PUBLISHED", featured: true }));
    expect(db.blogPost.create.mock.calls[0][0].data.publishedAt).toBeInstanceOf(
      Date,
    );
    expect(db.blogPost.updateMany).toHaveBeenCalledWith({
      data: { featured: false },
    });
  });

  it("400 on invalid input, 409 on duplicate slug", async () => {
    expect((await POST(json({ ...valid, slug: "Bad Slug" }))).status).toBe(400);
    expect((await POST(json("nope"))).status).toBe(400);
    db.blogPost.create.mockRejectedValue({ code: "P2002" });
    expect((await POST(json(valid))).status).toBe(409);
  });
});

describe("PATCH /api/admin/blog/[id]", () => {
  const existing = {
    id: "p1",
    slug: "t",
    status: "DRAFT",
    publishedAt: null,
  };

  it("404 when the post does not exist", async () => {
    db.blogPost.findUnique.mockResolvedValue(null);
    expect((await PATCH(json({ title: "x" }, "PATCH"), ctx())).status).toBe(
      404,
    );
  });

  it("publishing a draft stamps a publish date and the editor", async () => {
    db.blogPost.findUnique.mockResolvedValue(existing);
    db.blogPost.update.mockResolvedValue({ id: "p1" });
    const res = await PATCH(json({ status: "PUBLISHED" }, "PATCH"), ctx());
    expect(res.status).toBe(200);
    const data = db.blogPost.update.mock.calls[0][0].data;
    expect(data.status).toBe("PUBLISHED");
    expect(data.publishedAt).toBeInstanceOf(Date);
    expect(data.updatedBy).toBe("boss@x.co");
  });

  it("refuses to change the slug of a published post", async () => {
    db.blogPost.findUnique.mockResolvedValue({
      ...existing,
      status: "PUBLISHED",
      publishedAt: new Date(),
    });
    const res = await PATCH(json({ slug: "new-slug" }, "PATCH"), ctx());
    expect(res.status).toBe(400);
    expect(db.blogPost.update).not.toHaveBeenCalled();
  });

  it("featuring one post un-features all the others", async () => {
    db.blogPost.findUnique.mockResolvedValue(existing);
    db.blogPost.update.mockResolvedValue({ id: "p1" });
    await PATCH(json({ featured: true }, "PATCH"), ctx());
    expect(db.blogPost.updateMany).toHaveBeenCalledWith({
      where: { id: { not: "p1" } },
      data: { featured: false },
    });
  });
});

describe("slug changes", () => {
  it("records a redirect from the old slug when a once-live post is renamed", async () => {
    db.blogPost.findUnique.mockResolvedValue({
      id: "p1",
      slug: "old",
      status: "DRAFT", // unpublished again, so renaming is allowed
      publishedAt: new Date("2026-12-01"),
    });
    db.blogPost.update.mockResolvedValue({ id: "p1" });
    const res = await PATCH(json({ slug: "new-name" }, "PATCH"), ctx());
    expect(res.status).toBe(200);
    expect(db.blogSlugRedirect.deleteMany).toHaveBeenCalledWith({
      where: { fromSlug: "new-name" },
    });
    expect(db.blogSlugRedirect.upsert).toHaveBeenCalledWith({
      where: { fromSlug: "old" },
      create: { fromSlug: "old", postId: "p1" },
      update: { postId: "p1" },
    });
  });

  it("does not record a redirect for a post that was never live", async () => {
    db.blogPost.findUnique.mockResolvedValue({
      id: "p1",
      slug: "old",
      status: "DRAFT",
      publishedAt: null,
    });
    db.blogPost.update.mockResolvedValue({ id: "p1" });
    await PATCH(json({ slug: "new-name" }, "PATCH"), ctx());
    expect(db.blogSlugRedirect.upsert).not.toHaveBeenCalled();
  });
});

describe("DELETE and cover upload", () => {
  it("deletes, and 404s for a missing post", async () => {
    db.blogPost.delete.mockResolvedValueOnce({});
    expect((await DELETE({} as never, ctx())).status).toBe(200);
    db.blogPost.delete.mockRejectedValueOnce({ code: "P2025" });
    expect((await DELETE({} as never, ctx())).status).toBe(404);
  });

  const upload = (file: File | null) => {
    const fd = new FormData();
    if (file) fd.set("file", file);
    return UPLOAD({ formData: async () => fd } as never);
  };

  it("accepts a PNG and returns its URL", async () => {
    const res = await upload(
      new File([new Uint8Array(10)], "a.png", { type: "image/png" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://blob.example/cover.png" });
  });

  it("rejects missing, wrong-type and oversized files", async () => {
    expect((await upload(null)).status).toBe(400);
    expect(
      (await upload(new File(["x"], "a.svg", { type: "image/svg+xml" })))
        .status,
    ).toBe(400);
    const big = new File([new Uint8Array(2 * 1024 * 1024 + 1)], "a.png", {
      type: "image/png",
    });
    expect((await upload(big)).status).toBe(400);
  });
});
