import Link from "next/link";
import { ArrowRight, CalendarDays, Clock } from "lucide-react";
import { formatPostDate, type BlogPostSummary } from "@/lib/blog/posts";
import { BlogCover } from "./BlogCover";

export function CategoryBadge({ category }: { category: string }) {
  return (
    <span className="inline-block rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-brand ring-1 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-400/30">
      {category}
    </span>
  );
}

export function BlogCard({ post }: { post: BlogPostSummary }) {
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition hover:-translate-y-1 hover:border-brand/40 hover:shadow-xl hover:shadow-blue-900/10 dark:border-white/10 dark:bg-white/5 dark:hover:border-blue-400/40">
      <BlogCover
        seed={post.slug}
        cover={post.cover}
        className="aspect-[16/6] w-full"
      />
      <div className="flex flex-1 flex-col p-5">
        <CategoryBadge category={post.category} />
        <h3 className="mt-3 text-lg font-bold leading-snug text-brand-black dark:text-white">
          <Link
            href={`/blog/${post.slug}`}
            className="after:absolute after:inset-0 after:rounded-2xl"
          >
            {post.title}
          </Link>
        </h3>
        <p className="mt-2 line-clamp-2 text-sm text-stone-500 dark:text-slate-400">
          {post.excerpt}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-5 text-xs text-stone-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="size-3.5" />
            {formatPostDate(post.date)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5" />
            {post.readMinutes} min read
          </span>
          <span className="ml-auto inline-flex items-center gap-1 text-sm font-semibold text-brand dark:text-blue-400">
            Read article
            <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-1" />
          </span>
        </div>
      </div>
    </article>
  );
}
