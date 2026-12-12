import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Rocket } from "lucide-react";
import { BlogFooter, BlogHeader } from "@/components/blog/BlogChrome";
import { CategoryBadge } from "@/components/blog/BlogCard";
import { BlogCover } from "@/components/blog/BlogCover";
import { Inline } from "@/components/blog/Inline";
import { TableOfContents } from "@/components/blog/TableOfContents";
import { ShareSaveButtons } from "@/components/blog/ShareSaveButtons";
import { SITE_URL } from "@/lib/site";
import { formatPostDate, getHeadings, getRelatedPosts } from "@/lib/blog/posts";
import { getPublishedPost, listPublishedPosts } from "@/lib/blog/queries";

type Params = { slug: string };

// Posts live in the database, so render on request instead of at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const post = await getPublishedPost((await params).slug);
  if (!post) return { title: "Post not found | Vectroq" };
  const url = `/blog/${post.slug}`;
  return {
    title: `${post.title} | Vectroq`,
    description: post.excerpt,
    alternates: { canonical: url },
    openGraph: {
      type: "article",
      url,
      title: post.title,
      description: post.excerpt,
      siteName: "Vectroq",
      publishedTime: post.date,
      images: post.cover ? [post.cover] : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description: post.excerpt,
    },
  };
}

const panel =
  "rounded-2xl border border-stone-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-white/5";

