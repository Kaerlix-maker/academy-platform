"use client";

import { useActionState, useState } from "react";
import { recordPayout, reviewPayment, sendTestError, setTeacherVideoHours, updateSettings, updateVideoSettings } from "./actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";

export function ReviewForm({ paymentId }: { paymentId: string }) {
  const [state, action] = useActionState(reviewPayment, null as FormState);
  const [rejecting, setRejecting] = useState(false);
  if (state?.success) return <FormMessage state={state} />;
  const p = paymentId.slice(0, 8);
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="paymentId" value={paymentId} />
      <FormMessage state={state} />
      {rejecting ? (
        <>
          <div className="space-y-1.5">
            <label htmlFor={`reason-${p}`} className="block text-sm font-medium">سبب الرفض (يراه الطالب)</label>
            <input id={`reason-${p}`} name="reason" className="field" defaultValue={state?.values?.reason} placeholder="مثال: المبلغ في الإيصال لا يطابق السعر" />
            {state?.fields?.reason ? <p className="text-sm text-pen">{state.fields.reason}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="decision" value="reject" className="btn bg-pen text-[#1b0f0d]">ارفض الدفعة</button>
            <button type="button" className="btn btn-quiet" onClick={() => setRejecting(false)}>إلغاء</button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="submit" name="decision" value="approve" className="btn btn-primary">أكِّد الدفعة</button>
          <button type="button" className="btn btn-quiet" onClick={() => setRejecting(true)}>رفض…</button>
        </div>
      )}
    </form>
  );
}

export function PayoutForm({ teacherId, balance }: { teacherId: string; balance: number }) {
  const [state, action] = useActionState(recordPayout, null as FormState);
  const prefix = `p${teacherId.slice(0, 8)}`;
  // Stays mounted after a payout empties the balance, so the result stays visible.
  if (balance <= 0) {
    return state?.success ? <FormMessage state={state} /> : <p className="text-sm text-ink-soft">لا رصيد مستحق حاليًا.</p>;
  }
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="teacherId" value={teacherId} />
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_1fr_auto] sm:items-end">
        <Field idPrefix={prefix} label="المبلغ (دج)" name="amount" type="number" inputMode="numeric" min={1} max={balance} dir="ltr" state={state} defaultValue={state?.values?.amount ?? String(balance)} />
        <Field idPrefix={prefix} label="مرجع التحويل" name="reference" dir="ltr" state={state} placeholder="رقم عملية CCP / BaridiMob" />
        <Field idPrefix={prefix} label="ملاحظة (اختياري)" name="note" state={state} placeholder="مثال: مستحقات أكتوبر" />
        <SubmitButton pendingText="جارٍ التسجيل…">سجّل التحويل</SubmitButton>
      </div>
    </form>
  );
}

export function SettingsForm({ fee, name, rip, ccp }: { fee: number; name: string; rip: string; ccp: string }) {
  const [state, action] = useActionState(updateSettings, null as FormState);
  const v = state?.values;
  return (
    <form action={action} className="space-y-5" noValidate>
      <FormMessage state={state} />
      <Field
        label="عمولة المنصة عن كل طالب شهريًا (دج)"
        name="fee"
        type="number"
        inputMode="numeric"
        min={0}
        dir="ltr"
        state={state}
        defaultValue={v?.fee ?? String(fee)}
        hint="تُطبَّق على الدفعات الجديدة فقط. لا تتغير الدفعات السابقة."
      />
      <fieldset className="space-y-4 rounded-2xl border border-white/10 p-4">
        <legend className="px-2 font-medium">أين يحوّل الطلاب المال</legend>
        <Field label="الاسم الذي يظهر للطالب" name="name" state={state} defaultValue={v?.name ?? name} />
        <Field label="رقم RIP (BaridiMob)" name="rip" dir="ltr" inputMode="numeric" state={state} defaultValue={v?.rip ?? rip} hint="20 رقمًا" />
        <Field label="رقم حساب CCP (اختياري)" name="ccp" dir="ltr" state={state} defaultValue={v?.ccp ?? ccp} />
      </fieldset>
      <SubmitButton pendingText="جارٍ الحفظ…">احفظ الإعدادات</SubmitButton>
    </form>
  );
}

export function MonitoringTestForm() {
  const [state, action] = useActionState(sendTestError, null as FormState);
  return (
    <form action={action} className="space-y-3">
      <FormMessage state={state} />
      <SubmitButton pendingText="جارٍ الإرسال…">أرسل خطأ تجريبيًا</SubmitButton>
    </form>
  );
}

export function VideoSettingsForm({ free, paid, capGb }: { free: number; paid: number; capGb: number }) {
  const [state, action] = useActionState(updateVideoSettings, null as FormState);
  const v = state?.values;
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Field idPrefix="vs" label="ساعات الأستاذ الجديد" name="free" type="number" dir="ltr" state={state} defaultValue={v?.free ?? String(free)} />
        <Field idPrefix="vs" label="الساعات بعد أول دفعة" name="paid" type="number" dir="ltr" state={state} defaultValue={v?.paid ?? String(paid)} />
        <Field idPrefix="vs" label="السقف الكلي (جيغا)" name="cap" type="number" dir="ltr" state={state} defaultValue={v?.cap ?? String(capGb)}
          hint="9 جيغا = مجاني. ارفعه فقط بعد أن يغطي الدخل التكلفة." />
      </div>
      <SubmitButton pendingText="جارٍ الحفظ…">احفظ</SubmitButton>
    </form>
  );
}

export function TeacherHoursForm({ teacherId, override }: { teacherId: string; override: number | null }) {
  const [state, action] = useActionState(setTeacherVideoHours, null as FormState);
  const id = `th-${teacherId.slice(0, 8)}`;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="teacherId" value={teacherId} />
      <label htmlFor={id} className="sr-only">ساعات خاصة</label>
      <input id={id} name="hours" type="number" min={0} max={1000} dir="ltr" placeholder="تلقائي" className="field w-24 py-1.5"
        defaultValue={state?.values?.hours ?? (override === null ? "" : String(override))} />
      <SubmitButton pendingText="…">حدّد</SubmitButton>
      {state?.error ? <span role="alert" className="text-sm text-pen">{state.error}</span> : state?.success ? <span role="status" className="text-sm text-board-strong">{state.success}</span> : null}
    </form>
  );
}
