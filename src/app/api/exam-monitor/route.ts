import { NextResponse } from "next/server";
import { z } from "zod";
import { rateLimit } from "@/lib/rate-limit";
import { recordEvents } from "@/lib/monitor/service";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  attemptId: z.uuid(),
  tabId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/).nullable().optional(),
  sentAt: z.number().finite(),
  closing: z.boolean().optional(),
  events: z.array(z.unknown()).max(200),
});

const noStore = { "Cache-Control": "no-store" };
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/**
 * Receives monitoring events from the student's browser (fetch or sendBeacon, JSON).
 * Only a signed-in student, only for their own attempt; same-origin only; the batch size is capped and rate limited.
 */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return reply({ error: "forbidden" }, 403);
  const user = await getCurrentUser();
  if (!user) return reply({ error: "unauthorized" }, 401);
  if (user.role !== "student") return reply({ error: "forbidden" }, 403);
  if (!(await rateLimit(`exam-monitor:${user.id}`, 120, 60)).ok) return reply({ error: "rate_limited" }, 429);

  const text = await req.text();
  if (text.length > 40_000) return reply({ error: "too_large" }, 413);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return reply({ error: "invalid" }, 400);
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return reply({ error: "invalid" }, 400);
  const d = parsed.data;

  const r = await recordEvents(user.id, { attemptId: d.attemptId, tabId: d.tabId ?? null, sentAt: d.sentAt, closing: !!d.closing, events: d.events });
  if (r.status === "not_found") return reply({ error: "not_found" }, 404);
  return reply({ ok: true, closed: r.closed, accepted: r.accepted });
}
