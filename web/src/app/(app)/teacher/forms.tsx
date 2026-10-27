"use client";

import { useActionState, useEffect, useRef } from "react";
import { createAcademy, createClass } from "./actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

export function CreateAcademyForm() {
  const [state, action] = useActionState(createAcademy, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <Field label="اسم الأكاديمية" name="name" required state={state} placeholder="مثال: أكاديمية الأستاذ أحمد للرياضيات" />
      <div className="space-y-1.5">
        <label htmlFor="f-description" className="block text-sm font-medium">وصف قصير (اختياري)</label>
        <textarea id="f-description" name="description" rows={3} className="field" defaultValue={state?.values?.description} />
      </div>
      <SubmitButton pendingText="جارٍ الإنشاء…">أنشئ الأكاديمية</SubmitButton>
    </form>
  );
}

export function CreateClassForm() {
  const [state, action] = useActionState(createClass, null as FormState);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.success) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field label="اسم القسم" name="name" required state={state} placeholder="مثال: رياضيات 3 ثانوي" />
        <Field
          label="السعر الشهري (دج)"
          name="monthlyPrice"
          type="number"
          inputMode="numeric"
          min={500}
          max={50000}
          step={1}
          dir="ltr"
          required
          state={state}
          hint="500 دج منها للمنصة"
        />
      </div>
      <SubmitButton pendingText="جارٍ الإنشاء…">أضف القسم</SubmitButton>
    </form>
  );
}
