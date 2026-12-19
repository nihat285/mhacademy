/** Pure rules for "Mənim şansım". No DB, no I/O. */

export type ProfileId = "1rk" | "1ri" | "2" | "3dt" | "3tc" | "4";
export interface SubjectSlot {
  /** Matched against subject names (accent-insensitive, see matchesKey). */
  key: string;
  label: string;
  /** DİM weight coefficient: the first two subjects of a group count 1.5, the third 1. */
  weight: number;
}
export interface Profile { label: string; groupNo: number; slots: [SubjectSlot, SubjectSlot, SubjectSlot] }

/**
 * Second-stage (blok) subjects and weights per DİM group, from the official "Balların hesablanma qaydası" (dim.gov.az):
 * I (RK altqrupu): Riyaziyyat 1.5, Fizika 1.5, Kimya 1. I (Rİ altqrupu): Riyaziyyat 1.5, Fizika 1.5, İnformatika 1. II: Riyaziyyat 1.5, Coğrafiya 1.5, Tarix 1. III (DT): Azərbaycan dili 1.5, Tarix 1.5,
 * Ədəbiyyat 1. III (TC): Azərbaycan dili 1.5, Tarix 1.5, Coğrafiya 1. IV: Biologiya 1.5, Kimya 1.5, Fizika 1.
 * Each subject is worth at most 100, so the block is at most 1.5×100 + 1.5×100 + 100 = 400.
 */
export const PROFILES: Record<ProfileId, Profile> = {
  "1rk": { label: "I qrup (RK)", groupNo: 1, slots: [{ key: "riyaziyyat", label: "Riyaziyyat", weight: 1.5 }, { key: "fizika", label: "Fizika", weight: 1.5 }, { key: "kimya", label: "Kimya", weight: 1 }] },
  "1ri": { label: "I qrup (Rİ)", groupNo: 1, slots: [{ key: "riyaziyyat", label: "Riyaziyyat", weight: 1.5 }, { key: "fizika", label: "Fizika", weight: 1.5 }, { key: "informatika", label: "İnformatika", weight: 1 }] },
  "2": { label: "II qrup", groupNo: 2, slots: [{ key: "riyaziyyat", label: "Riyaziyyat", weight: 1.5 }, { key: "cografiya", label: "Coğrafiya", weight: 1.5 }, { key: "tarix", label: "Tarix", weight: 1 }] },
  "3dt": { label: "III qrup (DT)", groupNo: 3, slots: [{ key: "azerbaycan dili", label: "Azərbaycan dili", weight: 1.5 }, { key: "tarix", label: "Tarix", weight: 1.5 }, { key: "edebiyyat", label: "Ədəbiyyat", weight: 1 }] },
  "3tc": { label: "III qrup (TC)", groupNo: 3, slots: [{ key: "azerbaycan dili", label: "Azərbaycan dili", weight: 1.5 }, { key: "tarix", label: "Tarix", weight: 1.5 }, { key: "cografiya", label: "Coğrafiya", weight: 1 }] },
  "4": { label: "IV qrup", groupNo: 4, slots: [{ key: "biologiya", label: "Biologiya", weight: 1.5 }, { key: "kimya", label: "Kimya", weight: 1.5 }, { key: "fizika", label: "Fizika", weight: 1 }] },
};
export const PROFILE_IDS = Object.keys(PROFILES) as ProfileId[];
export const isProfileId = (v: unknown): v is ProfileId => typeof v === "string" && (PROFILE_IDS as string[]).includes(v);

export const GRADUATION_MAX = 300;
export const BLOCK_MAX = 400;
/** How many of the newest exams per subject are averaged. */
export const ATTEMPTS_PER_SUBJECT = 3;
export const MAX_TARGETS = 5;

const FOLD: Record<string, string> = { "ə": "e", "ı": "i", "ö": "o", "ü": "u", "ş": "s", "ç": "c", "ğ": "g", "İ": "i", "Ə": "e", "Ö": "o", "Ü": "u", "Ş": "s", "Ç": "c", "Ğ": "g" };
/** Lower-case, Azerbaijani letters folded to ASCII, single spaces. */
export const normalizeName = (s: string) => s.replace(/[əıöüşçğİƏÖÜŞÇĞ]/g, (c) => FOLD[c] ?? c).toLowerCase().replace(/\s+/g, " ").trim();

/** "Azərbaycan dili" needs both words (so "Azərbaycan tarixi" does not match it); every other key is a plain substring of the folded name. */
export function matchesKey(subjectName: string, key: string): boolean {
  const n = normalizeName(subjectName);
  if (key === "azerbaycan dili") return n.includes("azerbaycan") && /\bdil/.test(n);
  return n.includes(key);
}

export interface SubjectStat {
  key: string; label: string; weight: number;
  /** Number of released exams used (0 = none). */
  attempts: number;
  /** Average and best percentage (0–100) of those exams. */
  avg: number | null;
  best: number | null;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export interface Projection {
  /** All three subjects have at least one released exam. */
  complete: boolean;
  missing: string[];
  block: { expected: number; optimistic: number } | null;
  total: { expected: number; optimistic: number } | null;
}

/**
 * Subject score ≈ the percentage of points earned in the student's exams on this site (a subject is worth 100).
 * "expected" uses the average of the newest exams, "optimistic" their best result. Without all three subjects there is no block score.
 */
export function project(graduation: number | null, stats: SubjectStat[]): Projection {
  const missing = stats.filter((s) => s.avg === null || s.best === null).map((s) => s.label);
  if (missing.length) return { complete: false, missing, block: null, total: null };
  const expected = r1(stats.reduce((a, s) => a + s.weight * (s.avg as number), 0));
  const optimistic = r1(stats.reduce((a, s) => a + s.weight * (s.best as number), 0));
  const block = { expected, optimistic };
  const total = graduation === null ? null : { expected: r1(graduation + expected), optimistic: r1(graduation + optimistic) };
  return { complete: true, missing: [], block, total };
}

export type Chance = "reach" | "close" | "far";
export const CHANCE_LABEL: Record<Chance, string> = { reach: "Çatır", close: "Yaxındır", far: "Hələ uzaqdır" };

/** reach: the expected total is at least the threshold. close: only the optimistic total reaches it. far: even that does not. */
export function classify(threshold: number, total: { expected: number; optimistic: number }): Chance {
  if (total.expected >= threshold) return "reach";
  if (total.optimistic >= threshold) return "close";
  return "far";
}

/** Points the total would gain if the student stopped losing points on one topic: lost share of the subject × 100 × weight. */
export function topicGain(lostPoints: number, subjectMaxPoints: number, weight: number): number {
  if (!(subjectMaxPoints > 0) || !(lostPoints > 0)) return 0;
  return r1((Math.min(lostPoints, subjectMaxPoints) / subjectMaxPoints) * 100 * weight);
}

/** "512,5" or "512.5" → 512.5. null = empty; "invalid" = not a number between 0 and 300. One decimal. */
export function parseGraduation(raw: string): number | null | "invalid" {
  const s = raw.trim().replace(",", ".");
  if (s === "") return null;
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return "invalid";
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > GRADUATION_MAX) return "invalid";
  return r1(n);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string) => UUID.test(v);
export const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
