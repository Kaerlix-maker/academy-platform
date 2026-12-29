"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signIn } from "../actions";
import { ResendForm } from "../resend-form";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

export function LoginForm({ next, linkError, confirmed }: { next?: string; linkError: boolean; confirmed: boolean }) {
  const initial: FormState = linkError
    ? { error: "الرابط منتهي الصلاحية أو استُعمل من قبل. سجّل الدخول، أو اطلب رابطًا جديدًا." }
    : confirmed
      ? { success: "تم تأكيد بريدك. سجّل الدخول الآن." }
      : null;
  const [state, action] = useActionState(signIn, initial);
  return (
    <div className="space-y-5">
    <form action={action} className="space-y-5" noValidate>
      <h1 className="text-2xl font-bold">تسجيل الدخول</h1>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next ?? "/dashboard"} />
      <Field label="البريد الإلكتروني" name="email" type="email" autoComplete="email" dir="ltr" required state={state} />
      <Field label="كلمة السر" name="password" type="password" autoComplete="current-password" dir="ltr" required state={state} />
      <SubmitButton pendingText="جارٍ الدخول…" className="w-full">دخول</SubmitButton>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <Link href="/forgot-password" className="text-board-strong underline-offset-4 hover:underline">نسيت كلمة السر؟</Link>
        <Link href="/signup" className="text-board-strong underline-offset-4 hover:underline">ليس لديك حساب؟ أنشئ حسابًا</Link>
      </div>
    </form>
    {state?.values?.unconfirmed ? <ResendForm key={state.values.email} email={state.values.email} /> : null}
    {linkError && !state?.values ? (
      <Link href="/resend-confirmation" className="block text-center text-sm text-board-strong underline-offset-4 hover:underline">لم تؤكّد بريدك بعد؟ اطلب رسالة جديدة</Link>
    ) : null}
    </div>
  );
}
