"use server";

import { del } from "@vercel/blob";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { run } from "@/lib/content/action-utils";
import { EssayError, createTask, deleteTask, gradeSubmission, isStaff, maxScoreOfSubmission, submitEssay } from "@/lib/essays/service";
import { extOf, isBlobEssayUrl, isUuid, magicMatches, validateGrade, validateSubmission, validateTask } from "@/lib/essays/rules";
import { getCurrentUser } from "@/lib/session";
import type { ActionState } from "@/components/ui/action-form";

const areaOf = (v: unknown) => (v === "idare" ? "idare" : "muellim");
const text = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const values = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string").map(([k, v]) => [k, String(v)]));
const NO_LOGIN: ActionState = { error: "Əvvəlcə daxil olun." };
const NO_PERM: ActionState = { error: "Bu əməliyyat üçün icazəniz yoxdur." };

function fail(e: unknown, fd?: FormData): ActionState {
  if (e instanceof EssayError) return { error: e.message, values: fd ? values(fd) : undefined };
  throw e;
}

/**
 * The file goes browser → Vercel Blob directly (token from /api/essays/upload), so our server never saw it.
 * Before saving: the url must be ours, and the first bytes must match the extension (%PDF- or a zip header for .docx).
 */
async function verifyFile(url: string): Promise<{ size: number | null } | null> {
  if (!isBlobEssayUrl(url)) return null;
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-7" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const reader = res.body?.getReader();
    const first = reader ? (await reader.read()).value : undefined;
    await reader?.cancel().catch(() => {});
    if (!first || !magicMatches(extOf(url), first)) return null;
    const total = /\/(\d+)$/.exec(res.headers.get("content-range") ?? "");
    const len = Number(res.headers.get("content-length"));
    return { size: total ? Number(total[1]) : res.status === 200 && len > 0 ? len : null };
  } catch {
    return null;
  }
}

async function removeFiles(urls: (string | null)[]) {
  for (const u of urls) {
    if (!u || !isBlobEssayUrl(u)) continue;
    try { await del(u); } catch (e) { console.error("[essay] could not delete file", e); }
  }
}

/* ───────────── teacher / admin ───────────── */

export async function createTaskAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const area = areaOf(fd.get("area"));
  let id = "";
  const r = await run(async () => {
    const user = await getCurrentUser();
    if (!user) return NO_LOGIN;
    if (!isStaff(user)) return NO_PERM;
    const v = validateTask({ classId: text(fd, "classId"), title: text(fd, "title"), instructions: text(fd, "instructions"), maxScore: text(fd, "maxScore"), dueAt: text(fd, "dueAt") });
    if (!v.ok) return { fieldErrors: v.fieldErrors, values: values(fd) };
    try {
      id = await createTask(user, v.data);
    } catch (e) {
      return fail(e, fd);
    }
    return { ok: true };
  });
  if (!r.ok) return r;
  revalidatePath(`/${area}/esseler`);
  revalidatePath("/panel/esseler");
  redirect(`/${area}/esseler/${id}`);
}

export async function deleteTaskAction(areaRaw: string, id: string): Promise<{ ok?: boolean; error?: string } | void> {
  const area = areaOf(areaRaw);
  const r = await run(async () => {
    const user = await getCurrentUser();
    if (!user) return NO_LOGIN;
    if (!isStaff(user) || !isUuid(id)) return NO_PERM;
    try {
      await removeFiles(await deleteTask(user, id));
    } catch (e) {
      return fail(e);
    }
    return { ok: true };
  });
  if (!r.ok) return { error: r.error };
  revalidatePath(`/${area}/esseler`);
  revalidatePath("/panel/esseler");
  redirect(`/${area}/esseler`);
}

export async function gradeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await getCurrentUser();
    if (!user) return NO_LOGIN;
    if (!isStaff(user)) return NO_PERM;
    const submissionId = text(fd, "submissionId");
    if (!isUuid(submissionId)) return { error: "Yanlış sorğu." };
    try {
      const max = await maxScoreOfSubmission(user, submissionId);
      const v = validateGrade({ score: text(fd, "score"), feedback: text(fd, "feedback") }, max);
      if (!v.ok) return { fieldErrors: v.fieldErrors, values: values(fd) };
      await gradeSubmission(user, submissionId, v.score, v.feedback);
    } catch (e) {
      return fail(e, fd);
    }
    const taskId = text(fd, "taskId");
    if (isUuid(taskId)) revalidatePath(`/${areaOf(fd.get("area"))}/esseler/${taskId}`);
    revalidatePath("/panel/esseler");
    return { ok: true, message: "Qiymət saxlanıldı, şagirdə bildiriş göndərildi." };
  });
}

/* ───────────── student ───────────── */

export async function submitEssayAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return run(async () => {
    const user = await getCurrentUser();
    if (!user) return NO_LOGIN;
    if (user.role !== "student") return { error: "Esse yalnız şagirdlər üçündür." };
    const taskId = text(fd, "taskId");
    if (!isUuid(taskId)) return { error: "Yanlış sorğu." };
    const fileUrl = text(fd, "fileUrl");
    const v = validateSubmission({ body: text(fd, "body"), hasFile: !!fileUrl || fd.get("keepFile") === "1" });
    if (!v.ok) return { fieldErrors: v.fieldErrors, values: values(fd) };
    let file: { url: string; name: string; size: number | null } | undefined;
    if (fileUrl) {
      const checked = await verifyFile(fileUrl);
      if (!checked) return { fieldErrors: { file: "Yüklənən fayl PDF/Word deyil və ya tapılmadı. Yenidən yükləyin." }, values: values(fd) };
      file = { url: fileUrl, name: text(fd, "fileName").replace(/[^\p{L}\p{N}._ -]/gu, "").trim() || `esse.${extOf(fileUrl)}`, size: checked.size };
    }
    try {
      const replaced = await submitEssay(user.id, taskId, { body: v.body, file, removeFile: fd.get("keepFile") !== "1" && !file });
      await removeFiles([replaced]);
    } catch (e) {
      return fail(e, fd);
    }
    revalidatePath(`/panel/esseler/${taskId}`);
    revalidatePath("/panel/esseler");
    return { ok: true, message: "Esse göndərildi. Müəllim yoxlayıb qiymət verəndə bildiriş alacaqsınız." };
  });
}
