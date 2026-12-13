"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, WifiOff } from "lucide-react";
import { MIN_BLUR_MS, ack, clearAll, enqueue, loadPending, loadQueue, newId, pendingKey, queueKey, resolvePending, savePending, type KV } from "@/lib/monitor/client-core";

const URL = "/api/exam-monitor";
const HEARTBEAT_MS = 15_000;
const BATCH = 50;

function storage(): KV | null {
  try {
    const s = window.localStorage;
    s.setItem("mh-mon-test", "1");
    s.removeItem("mh-mon-test");
    return s;
  } catch {
    return null; // private mode / blocked: events are still sent, just not kept across reloads
  }
}
const memory = (): KV => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
};

/**
 * Watches the exam page and reports what happens to the server: tab hidden / window blurred (with duration), page left,
 * page reloaded or re-opened, network lost and restored, and a second page open for the same attempt.
 * It only reports facts; deciding what they mean is the admin's job. It stops by itself once the server says the
 * attempt has ended. Render it next to <ExamRunner /> on the exam page.
 */
export function ExamMonitor({ attemptId }: { attemptId: string }) {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const kv: KV = storage() ?? memory();
    const qKey = queueKey(attemptId);
    const pKey = pendingKey(attemptId);
    const tabId = newId().slice(0, 24);
    const seenKey = `mh-mon-seen-${attemptId}`;
    let stopped = false;
    let inFlight = false;
    let exited = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const pend = () => loadPending(kv, pKey);
    const setPend = (patch: Partial<ReturnType<typeof pend>>) => savePending(kv, pKey, { ...pend(), ...patch });
    const clearPend = (...keys: ("hiddenAt" | "blurAt" | "offlineAt")[]) => {
      const p = pend();
      for (const k of keys) delete p[k];
      savePending(kv, pKey, p);
    };
    const add = (type: Parameters<typeof enqueue>[2]["type"], at: number, durationMs?: number) => {
      if (stopped) return;
      enqueue(kv, qKey, { type, at, ...(durationMs !== undefined ? { durationMs } : {}) });
      schedule();
    };

    function stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      clearAll(kv, attemptId);
    }

    async function flush() {
      if (stopped || inFlight) return;
      const batch = loadQueue(kv, qKey).slice(0, BATCH);
      inFlight = true;
      try {
        const res = await fetch(URL, {
          method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, cache: "no-store",
          body: JSON.stringify({ attemptId, tabId, sentAt: Date.now(), events: batch }),
        });
        if (res.status === 404 || res.status === 403) return stop(); // not this student's attempt: nothing to report
        if (!res.ok) return; // 401 / 429 / 5xx: keep the queue, try again on the next heartbeat
        const data = (await res.json()) as { closed?: boolean };
        if (data.closed) return stop(); // the exam is over: monitoring ends
        ack(kv, qKey, new Set(batch.map((e) => e.id)));
        if (loadQueue(kv, qKey).length > 0) setTimeout(() => void flush(), 300);
      } catch {
        /* offline or network error: the events stay queued and are sent later */
      } finally {
        inFlight = false;
      }
    }

    function schedule() {
      if (timer || stopped) return;
      timer = setTimeout(() => { timer = null; void flush(); }, 600);
    }

    /** On the way out: queue the exit, then hand everything to the browser's beacon so it survives the unload. */
    function leave(reason: "pagehide" | "unmount") {
      if (stopped || exited) return;
      exited = true;
      enqueue(kv, qKey, { type: "page_exit", at: Date.now() });
      const body = JSON.stringify({ attemptId, tabId, sentAt: Date.now(), closing: true, events: loadQueue(kv, qKey).slice(0, BATCH) });
      try {
        if (!navigator.sendBeacon || !navigator.sendBeacon(URL, new Blob([body], { type: "application/json" }))) {
          void fetch(URL, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body });
        }
      } catch { /* the queue is kept in storage and goes out on the next page load */ }
      void reason;
    }

    /* ── page start ── */
    const now = Date.now();
    resolvePending(kv, qKey, pKey, now); // what the previous page life left open
    let seen = false;
    try {
      seen = window.sessionStorage.getItem(seenKey) === "1";
      window.sessionStorage.setItem(seenKey, "1");
    } catch { /* ignore */ }
    const nav = (performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined)?.type;
    if (nav === "reload") add("page_reload", now);
    else if (seen) add("page_return", now);
    else add("monitor_start", now);
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setPend({ offlineAt: now }); setOffline(true); }
    schedule();

    /* ── listeners ── */
    const onVisibility = () => {
      const t = Date.now();
      if (document.visibilityState === "hidden") {
        clearPend("blurAt"); // the hidden event covers it
        setPend({ hiddenAt: t });
      } else {
        const h = pend().hiddenAt;
        if (h) { clearPend("hiddenAt"); add("tab_hidden", h, Math.max(0, t - h)); }
      }
    };
    const onBlur = () => { if (document.visibilityState === "visible" && !pend().hiddenAt) setPend({ blurAt: Date.now() }); };
    const onFocus = () => {
      const b = pend().blurAt;
      if (!b) return;
      clearPend("blurAt");
      const d = Date.now() - b;
      if (d >= MIN_BLUR_MS) add("window_blur", b, d); // shorter than this is usually a click on the browser chrome
    };
    const onOffline = () => { setOffline(true); if (!pend().offlineAt) setPend({ offlineAt: Date.now() }); };
    const onOnline = () => {
      setOffline(false);
      const o = pend().offlineAt;
      if (o) { clearPend("offlineAt"); add("offline", o, Math.max(0, Date.now() - o)); }
      void flush();
    };
    const onPageHide = () => leave("pagehide");
    // Back/forward cache: the same page can come back alive after "pagehide".
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted || stopped) return;
      exited = false;
      add("page_return", Date.now());
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    const beat = setInterval(() => void flush(), HEARTBEAT_MS);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
      clearInterval(beat);
      if (timer) clearTimeout(timer);
      leave("unmount"); // moving to another page inside the app
    };
  }, [attemptId]);

  return (
    <div className="pointer-events-none fixed bottom-2 left-2 z-30 flex items-center gap-1.5 rounded-full bg-surface/90 px-2.5 py-1 text-[11px] font-medium text-muted shadow-sm ring-1 ring-border" role="status">
      {offline ? <WifiOff size={12} aria-hidden /> : <ShieldCheck size={12} aria-hidden />}
      {offline ? "Bağlantı yoxdur: hadisələr saxlanılır" : "Sınaq monitorinqi aktivdir"}
    </div>
  );
}
