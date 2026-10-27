"use client";

import { useActionState } from "react";
import { updatePassword } from "../actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

// Reached from the password-reset email (the callback route created a session).
export default function ResetPasswordPage() {
  const [state, action] = useActionState(updatePassword, null as FormState);
  return (
    <form action={action} className="space-y-5" noValidate>
      <h1 className="text-2xl font-bold">كلمة سر جديدة</h1>
      <FormMessage state={state} />
      <Field label="كلمة السر الجديدة" name="password" type="password" autoComplete="new-password" dir="ltr" required state={state} hint="8 أحرف على الأقل" />
      <Field label="أعد كتابتها" name="confirm" type="password" autoComplete="new-password" dir="ltr" required state={state} />
      <SubmitButton pendingText="جارٍ الحفظ…" className="w-full">احفظ كلمة السر</SubmitButton>
    </form>
  );
}
