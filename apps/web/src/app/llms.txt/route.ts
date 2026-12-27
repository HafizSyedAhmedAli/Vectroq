import { listPublishedPosts } from "@/lib/blog/queries";
import { buildLlmsTxt } from "@/lib/llms";

// Lists published posts, so it is built on request (and cached by the CDN).
export const dynamic = "force-dynamic";

export async function GET() {
  // If the database is unreachable, still serve the static part.
  const posts = await listPublishedPosts().catch(() => []);
  return new Response(buildLlmsTxt(posts), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
