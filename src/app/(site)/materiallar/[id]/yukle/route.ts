import { NextResponse } from "next/server";
import { canDownload, isUuid } from "@/lib/materials/rules";
import { countDownload, getForDownload } from "@/lib/materials/service";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * The only way to reach a material file. The stored url is never rendered into any page; this route checks the
 * visibility first (class-only materials are for members of the selected classes; members-only files need a signed-in user), counts the download and redirects to the file.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const noStore = { "Cache-Control": "no-store" };
  if (!isUuid(id)) return new NextResponse("Tapılmadı", { status: 404, headers: noStore });
  const user = await getCurrentUser();
  const m = await getForDownload(id, user ? { id: user.id, role: user.role } : null);
  const toLogin = () => {
    const url = new URL("/giris", req.url);
    url.searchParams.set("next", "/materiallar");
    return NextResponse.redirect(url, { status: 303, headers: noStore });
  };
  if (m.status === "login") return toLogin();
  if (m.status === "missing") return new NextResponse("Tapılmadı", { status: 404, headers: noStore });
  if (!canDownload(m.access, !!user)) return toLogin();
  await countDownload(id);
  return NextResponse.redirect(m.fileUrl, { status: 302, headers: noStore });
}
