import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays, Clock } from "lucide-react";
import { BlogFooter, BlogHeader } from "@/components/blog/BlogChrome";
import { CategoryBadge } from "@/components/blog/BlogCard";
import { BlogCover } from "@/components/blog/BlogCover";
import { BlogEmpty } from "@/components/blog/BlogEmpty";
import { BlogExplorer } from "@/components/blog/BlogExplorer";
import { formatPostDate, getFeaturedPost } from "@/lib/blog/posts";
import { listPublishedPosts } from "@/lib/blog/queries";
import { absoluteUrl, jsonLdString } from "@/lib/blog/seo";

export const metadata: Metadata = {
  alternates: { canonical: "/blog" },
  title: "Blog | Vectroq",
  description:
    "Practical insights on construction estimating, BOQs, CAD workflows and project planning.",
  openGraph: {
    type: "website",
    url: "/blog",
    siteName: "Vectroq",
    title: "Blog | Vectroq",
    description:
      "Practical insights on construction estimating, BOQs, CAD workflows and project planning.",
    images: [{ url: "/demo.jpg", alt: "Vectroq" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Blog | Vectroq",
    images: ["/demo.jpg"],
  },
};

// Posts live in the database, so render on request instead of at build time.
export const dynamic = "force-dynamic";

export default async function BlogPage() {
  const posts = await listPublishedPosts();
  const featured = getFeaturedPost(posts);
  const rest = posts.filter((p) => p.slug !== featured?.slug);

  return (
    <div className="flex min-h-screen flex-col bg-white dark:bg-[#050b1a]">
      <BlogHeader />
      <main className="flex-1">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdString({
              "@context": "https://schema.org",
              "@type": "Blog",
              name: "Vectroq Blog",
              url: absoluteUrl("/blog"),
              publisher: {
                "@type": "Organization",
                name: "Vectroq",
                url: absoluteUrl("/"),
              },
              blogPost: posts.map((p) => ({
                "@type": "BlogPosting",
                headline: p.title.slice(0, 110),
                url: absoluteUrl(`/blog/${p.slug}`),
                datePublished: `${p.date}T09:00:00Z`,
              })),
            }),
          }}
        />
        <section className="bg-blueprint bg-gradient-to-b from-blue-50/70 via-white to-white dark:from-[#0a1633] dark:via-[#050b1a] dark:to-[#050b1a]">
          <div className="mx-auto max-w-6xl px-4 pb-10 pt-14">
            <span className="inline-block rounded-full bg-blue-100/80 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-brand dark:bg-blue-500/10 dark:text-blue-300 dark:ring-1 dark:ring-blue-400/20">
              Vectroq Insights
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-tight tracking-tight text-brand-black sm:text-6xl dark:text-white">
              Ideas for <span className="text-brand">building smarter.</span>
            </h1>
            <p className="mt-4 max-w-xl text-lg text-stone-600 dark:text-slate-300">
              Practical insights on construction estimating, BOQs, CAD workflows
              and project planning.
            </p>
          </div>
        </section>

        <div className="mx-auto max-w-6xl px-4 pb-16">
          {!featured ? (
            <BlogEmpty />
          ) : (
            <>
              <article className="group relative grid overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm transition hover:border-brand/40 md:grid-cols-[1fr_1fr] dark:border-white/10 dark:bg-white/5">
                <BlogCover
                  seed={featured.slug}
                  cover={featured.cover}
                  className="min-h-48 md:min-h-64"
                />
                <div className="flex flex-col p-6 sm:p-8">
                  <span className="w-fit rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                    Featured
                  </span>
                  <h2 className="mt-3 text-2xl font-extrabold text-brand-black sm:text-3xl dark:text-white">
                    <Link
                      href={`/blog/${featured.slug}`}
                      className="after:absolute after:inset-0"
                    >
                      {featured.title}
                    </Link>
                  </h2>
                  <p className="mt-3 text-stone-600 dark:text-slate-300">
                    {featured.excerpt}
                  </p>
                  <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 pt-6 text-sm text-stone-500 dark:text-slate-400">
                    <CategoryBadge category={featured.category} />
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="size-4" />
                      {formatPostDate(featured.date)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-4" />
                      {featured.readMinutes} min read
                    </span>
                    <span className="ml-auto inline-flex items-center gap-1 font-semibold text-brand dark:text-blue-400">
                      Read article <ArrowRight className="size-4" />
                    </span>
                  </div>
                </div>
              </article>

              {rest.length > 0 && (
                <>
                  <div className="mt-12 flex items-end justify-between">
                    <h2 className="text-2xl font-extrabold text-brand-black dark:text-white">
                      Latest articles
                    </h2>
                    <Link
                      href="/blog/all"
                      className="inline-flex items-center gap-1 text-sm font-semibold text-brand dark:text-blue-400"
                    >
                      View all <ArrowRight className="size-4" />
                    </Link>
                  </div>
                  <div className="mt-6">
                    <BlogExplorer posts={rest} pageSize={6} />
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </main>
      <BlogFooter />
    </div>
  );
}
