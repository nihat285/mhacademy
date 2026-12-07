/**
 * Turns the text of a test book / exam PDF into draft multiple-choice questions.
 *
 * Recognised layout (the usual Azerbaijani test format):
 *   1. Question text ...            <- number followed by "." or ")"
 *   A) ...  B) ...  C) ...  D) ... <- options, on separate lines or all on one line (A–E)
 *   ...
 *   Cavablar: 1-A 2-C 3-B ...       <- answer key at the end ("1.A", "1) A", "1 A" also work)
 * An answer inside a question ("Cavab: B", "Düzgün cavab: C") is used too.
 * This is a pure function with no I/O, so it can be unit-tested and run on pasted text as well.
 *
 * `parseExamFromText` additionally recognises reading-text / listening groups, so a whole exam
 * (including "Mətni oxuyun..." / "Mətni dinləyin..." sections) can be imported in one go, with its
 * questions attached to the right group, in the order they appeared in the source.
 */

export interface DraftQuestion {
  /** Number printed in the source. */
  no: number;
  text: string;
  options: string[];
  /** Index of the correct option, or null when the source gives no answer. */
  correct: number | null;
  /** The reading-text / listening group this question belongs to (parseExamFromText only; null otherwise). */
  groupKey: number | null;
}

export interface ImportResult {
  questions: DraftQuestion[];
  /** Human-readable notes about things the parser could not work out. */
  notes: string[];
}

/**
 * A reading text or listening clip shared by a run of questions. Detected from a fixed heading line
 * the teacher must include in the source, right before the group's questions:
 *   "Mətni oxuyun və 1-4-cü sualları cavablandırın."    <- reading: the paragraphs after it are the text
 *   "Mətni dinləyin və 5-8-ci sualları cavablandırın."  <- listening: audio is uploaded separately;
 *                                                           any text after the heading is kept as a
 *                                                           transcript (hidden during the exam)
 * An optional title in parentheses at the end of the line is used as the group's name, e.g.
 * "Mətni oxuyun və 1-4-cü sualları cavablandırın. (Lake Goygol)".
 */
export interface DraftPassageGroup {
  key: number;
  kind: "text" | "listening";
  title: string;
  body: string | null;
  /** The question range the heading declared ("1-4"), used only to flag a mismatch with what was actually found. */
  declaredRange: [number, number] | null;
}

export interface ExamImportResult extends ImportResult {
  groups: DraftPassageGroup[];
}

const LETTERS = ["A", "B", "C", "D", "E"] as const;
const KEY_HEADING = /^\s*(?:düzgün\s+)?(?:cavab(?:lar)?(?:\s+açarı)?|açar|answers?(?:\s+key)?|key)\s*[:.]?\s*$|^\s*(?:düzgün\s+)?cavablar\s*[:.]/i;
const KEY_PAIR = /(\d{1,3})\s*[-–—.:)]*\s*\(?([A-Ea-e])\)?(?![A-Za-zƏəİıÖöÜüŞşÇçĞğ])/g;
const KEY_LINE = /^(?:\s*\d{1,3}\s*[-–—.:)]*\s*\(?[A-Ea-e]\)?\s*[,;]?)+\s*$/;
const QUESTION_START = /^\s*(\d{1,3})\s*[.)]\s*(\S.*)$/;
const INLINE_ANSWER = /(?:düzgün\s+)?cavab\s*[:\-–]\s*\(?([A-Ea-e])\)?\s*[.)]?\s*$/i;
/** Fixed heading a reading/listening group must start with: the word "mətni" plus "oxuyun" or "dinləyin". */
const GROUP_TITLE = /\(([^)]{2,120})\)\s*$/;
const GROUP_RANGE = /(\d{1,3})\s*[-–]\s*(\d{1,3})/;

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Splits the answer key off the end of the document. */
function splitKey(lines: string[]): { body: string[]; key: [number, number][] } {
  let start = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (KEY_HEADING.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start === -1) {
    // No heading: a trailing run of lines that are nothing but "1-A 2-B ..." pairs.
    let i = lines.length;
    while (i > 0 && (lines[i - 1].trim() === "" || KEY_LINE.test(lines[i - 1]))) i--;
    if (i < lines.length && lines.slice(i).join(" ").match(KEY_PAIR)?.length) start = i;
  }
  if (start === -1) return { body: lines, key: [] };
  const keyText = lines.slice(start).join(" ").replace(KEY_HEADING, " ");
  const key: [number, number][] = [];
  for (const m of keyText.matchAll(KEY_PAIR)) key.push([Number(m[1]), LETTERS.indexOf(m[2].toUpperCase() as (typeof LETTERS)[number])]);
  return { body: lines.slice(0, start), key };
}

