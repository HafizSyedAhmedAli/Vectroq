import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@vectroq/db";
import { BlogEditor, type EditorPost } from "@/components/blog/BlogEditor";
import { isPlatformAdmin } from "@/lib/auth/platform-admin";
import { requirePage } from "@/lib/org";

export const dynamic = "force-dynamic";

const BLANK: EditorPost = {
  id: null,
  slug: "",
  title: "",
  excerpt: "",
  category: "Construction",
  status: "DRAFT",
  publishedAt: "",
  coverUrl: "",
  featured: false,
  body: "",
};

export default async function EditBlogPostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { user } = await requirePage();
  if (!isPlatformAdmin(user.email)) notFound();

  const { id } = await params;
  let initial = BLANK;
  if (id !== "new") {
    const row = await prisma.blogPost.findUnique({ where: { id } });
    if (!row) notFound();
    initial = {
      id: row.id,
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt,
      category: row.category,
      status: row.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
      publishedAt: row.publishedAt?.toISOString().slice(0, 10) ?? "",
      coverUrl: row.coverUrl ?? "",
      featured: row.featured,
      body: row.body,
    };
  }

  return (
    <main className="min-h-[calc(100vh-72px)] bg-gradient-to-b from-stone-50 to-white pb-16">
      <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
        <Link
          href="/office/admin/blog"
          className="inline-flex items-center gap-2 text-sm text-stone-600 hover:text-brand"
        >
          <ArrowLeft className="size-4" /> All posts
        </Link>
        <h1 className="mt-3 text-3xl font-extrabold text-brand-black">
          {initial.id ? "Edit post" : "New post"}
        </h1>
        <div className="mt-6">
          {/* key resets the form when switching between posts */}
          <BlogEditor key={initial.id ?? "new"} initial={initial} />
        </div>
      </div>
    </main>
  );
}
