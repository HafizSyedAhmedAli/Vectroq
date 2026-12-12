import { describe, expect, it } from "vitest";
import { parsePostInput } from "./validate";

const ok = {
  title: " Hello ",
  slug: "hello-world",
  excerpt: "Short.",
  category: "Construction",
  body: "## A\n\ntext",
};

describe("parsePostInput", () => {
  it("accepts a full payload, trims and derives readMinutes", () => {
    const r = parsePostInput(ok, false);
    expect(r).toMatchObject({
      ok: true,
      data: { title: "Hello", slug: "hello-world", readMinutes: 1 },
    });
  });

  it("requires the core fields on create but not on update", () => {
    expect(parsePostInput({ title: "x" }, false)).toMatchObject({ ok: false });
    expect(parsePostInput({ title: "x" }, true)).toMatchObject({ ok: true });
  });

  it("rejects non-objects", () => {
    for (const v of [null, "x", 3, []])
      expect(parsePostInput(v, true)).toMatchObject({ ok: false });
  });

  it("rejects bad slugs, including reserved ones", () => {
    for (const slug of ["Hello", "a b", "a--b", "-a", "all", "new", "x/y", ""])
      expect(parsePostInput({ ...ok, slug }, false)).toMatchObject({
        ok: false,
      });
  });

  it("rejects unknown categories and overlong fields", () => {
    expect(parsePostInput({ ...ok, category: "Nope" }, false).ok).toBe(false);
    expect(parsePostInput({ ...ok, title: "x".repeat(201) }, false).ok).toBe(
      false,
    );
    expect(parsePostInput({ ...ok, excerpt: "x".repeat(321) }, false).ok).toBe(
      false,
    );
    expect(parsePostInput({ ...ok, body: "  " }, false).ok).toBe(false);
  });

  it("only allows https or site-relative cover URLs", () => {
    for (const c of [
      "/blogs/a.png",
      "https://x.public.blob.vercel-storage.com/a.png",
    ])
      expect(parsePostInput({ coverUrl: c }, true).ok).toBe(true);
    for (const c of [
      "http://x.com/a.png",
      "javascript:alert(1)",
      "//evil.com/a.png",
      "data:image/png;base64,AA",
    ])
      expect(parsePostInput({ coverUrl: c }, true).ok).toBe(false);
    expect(parsePostInput({ coverUrl: "" }, true)).toMatchObject({
      ok: true,
      data: { coverUrl: null },
    });
  });

  it("validates status, featured and publishedAt", () => {
    expect(parsePostInput({ status: "LIVE" }, true).ok).toBe(false);
    expect(parsePostInput({ featured: "yes" }, true).ok).toBe(false);
    expect(parsePostInput({ publishedAt: "not a date" }, true).ok).toBe(false);
    const r = parsePostInput({ publishedAt: "2026-12-12T09:00:00Z" }, true);
    expect(r.ok && r.data.publishedAt?.toISOString()).toBe(
      "2026-12-12T09:00:00.000Z",
    );
  });

  it("ignores unknown fields such as id or createdBy", () => {
    const r = parsePostInput({ ...ok, id: "x", createdBy: "evil@x.co" }, false);
    expect(r.ok && Object.keys(r.data)).not.toContain("createdBy");
  });
});
