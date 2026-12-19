import Link from "next/link";
import { ArrowLeft, Plus, X } from "lucide-react";
import { addTargetAction, removeTargetAction, saveProfileAction } from "@/app/actions/chance";
import { PageHeader } from "@/components/panel/shell";
import { Card, CardHeader, EmptyState } from "@/components/ui/card";
import { TableWrap, THead, Td, Th, Tr } from "@/components/ui/table";
import { requireRole } from "@/lib/auth";
import {
  ATTEMPTS_PER_SUBJECT, BLOCK_MAX, CHANCE_LABEL, GRADUATION_MAX, MAX_TARGETS, PROFILES, PROFILE_IDS, classify, project, type Chance,
} from "@/lib/chance/rules";
import { getAnalysis, getProfile, latestYear, listTargets, searchSpecialties, type TargetRow } from "@/lib/chance/service";

const n1 = (x: number) => x.toFixed(1).replace(".", ",");
const input = "h-11 w-full rounded-xl border border-border-strong bg-surface px-3 text-sm";
const primaryBtn = "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-sm font-semibold text-on-accent hover:brightness-105";
const CHANCE_CLASS: Record<Chance, string> = {
  reach: "border-success text-success",
  close: "border-border-strong text-text",
  far: "border-danger text-danger",
};

