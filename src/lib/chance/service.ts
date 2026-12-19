import { and, desc, eq, ilike, inArray, ne, isNotNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { admissionProfiles, admissionTargets } from "@/db/chance-schema";
import { admissionScores, examAttempts, exams, subjects } from "@/db/schema";
import { isReleased } from "@/lib/exam/release";
import {
  ATTEMPTS_PER_SUBJECT, MAX_TARGETS, PROFILES, escapeLike, matchesKey, topicGain,
  type ProfileId, type SubjectStat, isProfileId,
} from "./rules";

export class ChanceError extends Error {
  constructor(public code: "invalid" | "limit" | "not_found" | "profile", message: string) {
    super(message);
  }
}

/** The newest year that has admission scores. */
export async function latestYear(): Promise<number | null> {
  const [r] = await db.select({ y: sql<number | null>`max(${admissionScores.year})` }).from(admissionScores);
  return r?.y ?? null;
}

export async function getProfile(userId: string): Promise<{ profile: ProfileId | null; graduation: number | null }> {
  const [r] = await db.select().from(admissionProfiles).where(eq(admissionProfiles.userId, userId)).limit(1);
  if (!r || !isProfileId(r.profile)) return { profile: null, graduation: null };
  return { profile: r.profile, graduation: r.graduationScore === null ? null : Number(r.graduationScore) };
}

/** Saves the group and the graduation score. Targets that belong to another group are dropped when the group changes. */
export async function saveProfile(userId: string, profile: ProfileId, graduation: number | null): Promise<void> {
  if (!isProfileId(profile)) throw new ChanceError("invalid", "Qrupu seçin.");
  const year = await latestYear();
  await db.transaction(async (tx) => {
    await tx
      .insert(admissionProfiles)
      .values({ userId, profile, graduationScore: graduation === null ? null : String(graduation), updatedAt: new Date() })
      .onConflictDoUpdate({ target: admissionProfiles.userId, set: { profile, graduationScore: graduation === null ? null : String(graduation), updatedAt: new Date() } });
    await tx.delete(admissionTargets).where(
      and(
        eq(admissionTargets.userId, userId),
        year === null
          ? sql`true`
          : sql`not exists (select 1 from ${admissionScores} a where a.year = ${year} and a.code = ${admissionTargets.code} and a.lang = ${admissionTargets.lang} and a.group_no = ${PROFILES[profile].groupNo})`,
      ),
    );
  });
}

export interface TargetRow {
  code: string; lang: string; name: string | null; university: string | null; studyForm: string | null;
  score: number | null; stateScore: number | null; scoreText: string | null; stateText: string | null; paidOnly: boolean; year: number | null;
}

/** The student's targets with the newest published scores. `name === null` means the specialty is not in the newest publication. */
export async function listTargets(userId: string): Promise<TargetRow[]> {
  const year = await latestYear();
  const rows = await db
    .select({
      code: admissionTargets.code, lang: admissionTargets.lang,
      name: admissionScores.name, university: admissionScores.university, studyForm: admissionScores.studyForm,
      score: admissionScores.score, stateScore: admissionScores.stateScore, scoreText: admissionScores.scoreText, stateText: admissionScores.stateText,
      paidOnly: admissionScores.paidOnly, year: admissionScores.year,
    })
    .from(admissionTargets)
    .leftJoin(admissionScores, and(eq(admissionScores.code, admissionTargets.code), eq(admissionScores.lang, admissionTargets.lang), year === null ? sql`false` : eq(admissionScores.year, year)))
    .where(eq(admissionTargets.userId, userId))
    .orderBy(admissionTargets.createdAt);
  return rows.map((r) => ({
    ...r, score: r.score === null ? null : Number(r.score), stateScore: r.stateScore === null ? null : Number(r.stateScore), paidOnly: r.paidOnly ?? false,
  }));
}

export interface Specialty {
  code: string; lang: string; name: string; university: string; studyForm: string;
  scoreText: string | null; stateText: string | null; paidOnly: boolean; year: number;
}

/** Specialties of the student's group in the newest year, for the picker. Ability-exam specialties are left out (their scores are not comparable). */
export async function searchSpecialties(userId: string, groupNo: number, q: string, limit = 40): Promise<Specialty[]> {
  const year = await latestYear();
  if (year === null) return [];
  const term = q.trim().slice(0, 80);
  const like = term ? `%${escapeLike(term)}%` : null;
  const rows = await db
    .select({
      code: admissionScores.code, lang: admissionScores.lang, name: admissionScores.name, university: admissionScores.university, studyForm: admissionScores.studyForm,
      scoreText: admissionScores.scoreText, stateText: admissionScores.stateText, paidOnly: admissionScores.paidOnly, year: admissionScores.year,
    })
    .from(admissionScores)
    .where(
      and(
        eq(admissionScores.year, year), eq(admissionScores.groupNo, groupNo), eq(admissionScores.special, 0),
        sql`not exists (select 1 from ${admissionTargets} t where t.user_id = ${userId} and t.code = ${admissionScores.code} and t.lang = ${admissionScores.lang})`,
        like ? or(ilike(admissionScores.name, like), ilike(admissionScores.university, like), ilike(admissionScores.code, like)) : undefined,
      ),
    )
    .orderBy(admissionScores.sortOrder)
    .limit(Math.min(limit, 100));
  return rows;
}

export async function addTarget(userId: string, code: string, lang: string): Promise<void> {
  const { profile } = await getProfile(userId);
  if (!profile) throw new ChanceError("profile", "Əvvəlcə qrupunuzu seçin.");
  const year = await latestYear();
  const [spec] = year === null ? [] : await db
    .select({ code: admissionScores.code })
    .from(admissionScores)
    .where(and(eq(admissionScores.year, year), eq(admissionScores.code, code), eq(admissionScores.lang, lang), eq(admissionScores.groupNo, PROFILES[profile].groupNo), eq(admissionScores.special, 0)))
    .limit(1);
  if (!spec) throw new ChanceError("not_found", "İxtisas tapılmadı və ya sizin qrupa aid deyil.");
  // The student's profile row is locked for the whole check-and-insert, so parallel requests of one student queue up
  // and cannot pass the limit (a plain "count then insert" lets two requests both see 4).
  await db.transaction(async (tx) => {
    await tx.execute(sql`select 1 from admission_profiles where user_id = ${userId}::uuid for update`);
    const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(admissionTargets).where(eq(admissionTargets.userId, userId));
    const [dup] = await tx.select({ code: admissionTargets.code }).from(admissionTargets).where(and(eq(admissionTargets.userId, userId), eq(admissionTargets.code, code), eq(admissionTargets.lang, lang))).limit(1);
    if (dup) return;
    if ((c?.n ?? 0) >= MAX_TARGETS) throw new ChanceError("limit", `Ən çox ${MAX_TARGETS} hədəf ixtisas seçə bilərsiniz.`);
    await tx.insert(admissionTargets).values({ userId, code, lang });
  });
}

export async function removeTarget(userId: string, code: string, lang: string): Promise<void> {
  await db.delete(admissionTargets).where(and(eq(admissionTargets.userId, userId), eq(admissionTargets.code, code), eq(admissionTargets.lang, lang)));
}

export interface TopicGain { subject: string; topic: string; lostPoints: number; gain: number }
export interface Analysis {
  stats: SubjectStat[];
  /** Subjects of the group that do not exist on the site at all (name not matched). */
  unmatched: string[];
  topics: TopicGain[];
}

/**
 * Per subject of the group: the newest released exams of the student (up to ATTEMPTS_PER_SUBJECT), their average and best percentage,
 * and the topics where the most points were lost. Exams whose results are not released yet are never used.
 */
export async function getAnalysis(userId: string, profile: ProfileId, now = new Date()): Promise<Analysis> {
  const allSubjects = await db.select({ id: subjects.id, name: subjects.name }).from(subjects);
  const stats: SubjectStat[] = [];
  const unmatched: string[] = [];
  const topics: TopicGain[] = [];

  for (const slot of PROFILES[profile].slots) {
    const ids = allSubjects.filter((s) => matchesKey(s.name, slot.key)).map((s) => s.id);
    const base = { key: slot.key, label: slot.label, weight: slot.weight };
    if (!ids.length) {
      unmatched.push(slot.label);
      stats.push({ ...base, attempts: 0, avg: null, best: null });
      continue;
    }
    const rows = await db
      .select({ a: examAttempts, e: exams })
      .from(examAttempts)
      .innerJoin(exams, eq(exams.id, examAttempts.examId))
      .where(and(eq(examAttempts.userId, userId), inArray(exams.subjectId, ids), ne(examAttempts.status, "in_progress"), isNotNull(examAttempts.percentage)))
      .orderBy(desc(examAttempts.submittedAt))
      .limit(30);
    const used = rows.filter((r) => isReleased(r.e, now)).slice(0, ATTEMPTS_PER_SUBJECT);
    if (!used.length) {
      stats.push({ ...base, attempts: 0, avg: null, best: null });
      continue;
    }
    const pcts = used.map((r) => Number(r.a.percentage));
    stats.push({ ...base, attempts: used.length, avg: Math.round((pcts.reduce((a, b) => a + b, 0) / pcts.length) * 10) / 10, best: Math.max(...pcts) });

    // Points earned vs possible per topic over exactly those attempts (unanswered questions count as lost).
    const attemptIds = used.map((r) => r.a.id);
    const res = await db.execute(sql`
      select q.topic_id as topic_id, t.name as topic_name,
             sum(coalesce(eq.points_override, q.points))::float8 as max_pts,
             sum(coalesce(aa.points_awarded, 0))::float8 as got_pts
      from exam_attempts a
      cross join lateral jsonb_array_elements_text(a.question_order) as qo(qid)
      join questions q on q.id = qo.qid::uuid
      join exam_questions eq on eq.exam_id = a.exam_id and eq.question_id = q.id
      left join attempt_answers aa on aa.attempt_id = a.id and aa.question_id = q.id
      left join topics t on t.id = q.topic_id
      where a.id in (${sql.join(attemptIds.map((i) => sql`${i}::uuid`), sql`, `)})
      group by q.topic_id, t.name`);
    const rowsT = res.rows as { topic_id: string | null; topic_name: string | null; max_pts: number; got_pts: number }[];
    const subjectMax = rowsT.reduce((a, r) => a + Number(r.max_pts), 0);
    for (const r of rowsT) {
      if (!r.topic_id || !r.topic_name) continue; // questions without a topic cannot be turned into advice
      const lost = Math.max(0, Number(r.max_pts) - Number(r.got_pts));
      const gain = topicGain(lost, subjectMax, slot.weight);
      if (gain >= 0.1) topics.push({ subject: slot.label, topic: r.topic_name, lostPoints: Math.round(lost * 10) / 10, gain });
    }
  }
  topics.sort((a, b) => b.gain - a.gain);
  return { stats, unmatched, topics: topics.slice(0, 8) };
}
