import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid, varchar } from "drizzle-orm/pg-core";
import { examAttempts, exams, users } from "./schema";

/**
 * Exam monitoring: an append-only log of what the student's browser reported during an attempt, plus the
 * admin's decision about it. Added through its own schema file:
 * drizzle.config.ts → schema: [..., "./src/db/monitor-schema.ts"].
 *
 * Events are facts ("the tab was hidden for 42 s"), not accusations. Only an admin's review turns them into a decision.
 */
export const examMonitorEvents = pgTable(
  "exam_monitor_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    attemptId: uuid("attempt_id").notNull().references(() => examAttempts.id, { onDelete: "cascade" }),
    examId: uuid("exam_id").notNull().references(() => exams.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    /** Random id made by the browser; (attempt, client id) is unique, so a retried send never duplicates an event. */
    clientId: varchar("client_id", { length: 64 }).notNull(),
    type: varchar("type", { length: 24 }).notNull(),
    /** When it happened (browser time, corrected by the server using the clock offset of the request). */
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    durationMs: integer("duration_ms"),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    tabId: varchar("tab_id", { length: 64 }),
  },
  (t) => [
    uniqueIndex("exam_monitor_events_client_uq").on(t.attemptId, t.clientId),
    index("exam_monitor_events_attempt_idx").on(t.attemptId, t.occurredAt),
    index("exam_monitor_events_exam_idx").on(t.examId),
    check("exam_monitor_events_type_ck", sql`${t.type} in ('monitor_start','tab_hidden','window_blur','page_exit','page_reload','page_return','offline','duplicate_session')`),
    check("exam_monitor_events_duration_ck", sql`${t.durationMs} is null or (${t.durationMs} >= 0 and ${t.durationMs} <= 86400000)`),
  ],
);

/** Open pages per attempt (one row per browser page load), used only to notice two pages open at the same time. */
export const examMonitorTabs = pgTable(
  "exam_monitor_tabs",
  {
    attemptId: uuid("attempt_id").notNull().references(() => examAttempts.id, { onDelete: "cascade" }),
    tabId: varchar("tab_id", { length: 64 }).notNull(),
    firstSeen: timestamp("first_seen", { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp("last_seen", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.attemptId, t.tabId] })],
);

/** The admin's decision for one attempt. No row = not reviewed yet. */
export const examMonitorReviews = pgTable(
  "exam_monitor_reviews",
  {
    attemptId: uuid("attempt_id").primaryKey().references(() => examAttempts.id, { onDelete: "cascade" }),
    /** "no_violation" | "technical" | "violation" */
    decision: varchar("decision", { length: 16 }).notNull(),
    note: text("note"),
    reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("exam_monitor_reviews_decision_ck", sql`${t.decision} in ('no_violation','technical','violation')`)],
);
