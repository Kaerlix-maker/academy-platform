"use client";

import Link from "next/link";
import { useActionState } from "react";
import { confirmLink } from "../../actions";
import { FormMessage, SubmitButton, type FormState } from "@/components/form";

export function ConfirmForm({ tokenHash, type, next }: { tokenHash: string; type: string; next: string }) {
  const [state, action] = useActionState(confirmLink, null as FormState);
  const recovery = type === "recovery";
  return (
    <form action={action} className="space-y-5 text-center" noValidate>
      <h1 className="text-2xl font-bold">{recovery ? "تغيير كلمة السر" : "تأكيد البريد"}</h1>
      <FormMessage state={state} />
      <input type="hidden" name="tokenHash" value={tokenHash} />
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="next" value={next} />
      {state?.error ? (
        <Link href={recovery ? "/forgot-password" : "/resend-confirmation"} className="btn btn-quiet">اطلب رابطًا جديدًا</Link>
      ) : (
        <p className="text-sm text-ink-soft">{recovery ? "اضغط للمتابعة واختيار كلمة سر جديدة." : "اضغط لتفعيل حسابك والدخول إليه."}</p>
      )}
      <SubmitButton pendingText="لحظة…" className="w-full">{state?.error ? "أعد المحاولة" : recovery ? "متابعة" : "فعّل حسابي"}</SubmitButton>
      <Link href="/login" className="block text-sm text-board-strong underline-offset-4 hover:underline">تسجيل الدخول</Link>
    </form>
  );
}
