"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import {
  BLOG_CATEGORIES,
  filterPosts,
  type BlogCategory,
  type BlogPostSummary,
} from "@/lib/blog/posts";
import { BlogCard } from "./BlogCard";

type Props = {
  posts: BlogPostSummary[];
  pageSize?: number;
};

export function BlogExplorer({ posts, pageSize = 6 }: Props) {
  const [category, setCategory] = useState<BlogCategory | "All">("All");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const filtered = useMemo(
    () => filterPosts(posts, category, query),
    [posts, category, query],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);

  const chip = (active: boolean) =>
    `whitespace-nowrap rounded-full border px-4 py-2 text-sm font-medium transition ${
      active
        ? "border-brand bg-brand text-white shadow-lg shadow-brand/25"
        : "border-stone-200 bg-white text-stone-700 hover:border-brand/40 dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:border-white/40"
    }`;

  return (
    <div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
        <label className="relative block lg:w-72">
          <span className="sr-only">Search articles</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-stone-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search articles..."
            className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pl-10 pr-3 text-sm text-brand-black outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20 dark:border-white/15 dark:bg-white/5 dark:text-white"
          />
        </label>
        <div
          role="group"
          aria-label="Filter by category"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0"
        >
          {(["All", ...BLOG_CATEGORIES] as const).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={category === c}
              onClick={() => {
                setCategory(c);
                setPage(1);
              }}
              className={chip(category === c)}
            >
              {c === "All" ? "All articles" : c}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="mt-10 rounded-2xl border border-dashed border-stone-300 p-10 text-center text-stone-500 dark:border-white/15 dark:text-slate-400">
          No articles match your search.
        </p>
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-2 xl:grid-cols-3">
          {visible.map((p) => (
            <BlogCard key={p.slug} post={p} />
          ))}
        </div>
      )}

      {pages > 1 && (
        <nav
          aria-label="Pagination"
          className="mt-8 flex items-center justify-center gap-2"
        >
          <button
            type="button"
            aria-label="Previous page"
            disabled={current === 1}
            onClick={() => setPage(current - 1)}
            className="grid size-9 place-items-center rounded-lg border border-stone-200 text-stone-600 disabled:opacity-40 dark:border-white/15 dark:text-slate-300"
          >
            <ChevronLeft className="size-4" />
          </button>
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              type="button"
              aria-label={`Page ${n}`}
              aria-current={n === current ? "page" : undefined}
              onClick={() => setPage(n)}
              className={`grid size-9 place-items-center rounded-lg text-sm font-semibold ${
                n === current
                  ? "bg-brand text-white"
                  : "border border-stone-200 text-stone-700 dark:border-white/15 dark:text-slate-300"
              }`}
            >
              {n}
            </button>
          ))}
          <button
            type="button"
            aria-label="Next page"
            disabled={current === pages}
            onClick={() => setPage(current + 1)}
            className="grid size-9 place-items-center rounded-lg border border-stone-200 text-stone-600 disabled:opacity-40 dark:border-white/15 dark:text-slate-300"
          >
            <ChevronRight className="size-4" />
          </button>
        </nav>
      )}
    </div>
  );
}
