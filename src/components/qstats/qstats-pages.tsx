import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/panel/shell";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { TableWrap, THead, Td, Th, Tr } from "@/components/ui/table";
import { requireRole } from "@/lib/auth";
import { FLAG_LABEL, MIN_ATTEMPTS, isUuid, trapOption } from "@/lib/qstats/rules";
import { getExamStats, listExams } from "@/lib/qstats/service";

const pct = (x: number | null) => (x === null ? "—" : `${Math.round(x * 100)}%`);
const d2 = (x: number | null) => (x === null ? "—" : x.toFixed(2).replace(".", ","));
const clip = (s: string, n: number) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const BAD = new Set(["key", "hard", "blank"]);

export async function QuestionStatsPage({ sp }: { sp: { imtahan?: string } }) {
  const user = await requireRole(["teacher", "admin"], "/muellim/sual-statistikasi");
  const viewer = { id: user.id, role: user.role };
  const header = <PageHeader title="Sual statistikası" intro="Hər sualın neçə faiz düz cavablandığı, güclü və zəif şagirdləri ayırıb-ayırmadığı və hansı variantın çaşdırdığı." />;

  const examId = sp.imtahan && isUuid(sp.imtahan) ? sp.imtahan : null;
  const stats = examId ? await getExamStats(viewer, examId) : null;

  if (!stats) {
    const exams = await listExams(viewer);
    return (
      <>
        {header}
        {exams.length === 0 ? (
          <EmptyState title="Hələ sınaq yoxdur">Sınaq yaradıb şagirdlər həll etdikdən sonra statistika burada görünəcək.</EmptyState>
        ) : (
          <TableWrap>
            <THead><tr><Th>Sınaq</Th><Th>Fənn</Th><Th className="text-right">Bitmiş cəhd</Th><Th><span className="sr-only">Aç</span></Th></tr></THead>
            <tbody>
              {exams.map((e) => (
                <Tr key={e.id}>
                  <Td className="font-semibold">{e.title}</Td>
                  <Td>{e.subject}</Td>
                  <Td className="text-right tabular-nums">{e.attempts}</Td>
                  <Td className="text-right"><Link href={`?imtahan=${e.id}`} className="font-semibold text-accent hover:underline">Statistika</Link></Td>
                </Tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </>
    );
  }

  const flagged = stats.questions.filter((q) => q.analysis.flags.length > 0).length;
  return (
    <>
      {header}
      <Link href="?" className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text"><ArrowLeft size={16} aria-hidden /> Bütün sınaqlar</Link>
      <div className="space-y-6">
        <Card>
          <CardHeader title={`${stats.exam.title} · ${stats.exam.subject}`} />
          <dl className="grid gap-4 p-5 sm:grid-cols-3">
            <div><dt className="text-sm text-muted">Bitmiş cəhd</dt><dd className="text-2xl font-bold tabular-nums">{stats.attempts}</dd></div>
            <div><dt className="text-sm text-muted">Orta nəticə</dt><dd className="text-2xl font-bold tabular-nums">{stats.avgPercent === null ? "—" : `${String(stats.avgPercent).replace(".", ",")}%`}</dd></div>
            <div><dt className="text-sm text-muted">Diqqət tələb edən sual</dt><dd className="text-2xl font-bold tabular-nums">{stats.attempts >= MIN_ATTEMPTS ? flagged : "—"}</dd></div>
          </dl>
          {stats.attempts < MIN_ATTEMPTS ? (
            <p className="border-t border-border px-5 py-3 text-sm text-muted">Dəqiq nəticə üçün ən azı {MIN_ATTEMPTS} bitmiş cəhd lazımdır. Hələlik yalnız düz cavab faizi göstərilir, xəbərdarlıqlar yoxdur.</p>
          ) : null}
        </Card>

        <TableWrap>
          <THead><tr><Th>№</Th><Th>Sual</Th><Th>Mövzu</Th><Th className="text-right">Düz cavab</Th><Th className="text-right">Boş</Th><Th className="text-right">Ayırd etmə</Th><Th>Qeyd</Th></tr></THead>
          <tbody>
            {stats.questions.map((q) => {
              const trap = trapOption(q.options);
              return (
                <Tr key={q.id}>
                  <Td className="tabular-nums">{q.order}</Td>
                  <Td className="max-w-md">
                    <details>
                      <summary className="cursor-pointer font-medium">{clip(q.text, 90)}</summary>
                      <div className="mt-2 space-y-1 text-sm">
                        {q.options.length === 0 ? <p className="text-muted">Bu sual tipində variant yoxdur (rəqəmlə cavab).</p> : q.options.map((o) => (
                          <p key={o.id} className={o.isCorrect ? "font-semibold text-success" : o.id === trap ? "font-semibold text-danger" : "text-muted"}>
                            {clip(o.text, 80)}: {o.picks}{o.isCorrect ? " (düz)" : o.id === trap ? " (ən çox seçilən səhv)" : ""}
                          </p>
                        ))}
                      </div>
                    </details>
                  </Td>
                  <Td>{q.topic ?? "—"}</Td>
                  <Td className="text-right tabular-nums">{pct(q.analysis.pCorrect)}</Td>
                  <Td className="text-right tabular-nums">{pct(q.analysis.blank)}</Td>
                  <Td className="text-right tabular-nums">{d2(q.analysis.discrimination)}</Td>
                  <Td>
                    <div className="flex flex-wrap gap-1.5">
                      {q.analysis.flags.map((f) => <span key={f} className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${BAD.has(f) ? "border-danger text-danger" : "border-border-strong text-text"}`}>{FLAG_LABEL[f]}</span>)}
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </TableWrap>

        <Card>
          <CardHeader title="Necə oxumalı" />
          <ul className="space-y-1.5 p-5 text-sm text-muted">
            <li><strong className="text-text">Düz cavab:</strong> sualı görən şagirdlərin neçə faizi düz cavablayıb. Boş buraxanlar səhv sayılır.</li>
            <li><strong className="text-text">Ayırd etmə:</strong> ən yaxşı 27% şagirdin düz cavab faizi minus ən zəif 27%-in düz cavab faizi. 0,3-dən yuxarı yaxşıdır, 0,1-dən aşağı zəifdir, mənfi olması çox vaxt cavab açarının səhv olduğunu göstərir.</li>
            <li><strong className="text-text">Ən çox seçilən səhv:</strong> düz variantdan çox seçilən səhv variantdır. Sualın mətnini və açarı bir də yoxla.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
