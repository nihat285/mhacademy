import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Download, FileText, Lock } from "lucide-react";
import { Container, PageHeader } from "@/components/catalog/page-header";
import { ACCESS_LABEL, canDownload, formatSize, isUuid } from "@/lib/materials/rules";
import { getGroup } from "@/lib/materials/service";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "Material qrupu" };
export const dynamic = "force-dynamic";

/**
 * The page of a material group: every file of the material in one list. A single-file material can be opened here too.
 * File urls are never rendered: each button goes through /materiallar/[id]/yukle?f=<file id>, which checks access first.
 */
export default async function MaterialGroupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const user = await getCurrentUser();
  const g = await getGroup(id, user ? { id: user.id, role: user.role } : null);
  if (g.status === "login") redirect("/giris?next=/materiallar");
  if (g.status === "missing") notFound();
  const { material: m, files } = g;
  const ok = canDownload(m.access, !!user);
  return (
    <>
      <PageHeader eyebrow={m.subjectName} title={m.title} intro={m.description ?? ""} />
      <Container>
        <Link href="/materiallar" className="mb-5 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text"><ArrowLeft size={16} aria-hidden /> Bütün materiallar</Link>
        <p className="mb-4 text-sm text-muted">
          {files.length} fayl{m.grade ? ` · ${m.grade}-ci sinif` : ""} · {ACCESS_LABEL[m.access as keyof typeof ACCESS_LABEL] ?? m.access}
          {!ok && " · yükləmək üçün daxil olun"}
        </p>
        <ul className="space-y-2.5">
          {files.map((f, i) => (
            <li key={f.id ?? "main"} className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3 shadow-card sm:p-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted"><FileText size={18} aria-hidden /></span>
                <div className="min-w-0">
                  <p className="font-semibold [overflow-wrap:anywhere]"><span className="mr-1.5 text-muted">{i + 1}.</span>{f.name}</p>
                  {f.sizeBytes ? <p className="text-xs text-muted">PDF · {formatSize(f.sizeBytes)}</p> : <p className="text-xs text-muted">PDF</p>}
                </div>
              </div>
              <Link
                href={`/materiallar/${m.id}/yukle${f.id ? `?f=${f.id}` : ""}`} prefetch={false}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent hover:brightness-105"
              >
                {ok ? <Download size={16} aria-hidden /> : <Lock size={16} aria-hidden />} {ok ? "Yüklə" : "Daxil ol"}
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </>
  );
}
