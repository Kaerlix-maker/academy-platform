"use client";

import { useActionState } from "react";
import { createReply, createThread } from "./actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

export function NewThreadForm({ classId, chapters }: { classId: string; chapters: string[] }) {
  const [state, action] = useActionState(createThread, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="classId" value={classId} />
      <FormMessage state={state} />
      <Field idPrefix="t" label="سؤالك" name="title" required state={state} maxLength={200} placeholder="مثال: لماذا نغيّر إشارة المتراجحة عند الضرب في عدد سالب؟" />
      <div className="space-y-1.5">
        <label htmlFor="t-body" className="block text-sm font-medium">التفاصيل (اختياري)</label>
        <textarea id="t-body" name="body" rows={4} className="field" maxLength={5000} defaultValue={state?.values?.body} />
      </div>
      <Field idPrefix="t" label="الفصل (اختياري)" name="chapter" state={state} list="t-chapters" maxLength={120} />
      <datalist id="t-chapters">{chapters.map((c) => <option key={c} value={c} />)}</datalist>
      <SubmitButton pendingText="جارٍ النشر…">انشر السؤال</SubmitButton>
    </form>
  );
}

export function ReplyForm({ classId, threadId }: { classId: string; threadId: string }) {
  const [state, action] = useActionState(createReply, null as FormState);
  const error = state?.fields?.body;
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="classId" value={classId} />
      <input type="hidden" name="threadId" value={threadId} />
      <FormMessage state={state} />
      <label htmlFor="r-body" className="block text-sm font-medium">ردّك</label>
      <textarea id="r-body" name="body" rows={4} className="field" maxLength={5000} defaultValue={state?.success ? "" : state?.values?.body}
        aria-invalid={error ? true : undefined} aria-describedby={error ? "r-body-err" : undefined} />
      {error ? <p id="r-body-err" className="text-sm text-pen">{error}</p> : null}
      <SubmitButton pendingText="جارٍ النشر…">انشر الرد</SubmitButton>
    </form>
  );
}
