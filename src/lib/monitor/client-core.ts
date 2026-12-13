/**
 * Browser-side queue for monitoring events. Pure functions over a storage-like object, so they can be tested
 * without a DOM. Events survive reloads and offline periods in localStorage and are removed only after the
 * server confirmed them (the server ignores repeats, so re-sending is always safe).
 */
import type { ClientEventType } from "./rules";

export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export interface QueuedEvent { id: string; type: ClientEventType; at: number; durationMs?: number }
export interface Pending { hiddenAt?: number; blurAt?: number; offlineAt?: number }

export const MAX_QUEUE = 300;
export const MIN_BLUR_MS = 2000;
export const queueKey = (attemptId: string) => `mh-mon-q-${attemptId}`;
export const pendingKey = (attemptId: string) => `mh-mon-p-${attemptId}`;

export function newId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, "");
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

function read<T>(kv: KV, key: string, fallback: T): T {
  try {
    const raw = kv.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(kv: KV, key: string, value: unknown) {
  try { kv.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked: the event is simply not persisted */ }
}

export const loadQueue = (kv: KV, key: string): QueuedEvent[] => {
  const q = read<unknown>(kv, key, []);
  return Array.isArray(q) ? (q as QueuedEvent[]) : [];
};

export function enqueue(kv: KV, key: string, ev: Omit<QueuedEvent, "id"> & { id?: string }): QueuedEvent {
  const full: QueuedEvent = { ...ev, id: ev.id ?? newId() };
  const q = loadQueue(kv, key);
  q.push(full);
  write(kv, key, q.slice(-MAX_QUEUE));
  return full;
}

export function ack(kv: KV, key: string, ids: Set<string>) {
  write(kv, key, loadQueue(kv, key).filter((e) => !ids.has(e.id)));
}

export const loadPending = (kv: KV, key: string): Pending => read<Pending>(kv, key, {});
export const savePending = (kv: KV, key: string, p: Pending) => write(kv, key, p);

/**
 * Anything still "open" from an earlier page life (the page died while hidden, blurred or offline) becomes an
 * event now. The duration runs until `now`, so it is an upper bound, and the admin sees it as such.
 */
export function resolvePending(kv: KV, qKey: string, pKey: string, now: number): QueuedEvent[] {
  const p = loadPending(kv, pKey);
  const out: QueuedEvent[] = [];
  if (p.hiddenAt) out.push(enqueue(kv, qKey, { type: "tab_hidden", at: p.hiddenAt, durationMs: Math.max(0, now - p.hiddenAt) }));
  else if (p.blurAt && now - p.blurAt >= MIN_BLUR_MS) out.push(enqueue(kv, qKey, { type: "window_blur", at: p.blurAt, durationMs: now - p.blurAt }));
  if (p.offlineAt) out.push(enqueue(kv, qKey, { type: "offline", at: p.offlineAt, durationMs: Math.max(0, now - p.offlineAt) }));
  savePending(kv, pKey, {});
  return out;
}

export function clearAll(kv: KV, attemptId: string) {
  try { kv.removeItem(queueKey(attemptId)); kv.removeItem(pendingKey(attemptId)); } catch { /* ignore */ }
}
