/** Pure rules for question statistics. No database here, so everything is unit-testable. */

/** Below this many finished attempts the numbers are too noisy to flag anything. */
export const MIN_ATTEMPTS = 10;
/** Share of attempts forming the "top" and "bottom" groups for the discrimination index. */
export const GROUP_SHARE = 0.27;

export type Flag = "hard" | "easy" | "weak" | "key" | "blank";

export const FLAG_LABEL: Record<Flag, string> = {
  hard: "Çox çətin",
  easy: "Çox asan",
  weak: "Güclü və zəifi ayırmır",
  key: "Cavab açarını yoxla",
  blank: "Çox boş qalıb",
};

export type QuestionCounts = {
  /** Finished attempts in which this question was shown. */
  appeared: number;
  answered: number;
  correct: number;
  topN: number;
  topCorrect: number;
  botN: number;
  botCorrect: number;
};

export type OptionPick = { id: string; isCorrect: boolean; picks: number };

export type QuestionAnalysis = {
  /** Share of correct answers among everyone who saw the question (unanswered counts as wrong), 0..1. */
  pCorrect: number | null;
  /** Share of attempts that left the question empty, 0..1. */
  blank: number | null;
  /** Upper-group correct rate minus lower-group correct rate, -1..1. Null when the sample is too small. */
  discrimination: number | null;
  flags: Flag[];
};

const rate = (a: number, b: number): number | null => (b > 0 ? a / b : null);

/** Number of attempts in each of the top / bottom groups. */
export function groupSize(n: number): number {
  return n <= 0 ? 0 : Math.ceil(n * GROUP_SHARE);
}

export function analyzeQuestion(c: QuestionCounts, totalAttempts: number): QuestionAnalysis {
  const pCorrect = rate(c.correct, c.appeared);
  const blank = c.appeared > 0 ? Math.max(0, c.appeared - c.answered) / c.appeared : null;
  const hi = rate(c.topCorrect, c.topN);
  const lo = rate(c.botCorrect, c.botN);
  const enough = totalAttempts >= MIN_ATTEMPTS && c.appeared >= MIN_ATTEMPTS;
  const discrimination = enough && hi !== null && lo !== null ? Math.round((hi - lo) * 100) / 100 : null;

  const flags: Flag[] = [];
  if (enough && pCorrect !== null) {
    if (pCorrect < 0.2) flags.push("hard");
    if (pCorrect > 0.95) flags.push("easy");
    // Very easy and very hard questions discriminate poorly by nature, so that flag only applies in between.
    if (discrimination !== null && discrimination < 0.1 && pCorrect >= 0.2 && pCorrect <= 0.9) flags.push("weak");
    if (discrimination !== null && discrimination < 0) flags.push("key");
    if (blank !== null && blank > 0.4) flags.push("blank");
  }
  return { pCorrect, blank, discrimination, flags };
}

/** Wrong option that most students picked, when it was picked more than the correct one. */
export function trapOption(options: OptionPick[]): string | null {
  const correct = options.filter((o) => o.isCorrect).reduce((a, o) => a + o.picks, 0);
  let best: OptionPick | null = null;
  for (const o of options) if (!o.isCorrect && (!best || o.picks > best.picks)) best = o;
  return best && best.picks > correct && best.picks >= 3 ? best.id : null;
}

export function isUuid(s: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