/** Finds A) B) C)… in order inside one question block. Returns the question stem and the option texts. */
function splitOptions(block: string): { stem: string; options: string[] } {
  const marks: { letter: number; at: number; end: number }[] = [];
  let from = 0;
  for (let li = 0; li < LETTERS.length; li++) {
    const re = new RegExp(`(?<![A-Za-z0-9ƏəİıÖöÜüŞşÇçĞğ])\\(?${LETTERS[li]}[).]\\s*`, "g");
    re.lastIndex = from;
    const m = re.exec(block);
    if (!m) break;
    marks.push({ letter: li, at: m.index, end: m.index + m[0].length });
    from = m.index + m[0].length;
  }
  if (marks.length < 2) return { stem: squash(block), options: [] };
  const options = marks.map((m, i) => squash(block.slice(m.end, i + 1 < marks.length ? marks[i + 1].at : undefined)));
  return { stem: squash(block.slice(0, marks[0].at)), options };
}

/** A group heading line, or null. Requires the fixed phrase "mətni oxuyun" / "mətni dinləyin" (see DraftPassageGroup). */
function matchGroupHeading(line: string): { kind: "text" | "listening"; title: string; declaredRange: [number, number] | null } | null {
  if (!/mətni\b/i.test(line)) return null;
  const kind: "text" | "listening" | null = /dinləyin/i.test(line) ? "listening" : /oxuyun/i.test(line) ? "text" : null;
  if (!kind) return null;
  const titleM = GROUP_TITLE.exec(line);
  const rangeM = GROUP_RANGE.exec(line);
  return { kind, title: titleM ? squash(titleM[1]) : "", declaredRange: rangeM ? [Number(rangeM[1]), Number(rangeM[2])] : null };
}

type Block = { no: number; lines: string[]; groupKey: number | null };

/** Shared with parseExamFromText: turns question blocks (+ the trailing answer key) into draft questions. */
function blocksToQuestions(blocks: Block[], key: [number, number][]): DraftQuestion[] {
  const used = new Map<number, number>(); // how many times each number has been seen (restarting numbering)
  const questions: DraftQuestion[] = [];
  for (const b of blocks) {
    let text = b.lines.join("\n");
    let correct: number | null = null;
    const inline = INLINE_ANSWER.exec(text.trimEnd());
    if (inline) {
      correct = LETTERS.indexOf(inline[1].toUpperCase() as (typeof LETTERS)[number]);
      text = text.slice(0, inline.index);
    }
    const { stem, options } = splitOptions(text);
    if (correct === null) {
      const nth = used.get(b.no) ?? 0;
      used.set(b.no, nth + 1);
      const hits = key.filter(([n]) => n === b.no);
      const hit = hits[nth] ?? hits[hits.length - 1];
      if (hit) correct = hit[1];
    }
    if (correct !== null && correct >= options.length) correct = null;
    questions.push({ no: b.no, text: stem, options, correct, groupKey: b.groupKey });
  }
  return questions;
}

function baseNotes(questions: DraftQuestion[], key: [number, number][]): string[] {
  const notes: string[] = [];
  if (questions.length === 0) notes.push("Sual tapılmadı. Suallar '1.' və ya '1)' ilə, variantlar isə 'A)' 'B)' ilə başlamalıdır.");
  if (questions.length && key.length === 0) notes.push("Cavab açarı tapılmadı. Düzgün cavabları aşağıda özünüz seçin.");
  const noOpts = questions.filter((q) => q.options.length < 2).length;
  if (noOpts) notes.push(`${noOpts} sualda variantlar tapılmadı. Onları əl ilə yazın və ya silin.`);
  const noAns = questions.filter((q) => q.options.length >= 2 && q.correct === null).length;
  if (noAns && key.length) notes.push(`${noAns} sualın düzgün cavabı tapılmadı. Onları aşağıda seçin.`);
  return notes;
}

