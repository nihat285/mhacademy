"use server";

import { revalidatePath } from "next/cache";
import { run } from "@/lib/content/action-utils";
import { MonitorError, saveReview } from "@/lib/monitor/service";
import { DECISION_LABEL, isDecision, isUuid } from "@/lib/monitor/rules";
import { getCurrentUser } from "@/lib/session";
import type { ActionState } from "@/components/ui/action-form";

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "");

/** The admin's decision about one attempt. The events themselves can never be edited or deleted from here. */
export async function reviewAction(_: ActionState, fd: FormData): Promise<ActionState> {
   return run(async (): Promise<ActionState> => {
    const user = await getCurrentUser();
    if (!user) return { error: "Əvvəlcə daxil olun." };
    if (user.role !== "admin") return { error: "Bu əməliyyat yalnız idarə heyəti üçündür." };
    const attemptId = text(fd, "attemptId");
    const decision = text(fd, "decision");
    const note = text(fd, "note").trim();
    if (!isUuid(attemptId)) return { error: "Yanlış sorğu." };
    if (!isDecision(decision)) return { fieldErrors: { decision: "Qərarı seçin." }, values: { note } };
    if (note.length > 2000) return { fieldErrors: { note: "Qeyd 2000 simvoldan uzun ola bilməz." }, values: { note } };
    if (decision === "violation" && note.length < 3) return { fieldErrors: { note: "Qayda pozuntusu üçün səbəbi yazın." }, values: { note } };
    try {
      await saveReview(user, attemptId, decision, note || null);
    } catch (e) {
      if (e instanceof MonitorError) return { error: e.message };
      throw e;
    }
    revalidatePath("/idare/monitorinq");
    revalidatePath(`/idare/monitorinq/${attemptId}`);
    return { ok: true, message: `Qərar saxlanıldı: ${DECISION_LABEL[decision]}.` };
  });
}
