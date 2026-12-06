/** Pure rules for essay tasks. No DB, no I/O. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID.test(v);

export const MAX_BODY = 20000;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const ESSAY_MIMES = ["application/pdf", DOCX_MIME];

/** Only files that were uploaded by our own Blob upload route (folder `essays/`, .pdf or .docx) are accepted. */
const BLOB_ESSAY = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/essays\/[A-Za-z0-9._-]{1,120}\.(pdf|docx)$/;
export const isBlobEssayUrl = (url: string) => BLOB_ESSAY.test(url);
export const extOf = (url: string) => (/\.(pdf|docx)$/.exec(url)?.[1] ?? "") as "pdf" | "docx" | "";

/** First bytes of the file must match the extension: "%PDF-" for pdf, "PK\x03\x04" (zip) for docx. */
export function magicMatches(ext: string, head: Uint8Array): boolean {
  const b = Buffer.from(head);
  if (ext === "pdf") return b.subarray(0, 5).toString("latin1") === "%PDF-";
  if (ext === "docx") return b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
  return false;
}

export const wordCount = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** The browser sends a Baku-time `datetime-local` value ("2026-12-20T18:00"); Baku is UTC+4 all year. */
export function parseBakuDateTime(v: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v)) return null;
  const d = new Date(`${v}:00+04:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export interface TaskInput { classId: string; title: string; instructions: string | null; maxScore: number; dueAt: Date | null }

export function validateTask(raw: { classId: string; title: string; instructions: string; maxScore: string; dueAt: string }, now = new Date()):
  { ok: true; data: TaskInput } | { ok: false; fieldErrors: Record<string, string> } {
  const e: Record<string, string> = {};
  const title = raw.title.trim();
  const instructions = raw.instructions.trim() || null;
  if (!isUuid(raw.classId)) e.classId = "Sinfi seçin.";
  if (title.length < 3) e.title = "Başlıq ən azı 3 simvol olmalıdır.";
  if (title.length > 200) e.title = "Başlıq 200 simvoldan uzun ola bilməz.";
  if (instructions && instructions.length > 5000) e.instructions = "Təlimat 5000 simvoldan uzun ola bilməz.";
  const max = raw.maxScore.trim() === "" ? 10 : Number(raw.maxScore);
  if (!Number.isInteger(max) || max < 1 || max > 100) e.maxScore = "Maksimum bal 1 ilə 100 arasında tam ədəd olmalıdır.";
  let dueAt: Date | null = null;
  if (raw.dueAt.trim() !== "") {
    dueAt = parseBakuDateTime(raw.dueAt.trim());
    if (!dueAt) e.dueAt = "Tarix düzgün deyil.";
    else if (dueAt.getTime() <= now.getTime()) e.dueAt = "Son tarix keçmişdə ola bilməz.";
  }
  if (Object.keys(e).length) return { ok: false, fieldErrors: e };
  return { ok: true, data: { classId: raw.classId, title, instructions, maxScore: max, dueAt } };
}

export function validateSubmission(raw: { body: string; hasFile: boolean }):
  { ok: true; body: string | null } | { ok: false; fieldErrors: Record<string, string> } {
  const body = raw.body.replace(/\r\n/g, "\n").trim();
  if (body.length > MAX_BODY) return { ok: false, fieldErrors: { body: `Mətn ${MAX_BODY} simvoldan uzun ola bilməz.` } };
  if (!body && !raw.hasFile) return { ok: false, fieldErrors: { body: "Mətn yazın və ya fayl yükləyin." } };
  return { ok: true, body: body || null };
}

export function validateGrade(raw: { score: string; feedback: string }, maxScore: number):
  { ok: true; score: number; feedback: string | null } | { ok: false; fieldErrors: Record<string, string> } {
  const e: Record<string, string> = {};
  const s = raw.score.trim().replace(",", ".");
  const n = Number(s);
  if (s === "" || !/^\d+$/.test(s) || !Number.isInteger(n)) e.score = "Balı tam ədəd kimi yazın.";
  else if (n < 0 || n > maxScore) e.score = `Bal 0 ilə ${maxScore} arasında olmalıdır.`;
  const feedback = raw.feedback.trim() || null;
  if (feedback && feedback.length > 4000) e.feedback = "Rəy 4000 simvoldan uzun ola bilməz.";
  if (Object.keys(e).length) return { ok: false, fieldErrors: e };
  return { ok: true, score: n, feedback };
}

export const pastDue = (dueAt: Date | null, now = new Date()) => !!dueAt && dueAt.getTime() <= now.getTime();

export function formatSize(bytes: number | null | undefined): string {
  if (!bytes || bytes < 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
}
