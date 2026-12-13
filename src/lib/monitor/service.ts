import { and, asc, desc, eq, gt, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { examMonitorEvents, examMonitorReviews, examMonitorTabs } from "@/db/monitor-schema";
import { examAttempts, exams, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { MAX_EVENTS_PER_ATTEMPT, TAB_ALIVE_MS, emptyCounts, isClientId, normalizeEvents, suspicion, type Counts, type Decision, type EventType } from "./rules";

export class MonitorError extends Error {
  constructor(public code: "not_found" | "forbidden" | "invalid", message: string) {
    super(message);
  }
}

export interface MonitorBatch {
  attemptId: string;
  tabId: string | null;
  sentAt: number;
  closing: boolean;
  events: unknown;
}

/**
 * Stores one batch from the student's browser.
 * - the attempt must belong to the caller;
 * - events after the attempt ended are dropped (monitoring stops with the exam) and `closed` tells the browser to stop;
 * - a repeated send is harmless: (attempt, client id) is unique;
 * - two pages open at the same time for one attempt are noticed and logged once per pair.
 */
export async function recordEvents(userId: string, b: MonitorBatch, now = new Date()): Promise<{ status: "ok"; closed: boolean; accepted: number } | { status: "not_found" }> {
  const [a] = await db
    .select({ id: examAttempts.id, userId: examAttempts.userId, examId: examAttempts.examId, status: examAttempts.status, startedAt: examAttempts.startedAt, deadlineAt: examAttempts.deadlineAt, submittedAt: examAttempts.submittedAt })
    .from(examAttempts)
    .where(eq(examAttempts.id, b.attemptId))
    .limit(1);
  if (!a || a.userId !== userId) return { status: "not_found" };
  const open = a.status === "in_progress";
  const finishedAt = open ? null : (a.submittedAt ?? a.deadlineAt);

  const { accepted } = normalizeEvents(b.events, { now, sentAt: b.sentAt, startedAt: a.startedAt, finishedAt });
  let stored = 0;

  if (accepted.length) {
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(examMonitorEvents).where(eq(examMonitorEvents.attemptId, a.id));
    const room = Math.max(0, MAX_EVENTS_PER_ATTEMPT - n);
    const rows = accepted.slice(0, room).map((e) => ({
      attemptId: a.id, examId: a.examId, userId, clientId: e.clientId, type: e.type, occurredAt: e.occurredAt, durationMs: e.durationMs, receivedAt: now, tabId: b.tabId,
    }));
    if (rows.length) {
      const ins = await db.insert(examMonitorEvents).values(rows).onConflictDoNothing({ target: [examMonitorEvents.attemptId, examMonitorEvents.clientId] }).returning({ id: examMonitorEvents.id });
      stored = ins.length;
    }
  }

  if (open && b.tabId && isClientId(b.tabId)) {
    if (b.closing) {
      // The page says it is closing: mark it as not alive so a reload is not mistaken for a second page.
      await db.update(examMonitorTabs).set({ lastSeen: new Date(now.getTime() - 3_600_000) }).where(and(eq(examMonitorTabs.attemptId, a.id), eq(examMonitorTabs.tabId, b.tabId)));
    } else {
      const [me] = await db
        .insert(examMonitorTabs)
        .values({ attemptId: a.id, tabId: b.tabId, firstSeen: now, lastSeen: now })
        .onConflictDoUpdate({ target: [examMonitorTabs.attemptId, examMonitorTabs.tabId], set: { lastSeen: now } })
        .returning({ firstSeen: examMonitorTabs.firstSeen });
      // Another page that is alive now AND was still alive after this page appeared = two pages open together.
      const others = await db
        .select({ tabId: examMonitorTabs.tabId })
        .from(examMonitorTabs)
        .where(and(eq(examMonitorTabs.attemptId, a.id), ne(examMonitorTabs.tabId, b.tabId), gt(examMonitorTabs.lastSeen, new Date(now.getTime() - TAB_ALIVE_MS)), gt(examMonitorTabs.lastSeen, me.firstSeen)));
      for (const o of others) {
        const pair = [b.tabId, o.tabId].sort().join("").slice(0, 60);
        const ins = await db
          .insert(examMonitorEvents)
          .values({ attemptId: a.id, examId: a.examId, userId, clientId: `dup${pair}`.slice(0, 64), type: "duplicate_session", occurredAt: now, durationMs: null, receivedAt: now, tabId: b.tabId })
          .onConflictDoNothing({ target: [examMonitorEvents.attemptId, examMonitorEvents.clientId] })
          .returning({ id: examMonitorEvents.id });
        stored += ins.length;
      }
    }
  }
  return { status: "ok", closed: !open, accepted: stored };
}

/* ───────────── admin ───────────── */

const isAdmin = (a: { role: string }) => a.role === "admin";

export interface MonitoredRow {
  attemptId: string; examId: string; studentName: string; examTitle: string; status: string; startedAt: Date; submittedAt: Date | null;
  counts: Counts; score: number; level: "low" | "medium" | "high"; decision: string | null;
}

/** One row per monitored attempt, newest first. `level` and `decision` filters are applied after counting. */
export async function listMonitored(actor: { role: string }, f: { examId?: string; decision?: string; level?: string } = {}): Promise<MonitoredRow[]> {
  if (!isAdmin(actor)) throw new MonitorError("forbidden", "İcazə yoxdur.");
  const ev = examMonitorEvents;
  const cnt = (t: EventType) => sql<number>`count(*) filter (where ${ev.type} = ${t})::int`;
  const rows = await db
    .select({
      attemptId: examAttempts.id, examId: examAttempts.examId, studentName: users.name, examTitle: exams.title, status: examAttempts.status,
      startedAt: examAttempts.startedAt, submittedAt: examAttempts.submittedAt, decision: examMonitorReviews.decision,
      tab_hidden: cnt("tab_hidden"), window_blur: cnt("window_blur"), page_exit: cnt("page_exit"), page_reload: cnt("page_reload"),
      page_return: cnt("page_return"), offline: cnt("offline"), duplicate_session: cnt("duplicate_session"), monitor_start: cnt("monitor_start"),
      awayMs: sql<number>`coalesce(sum(${ev.durationMs}) filter (where ${ev.type} in ('tab_hidden','window_blur')), 0)::bigint`,
    })
    .from(ev)
    .innerJoin(examAttempts, eq(examAttempts.id, ev.attemptId))
    .innerJoin(users, eq(users.id, examAttempts.userId))
    .innerJoin(exams, eq(exams.id, examAttempts.examId))
    .leftJoin(examMonitorReviews, eq(examMonitorReviews.attemptId, examAttempts.id))
    .where(f.examId ? eq(examAttempts.examId, f.examId) : undefined)
    .groupBy(examAttempts.id, users.name, exams.title, examMonitorReviews.decision)
    .orderBy(desc(examAttempts.startedAt))
    .limit(300);
  const out = rows.map((r) => {
    const counts: Counts = { ...emptyCounts(), tab_hidden: r.tab_hidden, window_blur: r.window_blur, page_exit: r.page_exit, page_reload: r.page_reload, page_return: r.page_return, offline: r.offline, duplicate_session: r.duplicate_session, monitor_start: r.monitor_start, awayMs: Number(r.awayMs) };
    const s = suspicion(counts);
    return { attemptId: r.attemptId, examId: r.examId, studentName: r.studentName, examTitle: r.examTitle, status: r.status, startedAt: r.startedAt, submittedAt: r.submittedAt, counts, score: s.score, level: s.level, decision: r.decision };
  });
  return out.filter((r) => (!f.decision || f.decision === "all" ? true : f.decision === "pending" ? r.decision === null : r.decision === f.decision) && (!f.level || f.level === "all" ? true : r.level === f.level));
}

/** Exams that have monitoring data, for the filter. */
export async function listMonitoredExams(actor: { role: string }) {
  if (!isAdmin(actor)) throw new MonitorError("forbidden", "İcazə yoxdur.");
  return db.select({ id: exams.id, title: exams.title }).from(exams).where(sql`exists (select 1 from ${examMonitorEvents} m where m.exam_id = ${exams.id})`).orderBy(asc(exams.title)).limit(200);
}

export async function getAttemptMonitor(actor: { role: string }, attemptId: string) {
  if (!isAdmin(actor)) throw new MonitorError("forbidden", "İcazə yoxdur.");
  const [a] = await db
    .select({ id: examAttempts.id, studentName: users.name, examTitle: exams.title, status: examAttempts.status, startedAt: examAttempts.startedAt, deadlineAt: examAttempts.deadlineAt, submittedAt: examAttempts.submittedAt })
    .from(examAttempts)
    .innerJoin(users, eq(users.id, examAttempts.userId))
    .innerJoin(exams, eq(exams.id, examAttempts.examId))
    .where(eq(examAttempts.id, attemptId))
    .limit(1);
  if (!a) throw new MonitorError("not_found", "Cəhd tapılmadı.");
  const events = await db
    .select({ id: examMonitorEvents.id, type: examMonitorEvents.type, occurredAt: examMonitorEvents.occurredAt, durationMs: examMonitorEvents.durationMs })
    .from(examMonitorEvents)
    .where(eq(examMonitorEvents.attemptId, attemptId))
    .orderBy(asc(examMonitorEvents.occurredAt), asc(examMonitorEvents.receivedAt));
  const [review] = await db
    .select({ decision: examMonitorReviews.decision, note: examMonitorReviews.note, reviewedAt: examMonitorReviews.reviewedAt, reviewer: users.name })
    .from(examMonitorReviews)
    .leftJoin(users, eq(users.id, examMonitorReviews.reviewedBy))
    .where(eq(examMonitorReviews.attemptId, attemptId))
    .limit(1);
  const counts = emptyCounts();
  for (const e of events) {
    if (e.type in counts) (counts as unknown as Record<string, number>)[e.type]++;
    if ((e.type === "tab_hidden" || e.type === "window_blur") && e.durationMs) counts.awayMs += e.durationMs;
  }
  return { attempt: a, events, review: review ?? null, counts, ...suspicion(counts) };
}

export async function saveReview(actor: { id: string; role: string }, attemptId: string, decision: Decision, note: string | null) {
  if (!isAdmin(actor)) throw new MonitorError("forbidden", "İcazə yoxdur.");
  const [a] = await db.select({ id: examAttempts.id }).from(examAttempts).where(eq(examAttempts.id, attemptId)).limit(1);
  if (!a) throw new MonitorError("not_found", "Cəhd tapılmadı.");
  await db
    .insert(examMonitorReviews)
    .values({ attemptId, decision, note, reviewedBy: actor.id, reviewedAt: new Date() })
    .onConflictDoUpdate({ target: examMonitorReviews.attemptId, set: { decision, note, reviewedBy: actor.id, reviewedAt: new Date() } });
  await audit(actor.id, "monitor.review", "attempt", attemptId, { decision });
}
