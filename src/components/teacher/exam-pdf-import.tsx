"use client";

import { upload } from "@vercel/blob/client";
import { useRef, useState } from "react";
import { createExamFromImport, parseExamFromPasted, parseExamFromPdf } from "@/app/actions/exam-import";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import type { DraftPassageGroup, DraftQuestion, ExamImportResult } from "@/lib/question-import";

interface Draft extends DraftQuestion {
  key: number;
  /** This question's own score as typed. "" = use the exam-wide default. */
  points: string;
}
interface Group extends DraftPassageGroup {
  audioUrl: string | null;
  audioBusy: boolean;
  audioError: string;
}

const LETTERS = ["A", "B", "C", "D", "E"];
const field = "w-full rounded-xl border border-border-strong bg-surface px-3 text-sm text-text focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30";
const valid = (d: Draft) => d.text.trim().length >= 5 && d.options.length >= 2 && d.options.every((o) => o.trim()) && d.correct !== null && d.correct < d.options.length;
/** "" → null (use the default), a valid score → number, anything else → NaN. */
const parsePts = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0.25 && n <= 100 ? n : Number.NaN;
};
const AUDIO_EXT: Record<string, string> = { mp3: "audio/mpeg", m4a: "audio/mp4", ogg: "audio/ogg" };

