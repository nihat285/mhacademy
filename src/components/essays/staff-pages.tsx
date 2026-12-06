import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { deleteTaskAction } from "@/app/actions/essays";
import { PageHeader } from "@/components/panel/shell";
import { LinkButton } from "@/components/ui/button";
import { Badge, Card, CardHeader, EmptyState } from "@/components/ui/card";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { TableWrap, THead, Td, Th, Tr } from "@/components/ui/table";
import type { Area } from "@/lib/content/access";
import { formatDateTime } from "@/lib/format";
import { formatSize, isUuid, wordCount } from "@/lib/essays/rules";
import { EssayError, getStaffTask, isStaff, listClassOptions, listStaffTasks } from "@/lib/essays/service";
import { getCurrentUser } from "@/lib/session";
import { GradeForm, TaskForm } from "./essay-forms";

async function staffUser() {
  const user = await getCurrentUser();
  if (!user || !isStaff(user)) notFound();
  return user;
}

export async function EssayIndex({ area }: { area: Area }) {
  const user = await staffUser();
  const rows = await listStaffTasks(user);
  const base = `/${area}/esseler`;
  return (
    <>
      <PageHeader title="Esselər" intro="Sinfinizə esse tapşırığı verin, şagirdlərin göndərdiyi esseləri yoxlayıb qiymət yazın." actions={<LinkButton href={`${base}/yeni`}>Yeni tapşırıq</LinkButton>} />
      {rows.length === 0 ? (
        <EmptyState title="Hələ tapşırıq yoxdur">“Yeni tapşırıq” ilə sinfinizə ilk essenin mövzusunu verin.</EmptyState>
      ) : (
        <TableWrap>
          <THead><tr><Th>Tapşırıq</Th><Th>Sinif</Th><Th>Göndərilib</Th><Th>Yoxlanılıb</Th><Th>Son tarix</Th></tr></THead>
          <tbody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td><Link href={`${base}/${r.id}`} className="font-semibold hover:underline">{r.title}</Link></Td>
                <Td>{r.className}</Td>
                <Td>{r.submitted}/{r.students}</Td>
                <Td>
                  {r.graded}/{r.submitted}
                  {r.submitted > r.graded && <Badge tone="warning" className="ml-2">{r.submitted - r.graded} gözləyir</Badge>}
                </Td>
                <Td className="whitespace-nowrap">{r.dueAt ? formatDateTime(r.dueAt) : "—"}</Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}

export async function EssayNew({ area }: { area: Area }) {
  const user = await staffUser();
  const classes = await listClassOptions(user);
  return (
    <>
      <Link href={`/${area}/esseler`} className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text"><ArrowLeft size={16} /> Esselər</Link>
      <PageHeader title="Yeni esse tapşırığı" intro="Tapşırıq seçdiyiniz sinfin bütün şagirdlərinə görünür və onlara bildiriş gedir." />
      {classes.length === 0 ? (
        <EmptyState title="Sinif qrupunuz yoxdur">Əvvəlcə “Siniflər” bölməsində sinif yaradın və şagirdləri əlavə edin.</EmptyState>
      ) : (
        <Card><div className="p-5"><TaskForm area={area} classes={classes} /></div></Card>
      )}
    </>
  );
}

export async function EssayDetail({ area, id }: { area: Area; id: string }) {
  const user = await staffUser();
  if (!isUuid(id)) notFound();
  let data;
  try {
    data = await getStaffTask(user, id);
  } catch (e) {
    if (e instanceof EssayError) notFound();
    throw e;
  }
  const { task, rows } = data;
  const submitted = rows.filter((r) => r.submissionId);
  return (
    <>
      <Link href={`/${area}/esseler`} className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text"><ArrowLeft size={16} /> Esselər</Link>
      <PageHeader title={task.title} intro={`${task.className} · maksimum ${task.maxScore} bal · son tarix: ${task.dueAt ? formatDateTime(task.dueAt) : "yoxdur"}`} />
      {task.instructions && <Card><div className="whitespace-pre-wrap p-5 text-sm">{task.instructions}</div></Card>}
      <div className="mt-6 space-y-3">
        <h2 className="font-sans text-base font-bold">Göndərilənlər ({submitted.length}/{rows.length})</h2>
        {rows.map((r) => (
          <Card key={r.studentId}>
            {!r.submissionId ? (
              <div className="flex items-center justify-between p-4 text-sm"><span className="font-semibold">{r.studentName}</span><Badge>Göndərməyib</Badge></div>
            ) : (
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-4 text-sm">
                  <span className="font-semibold">{r.studentName}</span>
                  <span className="flex items-center gap-2 text-muted">
                    {r.submittedAt && formatDateTime(r.submittedAt)}
                    {r.status === "graded" ? <Badge>{r.score}/{task.maxScore}</Badge> : <Badge tone="warning">Gözləyir</Badge>}
                  </span>
                </summary>
                <div className="space-y-4 border-t border-border p-4">
                  {r.body && (
                    <div>
                      <p className="mb-1 text-xs text-muted">{wordCount(r.body)} söz</p>
                      <div className="whitespace-pre-wrap rounded-xl bg-surface-2 p-4 text-sm leading-relaxed">{r.body}</div>
                    </div>
                  )}
                  {r.hasFile && (
                    <a href={`/api/essays/${r.submissionId}/fayl`} target="_blank" rel="noopener noreferrer" className="inline-flex text-sm font-semibold text-gold-600 hover:underline">
                      Faylı aç: {r.fileName}{r.fileSize ? ` (${formatSize(r.fileSize)})` : ""}
                    </a>
                  )}
                  <GradeForm area={area} taskId={task.id} submissionId={r.submissionId} maxScore={task.maxScore} score={r.score} feedback={r.feedback} graded={r.status === "graded"} />
                </div>
              </details>
            )}
          </Card>
        ))}
      </div>
      <div className="mt-8"><Card>
        <CardHeader title="Tapşırığı sil" />
        <div className="p-5">
          <p className="mb-3 text-xs text-muted">Bütün göndərilən esselər və yüklənmiş fayllar da silinir. Geri qaytarmaq olmur.</p>
          <ConfirmButton action={deleteTaskAction.bind(null, area, task.id)} title="Tapşırıq silinsin?" description="Bu əməliyyatı geri qaytarmaq olmur." confirmLabel="Sil" variant="danger">Tapşırığı sil</ConfirmButton>
        </div>
      </Card></div>
    </>
  );
}
