"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import { reportError } from "@/lib/monitoring";
import type { FormState } from "@/components/form";

// The database re-checks admin rights inside every function (require_admin).

const uuid = z.uuid();

export async function reviewPayment(_: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const paymentId = uuid.safeParse(formData.get("paymentId")).data;
  const approve = formData.get("decision") === "approve";
  const reason = String(formData.get("reason") ?? "").trim();
  if (!paymentId) return { error: "الدفعة غير موجودة." };
  if (!approve && reason.length < 3) return { fields: { reason: "اكتب سبب الرفض ليراه الطالب." }, values: { reason } };

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_payment", { p_payment: paymentId, p_approve: approve, p_reason: approve ? null : reason });
  if (error) {
    console.error("reviewPayment", error.code, error.message);
    const m = error.message;
    return { error: /already reviewed/i.test(m) ? "رُوجعت هذه الدفعة من قبل." : toArabicError(error), values: { reason } };
  }
  // No revalidate here on purpose: the card stays in place showing the result,
  // so the admin sees what happened. The list refreshes on the next visit.
  return { success: approve ? "أُكِّدت الدفعة." : "رُفضت الدفعة، وسيرى الطالب السبب." };
}

export async function reviewSettlement(_: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const settlementId = uuid.safeParse(formData.get("paymentId")).data;
  const approve = formData.get("decision") === "approve";
  const reason = String(formData.get("reason") ?? "").trim();
  if (!settlementId) return { error: "الدفعة غير موجودة." };
  if (!approve && reason.length < 3) return { fields: { reason: "اكتب سبب الرفض ليراه الأستاذ." }, values: { reason } };

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_fee_settlement", { p_id: settlementId, p_approve: approve, p_reason: approve ? null : reason });
  if (error) {
    console.error("reviewSettlement", error.code, error.message);
    return { error: /already reviewed/i.test(error.message) ? "رُوجعت هذه الدفعة من قبل." : toArabicError(error), values: { reason } };
  }
  return { success: approve ? "أُكِّدت عمولة الأستاذ." : "رُفضت الدفعة، وسيرى الأستاذ السبب." };
}

export async function recordPayout(_: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const teacherId = uuid.safeParse(formData.get("teacherId")).data;
  const raw = {
    amount: String(formData.get("amount") ?? ""),
    reference: String(formData.get("reference") ?? "").trim(),
    note: String(formData.get("note") ?? "").trim(),
  };
  if (!teacherId) return { error: "الأستاذ غير موجود.", values: raw };
  const amount = Number(raw.amount);
  const fields: Record<string, string> = {};
  if (!Number.isInteger(amount) || amount <= 0) fields.amount = "أدخل مبلغًا صحيحًا بالدينار.";
  if (raw.reference.length < 3) fields.reference = "اكتب مرجع التحويل (رقم العملية).";
  if (Object.keys(fields).length) return { fields, values: raw };

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_teacher_payout", {
    p_teacher: teacherId,
    p_amount: amount,
    p_reference: raw.reference,
    p_note: raw.note || null,
  });
  if (error) {
    console.error("recordPayout", error.code, error.message);
    const m = error.message;
    return { error: /exceeds teacher balance/i.test(m) ? "المبلغ أكبر من رصيد الأستاذ." : toArabicError(error), values: raw };
  }
  revalidatePath("/admin/teachers");
  return { success: "سُجِّل التحويل." };
}

export async function setSuspended(formData: FormData) {
  await requireAdmin();
  const userId = uuid.safeParse(formData.get("userId")).data;
  const suspend = formData.get("suspend") === "true";
  if (!userId) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_account_suspended", { p_user: userId, p_suspended: suspend, p_reason: null });
  if (error) console.error("setSuspended", error.message);
  revalidatePath("/admin/users");
}

