import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/panel/shell";
import { Badge, EmptyState } from "@/components/ui/card";
import { TableWrap, THead, Td, Th, Tr } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { pastDue } from "@/lib/essays/rules";
import { listStudentTasks } from "@/lib/essays/service";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Esselər" };
export const dynamic = "force-dynamic";

export default async function Page() {
  const user = await getCurrentUser();
  if (!user || user.role !== "student") notFound();
  const rows = await listStudentTasks(user.id);
  return (
    <>
      <PageHeader title="Esselər" intro="Müəlliminizin verdiyi esse tapşırıqları. Mətn yazın və ya fayl yükləyin, müəllim yoxlayıb qiymət verəcək." />
      {rows.length === 0 ? (
        <EmptyState title="Hələ esse tapşırığı yoxdur">Müəlliminiz sinfinizə tapşırıq verəndə burada görünəcək.</EmptyState>
      ) : (
        <TableWrap>
          <THead><tr><Th>Tapşırıq</Th><Th>Sinif</Th><Th>Son tarix</Th><Th>Vəziyyət</Th></tr></THead>
          <tbody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td><Link href={`/panel/esseler/${r.id}`} className="font-semibold hover:underline">{r.title}</Link></Td>
                <Td>{r.className}</Td>
                <Td className="whitespace-nowrap">{r.dueAt ? formatDateTime(r.dueAt) : "—"}</Td>
                <Td>
                  {r.status === "graded" ? <Badge>{r.score}/{r.maxScore}</Badge>
                    : r.status === "submitted" ? <Badge tone="warning">Yoxlanılır</Badge>
                    : pastDue(r.dueAt) ? <Badge>Vaxtı keçib</Badge> : <Badge>Göndərilməyib</Badge>}
                </Td>
              </Tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
