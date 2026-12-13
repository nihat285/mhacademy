/** Pure rules for exam monitoring. No DB, no I/O, no DOM. */
export const CLIENT_EVENT_TYPES = ["monitor_start", "tab_hidden", "window_blur", "page_exit", "page_reload", "page_return", "offline"] as const;
export type ClientEventType = (typeof CLIENT_EVENT_TYPES)[number];
export type EventType = ClientEventType | "duplicate_session";

export const EVENT_LABEL: Record<EventType, string> = {
  monitor_start: "Monitorinq başladı (səhifə açıldı)",
  tab_hidden: "Tab dəyişdirildi / pəncərə gizlədildi",
  window_blur: "Pəncərə fokusu itdi",
  page_exit: "Səhifədən çıxdı / bağladı",
  page_reload: "Səhifə yeniləndi",
  page_return: "İmtahan səhifəsinə qayıtdı",
  offline: "İnternet kəsildi",
  duplicate_session: "Eyni anda iki səhifə açıq idi",
};

/** Events that are very often a technical problem, not behaviour. The dashboard shows them but does not score them. */
export const TECHNICAL_TYPES: EventType[] = ["offline", "page_reload", "monitor_start", "page_return"];

export const MAX_BATCH = 50;
export const MAX_EVENTS_PER_ATTEMPT = 500;
export const MAX_DURATION_MS = 86_400_000;
/** A page whose last heartbeat is older than this is considered closed. */
export const TAB_ALIVE_MS = 20_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const ID = /^[A-Za-z0-9_-]{8,64}$/;
export const isClientId = (v: unknown): v is string => typeof v === "string" && ID.test(v);

export interface NormalizedEvent {
  clientId: string;
  type: ClientEventType;
  occurredAt: Date;
  durationMs: number | null;
}

/**
 * Validates one batch from the browser.
 * - the type must be a known client type and the id well formed;
 * - the browser clock is corrected with `skew = receivedAt - sentAt`, so a wrong device clock does not shift events;
 * - events from the future, from long before the attempt, or from after the attempt ended are dropped
 *   (monitoring stops when the exam is over);
 * - at most MAX_BATCH events are looked at.
 */
export function normalizeEvents(
  raw: unknown,
  ctx: { now: Date; sentAt: number; startedAt: Date; finishedAt: Date | null },
): { accepted: NormalizedEvent[]; dropped: number } {
  if (!Array.isArray(raw)) return { accepted: [], dropped: 0 };
  const skew = Number.isFinite(ctx.sentAt) ? ctx.now.getTime() - ctx.sentAt : 0;
  const accepted: NormalizedEvent[] = [];
  let dropped = Math.max(0, raw.length - MAX_BATCH);
  for (const item of raw.slice(0, MAX_BATCH)) {
    const e = item as { id?: unknown; type?: unknown; at?: unknown; durationMs?: unknown } | null;
    if (!e || !isClientId(e.id) || !(CLIENT_EVENT_TYPES as readonly unknown[]).includes(e.type) || typeof e.at !== "number" || !Number.isFinite(e.at)) { dropped++; continue; }
    let t = e.at + skew;
    if (t > ctx.now.getTime() + 5_000) { dropped++; continue; } // from the future
    if (t < ctx.startedAt.getTime() - 60_000) { dropped++; continue; } // from long before the attempt
    if (t < ctx.startedAt.getTime()) t = ctx.startedAt.getTime();
    if (ctx.finishedAt && t > ctx.finishedAt.getTime()) { dropped++; continue; } // after the exam ended
    let durationMs: number | null = null;
    if (e.durationMs !== undefined && e.durationMs !== null) {
      if (typeof e.durationMs !== "number" || !Number.isFinite(e.durationMs) || e.durationMs < 0) { dropped++; continue; }
      durationMs = Math.min(Math.round(e.durationMs), MAX_DURATION_MS);
    }
    accepted.push({ clientId: e.id, type: e.type as ClientEventType, occurredAt: new Date(t), durationMs });
  }
  return { accepted, dropped };
}

export interface Counts {
  tab_hidden: number; window_blur: number; page_exit: number; page_reload: number; page_return: number;
  offline: number; duplicate_session: number; monitor_start: number;
  /** Total time the exam page was out of focus or hidden, in ms. */
  awayMs: number;
}
export const emptyCounts = (): Counts => ({ tab_hidden: 0, window_blur: 0, page_exit: 0, page_reload: 0, page_return: 0, offline: 0, duplicate_session: 0, monitor_start: 0, awayMs: 0 });

export type Level = "low" | "medium" | "high";
export const LEVEL_LABEL: Record<Level, string> = { low: "Aşağı", medium: "Orta", high: "Yüksək" };

/**
 * A rough priority for the admin ("which attempts to look at first"), NOT a verdict.
 * Network drops, reloads and re-opening the page are not scored: they are often technical problems.
 */
export function suspicion(c: Counts): { score: number; level: Level } {
  const awayMinutes = c.awayMs / 60_000;
  const score = Math.round(c.tab_hidden * 3 + c.window_blur * 1 + c.page_exit * 4 + c.duplicate_session * 8 + Math.min(awayMinutes * 2, 20));
  return { score, level: score >= 16 ? "high" : score >= 6 ? "medium" : "low" };
}

export type Decision = "no_violation" | "technical" | "violation";
export const DECISION_LABEL: Record<Decision, string> = { no_violation: "Pozuntu yoxdur", technical: "Texniki problem", violation: "Qayda pozuntusu" };
export const isDecision = (v: unknown): v is Decision => v === "no_violation" || v === "technical" || v === "violation";

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} san`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} dəq ${s % 60} san` : `${Math.floor(m / 60)} saat ${m % 60} dəq`;
}
