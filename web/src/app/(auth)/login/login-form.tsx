"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signIn } from "../actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

export function LoginForm({ next, linkError }: { next?: string; linkError: boolean }) {
  const initial: FormState = linkError
    ? { error: "الرابط منتهي الصلاحية أو استُعمل من قبل. سجّل الدخول، أو اطلب رابطًا جديدًا." }
    : null;
  const [state, action] = useActionState(signIn, initial);
  return (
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
  );
}
