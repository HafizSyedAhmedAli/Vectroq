import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@vectroq/db";
import { guard } from "@/lib/auth/guard";
import { denyUnlessPlatformAdmin } from "@/lib/auth/platform-admin";
import { parsePostInput } from "@/lib/blog/validate";

// Platform-admin only. Blog posts are platform content, not tenant data.

export async function GET() {
  const g = await guard("OWNER");
  if (!g.ok) return g.res;
  const denied = denyUnlessPlatformAdmin(g.auth);
  if (denied) return denied;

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
      updatedAt: true,
    },
  });
  return NextResponse.json({ posts });
}

export async function POST(req: NextRequest) {
  const g = await guard("OWNER");
  if (!g.ok) return g.res;
  const denied = denyUnlessPlatformAdmin(g.auth);
  if (denied) return denied;

  const parsed = parsePostInput(await req.json().catch(() => null), false);
  if (!parsed.ok)
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  const d = parsed.data;
  const status = d.status ?? "DRAFT";
  const email = g.auth.user.email;

  try {
    const post = await prisma.$transaction(async (tx) => {
      if (d.featured)
        await tx.blogPost.updateMany({ data: { featured: false } });
      return tx.blogPost.create({
        data: {
          slug: d.slug!,
          title: d.title!,
          excerpt: d.excerpt!,
          category: d.category!,
          body: d.body!,
          readMinutes: d.readMinutes!,
          coverUrl: d.coverUrl ?? null,
          featured: d.featured ?? false,
          status,
          publishedAt:
            d.publishedAt ?? (status === "PUBLISHED" ? new Date() : null),
          createdBy: email,
          updatedBy: email,
        },
      });
    });
    return NextResponse.json({ post }, { status: 201 });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002")
      return NextResponse.json(
        { error: "A post with this slug already exists." },
        { status: 409 },
      );
    throw e;
  }
}
