import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { essaySubmissions, essayTasks } from "@/db/essay-schema";
import { classGroups, classMembers, notifications, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import type { Actor } from "@/lib/permissions";
import { pastDue, type TaskInput } from "./rules";

export class EssayError extends Error {
  constructor(public code: "not_found" | "forbidden" | "closed" | "graded", message: string) {
    super(message);
  }
}

type Who = Pick<Actor, "id" | "role">;
export const isStaff = (a: Who) => a.role === "admin" || a.role === "teacher";

/** Best-effort: a notification problem must never make a submission or a grade fail. */
async function notify(userId: string, title: string, body: string, href: string) {
  try {
    await db.insert(notifications).values({ userId, type: "essay", title, body, href });
  } catch (e) {
    console.error("[essay] notification failed", e);
  }
}

/* ───────────── staff ───────────── */

/** Classes the actor may give essays to: a teacher's own classes, every class for an admin. */
export async function listClassOptions(actor: Who) {
  const q = db.select({ id: classGroups.id, name: classGroups.name }).from(classGroups);
  return (actor.role === "admin" ? q : q.where(eq(classGroups.teacherId, actor.id))).orderBy(asc(classGroups.name));
}

async function loadTask(actor: Who, id: string) {
  const [t] = await db.select().from(essayTasks).where(eq(essayTasks.id, id)).limit(1);
  if (!t || !isStaff(actor) || (actor.role !== "admin" && t.teacherId !== actor.id)) throw new EssayError("not_found", "Tapşırıq tapılmadı.");
  return t;
}

export async function createTask(actor: Who, data: TaskInput): Promise<string> {
  if (!isStaff(actor)) throw new EssayError("forbidden", "İcazə yoxdur.");
  const [cls] = await db.select({ id: classGroups.id, name: classGroups.name, teacherId: classGroups.teacherId }).from(classGroups).where(eq(classGroups.id, data.classId)).limit(1);
  if (!cls || (actor.role !== "admin" && cls.teacherId !== actor.id)) throw new EssayError("forbidden", "Bu sinif sizə aid deyil.");
  const [row] = await db.insert(essayTasks).values({ ...data, teacherId: actor.id }).returning({ id: essayTasks.id });
  await audit(actor.id, "essay.task.create", "essay_task", row.id);
  const members = await db.select({ id: classMembers.studentId }).from(classMembers).where(eq(classMembers.classId, data.classId));
  await Promise.all(members.map((m) => notify(m.id, "Yeni esse tapşırığı", data.title, `/panel/esseler/${row.id}`)));
  return row.id;
}

/** Returns the file urls of all submissions so the caller can delete them from storage. */
export async function deleteTask(actor: Who, id: string): Promise<string[]> {
  await loadTask(actor, id);
  const files = await db.select({ url: essaySubmissions.fileUrl }).from(essaySubmissions).where(eq(essaySubmissions.taskId, id));
  await db.delete(essayTasks).where(eq(essayTasks.id, id));
  await audit(actor.id, "essay.task.delete", "essay_task", id);
  return files.map((f) => f.url).filter((u): u is string => !!u);
}

export async function listStaffTasks(actor: Who) {
  if (!isStaff(actor)) return [];
  return db
    .select({
      id: essayTasks.id, title: essayTasks.title, maxScore: essayTasks.maxScore, dueAt: essayTasks.dueAt, createdAt: essayTasks.createdAt,
      className: classGroups.name,
      students: sql<number>`(select count(*)::int from ${classMembers} cm where cm.class_id = ${essayTasks.classId})`,
      submitted: sql<number>`(select count(*)::int from ${essaySubmissions} s where s.task_id = ${essayTasks.id})`,
      graded: sql<number>`(select count(*)::int from ${essaySubmissions} s where s.task_id = ${essayTasks.id} and s.status = 'graded')`,
    })
    .from(essayTasks)
    .innerJoin(classGroups, eq(classGroups.id, essayTasks.classId))
    .where(actor.role === "admin" ? undefined : eq(essayTasks.teacherId, actor.id))
    .orderBy(desc(essayTasks.createdAt))
    .limit(200);
}

/** One task with every student of its class, and the submission when there is one. File urls are NOT selected. */
export async function getStaffTask(actor: Who, id: string) {
  const t = await loadTask(actor, id);
  const [cls] = await db.select({ name: classGroups.name }).from(classGroups).where(eq(classGroups.id, t.classId)).limit(1);
  const rows = await db
    .select({
      studentId: users.id, studentName: sql<string>`${users.name}`,
      submissionId: essaySubmissions.id, body: essaySubmissions.body, fileName: essaySubmissions.fileName, fileSize: essaySubmissions.fileSize,
      hasFile: sql<boolean>`${essaySubmissions.fileUrl} is not null`, status: essaySubmissions.status, score: essaySubmissions.score,
      feedback: essaySubmissions.feedback, submittedAt: essaySubmissions.submittedAt, gradedAt: essaySubmissions.gradedAt,
    })
    .from(classMembers)
    .innerJoin(users, eq(users.id, classMembers.studentId))
    .leftJoin(essaySubmissions, and(eq(essaySubmissions.studentId, users.id), eq(essaySubmissions.taskId, id)))
    .where(eq(classMembers.classId, t.classId))
    .orderBy(asc(users.name));
  return { task: { id: t.id, title: t.title, instructions: t.instructions, maxScore: t.maxScore, dueAt: t.dueAt, className: cls?.name ?? "" }, rows };
}

export async function gradeSubmission(actor: Who, submissionId: string, score: number, feedback: string | null) {
  const [s] = await db.select({ id: essaySubmissions.id, taskId: essaySubmissions.taskId, studentId: essaySubmissions.studentId }).from(essaySubmissions).where(eq(essaySubmissions.id, submissionId)).limit(1);
  if (!s) throw new EssayError("not_found", "Esse tapılmadı.");
  const t = await loadTask(actor, s.taskId);
  if (score > t.maxScore) throw new EssayError("forbidden", `Bal ${t.maxScore}-dən çox ola bilməz.`);
  await db.update(essaySubmissions).set({ status: "graded", score, feedback, gradedBy: actor.id, gradedAt: new Date(), updatedAt: new Date() }).where(eq(essaySubmissions.id, submissionId));
  await audit(actor.id, "essay.grade", "essay_submission", submissionId);
  await notify(s.studentId, "Essen qiymətləndirildi", `${t.title}: ${score}/${t.maxScore}`, `/panel/esseler/${t.id}`);
  return { maxScore: t.maxScore };
}

/** Max score of the task a submission belongs to (for validating a grade before saving). */
export async function maxScoreOfSubmission(actor: Who, submissionId: string): Promise<number> {
  const [s] = await db.select({ taskId: essaySubmissions.taskId }).from(essaySubmissions).where(eq(essaySubmissions.id, submissionId)).limit(1);
  if (!s) throw new EssayError("not_found", "Esse tapılmadı.");
  return (await loadTask(actor, s.taskId)).maxScore;
}

/* ───────────── student ───────────── */

export async function listStudentTasks(studentId: string) {
  return db
    .select({
      id: essayTasks.id, title: essayTasks.title, maxScore: essayTasks.maxScore, dueAt: essayTasks.dueAt, createdAt: essayTasks.createdAt,
      className: classGroups.name, status: essaySubmissions.status, score: essaySubmissions.score,
    })
    .from(classMembers)
    .innerJoin(essayTasks, eq(essayTasks.classId, classMembers.classId))
    .innerJoin(classGroups, eq(classGroups.id, essayTasks.classId))
    .leftJoin(essaySubmissions, and(eq(essaySubmissions.taskId, essayTasks.id), eq(essaySubmissions.studentId, studentId)))
    .where(eq(classMembers.studentId, studentId))
    .orderBy(desc(essayTasks.createdAt))
    .limit(200);
}

async function taskForStudent(studentId: string, taskId: string) {
  const [t] = await db
    .select({ id: essayTasks.id, title: essayTasks.title, instructions: essayTasks.instructions, maxScore: essayTasks.maxScore, dueAt: essayTasks.dueAt })
    .from(essayTasks)
    .innerJoin(classMembers, and(eq(classMembers.classId, essayTasks.classId), eq(classMembers.studentId, studentId)))
    .where(eq(essayTasks.id, taskId))
    .limit(1);
  return t ?? null;
}

export async function getStudentTask(studentId: string, taskId: string) {
  const task = await taskForStudent(studentId, taskId);
  if (!task) return null;
  const [s] = await db
    .select({
      id: essaySubmissions.id, body: essaySubmissions.body, fileName: essaySubmissions.fileName, fileSize: essaySubmissions.fileSize,
      hasFile: sql<boolean>`${essaySubmissions.fileUrl} is not null`, status: essaySubmissions.status, score: essaySubmissions.score,
      feedback: essaySubmissions.feedback, submittedAt: essaySubmissions.submittedAt, gradedAt: essaySubmissions.gradedAt,
    })
    .from(essaySubmissions)
    .where(and(eq(essaySubmissions.taskId, taskId), eq(essaySubmissions.studentId, studentId)))
    .limit(1);
  return { task, submission: s ?? null };
}

/**
 * Create or replace the student's essay. A graded essay or a task past its deadline is locked.
 * `file`: new upload; `removeFile`: drop the old one. Returns the file url that was replaced (to delete from storage).
 */
export async function submitEssay(studentId: string, taskId: string, input: { body: string | null; file?: { url: string; name: string; size: number | null }; removeFile?: boolean }): Promise<string | null> {
  const task = await taskForStudent(studentId, taskId);
  if (!task) throw new EssayError("not_found", "Tapşırıq tapılmadı.");
  if (pastDue(task.dueAt)) throw new EssayError("closed", "Son tarix keçib, artıq göndərmək olmur.");
  const [old] = await db.select().from(essaySubmissions).where(and(eq(essaySubmissions.taskId, taskId), eq(essaySubmissions.studentId, studentId))).limit(1);
  if (old?.status === "graded") throw new EssayError("graded", "Esse qiymətləndirilib, dəyişmək olmur.");
  const keepOld = !!old?.fileUrl && !input.file && !input.removeFile;
  if (!input.body && !input.file && !keepOld) throw new EssayError("forbidden", "Mətn yazın və ya fayl yükləyin.");
  const fileCols = input.file
    ? { fileUrl: input.file.url, fileName: input.file.name.slice(0, 200), fileSize: input.file.size }
    : keepOld ? {} : { fileUrl: null, fileName: null, fileSize: null };
  const now = new Date();
  await db
    .insert(essaySubmissions)
    .values({ taskId, studentId, body: input.body, ...(input.file ? fileCols : {}), submittedAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: [essaySubmissions.taskId, essaySubmissions.studentId], set: { body: input.body, ...fileCols, updatedAt: now } });
  if (!old) {
    const [t] = await db.select({ teacherId: essayTasks.teacherId, title: essayTasks.title }).from(essayTasks).where(eq(essayTasks.id, taskId)).limit(1);
    const [stu] = await db.select({ name: users.name }).from(users).where(eq(users.id, studentId)).limit(1);
    if (t?.teacherId) await notify(t.teacherId, "Yeni esse göndərildi", `${stu?.name ?? "Şagird"}: ${t.title}`, `/muellim/esseler/${taskId}`);
  }
  return old?.fileUrl && old.fileUrl !== input.file?.url && (input.file || input.removeFile) ? old.fileUrl : null;
}

/* ───────────── file access ───────────── */

/** The file url of a submission, only for its student, the teacher of the task, or an admin. */
export async function getFileForViewer(viewer: Who, submissionId: string): Promise<string | null> {
  const [s] = await db
    .select({ url: essaySubmissions.fileUrl, studentId: essaySubmissions.studentId, teacherId: essayTasks.teacherId })
    .from(essaySubmissions)
    .innerJoin(essayTasks, eq(essayTasks.id, essaySubmissions.taskId))
    .where(eq(essaySubmissions.id, submissionId))
    .limit(1);
  if (!s?.url) return null;
  const ok = viewer.role === "admin" || s.studentId === viewer.id || (viewer.role === "teacher" && s.teacherId === viewer.id);
  return ok ? s.url : null;
}
