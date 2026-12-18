"use client";

import { upload } from "@vercel/blob/client";
import { useState } from "react";
import { createMaterialAction, updateMaterialAction } from "@/app/actions/library-materials";
import { CField, CForm, CSelect, CTextArea, FieldError } from "@/components/content/form-kit";
import { SubmitButton } from "@/components/ui/action-form";
import { ACCESS_LABEL, GRADES, MAX_FILES_PER_MATERIAL, cleanFileName, formatSize } from "@/lib/materials/rules";
import type { ClassOption } from "@/lib/materials/service";

export interface MaterialFormValues {
  id?: string; title?: string; subjectId?: string; description?: string; grade?: number | null; access?: string; published?: boolean; sizeBytes?: number | null;
}

export interface ExistingFile { id: string; name: string; sizeBytes: number | null }
interface Uploaded { key: string; url: string; name: string; size: number }

const MAX_BYTES = 50 * 1024 * 1024;

/**
 * One or more PDFs go straight to Vercel Blob (token from /api/materials/upload); the form submits only the returned urls
 * (`fileUrl`, with a matching `fileName`). One file = an ordinary material, two or more = a material group.
 * When editing, existing files are listed with a "remove" tick, and new files are added next to them.
 */
function FilesField({ existing }: { existing: ExistingFile[] }) {
  const [items, setItems] = useState<Uploaded[]>([]);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const keptCount = existing.filter((f) => !removed.has(f.id)).length;
  const total = keptCount + items.length;

  async function pick(list: FileList | null) {
    setErr(null);
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const problems: string[] = [];
    const ok: File[] = [];
    for (const f of files) {
      if (!/\.pdf$/i.test(f.name)) problems.push(`${f.name}: yalnız PDF faylı qəbul olunur.`);
      else if (f.size > MAX_BYTES) problems.push(`${f.name}: fayl 50 MB-dan böyük ola bilməz.`);
      else ok.push(f);
    }
    const room = Math.max(0, MAX_FILES_PER_MATERIAL - total);
    if (ok.length > room) { problems.push(`Bir materialda ən çox ${MAX_FILES_PER_MATERIAL} fayl ola bilər.`); ok.length = room; }
    if (problems.length) setErr(problems.join(" "));
    setBusy((n) => n + ok.length);
    await Promise.all(
      ok.map(async (file, i) => {
        try {
          const blob = await upload(`materials/${Date.now()}-${i}.pdf`, file, { access: "public", handleUploadUrl: "/api/materials/upload", contentType: "application/pdf" });
          setItems((cur) => [...cur, { key: blob.url, url: blob.url, name: cleanFileName(file.name, "Fayl"), size: file.size }]);
        } catch (e) {
          const msg = e instanceof Error && e.message && !/fetch|network/i.test(e.message) ? e.message : "Yükləmə alınmadı. Faylı yoxlayıb yenidən cəhd edin.";
          setErr((cur) => (cur ? `${cur} ` : "") + `${file.name}: ${msg}`);
        } finally {
          setBusy((n) => n - 1);
        }
      }),
    );
  }

  const toggleRemoved = (id: string) => setRemoved((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div>
      <label htmlFor="pdf-file" className="mb-1.5 block text-sm font-semibold">PDF faylları</label>
      {existing.length > 0 && (
        <ul className="mb-3 space-y-1.5">
          {existing.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm">
              <span className={`min-w-0 [overflow-wrap:anywhere] ${removed.has(f.id) ? "text-muted line-through" : ""}`}>{f.name}{f.sizeBytes ? <span className="ml-2 text-xs text-muted">{formatSize(f.sizeBytes)}</span> : null}</span>
              <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-danger">
                <input type="checkbox" name="removeFileId" value={f.id} checked={removed.has(f.id)} onChange={() => toggleRemoved(f.id)} className="h-4 w-4" /> Sil
              </label>
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && (
        <ul className="mb-3 space-y-1.5">
          {items.map((it) => (
            <li key={it.key} className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">
              <span className="min-w-0 [overflow-wrap:anywhere]">{it.name}<span className="ml-2 text-xs text-muted">{formatSize(it.size)} · yeni</span></span>
              <button type="button" onClick={() => setItems((cur) => cur.filter((x) => x.key !== it.key))} className="shrink-0 text-xs font-semibold text-danger hover:underline">Çıxar</button>
              <input type="hidden" name="fileUrl" value={it.url} />
              <input type="hidden" name="fileName" value={it.name} />
            </li>
          ))}
        </ul>
      )}
      <input
        id="pdf-file" type="file" accept="application/pdf,.pdf" multiple disabled={total >= MAX_FILES_PER_MATERIAL}
        onChange={(e) => { void pick(e.target.files); e.target.value = ""; }}
        className="h-11 w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-1.5 file:text-sm file:font-semibold"
      />
      {busy > 0 && <input type="hidden" name="uploadBusy" value="1" />}
      <p className="mt-1.5 text-xs text-muted">Yalnız PDF, hər biri ən çoxu 50 MB. Bir neçə fayl seçsəniz (və ya ardıcıl əlavə etsəniz), material qrup olur: şagird qrupu açıb hamısını görür. Tək fayl isə əvvəlki kimi birbaşa yüklənir.</p>
      {total > 1 && busy === 0 && <p role="status" className="mt-1.5 text-sm font-medium text-success">{total} fayl: material qrup kimi göstəriləcək.</p>}
      {busy > 0 && <p role="status" className="mt-1.5 text-sm text-muted">Yüklənir… ({busy} fayl qalıb)</p>}
      {items.length > 0 && busy === 0 && <p role="status" className="mt-1.5 text-sm font-medium text-success">Fayllar yükləndi. Saxla düyməsinə basın.</p>}
      {err && <p role="alert" className="mt-1.5 text-sm font-medium text-danger">{err}</p>}
      <FieldError name="file" />
    </div>
  );
}

/** Optional audience: tick one or more classes to show the material only to them; tick none to show it to everyone. */
function ClassPicker({ area, classes, selected }: { area: "muellim" | "idare"; classes: ClassOption[]; selected: string[] }) {
  const chosen = new Set(selected);
  return (
    <fieldset className="rounded-xl border border-border p-4">
      <legend className="px-1 text-sm font-semibold">Hansı siniflər görsün? (könüllü)</legend>
      <p className="mb-3 text-xs text-muted">Sinif seçsəniz, material yalnız həmin sinfin şagirdlərinə görünür və yüklənir. Heç biri seçilməsə, hamı görə bilər.</p>
      {classes.length === 0 ? (
        <p className="text-sm text-muted">
          Hələ sinif qrupu yoxdur. {area === "muellim" ? <>Əvvəlcə <a href="/muellim/sinifler" className="font-semibold underline">Siniflər</a> bölməsində qrup yaradın.</> : "Müəllimlər Siniflər bölməsində qrup yaratdıqdan sonra burada görünəcək."}
        </p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {classes.map((c) => (
            <li key={c.id}>
              <label className="flex items-start gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-surface-2">
                <input type="checkbox" name="classIds" value={c.id} defaultChecked={chosen.has(c.id)} className="mt-0.5 h-4 w-4 accent-[var(--gold-500)]" />
                <span className="min-w-0">
                  <span className="block font-semibold [overflow-wrap:anywhere]">{c.name}</span>
                  {(area === "idare" || c.grade) && <span className="block text-xs text-muted">{[c.grade ? `${c.grade}-ci sinif` : null, area === "idare" ? c.teacherName : null].filter(Boolean).join(" · ")}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

export function MaterialForm({ area, subjects, classes = [], selectedClassIds = [], files = [], values = {} }: { area: "muellim" | "idare"; subjects: { id: string; name: string }[]; classes?: ClassOption[]; selectedClassIds?: string[]; files?: ExistingFile[]; values?: MaterialFormValues }) {
  const editing = !!values.id;
  return (
    <CForm action={editing ? updateMaterialAction : createMaterialAction} className="space-y-5">
      <input type="hidden" name="area" value={area} />
      {editing && <input type="hidden" name="id" value={values.id} />}
      <CField name="title" label="Başlıq" defaultValue={values.title} maxLength={200} placeholder="Məsələn: Triqonometriya düsturları (cədvəl)" />
      <div className="grid gap-5 sm:grid-cols-2">
        <CSelect name="subjectId" label="Fənn" defaultValue={values.subjectId ?? ""} options={[{ value: "", label: "Fənn seçin" }, ...subjects.map((s) => ({ value: s.id, label: s.name }))]} />
        <CSelect name="grade" label="Sinif" defaultValue={values.grade ? String(values.grade) : ""} options={[{ value: "", label: "Bütün siniflər" }, ...GRADES.map((g) => ({ value: String(g), label: `${g}-ci sinif` }))]} />
      </div>
      <CTextArea name="description" label="Təsvir (könüllü)" defaultValue={values.description} rows={4} maxLength={2000} hint="Materialın nə olduğunu və kimə lazım olduğunu qısa yazın." />
      <CSelect
        name="access" label="Kim yükləyə bilər" defaultValue={values.access ?? "public"}
        hint="“Yalnız qeydiyyatlı” seçilsə, daxil olmayan ziyarətçi əvvəlcə giriş səhifəsinə yönləndirilir. Sinif seçilibsə, bu seçim nəzərə alınmır."
        options={[{ value: "public", label: ACCESS_LABEL.public }, { value: "members", label: ACCESS_LABEL.members }]}
      />
      <ClassPicker area={area} classes={classes} selected={selectedClassIds} />
      <FilesField existing={files} />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input type="checkbox" name="published" defaultChecked={values.published ?? true} className="h-4 w-4 accent-[var(--gold-500)]" /> Saytda göstərilsin
      </label>
      <SubmitButton pendingText="Saxlanılır…">{editing ? "Dəyişiklikləri saxla" : "Materialı əlavə et"}</SubmitButton>
    </CForm>
  );
}
