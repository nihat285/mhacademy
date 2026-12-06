import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { ESSAY_MIMES, MAX_FILE_BYTES } from "@/lib/essays/rules";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Token route for the browser → Vercel Blob upload of an essay file.
 * Only signed-in students may get a token; folder `essays/`, PDF or DOCX, at most 10 MB.
 * The server action re-checks the url and the first bytes before anything is saved.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "student") return NextResponse.json({ error: "İcazə yoxdur." }, { status: 403 });
  let body: HandleUploadBody;
  try {
    body = (await req.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json({ error: "Yanlış sorğu." }, { status: 400 });
  }
  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!/^essays\/[A-Za-z0-9._-]{1,120}\.(pdf|docx)$/.test(pathname)) throw new Error("Yalnız PDF və ya Word (.docx) faylı qəbul olunur.");
        return { allowedContentTypes: ESSAY_MIMES, maximumSizeInBytes: MAX_FILE_BYTES, addRandomSuffix: true };
      },
    });
    return NextResponse.json(json);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Yükləmə alınmadı." }, { status: 400 });
  }
}
