"use client";

import { useActionState } from "react";
import { getParentCode } from "./actions";
import { FormMessage, SubmitButton, type FormState } from "@/components/form";

const fmt = new Intl.DateTimeFormat("ar-DZ", { timeZone: "Africa/Algiers", day: "numeric", month: "long" });

export function ParentCodeForm() {
  const [state, action] = useActionState(getParentCode, null as FormState);
  const code = state?.success ? state.values?.code : null;
  return (
    <form action={action} className="space-y-3">
      {state?.error ? <FormMessage state={state} /> : null}
      {code ? (
        <div className="space-y-2">
          <p className="text-sm">أعطِ هذا الرمز لوليّك ليكتبه في حسابه:</p>
          <p dir="ltr" data-testid="parent-code" className="ticket inline-block px-4 py-2 text-xl font-bold tracking-widest">{code}</p>
          <p className="text-xs text-ink-soft">صالح حتى {fmt.format(new Date(state!.values!.expires))}. لا تعطه لغير وليّك.</p>
        </div>
      ) : (
        <SubmitButton pendingText="…">أنشئ رمزًا لوليّي</SubmitButton>
      )}
    </form>
  );
}
