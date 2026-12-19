import { sql } from "drizzle-orm";
import { db } from "@/db";
import { analyzeQuestion, type OptionPick, type QuestionAnalysis, GROUP_SHARE } from "./rules";

export type Viewer = { id: string; role: string };

export type ExamListRow = { id: string; title: string; subject: string; attempts: number };

export type OptionRow = OptionPick & { text: string };

export type QuestionStat = {
  id: string;
  order: number;
  text: string;
  type: string;
  difficulty: string;
  topic: string | null;
  appeared: number;
  analysis: QuestionAnalysis;
  options: OptionRow[];
};

export type ExamStats = {
  exam: { id: string; title: string; subject: string };
  attempts: number;
  avgPercent: number | null;
  questions: QuestionStat[];
};

const num = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));

/** Admins see every exam; a teacher only the exams they created. */
const scope = (v: Viewer) => (v.role === "admin" ? sql`true` : sql`e.created_by = ${v.id}::uuid`);

export async function listExams(v: Viewer): Promise<ExamListRow[]> {
  const r = await db.execute(sql`
    select e.id, e.title, s.name as subject,
      (select count(*) from exam_attempts a where a.exam_id = e.id and a.status <> 'in_progress' and a.percentage is not null) as attempts
    from exams e join subjects s on s.id = e.subject_id
    where ${scope(v)}
    order by e.starts_at desc
    limit 200`);
  return (r.rows as Record<string, unknown>[]).map((x) => ({ id: String(x.id), title: String(x.title), subject: String(x.subject), attempts: num(x.attempts) }));
}

/** Per-question statistics of one exam, or null when the exam does not exist or is not the viewer's. */
export async function getExamStats(v: Viewer, examId: string): Promise<ExamStats | null> {
  const head = await db.execute(sql`
    select e.id, e.title, s.name as subject from exams e join subjects s on s.id = e.subject_id
    where e.id = ${examId}::uuid and ${scope(v)}`);
  const h = (head.rows as Record<string, unknown>[])[0];
  if (!h) return null;

  const att = await db.execute(sql`
    select count(*) as n, avg(percentage)::float as avg from exam_attempts
    where exam_id = ${examId}::uuid and status <> 'in_progress' and percentage is not null`);
  const a = (att.rows as Record<string, unknown>[])[0] ?? {};
  const attempts = num(a.n);

  // Rank finished attempts by result; the top and bottom ~27% give the discrimination index.
  const qs = await db.execute(sql`
    with att as (
      select id, question_order,
        row_number() over (order by percentage desc, id) as rn,
        count(*) over () as n
      from exam_attempts
      where exam_id = ${examId}::uuid and status <> 'in_progress' and percentage is not null
    ), g as (select *, ceil(n * ${GROUP_SHARE}::float)::int as k from att)
    select eq.question_id as id, eq.order_index, qs.text, qs.type, qs.difficulty, t.name as topic,
      count(g.id) as appeared,
      count(*) filter (where aa.selected_option_id is not null or aa.numeric_value is not null) as answered,
      count(*) filter (where aa.is_correct) as correct,
      count(*) filter (where g.rn <= g.k) as top_n,
      count(*) filter (where aa.is_correct and g.rn <= g.k) as top_correct,
      count(*) filter (where g.rn > g.n - g.k) as bot_n,
      count(*) filter (where aa.is_correct and g.rn > g.n - g.k) as bot_correct
    from exam_questions eq
    join questions qs on qs.id = eq.question_id
    left join topics t on t.id = qs.topic_id
    left join g on jsonb_exists(g.question_order, eq.question_id::text)
    left join attempt_answers aa on aa.attempt_id = g.id and aa.question_id = eq.question_id
    where eq.exam_id = ${examId}::uuid
    group by eq.question_id, eq.order_index, qs.text, qs.type, qs.difficulty, t.name
    order by eq.order_index, eq.question_id`);

  const ops = await db.execute(sql`
    select qo.question_id, qo.id, qo.text, qo.is_correct, qo.order_index,
      (select count(*) from attempt_answers aa join exam_attempts a on a.id = aa.attempt_id
        where aa.selected_option_id = qo.id and a.exam_id = ${examId}::uuid
          and a.status <> 'in_progress' and a.percentage is not null) as picks
    from question_options qo
    where qo.question_id in (select question_id from exam_questions where exam_id = ${examId}::uuid)
    order by qo.question_id, qo.order_index`);
  const byQ = new Map<string, OptionRow[]>();
  for (const o of ops.rows as Record<string, unknown>[]) {
    const k = String(o.question_id);
    const list = byQ.get(k) ?? [];
    list.push({ id: String(o.id), text: String(o.text), isCorrect: Boolean(o.is_correct), picks: num(o.picks) });
    byQ.set(k, list);
  }

  const questions = (qs.rows as Record<string, unknown>[]).map((r, i): QuestionStat => ({
    id: String(r.id),
    order: i + 1,
    text: String(r.text),
    type: String(r.type),
    difficulty: String(r.difficulty),
    topic: r.topic === null ? null : String(r.topic),
    appeared: num(r.appeared),
    analysis: analyzeQuestion(
      { appeared: num(r.appeared), answered: num(r.answered), correct: num(r.correct), topN: num(r.top_n), topCorrect: num(r.top_correct), botN: num(r.bot_n), botCorrect: num(r.bot_correct) },
      attempts,
    ),
    options: byQ.get(String(r.id)) ?? [],
  }));

  return {
    exam: { id: String(h.id), title: String(h.title), subject: String(h.subject) },
    attempts,
    avgPercent: a.avg === null || a.avg === undefined ? null : Math.round(Number(a.avg) * 10) / 10,
    questions,
  };
}
