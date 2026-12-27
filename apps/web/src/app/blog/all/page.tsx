import type { Metadata } from "next";
import { BlogFooter, BlogHeader } from "@/components/blog/BlogChrome";
import { BlogEmpty } from "@/components/blog/BlogEmpty";
import { BlogExplorer } from "@/components/blog/BlogExplorer";
import { listPublishedPosts } from "@/lib/blog/queries";

export const metadata: Metadata = {
  alternates: { canonical: "/blog/all" },
  title: "All Blogs | Vectroq",
  description:
    "Explore our latest articles, tips and insights on construction estimation, BOQs and more.",
  openGraph: {
    type: "website",
    url: "/blog/all",
    siteName: "Vectroq",
    title: "All Blogs | Vectroq",
    images: [{ url: "/demo.jpg", alt: "Vectroq" }],
  },
};

export const dynamic = "force-dynamic";

export default async function AllBlogsPage() {
  const posts = await listPublishedPosts();
  return (
    <div className="flex min-h-screen flex-col bg-white dark:bg-[#050b1a]">
      <BlogHeader />
      <main className="flex-1">
        <section className="bg-blueprint bg-gradient-to-b from-blue-50/70 via-white to-white dark:from-[#0a1633] dark:via-[#050b1a] dark:to-[#050b1a]">
          <div className="mx-auto max-w-6xl px-4 pb-10 pt-14">
            <span className="inline-block rounded-full bg-blue-100/80 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-brand dark:bg-blue-500/10 dark:text-blue-300 dark:ring-1 dark:ring-blue-400/20">
              Blogs
            </span>
            <h1 className="mt-5 text-5xl font-extrabold tracking-tight text-brand-black sm:text-6xl dark:text-white">
              All <span className="text-brand">Blogs</span>
            </h1>
            <p className="mt-4 max-w-xl text-lg text-stone-600 dark:text-slate-300">
              Explore our latest articles, tips and insights on construction
              estimation, BOQs, and more.
            </p>
          </div>
        </section>
        <div className="mx-auto max-w-6xl px-4 pb-16">
          {posts.length === 0 ? (
            <BlogEmpty />
          ) : (
            <BlogExplorer posts={posts} pageSize={9} />
          )}
        </div>
      </main>
      <BlogFooter />
    </div>
  );
}
