import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@vectroq/db";
import { guard } from "@/lib/auth/guard";
import { denyUnlessPlatformAdmin } from "@/lib/auth/platform-admin";
import { parsePostInput } from "@/lib/blog/validate";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, { params }: Ctx) {
  const g = await guard("OWNER");
  if (!g.ok) return g.res;
  const denied = denyUnlessPlatformAdmin(g.auth);
  if (denied) return denied;

  const post = await prisma.blogPost.findUnique({
    where: { id: (await params).id },
  });
  if (!post) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ post });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
  const g = await guard("OWNER");
  if (!g.ok) return g.res;
  const denied = denyUnlessPlatformAdmin(g.auth);
  if (denied) return denied;

  const id = (await params).id;
  const parsed = parsePostInput(await req.json().catch(() => null), true);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const d = parsed.data;

  const existing = await prisma.blogPost.findUnique({ where: { id } });
  if (!existing)
    return NextResponse.json({ error: "Not found." }, { status: 404 });

  // Changing the URL of a live post would break links and Google results.
  if (d.slug && d.slug !== existing.slug && existing.status === "PUBLISHED")
    return NextResponse.json(
      { error: "A published post's slug can't change. Unpublish it first." },
      { status: 400 },
    );

  const status = d.status ?? existing.status;
  const publishedAt =
    d.publishedAt !== undefined
      ? d.publishedAt
      : status === "PUBLISHED" && !existing.publishedAt
        ? new Date()
        : existing.publishedAt;
  if (status === "PUBLISHED" && !publishedAt)
    return NextResponse.json(
      { error: "Published posts need a publish date." },
      { status: 400 },
    );

  try {
    const post = await prisma.$transaction(async (tx) => {
      if (d.featured)
        await tx.blogPost.updateMany({
          where: { id: { not: id } },
          data: { featured: false },
        });
      // A post that was ever live keeps answering on its old URL.
      if (d.slug && d.slug !== existing.slug) {
        await tx.blogSlugRedirect.deleteMany({ where: { fromSlug: d.slug } });
        if (existing.publishedAt)
          await tx.blogSlugRedirect.upsert({
            where: { fromSlug: existing.slug },
            create: { fromSlug: existing.slug, postId: id },
            update: { postId: id },
          });
      }
      return tx.blogPost.update({
        where: { id },
        data: { ...d, status, publishedAt, updatedBy: g.auth.user.email },
      });
    });
    return NextResponse.json({ post });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002")
      return NextResponse.json(
        { error: "A post with this slug already exists." },
        { status: 409 },
      );
    throw e;
  }
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  const g = await guard("OWNER");
  if (!g.ok) return g.res;
  const denied = denyUnlessPlatformAdmin(g.auth);
  if (denied) return denied;

  try {
    await prisma.blogPost.delete({ where: { id: (await params).id } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2025")
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    throw e;
  }
  return NextResponse.json({ ok: true });
}
