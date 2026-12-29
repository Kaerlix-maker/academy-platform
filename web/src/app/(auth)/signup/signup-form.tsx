"use client";

import Link from "next/link";
import { useActionState } from "react";
import { GraduationCap, Presentation, Users } from "lucide-react";
import { signUp } from "../actions";
import { ResendForm } from "../resend-form";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

const TYPES = [
  { value: "student", label: "أنا طالب", note: "أنضم إلى أقسام أساتذتي", Icon: GraduationCap },
  { value: "teacher", label: "أنا أستاذ", note: "أنشئ أكاديميتي وأقسامي", Icon: Presentation },
  { value: "parent", label: "أنا وليّ", note: "أتابع دراسة ابني", Icon: Users },
] as const;

export function SignupForm() {
  const [state, action] = useActionState(signUp, null as FormState);

  if (state?.success) {
    return (
      <div className="space-y-4 text-center">
        <h1 className="text-2xl font-bold">تحقق من بريدك</h1>
        <FormMessage state={state} />
        <ResendForm email={state.values?.email ?? ""} />
        <Link href="/login" className="btn btn-quiet">العودة إلى تسجيل الدخول</Link>
      </div>
    );
  }

  const chosen = state?.values?.accountType;
  return (
    <form action={action} className="space-y-5" noValidate>
      <h1 className="text-2xl font-bold">إنشاء حساب</h1>
      <FormMessage state={state} />

      <fieldset className="space-y-2">
        <legend className="mb-1.5 text-sm font-medium">نوع الحساب</legend>
        <div className="grid grid-cols-3 gap-2">
          {TYPES.map(({ value, label, note, Icon }) => (
            <label
              key={value}
              className="cursor-pointer rounded-2xl border border-white/12 bg-white/5 p-3 transition-colors has-[:checked]:border-board-strong has-[:checked]:bg-white/12"
            >
              <input type="radio" name="accountType" value={value} defaultChecked={chosen === value} className="sr-only" required />
              <Icon aria-hidden className="mb-1 h-6 w-6 text-board-strong" />
              <span className="block font-semibold">{label}</span>
              <span className="block text-xs text-ink-soft">{note}</span>
            </label>
          ))}
        </div>
        {state?.fields?.accountType ? <p className="text-sm text-pen">{state.fields.accountType}</p> : null}
      </fieldset>

      <Field label="الاسم الكامل" name="fullName" autoComplete="name" required state={state} />
      <Field label="البريد الإلكتروني" name="email" type="email" autoComplete="email" dir="ltr" required state={state} />
      <Field label="كلمة السر" name="password" type="password" autoComplete="new-password" dir="ltr" required state={state} hint="8 أحرف على الأقل" />
      <SubmitButton pendingText="جارٍ إنشاء الحساب…" className="w-full">إنشاء الحساب</SubmitButton>
      <p className="text-center text-sm">
        لديك حساب؟ <Link href="/login" className="text-board-strong underline-offset-4 hover:underline">سجّل الدخول</Link>
      </p>
    </form>
  );
}
