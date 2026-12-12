import { NextRequest, NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { guard } from "@/lib/auth/guard";
import { denyUnlessPlatformAdmin } from "@/lib/auth/platform-admin";
import { checkFileContent } from "@/lib/upload-guard";

const MAX_BYTES = 2 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const g = await guard("OWNER");
  if (!g.ok) return g.res;
  const denied = denyUnlessPlatformAdmin(g.auth);
  if (denied) return denied;

  const file = (await req.formData()).get("file");
  if (!(file instanceof File))
    return NextResponse.json({ error: "Choose a file." }, { status: 400 });
  if (!["image/png", "image/jpeg"].includes(file.type))
    return NextResponse.json(
      { error: "Cover must be a PNG or JPG." },
      { status: 400 },
    );
  if (file.size === 0 || file.size > MAX_BYTES)
    return NextResponse.json(
      { error: "Cover must be under 2 MB." },
      { status: 400 },
    );
  const ext = file.type === "image/png" ? "png" : "jpg";
  const contentError = await checkFileContent(file, ext);
  if (contentError)
    return NextResponse.json({ error: contentError }, { status: 400 });

  const blob = await put(`blog-covers/cover.${ext}`, file, {
    access: "public", // blog images are public
    addRandomSuffix: true,
  });
  return NextResponse.json({ url: blob.url });
}
