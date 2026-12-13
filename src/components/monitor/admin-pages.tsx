import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/panel/shell";
import { Badge, Card, CardHeader, EmptyState } from "@/components/ui/card";
import { TableWrap, THead, Td, Th, Tr } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { DECISION_LABEL, EVENT_LABEL, LEVEL_LABEL, TECHNICAL_TYPES, formatDuration, isDecision, isUuid, type Decision, type EventType } from "@/lib/monitor/rules";
import { MonitorError, getAttemptMonitor, listMonitored, listMonitoredExams } from "@/lib/monitor/service";
import { getCurrentUser } from "@/lib/session";
import { ReviewForm } from "./review-form";

async function adminUser() {
  const user = await getCurrentUser();
  if (!user || user.role !== "admin") notFound();
  return user;
}

const FILTER_DECISION: [string, string][] = [["all", "Hamısı"], ["pending", "Baxılmayıb"], ["violation", "Pozuntu"], ["technical", "Texniki"], ["no_violation", "Pozuntu yoxdur"]];
const FILTER_LEVEL: [string, string][] = [["all", "Hamısı"], ["high", "Yüksək"], ["medium", "Orta"], ["low", "Aşağı"]];

function Chips({ param, options, current, base }: { param: string; options: [string, string][]; current: string; base: Record<string, string> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, label]) => {
        const q = new URLSearchParams({ ...base, [param]: v });
        return (
          <Link key={v} href={`/idare/monitorinq?${q}`} className={`rounded-full border px-3 py-1 text-xs font-semibold ${current === v ? "border-transparent bg-[var(--gold-500)] text-black" : "border-border-strong text-muted hover:text-text"}`}>{label}</Link>
        );
      })}
    </div>
  );
}

