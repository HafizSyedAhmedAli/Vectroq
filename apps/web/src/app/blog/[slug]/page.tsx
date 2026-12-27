import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { ArrowLeft, ArrowRight, Rocket } from "lucide-react";
import { BlogFooter, BlogHeader } from "@/components/blog/BlogChrome";
import { CategoryBadge } from "@/components/blog/BlogCard";
import { BlogCover } from "@/components/blog/BlogCover";
import { PostBody } from "@/components/blog/PostBody";
import { TableOfContents } from "@/components/blog/TableOfContents";
import { ShareSaveButtons } from "@/components/blog/ShareSaveButtons";
import {
  DEFAULT_OG_IMAGE,
  buildPostJsonLd,
  jsonLdString,
  metaDescription,
} from "@/lib/blog/seo";
import { formatPostDate, getHeadings, getRelatedPosts } from "@/lib/blog/posts";
import {
  findRedirectSlug,
  getPostForPreview,
  getPublishedPost,
  listPublishedPosts,
} from "@/lib/blog/queries";
import { getAuth } from "@/lib/auth/session";
import { isPlatformAdmin } from "@/lib/auth/platform-admin";

type Params = { slug: string };

// Posts live in the database, so render on request instead of at build time.
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const post = await getPublishedPost((await params).slug);
  if (!post)
    return { title: "Post not found | Vectroq", robots: { index: false } };
  const url = `/blog/${post.slug}`;
  const description = metaDescription(post.excerpt);
  const image = post.cover ?? DEFAULT_OG_IMAGE;
  return {
    title: `${post.title} | Vectroq`,
    description,
    authors: [{ name: post.author }],
    alternates: { canonical: url },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
      },
    },
    openGraph: {
      type: "article",
      url,
      title: post.title,
      description,
      siteName: "Vectroq",
      locale: "en_US",
      publishedTime: `${post.date}T09:00:00Z`,
      modifiedTime: post.modified,
      authors: [post.author],
      section: post.category,
      images: [{ url: image, alt: post.title }],
    },
    twitter: {
      card: "summary_large_image",
      title: post.title,
      description,
      images: [image],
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
  const { slug } = await params;
  let post = await getPublishedPost(slug);
  let preview = false;
  if (!post) {
    // Platform admins can open drafts and scheduled posts to proofread them.
    const auth = await getAuth();
    if (auth && isPlatformAdmin(auth.user.email)) {
      post = await getPostForPreview(slug);
      preview = post !== null;
    }
  }
  if (!post) {
    const to = await findRedirectSlug(slug);
    if (to) permanentRedirect(`/blog/${to}`);
    notFound();
  }

  const headings = getHeadings(post);
  const related = getRelatedPosts(post, await listPublishedPosts());

  return (
    <div className="flex min-h-screen flex-col bg-white dark:bg-[#050b1a]">
      <BlogHeader />
      {preview && (
        <div className="bg-amber-100 px-4 py-2 text-center text-sm font-semibold text-amber-900">
          Preview only. This post is not public yet.
        </div>
      )}
      <main className="flex-1">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdString(buildPostJsonLd(post)),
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
            <PostBody blocks={post.body} />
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
