"use client";

import { upload } from "@vercel/blob/client";
import { useState } from "react";
import { createTaskAction, gradeAction, submitEssayAction } from "@/app/actions/essays";
import { CField, CForm, CSelect, CTextArea, FieldError } from "@/components/content/form-kit";
import { SubmitButton } from "@/components/ui/action-form";
import { MAX_BODY, MAX_FILE_BYTES, formatSize, wordCount } from "@/lib/essays/rules";

const INPUT = "h-11 w-full rounded-xl border border-border-strong bg-surface px-3 text-sm";

export function TaskForm({ area, classes }: { area: "muellim" | "idare"; classes: { id: string; name: string }[] }) {
  return (
    <CForm action={createTaskAction} className="space-y-5">
      <input type="hidden" name="area" value={area} />
      <CField name="title" label="Başlıq" maxLength={200} placeholder="Məsələn: My Summer Holiday (150 söz)" />
      <CSelect name="classId" label="Sinif qrupu" options={[{ value: "", label: "Sinif seçin" }, ...classes.map((c) => ({ value: c.id, label: c.name }))]} />
      <CTextArea name="instructions" label="Tapşırıq mətni (könüllü)" rows={6} maxLength={5000} hint="Mövzu, tələb olunan həcm, qiymətləndirmə meyarları." />
      <div className="grid gap-5 sm:grid-cols-2">
        <CField name="maxScore" label="Maksimum bal" defaultValue="10" maxLength={3} />
        <div>
          <label htmlFor="dueAt" className="mb-1.5 block text-sm font-semibold">Son tarix (könüllü)</label>
          <input id="dueAt" name="dueAt" type="datetime-local" className={INPUT} />
          <p className="mt-1.5 text-xs text-muted">Bakı vaxtı ilə. Bu vaxtdan sonra şagird göndərə və dəyişə bilmir.</p>
          <FieldError name="dueAt" />
        </div>
      </div>
      <SubmitButton pendingText="Yaradılır…">Tapşırığı ver</SubmitButton>
    </CForm>
  );
}

export function GradeForm({ area, taskId, submissionId, maxScore, score, feedback, graded }: { area: string; taskId: string; submissionId: string; maxScore: number; score: number | null; feedback: string | null; graded: boolean }) {
  return (
    <CForm action={gradeAction} className="space-y-3">
      <input type="hidden" name="area" value={area} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="submissionId" value={submissionId} />
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
        <CField name="score" label={`Bal (0–${maxScore})`} defaultValue={score != null ? String(score) : ""} maxLength={3} />
        <CTextArea name="feedback" label="Rəy (şagird görəcək)" defaultValue={feedback ?? ""} rows={3} maxLength={4000} />
      </div>
      <SubmitButton pendingText="Saxlanılır…">{graded ? "Qiyməti yenilə" : "Qiymət ver"}</SubmitButton>
    </CForm>
  );
}

/** Text box + optional PDF/DOCX. The file goes straight to Vercel Blob (token from /api/essays/upload). */
export function SubmitForm({ taskId, body, existingFile }: { taskId: string; body: string; existingFile: { name: string | null; size: number | null } | null }) {
  const [text, setText] = useState(body);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [keep, setKeep] = useState(!!existingFile);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    setErr(null);
    setUrl("");
    if (!file) return;
    const ext = /\.(pdf|docx)$/i.exec(file.name)?.[1]?.toLowerCase();
    if (!ext) { setErr("Yalnız PDF və ya Word (.docx) faylı qəbul olunur."); return; }
    if (file.size > MAX_FILE_BYTES) { setErr("Fayl 10 MB-dan böyük ola bilməz."); return; }
    setBusy(true);
    try {
      const blob = await upload(`essays/${Date.now()}.${ext}`, file, {
        access: "public", handleUploadUrl: "/api/essays/upload",
        contentType: ext === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      });
      setUrl(blob.url);
      setName(file.name);
    } catch (e) {
      setErr(e instanceof Error && e.message && !/fetch|network/i.test(e.message) ? e.message : "Yükləmə alınmadı. Faylı yoxlayıb yenidən cəhd edin.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <CForm action={submitEssayAction} className="space-y-5">
      <input type="hidden" name="taskId" value={taskId} />
      <div>
        <label htmlFor="essay-body" className="mb-1.5 block text-sm font-semibold">Esse mətni</label>
        <textarea
          id="essay-body" name="body" value={text} onChange={(e) => setText(e.target.value)} rows={14} maxLength={MAX_BODY}
          className="w-full rounded-xl border border-border-strong bg-surface p-3 text-sm leading-relaxed" placeholder="Essenizi buraya yazın və ya aşağıdan fayl yükləyin…"
        />
        <p className="mt-1.5 text-xs text-muted">{wordCount(text)} söz · {text.length}/{MAX_BODY} simvol</p>
        <FieldError name="body" />
      </div>
      <div>
        <label htmlFor="essay-file" className="mb-1.5 block text-sm font-semibold">Fayl (könüllü)</label>
        {existingFile && !url && (
          <label className="mb-2 flex items-center gap-2 text-sm">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="h-4 w-4 accent-[var(--gold-500)]" />
            Əvvəl göndərilən faylı saxla: {existingFile.name}{existingFile.size ? ` (${formatSize(existingFile.size)})` : ""}
          </label>
        )}
        <input
          id="essay-file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => void pick(e.target.files?.[0])}
          className="h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:font-semibold"
        />
        <input type="hidden" name="fileUrl" value={url} />
        <input type="hidden" name="fileName" value={name} />
        {keep && !url && <input type="hidden" name="keepFile" value="1" />}
        <p className="mt-1.5 text-xs text-muted">PDF və ya Word (.docx), ən çoxu 10 MB.</p>
        {busy && <p role="status" className="mt-1.5 text-sm text-muted">Yüklənir…</p>}
        {url && !busy && <p role="status" className="mt-1.5 text-sm font-medium text-success">Fayl yükləndi. “Göndər” düyməsinə basın.</p>}
        {err && <p role="alert" className="mt-1.5 text-sm font-medium text-danger">{err}</p>}
        <FieldError name="file" />
      </div>
      <SubmitButton pendingText="Göndərilir…">{existingFile || body ? "Yenidən göndər" : "Müəllimə göndər"}</SubmitButton>
    </CForm>
  );
}
