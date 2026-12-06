import { NextResponse } from "next/server";
import { isUuid } from "@/lib/essays/rules";
import { getFileForViewer } from "@/lib/essays/service";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** The only way to reach an essay file: only its student, the task's teacher or an admin get the redirect. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const noStore = { "Cache-Control": "no-store" };
  const user = await getCurrentUser();
  if (!user || !isUuid(id)) return new NextResponse("Tapılmadı", { status: 404, headers: noStore });
  const url = await getFileForViewer(user, id);
  if (!url) return new NextResponse("Tapılmadı", { status: 404, headers: noStore });
  return NextResponse.redirect(url, { status: 302, headers: noStore });
}
