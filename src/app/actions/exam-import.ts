"use server";

import { del } from "@vercel/blob";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { extractText, getDocumentProxy } from "unpdf";
import { z } from "zod";
import { db } from "@/db";
import { questionPassageLinks, questionPassages } from "@/db/passage-schema";
import { exams, examQuestions, questionOptions, questions } from "@/db/schema";
import { audit } from "@/lib/audit";
import { AuthError, assertPermission } from "@/lib/auth";
import { looksLikeAudio } from "@/lib/upload";
import { isBlobAudioUrl, isOwnAudioUrl } from "@/lib/passages/rules";
import { parseExamFromText, type ExamImportResult } from "@/lib/question-import";
import { rateLimit } from "@/lib/rate-limit";
import { slugify } from "@/lib/slug";

/**
 * Creates a whole exam straight from a PDF (or pasted text): the teacher uploads it, reviews and fixes the
 * extracted questions and reading-text/listening groups (see question-import.ts for the recognised layout),
 * and this saves everything as one new DRAFT exam — the teacher still reviews its settings and publishes it
 * from the usual exam editor. Each listening group needs its own audio (uploaded during review, through the
 * same /api/passages/audio route the passage editor uses — see components/teacher/exam-pdf-import.tsx);
 * each reading-text group needs its own text. A passage cannot be saved with neither (same rule as the
 * single-passage editor: src/lib/passages/rules.ts).
 */

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const MAX_QUESTIONS = 300;
const BLOB_HOST = /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/i;

type Failure = { error: string };

async function guard() {
  try {
    const u = await assertPermission("exams.manage");
    if (!(await rateLimit(`exam-import:${u.id}`, 20, 600)).ok) return { error: "Çox sayda əməliyyat. Bir az sonra yenidən cəhd edin." } as Failure;
    return u;
  } catch (e) {
    if (e instanceof AuthError) return { error: e.status === 401 ? "Daxil olmaq tələb olunur." : "Bu əməliyyat üçün icazəniz yoxdur." } as Failure;
    throw e;
  }
}

/** PDF text as lines. Items on the same baseline are joined, so "A) 1 B) 2" stays on one line. */
async function pdfToText(buf: ArrayBuffer): Promise<string> {
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: false });
  return text.join("\n");
}

/** Reads an uploaded PDF (already in our Blob store under imports/), deletes it, and returns the draft exam. */
export async function parseExamFromPdf(url: string): Promise<ExamImportResult | Failure> {
  const u = await guard();
  if ("error" in u) return u;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { error: "Yanlış fayl ünvanı." };
  }
  if (parsed.protocol !== "https:" || !BLOB_HOST.test(parsed.hostname) || !parsed.pathname.startsWith("/imports/")) return { error: "Yanlış fayl ünvanı." };
  try {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) return { error: "PDF faylı oxunmadı. Yenidən yükləyin." };
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_PDF_BYTES) return { error: "PDF 10 MB-dan böyükdür." };
    const text = await pdfToText(buf);
    if (text.replace(/\s/g, "").length < 20) return { error: "PDF-dən mətn oxuna bilmədi. Bu, skan olunmuş (şəkil) PDF ola bilər. Mətni əl ilə yapışdırmağı yoxlayın." };
    return parseExamFromText(text);
  } catch {
    return { error: "PDF oxuna bilmədi. Fayl zədəlidir və ya şifrəlidir." };
  } finally {
    await del(url).catch(() => undefined);
  }
}

/** Same parser, for text pasted from a PDF or Word file. */
export async function parseExamFromPasted(text: string): Promise<ExamImportResult | Failure> {
  const u = await guard();
  if ("error" in u) return u;
  if (text.length > 400_000) return { error: "Mətn çox uzundur." };
  return parseExamFromText(text);
}

const groupSchema = z.object({
  /** Matches an item's groupKey; only used to link the two arrays, not stored. */
  key: z.number().int().positive(),
  kind: z.enum(["text", "listening"]),
  title: z.string().trim().min(1, "Ad tələb olunur.").max(160, "Ad çox uzundur."),
  /** Reading text (kind "text") or listening transcript (kind "listening"). */
  body: z.string().trim().max(20000, "Mətn çox uzundur."),
  /** Audio URL from the /api/passages/audio upload (kind "listening" only); null if not uploaded. */
  audioUrl: z.string().trim().max(600).nullable(),
});

const itemSchema = z.object({
  groupKey: z.number().int().positive().nullable(),
  text: z.string().trim().min(5, "Sual mətni çox qısadır.").max(5000),
  options: z.array(z.string().trim().min(1).max(1000)).min(2).max(5),
  correct: z.number().int().min(0).max(4),
});

const createSchema = z.object({
  subjectId: z.uuid(),
  title: z.string().trim().min(3, "Başlıq ən azı 3 simvol olmalıdır.").max(220, "Başlıq çox uzundur."),
  difficulty: z.enum(["easy", "medium", "hard"]),
  points: z.number().min(0.25).max(100),
  durationMin: z.number().int().min(1, "Müddət ən azı 1 dəqiqə.").max(600, "Müddət 600 dəqiqədən çox ola bilməz."),
  groups: z.array(groupSchema).max(50, "Bir dəfəyə ən çox 50 mətn/dinləmə qrupu ola bilər."),
  items: z
    .array(itemSchema)
    .min(1, "Sınaq üçün ən azı bir sual lazımdır.")
    .max(MAX_QUESTIONS, `Bir dəfəyə ən çox ${MAX_QUESTIONS} sual idxal etmək olar.`),
});