export async function MonitorIndex({ sp }: { sp: { sinaq?: string; qerar?: string; seviyye?: string } }) {
  const user = await adminUser();
  const examId = sp.sinaq && isUuid(sp.sinaq) ? sp.sinaq : undefined;
  const qerar = sp.qerar ?? "all";
  const seviyye = sp.seviyye ?? "all";
  const [rows, exams] = await Promise.all([listMonitored(user, { examId, decision: qerar, level: seviyye }), listMonitoredExams(user)]);
  const base = { ...(examId ? { sinaq: examId } : {}), qerar, seviyye };
  return (
    <>
      <PageHeader title="Sınaq monitorinqi" intro="Sınaq zamanı brauzerin bildirdiyi hadisələr. Hadisə avtomatik qayda pozuntusu sayılmır: internet kəsilməsi və ya təsadüfi bağlanma texniki problem ola bilər. Qərarı siz verirsiniz." />
      <Card>
        <div className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold">Sınaq:</span>
            <Link href={`/idare/monitorinq?${new URLSearchParams({ qerar, seviyye })}`} className={`rounded-full border px-3 py-1 text-xs font-semibold ${!examId ? "border-transparent bg-[var(--gold-500)] text-black" : "border-border-strong text-muted"}`}>Hamısı</Link>
            {exams.slice(0, 12).map((e) => (
              <Link key={e.id} href={`/idare/monitorinq?${new URLSearchParams({ sinaq: e.id, qerar, seviyye })}`} className={`rounded-full border px-3 py-1 text-xs font-semibold ${examId === e.id ? "border-transparent bg-[var(--gold-500)] text-black" : "border-border-strong text-muted hover:text-text"}`}>{e.title}</Link>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">Qərar:</span><Chips param="qerar" options={FILTER_DECISION} current={qerar} base={base} /></div>
          <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">Araşdırma prioriteti:</span><Chips param="seviyye" options={FILTER_LEVEL} current={seviyye} base={base} /></div>
        </div>
      </Card>
      <div className="mt-4">
        {rows.length === 0 ? (
          <EmptyState title="Göstəriləcək cəhd yoxdur">Şagirdlər sınaq həll etdikdə hadisələr burada görünəcək.</EmptyState>
        ) : (
          <TableWrap>
            <THead><tr><Th>Şagird</Th><Th>Sınaq</Th><Th>Tab dəyişmə</Th><Th>Səhifədən çıxış</Th><Th>İnternet kəsilməsi</Th><Th>Kənarda</Th><Th>Prioritet</Th><Th>Qərar</Th></tr></THead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.attemptId}>
                  <Td><Link href={`/idare/monitorinq/${r.attemptId}`} className="font-semibold hover:underline">{r.studentName}</Link><span className="block text-xs text-muted">{formatDateTime(r.startedAt)}</span></Td>
                  <Td>{r.examTitle}</Td>
                  <Td>{r.counts.tab_hidden}</Td>
                  <Td>{r.counts.page_exit}</Td>
                  <Td>{r.counts.offline}</Td>
                  <Td className="whitespace-nowrap">{formatDuration(r.counts.awayMs)}</Td>
                  <Td>{r.level === "low" ? <Badge>{LEVEL_LABEL.low} ({r.score})</Badge> : <Badge tone="warning">{LEVEL_LABEL[r.level]} ({r.score})</Badge>}</Td>
                  <Td>{r.decision && isDecision(r.decision) ? <Badge>{DECISION_LABEL[r.decision]}</Badge> : <span className="text-xs text-muted">Baxılmayıb</span>}</Td>
                </Tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </div>
    </>
  );
}

export async function MonitorDetail({ attemptId }: { attemptId: string }) {
  const user = await adminUser();
  if (!isUuid(attemptId)) notFound();
  let d;
  try {
    d = await getAttemptMonitor(user, attemptId);
  } catch (e) {
    if (e instanceof MonitorError) notFound();
    throw e;
  }
  const { attempt: a, events, review, counts } = d;
  const tile = (label: string, value: string | number) => (
    <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted">{label}</p><p className="mt-0.5 text-xl font-bold">{value}</p></div>
  );
  return (
    <>
      <Link href="/idare/monitorinq" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text"><ArrowLeft size={16} /> Monitorinq</Link>
      <PageHeader title={a.studentName} intro={`${a.examTitle} · başlayıb: ${formatDateTime(a.startedAt)}${a.submittedAt ? ` · bitib: ${formatDateTime(a.submittedAt)}` : ""}`} />
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {tile("Tab dəyişmə", counts.tab_hidden)}
        {tile("Fokus itkisi", counts.window_blur)}
        {tile("Səhifədən çıxış", counts.page_exit)}
        {tile("İnternet kəsilməsi", counts.offline)}
        {tile("Yeniləmə", counts.page_reload)}
        {tile("Kənarda olma", formatDuration(counts.awayMs))}
      </div>
      <p className="mt-3 text-sm text-muted">Araşdırma prioriteti: <b>{LEVEL_LABEL[d.level]}</b> ({d.score}). Bu rəqəm yalnız hansı cəhdə əvvəl baxmaq lazım olduğunu göstərir, qayda pozuntusu hökmü deyil. Brauzer tab dəyişməni ilə pəncərəni kiçiltməni bir-birindən ayıra bilmir, ikisi də “gizlədildi” kimi görünür.</p>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card>
          <CardHeader title={`Hadisələrin tarixçəsi (${events.length})`} />
          {events.length === 0 ? (
            <p className="p-5 text-sm text-muted">Bu cəhd üçün hadisə qeyd olunmayıb. Monitorinq işləməyib ola bilər (məsələn, JavaScript bloklanıb).</p>
          ) : (
            <ol className="divide-y divide-border">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-3 text-sm">
                  <span>
                    <span className="font-semibold">{EVENT_LABEL[e.type as EventType] ?? e.type}</span>
                    {TECHNICAL_TYPES.includes(e.type as EventType) && <span className="ml-2 text-xs text-muted">(texniki səbəb ola bilər)</span>}
                  </span>
                  <span className="whitespace-nowrap text-xs text-muted">{formatDateTime(e.occurredAt)}{e.durationMs !== null ? ` · ${formatDuration(e.durationMs)}` : ""}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
        <Card>
          <CardHeader title="Qərar" />
          <div className="p-5">
            {review && isDecision(review.decision) && <p className="mb-3 text-xs text-muted">Son qərar: {DECISION_LABEL[review.decision]} · {review.reviewer ?? "—"} · {formatDateTime(review.reviewedAt)}</p>}
            <ReviewForm attemptId={a.id} decision={review && isDecision(review.decision) ? (review.decision as Decision) : null} note={review?.note ?? null} />
          </div>
        </Card>
      </div>
    </>
  );
}
