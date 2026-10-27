"use client";

import { useActionState, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { recordSubmissionFile, saveAnswer, startSubmission } from "../../actions";
import { FormMessage, SubmitButton, type FormState } from "@/components/form";
import { createClient } from "@/lib/supabase/client";
import { MAX_FILE_BYTES } from "@/lib/media";

const TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];

export function AnswerForm({ assignmentId, content, submitted }: { assignmentId: string; content: string; submitted: boolean }) {
  const [state, action] = useActionState(saveAnswer, null as FormState);
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="assignmentId" value={assignmentId} />
      <FormMessage state={state} />
      <label htmlFor="f-content" className="block text-sm font-medium">إجابتك</label>
      <textarea
        id="f-content"
        name="content"
        rows={8}
        className="field leading-8"
        defaultValue={state?.values?.content ?? content}
        placeholder="اكتب إجابتك هنا، أو أرفق صورة لحلك على الورق."
        aria-invalid={state?.fields?.content ? true : undefined}
        aria-describedby={state?.fields?.content ? "f-content-err" : undefined}
      />
      {state?.fields?.content ? <p id="f-content-err" className="text-sm text-pen">{state.fields.content}</p> : null}
      <SubmitButton pendingText="جارٍ التسليم…">{submitted ? "حدّث إجابتي" : "سلّم الواجب"}</SubmitButton>
    </form>
  );
}

export function SubmissionUploader({ assignmentId }: { assignmentId: string }) {
  const [status, setStatus] = useState<FormState>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!TYPES.includes(file.type)) return setStatus({ error: "صورة (JPG، PNG) أو PDF فقط." });
    if (file.size > MAX_FILE_BYTES) return setStatus({ error: "حجم الملف أكبر من 10 ميغابايت." });
    setBusy(true);
    setStatus(null);
    const start = await startSubmission(assignmentId);
    if (start.error || !start.folder || !start.submissionId) {
      setBusy(false);
      return setStatus({ error: start.error ?? "تعذّر بدء التسليم." });
    }
    const ext = (file.name.match(/\.([a-zA-Z0-9]{1,5})$/)?.[1] ?? "jpg").toLowerCase();
    const path = `${start.folder}/${crypto.randomUUID()}.${ext}`;
    const { error } = await createClient().storage.from("submission-files").upload(path, file, { contentType: file.type });
    if (error) {
      setBusy(false);
      return setStatus({ error: "تعذّر رفع الملف. تحقق من الإنترنت وأعد المحاولة." });
    }
    const result = await recordSubmissionFile({ assignmentId, submissionId: start.submissionId, path, fileName: file.name });
    setBusy(false);
    setStatus(result);
    if (input.current) input.current.value = "";
  }

  return (
    <div className="space-y-2">
      <FormMessage state={status} />
      <label className={`btn btn-quiet cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <Camera aria-hidden className="h-4 w-4" />
        {busy ? "جارٍ الرفع…" : "أرفق صورة الحل"}
        <input
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          className="sr-only"
          onChange={onChange}
          disabled={busy}
        />
      </label>
      <p className="text-sm text-ink-soft">صوّر حلك على الورق مباشرة من هاتفك، أو أرفق PDF. حتى 10 ملفات.</p>
    </div>
  );
}