/** Files uploaded straight to Vercel Blob were never seen by our server: check their real first bytes before saving. */
async function blobIsAudio(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-31" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok) return false;
    return looksLikeAudio(Buffer.from(await res.arrayBuffer()).subarray(0, 32));
  } catch {
    return false;
  }
}

/**
 * Saves the reviewed PDF import as a new draft exam: the groups become reading-text/listening passages,
 * the questions go to the question bank (so they can be reused later) linked to their group via
 * question_passage_links, and a new exam is created with exactly those questions, in the order they
 * appeared in the source. Nothing is published here — the teacher reviews the exam's settings and
 * publishes it from the usual editor.
 */
export async function createExamFromImport(input: z.input<typeof createSchema>): Promise<Failure> {
  const u = await guard();
  if ("error" in u) return u;
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Məlumat düzgün deyil." };
  const d = parsed.data;
  if (d.items.some((it) => it.correct >= it.options.length)) return { error: "Bəzi suallarda düzgün cavab seçilməyib." };
  const groupKeys = new Set(d.groups.map((g) => g.key));
  if (d.items.some((it) => it.groupKey !== null && !groupKeys.has(it.groupKey))) {
    return { error: "Daxili xəta: bir sual yanlış qrupa bağlıdır. Səhifəni yeniləyib yenidən cəhd edin." };
  }
  // A passage needs either text or audio (same rule as the single-passage editor) — a reading group without its
  // text, or a listening group without audio, has nothing to show the student.
  const emptyGroup = d.groups.find((g) => (g.kind === "text" ? !g.body : !g.audioUrl));
  if (emptyGroup) {
    return {
      error:
        emptyGroup.kind === "text"
          ? `"${emptyGroup.title}" üçün mətn yazın.`
          : `"${emptyGroup.title}" üçün audio yükləyin.`,
    };
  }
  for (const g of d.groups) {
    if (g.kind !== "listening" || !g.audioUrl) continue;
    if (!isOwnAudioUrl(g.audioUrl, process.env.STORAGE_PUBLIC_BASE_URL)) return { error: "Yanlış audio ünvanı." };
    if (isBlobAudioUrl(g.audioUrl) && !(await blobIsAudio(g.audioUrl))) return { error: `"${g.title}": yüklənən fayl audio deyil.` };
  }

  const base = slugify(d.title, 120);
  let slug = base;
  for (let i = 1; i < 50; i++) {
    const [hit] = await db.select({ x: exams.id }).from(exams).where(eq(exams.slug, slug)).limit(1);
    if (!hit) break;
    slug = `${base}-${i + 1}`;
  }

  const now = new Date();
  const examId = await db.transaction(async (tx) => {
    const passageIdByKey = new Map<number, string>();
    for (const g of d.groups) {
      const [row] = await tx
        .insert(questionPassages)
        .values({
          subjectId: d.subjectId,
          authorId: u.id,
          title: g.title,
          body: g.kind === "text" ? g.body || null : null,
          transcript: g.kind === "listening" ? g.body || null : null,
          audioUrl: g.kind === "listening" ? g.audioUrl : null,
          maxPlays: g.kind === "listening" ? 2 : null,
        })
        .returning({ id: questionPassages.id });
      passageIdByKey.set(g.key, row.id);
      await audit(u.id, "passage.create", "question_passage", row.id, { via: "exam-import" });
    }

    const questionIds: string[] = [];
    const links: { questionId: string; passageId: string }[] = [];
    for (const it of d.items) {
      const [q] = await tx
        .insert(questions)
        .values({
          subjectId: d.subjectId,
          authorId: u.id,
          type: "mcq" as const,
          difficulty: d.difficulty,
          text: it.text,
          points: String(d.points),
          source: "PDF idxalı",
        })
        .returning({ id: questions.id });
      questionIds.push(q.id);
      if (it.groupKey !== null) {
        const passageId = passageIdByKey.get(it.groupKey);
        if (passageId) links.push({ questionId: q.id, passageId });
      }
      await tx.insert(questionOptions).values(it.options.map((text, i) => ({ questionId: q.id, orderIndex: i, text, isCorrect: i === it.correct })));
    }
    if (links.length) await tx.insert(questionPassageLinks).values(links);

    const [exam] = await tx
      .insert(exams)
      .values({
        slug,
        title: d.title,
        subjectId: d.subjectId,
        createdBy: u.id,
        difficulty: d.difficulty,
        status: "draft",
        startsAt: now,
        endsAt: new Date(now.getTime() + 7 * 24 * 3_600_000),
        durationMin: d.durationMin,
        // The PDF's order is the point of this import: keep it until the teacher turns shuffling back on.
        shuffleQuestions: false,
        shuffleOptions: false,
      })
      .returning({ id: exams.id });
    await tx.insert(examQuestions).values(questionIds.map((qid, i) => ({ examId: exam.id, questionId: qid, orderIndex: i })));
    return exam.id;
  });

  await audit(u.id, "exam.import", "exam", examId, { questions: d.items.length, groups: d.groups.length });
  revalidatePath("/muellim/sinaqlar");
  revalidatePath("/muellim/suallar");
  revalidatePath("/muellim/metnler");
  redirect(`/muellim/sinaqlar/${examId}`);
}