/** Plain question-bank import: no groups, a flat list of questions (groupKey is always null). */
export function parseQuestionsFromText(raw: string): ImportResult {
  const lines = raw.replace(/\r/g, "").replace(/ /g, " ").split("\n");
  const { body, key } = splitKey(lines);

  // Group lines into question blocks using the running question number (so numbers inside a question do not split it).
  const blocks: Block[] = [];
  let last = 0;
  for (const line of body) {
    const m = QUESTION_START.exec(line);
    if (m) {
      const n = Number(m[1]);
      const starts = blocks.length === 0 ? n >= 1 && n <= 5 : n === last + 1 || n === 1;
      if (starts) {
        blocks.push({ no: n, lines: [m[2]], groupKey: null });
        last = n;
        continue;
      }
    }
    if (blocks.length) blocks[blocks.length - 1].lines.push(line);
  }

  const questions = blocksToQuestions(blocks, key);
  return { questions, notes: baseNotes(questions, key) };
}

/**
 * Whole-exam import: like parseQuestionsFromText, but also recognises "Mətni oxuyun / dinləyin" headings
 * and attaches each question to the group that was active when it appeared, preserving source order.
 * A question before any heading gets `groupKey: null` (a standalone question, same as the question bank).
 */
export function parseExamFromText(raw: string): ExamImportResult {
  const lines = raw.replace(/\r/g, "").replace(/ /g, " ").split("\n");
  const { body, key } = splitKey(lines);

  const groups: DraftPassageGroup[] = [];
  const blocks: Block[] = [];
  let currentGroup: DraftPassageGroup | null = null;
  let collectingBody = false; // true from a heading until that group's first question starts
  let last = 0;

  for (const line of body) {
    const heading = matchGroupHeading(line);
    if (heading) {
      currentGroup = {
        key: groups.length + 1,
        kind: heading.kind,
        title: heading.title || `${heading.kind === "listening" ? "Dinləmə" : "Mətn"} ${groups.filter((g) => g.kind === heading.kind).length + 1}`,
        body: null,
        declaredRange: heading.declaredRange,
      };
      groups.push(currentGroup);
      collectingBody = true;
      continue;
    }
    const m = QUESTION_START.exec(line);
    if (m) {
      const n = Number(m[1]);
      const starts = blocks.length === 0 ? n >= 1 && n <= 5 : n === last + 1 || n === 1;
      if (starts) {
        collectingBody = false;
        blocks.push({ no: n, lines: [m[2]], groupKey: currentGroup?.key ?? null });
        last = n;
        continue;
      }
    }
    if (collectingBody && currentGroup) {
      currentGroup.body = currentGroup.body ? `${currentGroup.body}\n${line}` : line;
      continue;
    }
    if (blocks.length) blocks[blocks.length - 1].lines.push(line);
  }

  for (const g of groups) {
    if (g.body == null) continue;
    const cleaned = g.body.trim().replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
    g.body = cleaned || null;
  }

  const questions = blocksToQuestions(blocks, key);
  const notes = baseNotes(questions, key);
  for (const g of groups) {
    const count = questions.filter((q) => q.groupKey === g.key).length;
    if (count === 0) {
      notes.push(`"${g.title}" bölməsinə sual tapılmadı. Başlıqdan sonra "1." kimi nömrəli sətir gəlməlidir.`);
    } else if (g.declaredRange) {
      const expected = g.declaredRange[1] - g.declaredRange[0] + 1;
      if (expected > 0 && expected !== count) {
        notes.push(`"${g.title}": başlıqda ${g.declaredRange[0]}–${g.declaredRange[1]} (${expected} sual) yazılıb, ${count} sual tapıldı. Qruplamanı yoxlayın.`);
      }
    }
    if (g.kind === "listening" && g.body) {
      notes.push(`"${g.title}": dinləmə başlığından sonra mətn tapıldı — bu, gizli transkript kimi saxlanılacaq (sınaq zamanı göstərilmir, audionu özünüz yükləməlisiniz).`);
    }
    if (g.kind === "text" && !g.body) {
      notes.push(`"${g.title}": başlıqdan sonra mətn tapılmadı. Mətni başlıqla ilk sual arasına yazın.`);
    }
  }
  return { groups, questions, notes };
}
