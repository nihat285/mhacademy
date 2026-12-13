"use client";

import { reviewAction } from "@/app/actions/monitor";
import { CForm, CTextArea, FieldError } from "@/components/content/form-kit";
import { SubmitButton } from "@/components/ui/action-form";
import { DECISION_LABEL, type Decision } from "@/lib/monitor/rules";

const HINT: Record<Decision, string> = {
  no_violation: "Hadisələr normal idi, davranışda problem yoxdur.",
  technical: "İnternet, cihaz və ya brauzer problemi. Şagird cəzalandırılmır.",
  violation: "Qayda pozuntusu. Səbəbi qeyd edin.",
};

export function ReviewForm({ attemptId, decision, note }: { attemptId: string; decision: Decision | null; note: string | null }) {
  return (
    <CForm action={reviewAction} className="space-y-4">
      <input type="hidden" name="attemptId" value={attemptId} />
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-semibold">Qərar</legend>
        {(Object.keys(DECISION_LABEL) as Decision[]).map((d) => (
          <label key={d} className="flex items-start gap-2 text-sm">
            <input type="radio" name="decision" value={d} defaultChecked={decision === d} className="mt-1 h-4 w-4 accent-[var(--gold-500)]" />
            <span><b>{DECISION_LABEL[d]}</b><span className="block text-xs text-muted">{HINT[d]}</span></span>
          </label>
        ))}
        <FieldError name="decision" />
      </fieldset>
      <CTextArea name="note" label="Qeyd" defaultValue={note ?? ""} rows={3} maxLength={2000} hint="Araşdırmanın nəticəsi: şagirdlə danışıldı, səbəb nə idi və s." />
      <SubmitButton pendingText="Saxlanılır…">Qərarı saxla</SubmitButton>
    </CForm>
  );
}