export default async function BlogPostPage({
  params,
}: {
  params: Promise<Params>;
}) {
  const post = await getPublishedPost((await params).slug);
  if (!post) notFound();

  const headings = getHeadings(post);
  const related = getRelatedPosts(post, await listPublishedPosts());

  return (
    <div className="flex min-h-screen flex-col bg-white dark:bg-[#050b1a]">
      <BlogHeader />
      <main className="flex-1">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Article",
              headline: post.title,
              description: post.excerpt,
              datePublished: post.date,
              author: { "@type": "Organization", name: "Vectroq" },
              image: post.cover ? [`${SITE_URL}${post.cover}`] : undefined,
            }).replace(/</g, "\\u003c"),
          }}
        />
        <section className="bg-blueprint bg-gradient-to-b from-blue-50/70 via-white to-white dark:from-[#0a1633] dark:via-[#050b1a] dark:to-[#050b1a]">
          <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-12 pt-10 lg:grid-cols-2">
            <div>
              <Link
                href="/blog/all"
                className="inline-flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-1.5 text-sm text-stone-700 hover:border-brand/40 dark:border-white/15 dark:text-slate-200"
              >
                <ArrowLeft className="size-4" /> Back to Blogs
              </Link>
              <div className="mt-6">
                <CategoryBadge category={post.category} />
              </div>
              <h1 className="mt-4 text-4xl font-extrabold leading-tight tracking-tight text-brand-black sm:text-5xl dark:text-white">
                {post.title}
              </h1>
              <p className="mt-4 text-lg text-stone-600 dark:text-slate-300">
                {post.excerpt}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-3 text-sm text-stone-600 dark:text-slate-300">
                  <span className="grid size-10 place-items-center rounded-full bg-brand text-sm font-bold text-white">
                    {post.author.charAt(0)}
                  </span>
                  <span>
                    {post.author}
                    <span className="block text-xs text-stone-500 dark:text-slate-400">
                      {formatPostDate(post.date)} · {post.readMinutes} min read
                    </span>
                  </span>
                </div>
                <ShareSaveButtons slug={post.slug} title={post.title} />
              </div>
            </div>
            <BlogCover
              seed={post.slug}
              cover={post.cover}
              className="aspect-[16/10] rounded-2xl border border-stone-200 dark:border-white/10"
            />
          </div>
        </section>

        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 lg:grid-cols-[1fr_20rem]">
          <article className="min-w-0">
            {post.body.map((b, i) => {
              switch (b.type) {
                case "h2":
                  return (
                    <h2
                      key={i}
                      id={b.id}
                      className="mt-10 scroll-mt-24 border-l-4 border-brand pl-3 text-2xl font-extrabold text-brand-black dark:text-white"
                    >
                      {b.text}
                    </h2>
                  );
                case "h3":
                  return (
                    <h3
                      key={i}
                      className="mt-8 text-xl font-bold text-brand-black dark:text-white"
                    >
                      {b.text}
                    </h3>
                  );
                case "table":
                  return (
                    <div
                      key={i}
                      className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 dark:border-white/10"
                    >
                      <table className="w-full min-w-[420px] text-sm">
                        <thead className="bg-stone-50 text-left text-xs font-semibold text-stone-500 dark:bg-white/5 dark:text-slate-400">
                          <tr>
                            {b.headers.map((h) => (
                              <th
                                key={h}
                                className={`px-4 py-3 ${b.align?.[b.headers.indexOf(h)] === "right" ? "text-right" : ""}`}
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {b.rows.map((row, r) => (
                            <tr
                              key={r}
                              className="border-t border-stone-100 text-stone-700 dark:border-white/10 dark:text-slate-200"
                            >
                              {row.map((cell, c) => (
                                <td
                                  key={c}
                                  className={`px-4 py-3 ${b.align?.[c] === "right" ? "text-right" : ""}`}
                                >
                                  <Inline text={cell} />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                case "callout":
                  return (
                    <div
                      key={i}
                      className="mt-6 rounded-2xl border border-blue-200 bg-blue-50/60 p-5 dark:border-blue-400/20 dark:bg-blue-500/10"
                    >
                      <p className="font-bold text-brand-black dark:text-white">
                        {b.title}
                      </p>
                      <p className="mt-1 text-stone-600 dark:text-slate-300">
                        {b.text}
                      </p>
                    </div>
                  );
                case "ul":
                  return (
                    <ul
                      key={i}
                      className="mt-4 list-disc space-y-2 pl-6 text-stone-600 dark:text-slate-300"
                    >
                      {b.items.map((it) => (
                        <li key={it}>
                          <Inline text={it} />
                        </li>
                      ))}
                    </ul>
                  );
                case "ol":
                  return (
                    <ol
                      key={i}
                      className="mt-4 list-decimal space-y-2 pl-6 text-stone-600 dark:text-slate-300"
                    >
                      {b.items.map((it) => (
                        <li key={it}>
                          <Inline text={it} />
                        </li>
                      ))}
                    </ol>
                  );
                case "checklist":
                  return (
                    <ul
                      key={i}
                      className="mt-4 space-y-3 text-stone-600 dark:text-slate-300"
                    >
                      {b.items.map((it) => (
                        <li key={it} className="flex items-start gap-3">
                          <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md border border-brand/40 text-brand dark:border-blue-400/40 dark:text-blue-300">
                            <Check className="size-3.5" />
                          </span>
                          <span>
                            <Inline text={it} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  );
                case "formula":
                  return (
                    <p
                      key={i}
                      className="mt-5 rounded-xl border border-blue-200 bg-blue-50/60 px-5 py-3 font-semibold text-brand-black dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-white"
                    >
                      {b.text}
                    </p>
                  );
                case "cta":
                  return (
                    <div
                      key={i}
                      className="mt-12 flex flex-col items-start gap-4 rounded-2xl border border-blue-200 bg-blue-50/60 p-6 sm:flex-row sm:items-center dark:border-blue-400/20 dark:bg-blue-500/10"
                    >
                      <Rocket className="size-10 shrink-0 text-brand dark:text-blue-300" />
                      <div className="flex-1">
                        <p className="text-lg font-bold text-brand-black dark:text-white">
                          {b.title}
                        </p>
                        <p className="text-sm text-stone-600 dark:text-slate-300">
                          {b.text}
                        </p>
                      </div>
                      <Link
                        href="/demo"
                        className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-brand/25 hover:bg-brand-dark"
                      >
                        Start the Demo <ArrowRight className="size-4" />
                      </Link>
                    </div>
                  );
                default:
                  return (
                    <p
                      key={i}
                      className="mt-4 text-lg leading-relaxed text-stone-600 dark:text-slate-300"
                    >
                      <Inline text={b.text} />
                    </p>
                  );
              }
            })}
            {!post.body.some((b) => b.type === "cta") && (
              <div className="mt-12 flex flex-col items-start gap-4 rounded-2xl border border-blue-200 bg-blue-50/60 p-6 sm:flex-row sm:items-center dark:border-blue-400/20 dark:bg-blue-500/10">
                <Rocket className="size-10 shrink-0 text-brand dark:text-blue-300" />
                <div className="flex-1">
                  <p className="text-lg font-bold text-brand-black dark:text-white">
                    Ready to try it yourself?
                  </p>
                  <p className="text-sm text-stone-600 dark:text-slate-300">
                    Upload a DXF plan and see the power of Vectroq in action.
                  </p>
                </div>
                <Link
                  href="/demo"
                  className="inline-flex items-center gap-2 whitespace-nowrap rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-brand/25 hover:bg-brand-dark"
                >
                  Start the Demo <ArrowRight className="size-4" />
                </Link>
              </div>
            )}
          </article>

          <aside className="space-y-6 lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:self-start lg:overflow-y-auto">
            {headings.length > 0 && <TableOfContents headings={headings} />}
            <section aria-label="Related articles" className={panel}>
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-brand-black dark:text-white">
                  Related Articles
                </h2>
                <Link
                  href="/blog/all"
                  className="inline-flex items-center gap-1 text-sm font-semibold text-brand dark:text-blue-400"
                >
                  View all <ArrowRight className="size-3.5" />
                </Link>
              </div>
              <ul className="mt-4 divide-y divide-stone-100 dark:divide-white/10">
                {related.map((r) => (
                  <li key={r.slug} className="flex gap-3 py-4 first:pt-0">
                    <BlogCover
                      seed={r.slug}
                      cover={r.cover}
                      className="size-20 shrink-0 rounded-lg"
                    />
                    <div className="min-w-0">
                      <CategoryBadge category={r.category} />
                      <Link
                        href={`/blog/${r.slug}`}
                        className="mt-1 block text-sm font-semibold leading-snug text-brand-black hover:text-brand dark:text-white"
                      >
                        {r.title}
                      </Link>
                      <p className="mt-1 text-xs text-stone-500 dark:text-slate-400">
                        {formatPostDate(r.date)} · {r.readMinutes} min read
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      </main>
      <BlogFooter />
    </div>
  );
}
