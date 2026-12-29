"use client";

import Link from "next/link";
import { useActionState } from "react";
import { requestPasswordReset } from "../actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

export function ForgotForm({ initial }: { initial: FormState }) {
  const [state, action] = useActionState(requestPasswordReset, initial);
  return (
    <form action={action} className="space-y-5" noValidate>
      <h1 className="text-2xl font-bold">نسيت كلمة السر</h1>
      <p className="text-sm text-ink-soft">أدخل بريدك، وسنرسل لك رابطًا لاختيار كلمة سر جديدة.</p>
      <FormMessage state={state} />
      {!state?.success && (
        <>
          <Field label="البريد الإلكتروني" name="email" type="email" autoComplete="email" dir="ltr" required state={state} />
          <SubmitButton pendingText="جارٍ الإرسال…" className="w-full">أرسل الرابط</SubmitButton>
        </>
      )}
      <Link href="/login" className="block text-center text-sm text-board-strong underline-offset-4 hover:underline">العودة إلى تسجيل الدخول</Link>
    </form>
  );
}
