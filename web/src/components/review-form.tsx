"use client";

import { useActionState, useState } from "react";
import { FormMessage, type FormState } from "@/components/form";

type ReviewAction = (state: FormState, formData: FormData) => Promise<FormState>;

// Confirm / reject a receipt. Used by the admin (platform payments, teacher fee
// settlements) and by teachers who collect their students' payments directly.
export function ReviewDecision({ action: reviewAction, id, reasonFor = "الطالب" }: {
  action: ReviewAction;
  id: string;
  /** Who reads the rejection reason. */
  reasonFor?: string;
}) {
  const [state, action] = useActionState(reviewAction, null as FormState);
  const [rejecting, setRejecting] = useState(false);
  if (state?.success) return <FormMessage state={state} />;
  const p = id.slice(0, 8);
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="paymentId" value={id} />
      <FormMessage state={state} />
      {rejecting ? (
        <>
          <div className="space-y-1.5">
            <label htmlFor={`reason-${p}`} className="block text-sm font-medium">سبب الرفض (يراه {reasonFor})</label>
            <input id={`reason-${p}`} name="reason" className="field" defaultValue={state?.values?.reason} placeholder="مثال: المبلغ في الإيصال لا يطابق السعر" />
            {state?.fields?.reason ? <p className="text-sm text-pen">{state.fields.reason}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="decision" value="reject" className="btn bg-pen text-[#1b0f0d]">ارفض الدفعة</button>
            <button type="button" className="btn btn-quiet" onClick={() => setRejecting(false)}>إلغاء</button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="decision" value="approve" className="btn btn-primary">أكِّد الدفعة</button>
          <button type="button" className="btn btn-quiet" onClick={() => setRejecting(true)}>رفض…</button>
        </div>
      )}
    </form>
  );
}
