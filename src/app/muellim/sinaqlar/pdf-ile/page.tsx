import type { Metadata } from "next";
import { PageHeader } from "@/components/panel/shell";
import { NoAccess } from "@/components/teacher/no-access";
import { ExamPdfImport } from "@/components/teacher/exam-pdf-import";
import { requireRole } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getSubjectsWithTopics } from "@/lib/queries/teacher";

export const metadata: Metadata = { title: "PDF-dən sınaq yarat" };

export default async function ImportExamFromPdf() {
  const user = await requireRole(["teacher", "admin"], "/muellim/sinaqlar/pdf-ile");
  if (!can(user, "exams.manage") || !can(user, "questions.manage")) return <NoAccess what="PDF-dən sınaq yaratmaq" />;
  const data = await getSubjectsWithTopics();
  // Large audio goes straight to Vercel Blob when it is configured; otherwise through our own upload route (same check as the passage editor).
  const useBlob = !!process.env.BLOB_READ_WRITE_TOKEN;
  return (
    <>
      <PageHeader
        title="PDF-dən sınaq yarat"
        intro="PDF faylını yükləyin: suallar avtomatik çıxarılacaq və yeni qaralama sınaq yaradılacaq. Mətn/dinləmə bölmələri üçün PDF-də sabit başlıqdan istifadə edin: “Mətni oxuyun və 1-4-cü sualları cavablandırın.” və ya “Mətni dinləyin və 5-8-ci sualları cavablandırın.” — mötərizədə ad da əlavə edə bilərsiniz: “(Lake Goygol)”. Dinləmə bölmələri üçün audionu bu ekrandan özünüz yükləyəcəksiniz."
      />
      <div className="max-w-3xl">
        <ExamPdfImport subjects={data.subjects.map((s) => ({ id: s.id, name: s.name }))} useBlob={useBlob} />
      </div>
    </>
  );
}
