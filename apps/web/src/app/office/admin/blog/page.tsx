import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Plus } from "lucide-react";
import { prisma } from "@vectroq/db";
import { isPlatformAdmin } from "@/lib/auth/platform-admin";
import { requirePage } from "@/lib/org";

export const dynamic = "force-dynamic";

const badge = (p: { status: string; publishedAt: Date | null }) =>
  p.status !== "PUBLISHED"
    ? { text: "Draft", cls: "bg-stone-100 text-stone-600" }
    : p.publishedAt && p.publishedAt > new Date()
      ? { text: "Scheduled", cls: "bg-amber-50 text-amber-700" }
      : { text: "Published", cls: "bg-green-50 text-green-700" };

export default async function AdminBlogListPage() {
  const { user } = await requirePage();
  if (!isPlatformAdmin(user.email)) notFound();

  const posts = await prisma.blogPost.findMany({
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      slug: true,
      title: true,
      category: true,
      status: true,
      publishedAt: true,
      featured: true,
    },
  });

  return (
    <main className="min-h-[calc(100vh-72px)] bg-gradient-to-b from-stone-50 to-white pb-16">
      <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
        <div className="flex items-center justify-between gap-3">
          <h1 className="flex items-center gap-3 text-3xl font-extrabold text-brand-black">
            <FileText className="size-7 text-brand" /> Blog posts
          </h1>
          <Link
            href="/office/admin/blog/new"
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            <Plus className="size-4" /> New post
          </Link>
        </div>

        <div className="mt-6 overflow-x-auto rounded-2xl border border-stone-200 bg-white">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-stone-50 text-left text-xs font-semibold text-stone-500">
              <tr>
                {["Title", "Category", "Status", "Date"].map((h) => (
                  <th key={h} className="px-4 py-3">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {posts.length === 0 && (
                <tr>
                  <td
                    colSpan={4}
                    className="px-4 py-8 text-center text-stone-400"
                  >
                    No posts yet.
                  </td>
                </tr>
              )}
              {posts.map((p) => (
                <tr key={p.id} className="border-t border-stone-100">
                  <td className="px-4 py-3">
                    <Link
                      href={`/office/admin/blog/${p.id}`}
                      className="font-semibold text-brand-black hover:text-brand"
                    >
                      {p.title}
                    </Link>
                    <p className="text-xs text-stone-400">
                      /blog/{p.slug}
                      {p.featured && " · featured"}
                    </p>
                  </td>
                  <td className="px-4 py-3">{p.category}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-semibold ${badge(p).cls}`}
                    >
                      {badge(p).text}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-stone-500">
                    {p.publishedAt?.toISOString().slice(0, 10) ?? "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
