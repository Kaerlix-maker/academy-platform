"use client";

import { useActionState } from "react";
import { linkChild } from "./actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

export function LinkChildForm() {
  const [state, action] = useActionState(linkChild, null as FormState);
  return (
    <form action={action} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Field idPrefix="child" label="رمز المتابعة من ابنك" name="code" dir="ltr" autoComplete="off" placeholder="PXXXXXXXXX" state={state}
            hint="يجده ابنك في حسابه: أقسامي ← متابعة الوليّ." />
        </div>
        <SubmitButton pendingText="جارٍ الربط…">تابِع ابني</SubmitButton>
      </div>
    </form>
  );
}