function Chip({ chance }: { chance: Chance }) {
  return <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${CHANCE_CLASS[chance]}`}>{CHANCE_LABEL[chance]}</span>;
}

function Notice({ hata, ok }: { hata?: string; ok?: string }) {
  if (hata) return <p role="alert" className="mb-4 rounded-xl border border-danger px-4 py-3 text-sm font-medium text-danger">{hata.slice(0, 200)}</p>;
  if (ok) return <p role="status" className="mb-4 rounded-xl border border-success px-4 py-3 text-sm font-medium text-success">Saxlanıldı.</p>;
  return null;
}

/** One line per threshold of a target: what the expected total is against it. */
function Threshold({ label, value, total }: { label: string; value: number | null; total: { expected: number; optimistic: number } | null }) {
  if (value === null) return <div className="flex justify-between gap-3 text-sm"><span className="text-muted">{label}</span><span className="text-muted">—</span></div>;
  const c = total ? classify(value, total) : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
      <span className="text-muted">{label}: <strong className="tabular-nums text-text">{n1(value)}</strong></span>
      {c && total ? (
        <span className="flex items-center gap-2">
          {c !== "reach" && <span className="text-xs text-muted tabular-nums">{c === "close" ? `${n1(value - total.expected)} bal çatmır` : `${n1(value - total.optimistic)} bal çatmır (ən yaxşı nəticə ilə də)`}</span>}
          <Chip chance={c} />
        </span>
      ) : (
        <span className="text-xs text-muted">ümumi bal lazımdır</span>
      )}
    </div>
  );
}

function TargetCard({ t, total }: { t: TargetRow; total: { expected: number; optimistic: number } | null }) {
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted [overflow-wrap:anywhere]">{t.university ?? "—"}</p>
          <h3 className="mt-0.5 text-base font-semibold leading-snug [overflow-wrap:anywhere]">{t.name ?? `İxtisas ${t.code}`}</h3>
          <p className="mt-1 text-xs text-muted">{t.code} · {t.lang === "ru" ? "Rus bölməsi" : "Azərbaycan bölməsi"}{t.studyForm ? ` · ${t.studyForm === "full" ? "Əyani" : "Qiyabi"}` : ""}{t.year ? ` · ${t.year} nəticələri` : ""}</p>
        </div>
        <form action={removeTargetAction}>
          <input type="hidden" name="code" value={t.code} />
          <input type="hidden" name="lang" value={t.lang} />
          <button type="submit" aria-label="Hədəfdən çıxar" className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-text"><X size={16} aria-hidden /></button>
        </form>
      </div>
      {t.name === null ? (
        <p className="mt-3 text-sm text-muted">Bu ixtisas ən son nəşrdə yoxdur. Çıxarıb başqasını seçin.</p>
      ) : (
        <div className="mt-3 space-y-1.5 border-t border-border pt-3">
          {t.paidOnly ? <p className="text-sm text-muted">Yalnız ödənişli qəbul var.</p> : <Threshold label="Dövlət sifarişi keçid balı" value={t.stateScore} total={total} />}
          <Threshold label="Ümumi keçid balı" value={t.score} total={total} />
        </div>
      )}
    </Card>
  );
}

export async function ChanceHome({ sp }: { sp: { hata?: string; ok?: string } }) {
  const user = await requireRole(["student"], "/panel/sans");
  const { profile, graduation } = await getProfile(user.id);
  const header = <PageHeader title="Mənim şansım" intro="Sınaq nəticələrinə görə təxmini DİM balın və hədəf ixtisaslara çatma şansın." />;

  const profileForm = (
    <Card>
      <CardHeader title="Qrup və buraxılış balı" />
      <form action={saveProfileAction} className="grid gap-4 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label htmlFor="profile" className="mb-1.5 block text-sm font-semibold">İxtisas qrupu</label>
          <select id="profile" name="profile" defaultValue={profile ?? ""} required className={input}>
            <option value="" disabled>Qrupu seçin</option>
            {PROFILE_IDS.map((id) => <option key={id} value={id}>{PROFILES[id].label}: {PROFILES[id].slots.map((s) => s.label).join(", ")}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="graduation" className="mb-1.5 block text-sm font-semibold">Buraxılış balı (0–{GRADUATION_MAX})</label>
          <input id="graduation" name="graduation" inputMode="decimal" defaultValue={graduation ?? ""} placeholder="Bilmirsənsə, boş burax" className={input} />
        </div>
        <button type="submit" className={primaryBtn}>Saxla</button>
      </form>
    </Card>
  );

  if (!profile) {
    return (
      <>
        {header}
        <Notice hata={sp.hata} ok={sp.ok} />
        {profileForm}
        <p className="mt-4 text-sm text-muted">Qrupu seçəndən sonra sınaq nəticələrinə görə təxmini balın hesablanacaq.</p>
      </>
    );
  }

  const [analysis, targets, year] = await Promise.all([getAnalysis(user.id, profile), listTargets(user.id), latestYear()]);
  const proj = project(graduation, analysis.stats);
  const total = proj.total;

  return (
    <>
      {header}
      <Notice hata={sp.hata} ok={sp.ok} />
      <div className="space-y-6">
        {profileForm}

        <Card>
          <CardHeader title="Təxmini balın" />
          <div className="space-y-4 p-5">
            <TableWrap>
              <THead><tr><Th>Fənn</Th><Th className="text-right">Əmsal</Th><Th className="text-right">Sınaq sayı</Th><Th className="text-right">Orta nəticə</Th><Th className="text-right">Ən yaxşı</Th></tr></THead>
              <tbody>
                {analysis.stats.map((s) => (
                  <Tr key={s.key + s.label}>
                    <Td className="font-semibold">{s.label}</Td>
                    <Td className="text-right tabular-nums">{String(s.weight).replace(".", ",")}</Td>
                    <Td className="text-right tabular-nums">{s.attempts}</Td>
                    <Td className="text-right tabular-nums">{s.avg === null ? "—" : `${n1(s.avg)}%`}</Td>
                    <Td className="text-right tabular-nums">{s.best === null ? "—" : `${n1(s.best)}%`}</Td>
                  </Tr>
                ))}
              </tbody>
            </TableWrap>

            {analysis.unmatched.length > 0 && <p className="text-sm text-danger">Saytda bu fənlər tapılmadı: {analysis.unmatched.join(", ")}. İdarəyə bildirin.</p>}
            {proj.missing.filter((m) => !analysis.unmatched.includes(m)).length > 0 && (
              <p className="text-sm text-muted">
                Bu fənlər üzrə hələ nəticə açıqlanmış sınağın yoxdur: <strong className="text-text">{proj.missing.filter((m) => !analysis.unmatched.includes(m)).join(", ")}</strong>.{" "}
                <Link href="/panel/sinaqlar" className="font-semibold text-accent-ink underline">Sınaqlara bax</Link>
              </p>
            )}

            {proj.block ? (
              <dl className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-border p-3"><dt className="text-xs text-muted">Blok imtahanı (/{BLOCK_MAX})</dt><dd className="mt-1 text-lg font-bold tabular-nums">{n1(proj.block.expected)}<span className="text-sm font-medium text-muted"> – {n1(proj.block.optimistic)}</span></dd></div>
                <div className="rounded-xl border border-border p-3"><dt className="text-xs text-muted">Buraxılış (/{GRADUATION_MAX})</dt><dd className="mt-1 text-lg font-bold tabular-nums">{graduation === null ? "—" : n1(graduation)}</dd></div>
                <div className="rounded-xl border border-border p-3"><dt className="text-xs text-muted">Ümumi (/700)</dt><dd className="mt-1 text-lg font-bold tabular-nums">{total ? <>{n1(total.expected)}<span className="text-sm font-medium text-muted"> – {n1(total.optimistic)}</span></> : "—"}</dd></div>
              </dl>
            ) : null}
            {proj.block && !total && <p className="text-sm text-muted">Ümumi bal üçün yuxarıda buraxılış balını yaz.</p>}

            <p className="text-xs text-muted">
              Hesab belədir: hər fənn üzrə son {ATTEMPTS_PER_SUBJECT} açıqlanmış sınağın nəticəsi 100 ballıq fənn balı kimi götürülür, DİM əmsalları (1,5 / 1,5 / 1) ilə toplanır. Sol rəqəm orta, sağ rəqəm ən yaxşı nəticə ilə hesablanıb.
              Saytdakı sınaqlar DİM imtahanından asan və ya çətin ola bilər, buna görə bu, <strong>təxminidir</strong>, rəsmi nəticə deyil.
            </p>
          </div>
        </Card>

        <section aria-labelledby="hedef">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 id="hedef" className="font-sans text-lg font-bold">Hədəf ixtisaslarım <span className="text-sm font-medium text-muted">({targets.length}/{MAX_TARGETS})</span></h2>
            {targets.length < MAX_TARGETS && <Link href="/panel/sans/sec" className={primaryBtn}><Plus size={16} aria-hidden /> İxtisas əlavə et</Link>}
          </div>
          {targets.length === 0 ? (
            <EmptyState title="Hələ hədəf ixtisas seçməmisən">“İxtisas əlavə et” ilə arzuladığın ixtisası seç, sayt ona nə qədər yaxın olduğunu göstərəcək.</EmptyState>
          ) : (
            <ul className="grid gap-4 md:grid-cols-2">
              {targets.map((t) => <li key={t.code + t.lang} className="min-w-0"><TargetCard t={t} total={total} /></li>)}
            </ul>
          )}
          {year && <p className="mt-3 text-xs text-muted">Keçid balları {year}-ci il nəticələrindəndir və hər il dəyişir. Qərar verməzdən əvvəl rəsmi mənbəni (DİM) yoxla.</p>}
        </section>

        {analysis.topics.length > 0 && (
          <Card>
            <CardHeader title="Balı ən tez artıracaq mövzular" />
            <div className="space-y-3 p-5">
              <TableWrap>
                <THead><tr><Th>Fənn</Th><Th>Mövzu</Th><Th className="text-right">İtirilən bal</Th><Th className="text-right">Təxmini artım</Th></tr></THead>
                <tbody>
                  {analysis.topics.map((t) => (
                    <Tr key={t.subject + t.topic}>
                      <Td>{t.subject}</Td>
                      <Td className="font-semibold [overflow-wrap:anywhere]">{t.topic}</Td>
                      <Td className="text-right tabular-nums">{n1(t.lostPoints)}</Td>
                      <Td className="text-right font-semibold tabular-nums">+{n1(t.gain)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </TableWrap>
              <p className="text-xs text-muted">“Təxmini artım”: bu mövzuda itirdiyin balları qazansaydın, ümumi balın təxminən bu qədər artardı (fənnin əmsalı ilə). Mövzusu göstərilməyən suallar siyahıya düşmür.</p>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}

export async function ChancePicker({ sp }: { sp: { q?: string; hata?: string } }) {
  const user = await requireRole(["student"], "/panel/sans/sec");
  const { profile } = await getProfile(user.id);
  const back = <Link href="/panel/sans" className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-text"><ArrowLeft size={16} aria-hidden /> Mənim şansım</Link>;
  if (!profile) {
    return <>{back}<PageHeader title="Hədəf ixtisas seç" intro="Əvvəlcə qrupunu seç." /><Link href="/panel/sans" className={primaryBtn}>Qrupu seç</Link></>;
  }
  const q = (sp.q ?? "").trim().slice(0, 80);
  const list = await searchSpecialties(user.id, PROFILES[profile].groupNo, q);
  return (
    <>
      {back}
      <PageHeader title="Hədəf ixtisas seç" intro={`${PROFILES[profile].label}: ən son nəşrdəki ixtisaslar. Qabiliyyət imtahanı tələb olunan ixtisaslar burada yoxdur.`} />
      <Notice hata={sp.hata} />
      <form method="get" className="mb-5 flex gap-2" role="search">
        <input name="q" defaultValue={q} maxLength={80} placeholder="İxtisas, universitet və ya kod" aria-label="Axtarış" className={input} />
        <button type="submit" className={primaryBtn}>Axtar</button>
      </form>
      {list.length === 0 ? (
        <EmptyState title="İxtisas tapılmadı">Başqa söz yoxla.</EmptyState>
      ) : (
        <ul className="grid gap-3">
          {list.map((s) => (
            <li key={s.code + s.lang}>
              <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-xs text-muted [overflow-wrap:anywhere]">{s.university}</p>
                  <h3 className="text-base font-semibold leading-snug [overflow-wrap:anywhere]">{s.name}</h3>
                  <p className="mt-1 text-xs text-muted">{s.code} · {s.lang === "ru" ? "Rus bölməsi" : "Azərbaycan bölməsi"} · {s.studyForm === "full" ? "Əyani" : "Qiyabi"} · Dövlət: {s.paidOnly ? "yalnız ödənişli" : (s.stateText ?? "qəbul yoxdur")} · Ümumi: {s.scoreText ?? "—"} ({s.year})</p>
                </div>
                <form action={addTargetAction}>
                  <input type="hidden" name="code" value={s.code} />
                  <input type="hidden" name="lang" value={s.lang} />
                  <button type="submit" className={primaryBtn}><Plus size={16} aria-hidden /> Hədəfə əlavə et</button>
                </form>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