export function ExamPdfImport({ subjects }: { subjects: { id: string; name: string }[] }) {
  const [subjectId, setSubjectId] = useState(subjects[0]?.id ?? "");
  const [title, setTitle] = useState("");
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [points, setPoints] = useState("1");
  const [durationMin, setDurationMin] = useState("40");
  const [groups, setGroups] = useState<Group[]>([]);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState<"" | "read" | "save">("");
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  const load = (r: ExamImportResult | { error: string }) => {
    if ("error" in r) return setError(r.error);
    setDrafts(r.questions.map((q) => ({ ...q, key: seq.current++, points: "" })));
    setGroups(r.groups.map((g) => ({ ...g, audioUrl: null, audioBusy: false, audioError: "" })));
    setNotes(r.notes);
  };

  async function onFile(file: File | undefined) {
    if (!file) return;
    setError("");
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) return setError("Yalnız PDF faylı seçin.");
    if (file.size > 10 * 1024 * 1024) return setError("PDF 10 MB-dan böyük ola bilməz.");
    setBusy("read");
    try {
      const blob = await upload(`imports/${Date.now()}.pdf`, file, { access: "public", handleUploadUrl: "/api/materials/upload", contentType: "application/pdf" });
      load(await parseExamFromPdf(blob.url));
    } catch (e) {
      setError(e instanceof Error && e.message ? `Yükləmə alınmadı: ${e.message}` : "Yükləmə alınmadı. Bir az sonra yenidən yoxlayın.");
    } finally {
      setBusy("");
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function onPaste() {
    setError("");
    setBusy("read");
    try {
      load(await parseExamFromPasted(pasted));
    } finally {
      setBusy("");
    }
  }

  async function onAudio(groupKey: number, file: File | undefined) {
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const contentType = AUDIO_EXT[ext];
    if (!contentType) {
      setGroups((gs) => gs.map((g) => (g.key === groupKey ? { ...g, audioError: "Yalnız MP3, M4A və ya OGG qəbul olunur." } : g)));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setGroups((gs) => gs.map((g) => (g.key === groupKey ? { ...g, audioError: "Audio 15 MB-dan böyük ola bilməz." } : g)));
      return;
    }
    setGroups((gs) => gs.map((g) => (g.key === groupKey ? { ...g, audioBusy: true, audioError: "" } : g)));
    try {
      const blob = await upload(`audio/${Date.now()}-${groupKey}.${ext}`, file, { access: "public", handleUploadUrl: "/api/materials/upload", contentType });
      setGroups((gs) => gs.map((g) => (g.key === groupKey ? { ...g, audioUrl: blob.url, audioBusy: false } : g)));
    } catch (e) {
      const msg = e instanceof Error && e.message ? `Yükləmə alınmadı: ${e.message}` : "Yükləmə alınmadı. Bir az sonra yenidən yoxlayın.";
      setGroups((gs) => gs.map((g) => (g.key === groupKey ? { ...g, audioBusy: false, audioError: msg } : g)));
    }
  }

  const patch = (key: number, fn: (d: Draft) => Draft) => setDrafts((ds) => ds.map((d) => (d.key === key ? fn(d) : d)));
  const patchGroup = (key: number, fn: (g: Group) => Group) => setGroups((gs) => gs.map((g) => (g.key === key ? fn(g) : g)));
  const removeGroup = (key: number) => {
    setGroups((gs) => gs.filter((g) => g.key !== key));
    setDrafts((ds) => ds.map((d) => (d.groupKey === key ? { ...d, groupKey: null } : d)));
  };
  const good = drafts.filter(valid);
  const defaultPts = Number(points.replace(",", ".")) || 1;
  const totalPts = good.reduce((sum, d) => {
    const p = parsePts(d.points);
    return sum + (p === null || Number.isNaN(p) ? defaultPts : p);
  }, 0);
  const customCount = good.filter((d) => parsePts(d.points) !== null).length;

  async function save() {
    setError("");
    if (!title.trim()) return setError("Sınağın başlığını yazın.");
    const shortText = groups.find((g) => g.kind === "text" && (g.body ?? "").trim().length < 20);
    if (shortText) return setError(`"${shortText.title}" mətni çox qısadır (ən azı 20 simvol).`);
    if (good.length === 0) return setError("Ən azı bir tamamlanmış sual lazımdır.");
    const badPts = good.find((d) => Number.isNaN(parsePts(d.points)));
    if (badPts) return setError(`Sual ${drafts.indexOf(badPts) + 1}: bal 0.25 ilə 100 arasında rəqəm olmalıdır (boş qoysanız, ${defaultPts} yazılacaq).`);
    setBusy("save");
    try {
      const r = await createExamFromImport({
        subjectId,
        title: title.trim(),
        difficulty,
        points: Number(points.replace(",", ".")) || 1,
        durationMin: Number(durationMin) || 40,
        groups: groups.map((g) => ({ key: g.key, kind: g.kind, title: g.title.trim() || (g.kind === "listening" ? "Dinləmə" : "Mətn"), body: g.body ?? "", audioUrl: g.audioUrl })),
        items: good.map((d) => ({ groupKey: d.groupKey, text: d.text.trim(), options: d.options.map((o) => o.trim()), correct: d.correct as number, points: parsePts(d.points) })),
      });
      if (r && "error" in r) setError(r.error);
    } finally {
      setBusy("");
    }
  }

  const questionCard = (d: Draft, qi: number) => (
    <Card key={d.key} className={cn("p-4 sm:p-5", !valid(d) && "border-warning/60")}>
      <div className="flex items-start justify-between gap-3">
        <span className="text-sm font-bold text-muted">Sual {qi + 1}{!valid(d) && <span className="ml-2 font-semibold text-warning">natamam, idxal olunmayacaq</span>}</span>
        <button type="button" onClick={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))} className="text-sm font-semibold text-danger hover:underline">Sil</button>
      </div>
      <label className="mt-2 flex flex-wrap items-center gap-2 text-sm font-semibold">
        Bal
        <input
          aria-label={`Sual ${qi + 1} balı`} value={d.points} inputMode="decimal" placeholder={String(defaultPts)}
          onChange={(e) => patch(d.key, (x) => ({ ...x, points: e.target.value }))}
          className={cn(field, "h-9 w-24", Number.isNaN(parsePts(d.points)) && "border-danger")}
        />
        <span className="text-xs font-normal text-muted">{d.points.trim() === "" ? `boş = ümumi bal (${defaultPts})` : Number.isNaN(parsePts(d.points)) ? "0.25 ilə 100 arası olmalıdır" : "bu sual üçün xüsusi bal"}</span>
      </label>
      <textarea aria-label={`Sual ${qi + 1} mətni`} value={d.text} onChange={(e) => patch(d.key, (x) => ({ ...x, text: e.target.value }))} rows={2} className={cn(field, "mt-2 py-2")} />
      <div className="mt-3 grid gap-2">
        {d.options.map((o, oi) => (
          <div key={oi} className="flex items-center gap-2">
            <input type="radio" aria-label={`Sual ${qi + 1}: ${LETTERS[oi]} düzgün cavabdır`} name={`c-${d.key}`} checked={d.correct === oi} onChange={() => patch(d.key, (x) => ({ ...x, correct: oi }))} className="h-4 w-4 accent-[var(--gold-500)]" />
            <span className="w-5 text-sm font-bold text-muted">{LETTERS[oi]}</span>
            <input aria-label={`Sual ${qi + 1}, variant ${LETTERS[oi]}`} value={o} onChange={(e) => patch(d.key, (x) => ({ ...x, options: x.options.map((y, yi) => (yi === oi ? e.target.value : y)) }))} className={cn(field, "h-10")} />
            <button type="button" aria-label="Variantı sil" onClick={() => patch(d.key, (x) => ({ ...x, options: x.options.filter((_, yi) => yi !== oi), correct: x.correct === null || x.correct === oi ? null : x.correct > oi ? x.correct - 1 : x.correct }))} className="px-1 text-muted hover:text-danger">✕</button>
          </div>
        ))}
        {d.options.length < 5 && (
          <button type="button" onClick={() => patch(d.key, (x) => ({ ...x, options: [...x.options, ""] }))} className="w-fit text-sm font-semibold text-accent-ink hover:underline">+ variant əlavə et</button>
        )}
      </div>
    </Card>
  );

  const groupCard = (g: Group) => {
    const own = drafts.filter((d) => d.groupKey === g.key);
    return (
      <Card key={`g${g.key}`} className="border-accent/40 bg-accent/5 p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <span className="rounded-full bg-accent/15 px-3 py-1 text-xs font-bold uppercase tracking-wide text-accent-ink">{g.kind === "listening" ? "Dinləmə bölməsi" : "Mətn bölməsi"}</span>
          <button type="button" onClick={() => removeGroup(g.key)} className="text-sm font-semibold text-danger hover:underline">Bölməni sil (sualları saxla)</button>
        </div>
        <label className="mt-3 block text-sm font-semibold">
          Ad
          <input value={g.title} onChange={(e) => patchGroup(g.key, (x) => ({ ...x, title: e.target.value }))} className={cn(field, "mt-1.5 h-10")} />
        </label>
        {g.kind === "text" ? (
          <label className="mt-3 block text-sm font-semibold">
            Mətn
            <textarea value={g.body ?? ""} onChange={(e) => patchGroup(g.key, (x) => ({ ...x, body: e.target.value }))} rows={6} className={cn(field, "mt-1.5 py-2")} />
          </label>
        ) : (
          <div className="mt-3">
            <p className="text-sm font-semibold">Audio</p>
            {g.audioUrl ? (
              <div className="mt-1.5 flex items-center gap-3">
                <audio controls preload="none" src={g.audioUrl} className="h-10 max-w-xs" />
                <button type="button" onClick={() => patchGroup(g.key, (x) => ({ ...x, audioUrl: null }))} className="text-sm font-semibold text-danger hover:underline">Sil</button>
              </div>
            ) : (
              <>
                <input type="file" accept="audio/mpeg,audio/mp4,audio/ogg,.mp3,.m4a,.ogg" disabled={g.audioBusy} onChange={(e) => onAudio(g.key, e.target.files?.[0])} className="mt-1.5 block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-accent file:px-4 file:py-2 file:font-semibold file:text-on-accent" />
                <p className="mt-1 text-xs text-muted">İndi yükləyin, ya da sınaq yaradıldıqdan sonra “Mətn və dinləmə” bölməsindən əlavə edin. MP3, M4A və ya OGG, ən çox 15 MB.</p>
              </>
            )}
            {g.audioBusy && <p className="mt-1 text-sm text-muted" role="status">Audio yüklənir…</p>}
            {g.audioError && <p className="mt-1 text-sm text-danger">{g.audioError}</p>}
            {g.body && <p className="mt-2 text-xs text-muted">Başlıqdan sonra tapılan mətn gizli transkript kimi saxlanılacaq (sınaq zamanı göstərilmir).</p>}
          </div>
        )}
        {own.length === 0 && <p className="mt-3 text-sm font-semibold text-warning">Bu bölməyə heç bir sual bağlı deyil.</p>}
        <div className="mt-4 grid gap-4">{own.map((d) => questionCard(d, drafts.indexOf(d)))}</div>
      </Card>
    );
  };

  const standalone = drafts.filter((d) => d.groupKey === null);

  return (
    <div className="grid gap-6">
      <Card className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
        <label className="block text-sm font-semibold sm:col-span-2">
          Sınağın başlığı
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={cn(field, "mt-1.5 h-11")} placeholder="Məs: İngilis dili — I buraxılış, 9-cu sinif" />
        </label>
        <label className="block text-sm font-semibold">
          Fənn
          <select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className={cn(field, "mt-1.5 h-11")}>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Çətinlik
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as typeof difficulty)} className={cn(field, "mt-1.5 h-11")}>
            <option value="easy">Asan</option>
            <option value="medium">Orta</option>
            <option value="hard">Çətin</option>
          </select>
        </label>
        <label className="block text-sm font-semibold">
          Hər sualın balı (susmaya görə)
          <input value={points} onChange={(e) => setPoints(e.target.value)} inputMode="decimal" className={cn(field, "mt-1.5 h-11")} />
        </label>
        <label className="block text-sm font-semibold">
          Müddət (dəqiqə)
          <input value={durationMin} onChange={(e) => setDurationMin(e.target.value)} inputMode="numeric" className={cn(field, "mt-1.5 h-11")} />
        </label>
      </Card>

      <Card className="p-5 sm:p-6">
        <h2 className="font-display text-lg font-semibold">1. PDF seçin</h2>
        <p className="mt-1 text-sm text-muted">
          Suallar <b>1.</b> və ya <b>1)</b> ilə, variantlar <b>A) B) C) D)</b> ilə başlamalıdır. Mətn/dinləmə bölməsi varsa, onun ilk sualından əvvəl <b>&quot;Mətni oxuyun və 1-4-cü sualları cavablandırın.&quot;</b> və ya <b>&quot;Mətni dinləyin və …&quot;</b> sətri olmalıdır. Cavab açarı faylın sonunda <b>Cavablar: 1-A 2-C …</b> kimi olmalıdır.
        </p>
        <input ref={fileRef} type="file" accept="application/pdf,.pdf" disabled={busy !== ""} onChange={(e) => onFile(e.target.files?.[0])} className="mt-3 block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-accent file:px-4 file:py-2 file:font-semibold file:text-on-accent" />
        {busy === "read" && <p className="mt-3 text-sm text-muted" role="status">PDF oxunur…</p>}
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-accent-ink">PDF alınmırsa: mətni əl ilə yapışdır</summary>
          <textarea value={pasted} onChange={(e) => setPasted(e.target.value)} rows={8} placeholder={"Mətni oxuyun və 1-2-ci sualları cavablandırın. (Ad)\n...mətn...\n\n1. Sual mətni\nA) ... B) ... C) ... D) ...\n\nCavablar: 1-B 2-C"} className={cn(field, "mt-3 py-2.5")} />
          <Button type="button" variant="outline" size="sm" className="mt-2" disabled={busy !== "" || pasted.trim().length < 10} onClick={onPaste}>Mətndən oxu</Button>
        </details>
      </Card>

      {error && <p role="alert" className="rounded-xl bg-danger-bg px-4 py-3 text-sm font-medium text-danger">{error}</p>}

      {(drafts.length > 0 || groups.length > 0) && (
        <section aria-labelledby="prev-h" className="grid gap-4">
          <div>
            <h2 id="prev-h" className="font-display text-lg font-semibold">2. Yoxlayın və düzəldin ({drafts.length} sual, {groups.length} bölmə)</h2>
            {notes.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 rounded-xl bg-warning-bg px-8 py-3 text-sm text-warning">
                {notes.map((n) => <li key={n}>{n}</li>)}
              </ul>
            )}
          </div>
          {standalone.map((d) => questionCard(d, drafts.indexOf(d)))}
          {groups.map((g) => groupCard(g))}
          <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface p-4 shadow-pop">
            <Button type="button" disabled={busy !== "" || good.length === 0} onClick={save}>{busy === "save" ? "Yaradılır…" : `Qaralama sınaq yarat (${good.length} sual)`}</Button>
            <span className="text-sm text-muted">Cəmi bal: <b>{Math.round(totalPts * 100) / 100}</b>{customCount > 0 && ` (${customCount} sualın balı xüsusi)`}</span>
            {drafts.length > good.length && <span className="text-sm text-muted">{drafts.length - good.length} natamam sual keçiləcək</span>}
          </div>
        </section>
      )}
    </div>
  );
}