export async function updateSettings(_: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const raw = {
    fee: String(formData.get("fee") ?? ""),
    name: String(formData.get("name") ?? "").trim(),
    rip: String(formData.get("rip") ?? "").replace(/\s/g, ""),
    ccp: String(formData.get("ccp") ?? "").trim(),
  };
  const fee = Number(raw.fee);
  const fields: Record<string, string> = {};
  if (!Number.isInteger(fee) || fee < 0 || fee > 100000) fields.fee = "أدخل عمولة صحيحة بالدينار.";
  if (raw.rip && !/^\d{20}$/.test(raw.rip)) fields.rip = "رقم RIP يتكون من 20 رقمًا.";
  if (raw.name.length > 100) fields.name = "الاسم طويل جدًا.";
  if (raw.ccp.length > 40) fields.ccp = "رقم CCP طويل جدًا.";
  if (Object.keys(fields).length) return { fields, values: raw };

  const supabase = await createClient();
  const [a, b] = await Promise.all([
    supabase.rpc("update_platform_fee", { p_fee: fee }),
    supabase.rpc("update_payment_details", { p_name: raw.name, p_rip: raw.rip, p_ccp: raw.ccp }),
  ]);
  const error = a.error ?? b.error;
  if (error) {
    console.error("updateSettings", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath("/admin/settings");
  return { success: "حُفظت الإعدادات.", values: raw };
}

// Sends one test event to monitoring, so the admin can check the connection.
export async function sendTestError(_: FormState): Promise<FormState> {
  const user = await requireAdmin();
  const err = new Error(`اختبار المراقبة ${new Date().toISOString()}`);
  err.name = "MonitoringTest";
  await reportError(err, { runtime: "server", path: "/admin/settings", userId: user.id });
  return { success: "أُرسل خطأ تجريبي. يجب أن يظهر في Sentry خلال دقيقة." };
}

// ------------------------------------------------------------ video quotas

export async function updateVideoSettings(_: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const raw = { free: String(formData.get("free") ?? ""), paid: String(formData.get("paid") ?? ""), cap: String(formData.get("cap") ?? "") };
  const free = Number(raw.free), paid = Number(raw.paid), cap = Number(raw.cap);
  const fields: Record<string, string> = {};
  if (!Number.isInteger(free) || free < 0 || free > 1000) fields.free = "عدد ساعات صحيح بين 0 و1000.";
  if (!Number.isInteger(paid) || paid < 0 || paid > 1000) fields.paid = "عدد ساعات صحيح بين 0 و1000.";
  if (!Number.isInteger(cap) || cap < 0 || cap > 10240) fields.cap = "سعة صحيحة بالجيغابايت.";
  if (Object.keys(fields).length) return { fields, values: raw };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_video_settings", { p_free: free, p_paid: paid, p_cap_gb: cap });
  if (error) {
    console.error("updateVideoSettings", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath("/admin/video");
  return { success: cap > 9 ? "حُفظ. انتبه: سعة أكبر من 9 جيغا تعني فاتورة R2 (حوالي 0.015$ لكل جيغا إضافي شهريًا)." : "حُفظت إعدادات الفيديو." };
}

export async function setTeacherVideoHours(_: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const teacherId = uuid.safeParse(formData.get("teacherId")).data;
  const raw = String(formData.get("hours") ?? "").trim();
  if (!teacherId) return { error: "الأستاذ غير موجود." };
  const hours = raw === "" ? null : Number(raw);
  if (hours !== null && (!Number.isInteger(hours) || hours < 0 || hours > 1000)) return { error: "عدد ساعات صحيح بين 0 و1000، أو اتركه فارغًا للتلقائي.", values: { hours: raw } };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_teacher_video_hours", { p_teacher: teacherId, p_hours: hours });
  if (error) {
    console.error("setTeacherVideoHours", error.code, error.message);
    return { error: toArabicError(error), values: { hours: raw } };
  }
  revalidatePath("/admin/video");
  return { success: hours === null ? "رجع إلى الحساب التلقائي." : `حُدّد له ${hours} ساعة.` };
}
