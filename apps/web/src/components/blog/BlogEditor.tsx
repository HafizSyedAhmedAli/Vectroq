"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, ImageUp, Loader2, Trash2 } from "lucide-react";
import { BLOG_CATEGORIES, slugify } from "@/lib/blog/posts";
import { markdownToBlocks } from "@/lib/blog/markdown";
import { PostBody } from "./PostBody";

export type EditorPost = {
  id: string | null;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  status: "DRAFT" | "PUBLISHED";
  publishedAt: string; // yyyy-mm-dd or ""
  coverUrl: string;
  featured: boolean;
  body: string;
};

const field =
  "mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-stone-100 disabled:text-stone-500";
const label =
  "block text-xs font-semibold uppercase tracking-wide text-stone-500";

const CHEATSHEET = `## Heading (shows in the table of contents)
### Smaller heading
Plain paragraph with **bold** and *italic* text.
- bullet     1. numbered     - [ ] checklist
| Item | Qty |
| --- | ---: |
| Brick | 10 |
![Caption text](https://example.com/photo.png)
**Area = Length × Width**   (formula box)
> **Tip** Callout text
:::cta Try Vectroq | Start the demo`;

export function BlogEditor({ initial }: { initial: EditorPost }) {
  const router = useRouter();
  const [p, setP] = useState<EditorPost>(initial);
  const [slugTouched, setSlugTouched] = useState(initial.id !== null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const blocks = useMemo(() => markdownToBlocks(p.body), [p.body]);
  const live = p.status === "PUBLISHED";
  const scheduled =
    live &&
    p.publishedAt !== "" &&
    p.publishedAt > new Date().toISOString().slice(0, 10);
  const set = <K extends keyof EditorPost>(k: K, v: EditorPost[K]) =>
    setP((x) => ({ ...x, [k]: v }));

  async function save(status: "DRAFT" | "PUBLISHED") {
    setBusy(status);
    setMsg(null);
    const payload = {
      title: p.title,
      slug: p.slug,
      excerpt: p.excerpt,
      category: p.category,
      body: p.body,
      coverUrl: p.coverUrl.trim() || null,
      featured: p.featured,
      status,
      publishedAt: p.publishedAt ? `${p.publishedAt}T09:00:00Z` : undefined,
    };
    const res = await fetch(
      p.id ? `/api/admin/blog/${p.id}` : "/api/admin/blog",
      {
        method: p.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setMsg({ ok: false, text: data.error ?? "Could not save." });
      return;
    }
    const saved = data.post;
    setP((x) => ({
      ...x,
      id: saved.id,
      status: saved.status,
      publishedAt: saved.publishedAt ? saved.publishedAt.slice(0, 10) : "",
    }));
    setMsg({
      ok: true,
      text:
        status === "DRAFT"
          ? "Saved as draft."
          : payload.publishedAt &&
              payload.publishedAt.slice(0, 10) >
                new Date().toISOString().slice(0, 10)
            ? "Scheduled. It goes live on that date."
            : "Published.",
    });
    if (!p.id) router.replace(`/office/admin/blog/${saved.id}`);
    else router.refresh();
  }

  async function insertImage(file: File) {
    setBusy("image");
    setMsg(null);
    const fd = new FormData();
    fd.set("file", file);
    const res = await fetch("/api/admin/blog/cover", {
      method: "POST",
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok)
      return setMsg({ ok: false, text: data.error ?? "Upload failed." });
    const alt = file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
    const md = `\n\n![${alt}](${data.url})\n\n`;
    const at = bodyRef.current?.selectionStart ?? p.body.length;
    setP((x) => ({ ...x, body: x.body.slice(0, at) + md + x.body.slice(at) }));
  }

  async function upload(file: File) {
    setBusy("upload");
    setMsg(null);
    const fd = new FormData();
    fd.set("file", file);
    const res = await fetch("/api/admin/blog/cover", {
      method: "POST",
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok)
      return setMsg({ ok: false, text: data.error ?? "Upload failed." });
    set("coverUrl", data.url);
  }

  async function remove() {
    if (!p.id || !confirm("Delete this post permanently?")) return;
    setBusy("delete");
    const res = await fetch(`/api/admin/blog/${p.id}`, { method: "DELETE" });
    setBusy(null);
    if (res.ok) router.push("/office/admin/blog");
    else setMsg({ ok: false, text: "Could not delete." });
  }

  const disabled = busy !== null;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <div>
          <label className={label} htmlFor="b-title">
            Title
          </label>
          <input
            id="b-title"
            className={field}
            value={p.title}
            maxLength={200}
            onChange={(e) => {
              set("title", e.target.value);
              if (!slugTouched) set("slug", slugify(e.target.value));
            }}
          />
        </div>
        <div>
          <label className={label} htmlFor="b-slug">
            URL slug {live && "(locked while published)"}
          </label>
          <input
            id="b-slug"
            className={field}
            value={p.slug}
            disabled={live}
            onChange={(e) => {
              setSlugTouched(true);
              set("slug", e.target.value);
            }}
          />
          <p className="mt-1 text-xs text-stone-400">/blog/{p.slug || "…"}</p>
        </div>
        <div>
          <label className={label} htmlFor="b-excerpt">
            Excerpt ({p.excerpt.length}/320)
          </label>
          <textarea
            id="b-excerpt"
            rows={3}
            className={field}
            maxLength={320}
            value={p.excerpt}
            onChange={(e) => set("excerpt", e.target.value)}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="b-cat">
              Category
            </label>
            <select
              id="b-cat"
              className={field}
              value={p.category}
              onChange={(e) => set("category", e.target.value)}
            >
              {BLOG_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={label} htmlFor="b-date">
              Publish date
            </label>
            <input
              id="b-date"
              type="date"
              className={field}
              value={p.publishedAt}
              onChange={(e) => set("publishedAt", e.target.value)}
            />
            <p className="mt-1 text-xs text-stone-400">
              Empty = today. A future date keeps it hidden until then.
            </p>
          </div>
        </div>
        <div>
          <label className={label} htmlFor="b-cover">
            Cover image
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="b-cover"
              className={`${field} mt-0`}
              placeholder="https://… or /blogs/blog-1.png"
              value={p.coverUrl}
              onChange={(e) => set("coverUrl", e.target.value)}
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              disabled={disabled}
              onClick={() => fileRef.current?.click()}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-stone-300 px-3 text-sm font-medium hover:border-brand disabled:opacity-50"
            >
              {busy === "upload" ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <ImageUp className="size-4" />
              )}
              Upload
            </button>
          </div>
          {p.coverUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={p.coverUrl}
              alt="Cover preview"
              className="mt-2 aspect-[16/6] w-full rounded-lg border border-stone-200 object-cover"
            />
          )}
        </div>
        <label className="flex items-center gap-2 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={p.featured}
            onChange={(e) => set("featured", e.target.checked)}
          />
          Feature on top of /blog (replaces the current featured post)
        </label>
        <div>
          <label className={label} htmlFor="b-body">
            Body (Markdown)
          </label>
          <textarea
            id="b-body"
            ref={bodyRef}
            rows={22}
            className={`${field} font-mono`}
            value={p.body}
            onChange={(e) => set("body", e.target.value)}
          />
          <input
            ref={imgRef}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void insertImage(f);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            disabled={disabled}
            onClick={() => imgRef.current?.click()}
            className="mt-2 inline-flex items-center gap-2 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-semibold hover:border-brand disabled:opacity-50"
          >
            {busy === "image" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ImageUp className="size-4" />
            )}
            Insert image at cursor
          </button>
          <details className="mt-2 text-xs text-stone-500">
            <summary className="cursor-pointer font-semibold">
              Formatting cheat sheet
            </summary>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-stone-50 p-3">
              {CHEATSHEET}
            </pre>
          </details>
        </div>

        {msg && (
          <p
            role="status"
            className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}
          >
            {msg.text}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={disabled}
            onClick={() => save("DRAFT")}
            className="rounded-xl border border-stone-300 px-4 py-2 text-sm font-semibold hover:border-brand disabled:opacity-50 cursor-pointer"
          >
            {live ? "Unpublish (save as draft)" : "Save draft"}
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => save("PUBLISHED")}
            className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50 cursor-pointer"
          >
            {live
              ? "Update published post"
              : p.publishedAt > new Date().toISOString().slice(0, 10)
                ? "Schedule"
                : "Publish"}
          </button>
          {p.id && (
            <a
              href={`/blog/${p.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm font-semibold text-brand"
            >
              {live && !scheduled ? "View live" : "Preview on site"}{" "}
              <ExternalLink className="size-4" />
            </a>
          )}
          {p.id && (
            <button
              type="button"
              disabled={disabled}
              onClick={remove}
              className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-red-600 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="size-4" /> Delete
            </button>
          )}
        </div>
      </div>

      <div className="min-w-0">
        <p className={label}>Live preview</p>
        <div
          data-testid="preview"
          // In the dark office theme --color-white is remapped to a navy surface, which
          // made `dark:text-white` headings navy-on-navy. Restore real white here so
          // the preview matches the public page.
          className="mt-1 rounded-2xl border border-stone-200 bg-white p-5 [--color-white:#fff] dark:bg-[#050b1a]"
        >
          <h1 className="text-3xl font-extrabold text-brand-black">
            {p.title || "Untitled"}
          </h1>
          {blocks.length === 0 ? (
            <p className="mt-4 text-stone-400">
              Start writing to see a preview.
            </p>
          ) : (
            <PostBody blocks={blocks} />
          )}
        </div>
      </div>
    </div>
  );
}
