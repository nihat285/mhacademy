"use server";

import { del } from "@vercel/blob";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { extractText, getDocumentProxy } from "unpdf";
import { z } from "zod";
import { db } from "@/db";
import { exams, examQuestions, questionOptions, questionPassages, questions } from "@/db/schema";
import { audit } from "@/lib/audit";
import { AuthError, assertPermission } from "@/lib/auth";
import { parseExamFromText, type ExamImportResult } from "@/lib/question-import";
import { rateLimit } from "@/lib/rate-limit";
import { uniqueSlug } from "./teacher";

/**
 * Creates a whole exam straight from a PDF (or pasted text): the teacher uploads it, reviews and fixes the
 * extracted questions and reading-text/listening groups (see question-import.ts for the recognised layout),
 * and this saves everything as one new DRAFT exam — the teacher still reviews its settings and publishes it
 * from the usual exam editor. Listening audio is not in the PDF, so the teacher uploads it themselves during
 * review (client-side, straight to Blob under audio/ — see /api/materials/upload); the resulting URL is just
 * a plain string passed in alongside the rest of the group, the same way a lesson PDF's Blob URL is passed
 * to addLessonMaterial. They can also skip this and attach audio later from the group's own page
 * (/muellim/metnler/[id]).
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
  title: z.string().trim().min(1, "Ad tələb olunur.").max(200, "Ad çox uzundur."),
  body: z.string().trim().max(20000, "Mətn çox uzundur."),
  /** Blob URL from a client-side upload under audio/ (see /api/materials/upload); null if not uploaded yet. */
  audioUrl: z.string().trim().max(600).nullable(),
});

const itemSchema = z.object({
  groupKey: z.number().int().positive().nullable(),
  text: z.string().trim().min(5, "Sual mətni çox qısadır.").max(5000),
  options: z.array(z.string().trim().min(1).max(1000)).min(2).max(5),
  correct: z.number().int().min(0).max(4),
  /** This question's own score; null/absent = use the exam-wide default (`points` below). */
  points: z.number().min(0.25, "Bal ən azı 0.25 olmalıdır.").max(100, "Bal 100-dən çox ola bilməz.").nullable().optional(),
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

/**
 * Saves the reviewed PDF import as a new draft exam: the groups become reading-text/listening passages,
 * the questions go to the question bank (so they can be reused later) linked to their group, and a new
 * exam is created with exactly those questions, in the order they appeared in the source. Nothing is
 * published here — the teacher reviews the exam's settings and publishes it from the usual editor.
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
  const shortText = d.groups.find((g) => g.kind === "text" && g.body.length < 20);
  if (shortText) return { error: `"${shortText.title}" mətni çox qısadır (ən azı 20 simvol).` };
  for (const g of d.groups) {
    if (!g.audioUrl) continue;
    let au: URL;
    try {
      au = new URL(g.audioUrl);
    } catch {
      return { error: "Yanlış audio ünvanı." };
    }
    if (au.protocol !== "https:" || !BLOB_HOST.test(au.hostname) || !au.pathname.startsWith("/audio/")) return { error: "Yanlış audio ünvanı." };
  }

  const slug = await uniqueSlug(exams, exams.slug, d.title);
  const now = new Date();
  const examId = await db.transaction(async (tx) => {
    const passageIdByKey = new Map<number, string>();
    for (const g of d.groups) {
      const [row] = await tx
        .insert(questionPassages)
        .values({
          subjectId: d.subjectId,
          authorId: u.id,
          kind: g.kind,
          title: g.title,
          body: g.body || null,
          audioUrl: g.audioUrl || null,
          maxPlays: g.kind === "listening" ? 2 : null,
        })
        .returning({ id: questionPassages.id });
      passageIdByKey.set(g.key, row.id);
    }

    const questionIds: string[] = [];
    for (const it of d.items) {
      const [q] = await tx
        .insert(questions)
        .values({
          subjectId: d.subjectId,
          authorId: u.id,
          type: "mcq" as const,
          difficulty: d.difficulty,
          text: it.text,
          points: String(it.points ?? d.points),
          passageId: it.groupKey !== null ? (passageIdByKey.get(it.groupKey) ?? null) : null,
          source: "PDF idxalı",
        })
        .returning({ id: questions.id });
      await tx.insert(questionOptions).values(it.options.map((text, i) => ({ questionId: q.id, orderIndex: i, text, isCorrect: i === it.correct })));
      questionIds.push(q.id);
    }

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
