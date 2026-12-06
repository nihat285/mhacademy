import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { classGroups, users } from "./schema";

/**
 * Essay tasks: a teacher gives a task to one of their classes, students submit text and/or a PDF/DOCX file,
 * the teacher grades it. Added through its own schema file:
 * drizzle.config.ts → schema: [..., "./src/db/essay-schema.ts"].
 */
export const essayTasks = pgTable(
  "essay_tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    teacherId: uuid("teacher_id").references(() => users.id, { onDelete: "set null" }),
    classId: uuid("class_id").notNull().references(() => classGroups.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 200 }).notNull(),
    instructions: text("instructions"),
    maxScore: integer("max_score").notNull().default(10),
    /** null = no deadline. After this moment students can no longer submit or edit. */
    dueAt: timestamp("due_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("essay_tasks_class_idx").on(t.classId),
    index("essay_tasks_teacher_idx").on(t.teacherId),
    check("essay_tasks_max_ck", sql`${t.maxScore} between 1 and 100`),
  ],
);

export const essaySubmissions = pgTable(
  "essay_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id").notNull().references(() => essayTasks.id, { onDelete: "cascade" }),
    studentId: uuid("student_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    body: text("body"),
    /** Never sent to the browser: downloads go through /api/essays/[id]/fayl, which checks who is asking. */
    fileUrl: text("file_url"),
    fileName: varchar("file_name", { length: 200 }),
    fileSize: integer("file_size"),
    /** "submitted" | "graded". A graded essay is locked for the student. */
    status: varchar("status", { length: 12 }).notNull().default("submitted"),
    score: integer("score"),
    feedback: text("feedback"),
    gradedBy: uuid("graded_by").references(() => users.id, { onDelete: "set null" }),
    gradedAt: timestamp("graded_at", { withTimezone: true }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("essay_submissions_task_student_uq").on(t.taskId, t.studentId),
    index("essay_submissions_student_idx").on(t.studentId),
    check("essay_submissions_status_ck", sql`${t.status} in ('submitted', 'graded')`),
    check("essay_submissions_content_ck", sql`${t.body} is not null or ${t.fileUrl} is not null`),
    check("essay_submissions_score_ck", sql`${t.score} is null or ${t.score} >= 0`),
  ],
);
