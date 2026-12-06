import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { SubmitForm } from "@/components/essays/essay-forms";
import { PageHeader } from "@/components/panel/shell";
import { Badge, Card, CardHeader } from "@/components/ui/card";
import { formatDateTime } from "@/lib/format";
import { formatSize, isUuid, pastDue } from "@/lib/essays/rules";
import { getStudentTask } from "@/lib/essays/service";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Esse" };
export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user || user.role !== "student" || !isUuid(id)) notFound();
  const data = await getStudentTask(user.id, id);
  if (!data) notFound();
  const { task, submission: s } = data;
  const closed = pastDue(task.dueAt);
  const graded = s?.status === "graded";
  return (
    <>
      <Link href="/panel/esseler" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text"><ArrowLeft size={16} /> Esselər</Link>
      <PageHeader title={task.title} intro={`Maksimum ${task.maxScore} bal · son tarix: ${task.dueAt ? formatDateTime(task.dueAt) : "yoxdur"}`} />
      {task.instructions && <Card><div className="whitespace-pre-wrap p-5 text-sm leading-relaxed">{task.instructions}</div></Card>}
      {graded && s && (
        <div className="mt-6"><Card>
          <CardHeader title="Müəllimin qiyməti" />
          <div className="space-y-2 p-5">
            <p className="text-2xl font-bold">{s.score}<span className="text-base font-medium text-muted"> / {task.maxScore}</span></p>
            {s.feedback ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{s.feedback}</p> : <p className="text-sm text-muted">Müəllim rəy yazmayıb.</p>}
          </div>
        </Card></div>
      )}
      <div className="mt-6"><Card>
        <CardHeader title={graded ? "Göndərdiyiniz esse" : "Essenizi göndərin"} />
        <div className="p-5">
          {graded || closed ? (
            <div className="space-y-3 text-sm">
              {!graded && <Badge tone="warning">Son tarix keçib, artıq göndərmək olmur.</Badge>}
              {s ? (
                <>
                  {s.body && <div className="whitespace-pre-wrap rounded-xl bg-surface-2 p-4 leading-relaxed">{s.body}</div>}
                  {s.hasFile && <a href={`/api/essays/${s.id}/fayl`} target="_blank" rel="noopener noreferrer" className="font-semibold text-gold-600 hover:underline">Faylı aç: {s.fileName}{s.fileSize ? ` (${formatSize(s.fileSize)})` : ""}</a>}
                </>
              ) : <p className="text-muted">Esse göndərilməyib.</p>}
            </div>
          ) : (
            <>
              {s && <p className="mb-4 text-sm text-muted">Göndərilib: {formatDateTime(s.submittedAt)}. Müəllim qiymət verənə qədər dəyişə bilərsiniz.</p>}
              <SubmitForm taskId={task.id} body={s?.body ?? ""} existingFile={s?.hasFile ? { name: s.fileName, size: s.fileSize } : null} />
            </>
          )}
        </div>
      </Card></div>
    </>
  );
}
