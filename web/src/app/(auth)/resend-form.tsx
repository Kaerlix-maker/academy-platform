"use client";

import { useActionState } from "react";
import { resendConfirmation } from "./actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

// Sends the confirmation email again. With `email` it is a single button.
export function ResendForm({ email }: { email?: string }) {
  const [state, action] = useActionState(resendConfirmation, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      {state?.success ? null : (
        <>
          {email ? (
            <input type="hidden" name="email" value={email} />
          ) : (
            <Field idPrefix="resend" label="البريد الإلكتروني" name="email" type="email" autoComplete="email" dir="ltr" required state={state} />
          )}
          <SubmitButton pendingText="جارٍ الإرسال…" className="w-full">أعد إرسال رسالة التأكيد</SubmitButton>
        </>
      )}
    </form>
  );
}
