"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import { answerSchema, joinCodeSchema } from "@/lib/validation";
import { MAX_FILE_BYTES } from "@/lib/media";
import { z } from "zod";

const SUBMISSION_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
import type { FormState } from "@/components/form";

export async function joinClass(_: FormState, formData: FormData): Promise<FormState> {
  await requireStudent();
  const raw = String(formData.get("code") ?? "");
  const parsed = joinCodeSchema.safeParse(raw);
  if (!parsed.success) return { fields: { code: parsed.error.issues[0].message }, values: { code: raw } };

  const supabase = await createClient();
  const { data: classId, error } = await supabase.rpc("join_class", { p_code: parsed.data });
  if (error) return { error: toArabicError(error), values: { code: raw } };
  // The database returns null for a wrong code (and records the attempt).
  if (!classId) return { error: "لا يوجد قسم بهذا الكود. تأكد منه مع أستاذك.", values: { code: raw } };

  revalidatePath("/student");
  return { success: "انضممت إلى القسم." };
}

// ------------------------------------------------------------ assignments

const uuid = z.uuid();

// Creates the student's submission row if needed (so photos can be attached
// before the text is written) and returns where files must be uploaded.
export async function startSubmission(assignmentId: string): Promise<{ error?: string; submissionId?: string; folder?: string }> {
  const user = await requireStudent();
  const aid = uuid.safeParse(assignmentId).data;
  if (!aid) return { error: "الواجب غير موجود." };
  const supabase = await createClient();
  const { data: a } = await supabase.from("assignments").select("id, class_id").eq("id", aid).maybeSingle();
  if (!a) return { error: "الواجب غير موجود." };

  let { data: sub } = await supabase.from("submissions").select("id").eq("assignment_id", aid).eq("student_id", user.id).maybeSingle();
  if (!sub) {
    const { data, error } = await supabase.from("submissions").insert({ assignment_id: aid, content: "" }).select("id").single();
    if (error) return { error: submissionError(error) };
    sub = data;
  }
  return { submissionId: sub.id, folder: `${a.class_id}/${aid}/${user.id}` };
}

function submissionError(error: { message?: string }) {
  const m = error.message ?? "";
  if (/deadline has passed/i.test(m)) return "انتهى الموعد النهائي لهذا الواجب.";
  if (/already graded/i.test(m)) return "صُحِّح هذا الواجب، فلا يمكن تعديله.";
  if (/assignment is not open/i.test(m)) return "هذا الواجب غير منشور.";
  if (/too many files/i.test(m)) return "الحد الأقصى 10 ملفات للتسليم الواحد.";
  return toArabicError(error);
}

export async function saveAnswer(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireStudent();
  const aid = uuid.safeParse(formData.get("assignmentId")).data;
  const content = String(formData.get("content") ?? "");
  if (!aid) return { error: "الواجب غير موجود.", values: { content } };
  const parsed = answerSchema.safeParse(content);
  if (!parsed.success) return { fields: { content: parsed.error.issues[0].message }, values: { content } };

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("submissions")
    .select("id, submission_files(count)")
    .eq("assignment_id", aid)
    .eq("student_id", user.id)
    .maybeSingle();
  const files = (existing?.submission_files as unknown as { count: number }[] | undefined)?.[0]?.count ?? 0;
  if (!content.trim() && files === 0) return { fields: { content: "اكتب إجابتك أو أرفق صورة لحلك." }, values: { content } };

  const { error } = existing
    ? await supabase.from("submissions").update({ content }).eq("id", existing.id)
    : await supabase.from("submissions").insert({ assignment_id: aid, content });
  if (error) return { error: submissionError(error), values: { content } };
  revalidatePath(`/student/assignments/${aid}`);
  return { success: "سُلِّمت إجابتك. يمكنك تعديلها حتى الموعد النهائي ما لم يصححها الأستاذ.", values: { content } };
}

export async function recordSubmissionFile(input: { assignmentId: string; submissionId: string; path: string; fileName: string }): Promise<FormState> {
  const user = await requireStudent();
  const sid = uuid.safeParse(input.submissionId).data;
  const aid = uuid.safeParse(input.assignmentId).data;
  if (!sid || !aid) return { error: "التسليم غير موجود." };
  const supabase = await createClient();
  const { data: a } = await supabase.from("assignments").select("class_id").eq("id", aid).maybeSingle();
  if (!a || !input.path.startsWith(`${a.class_id}/${aid}/${user.id}/`)) return { error: "مسار الملف غير صحيح." };

  const bucket = supabase.storage.from("submission-files");
  const { data: info, error: infoError } = await bucket.info(input.path);
  if (infoError || !info) return { error: "لم يكتمل رفع الملف. أعد المحاولة." };
  const size = Number(info.size ?? info.metadata?.size ?? 0);
  const type = String(info.contentType ?? info.metadata?.mimetype ?? "");
  if (!SUBMISSION_TYPES.includes(type) || size <= 0 || size > MAX_FILE_BYTES) {
    await bucket.remove([input.path]);
    return { error: "الملف مرفوض: صورة أو PDF فقط، حتى 10 ميغابايت." };
  }
  const name = input.fileName.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 255) || "صورة";
  const { error } = await supabase.from("submission_files").insert({
    submission_id: sid,
    storage_path: input.path,
    file_name: name,
    mime_type: type,
    size_bytes: size,
  });
  if (error) {
    await bucket.remove([input.path]);
    return { error: submissionError(error) };
  }
  revalidatePath(`/student/assignments/${aid}`);
  return { success: `أُضيف الملف "${name}".` };
}

export async function deleteSubmissionFile(formData: FormData) {
  await requireStudent();
  const fid = uuid.safeParse(formData.get("fileId")).data;
  const aid = uuid.safeParse(formData.get("assignmentId")).data;
  if (!fid || !aid) return;
  const supabase = await createClient();
  const { data: f } = await supabase.from("submission_files").select("storage_path").eq("id", fid).maybeSingle();
  if (!f) return;
  const { data: deleted } = await supabase.from("submission_files").delete().eq("id", fid).select("id");
  if (deleted?.length) await supabase.storage.from("submission-files").remove([f.storage_path]);
  revalidatePath(`/student/assignments/${aid}`);
}

// ------------------------------------------------------------ payments

function paymentError(error: { message?: string }) {
  const m = error.message ?? "";
  if (/current or the next month/i.test(m)) return "يمكنك الدفع للشهر الحالي أو القادم فقط.";
  if (/transaction number is required/i.test(m)) return "اكتب رقم العملية الظاهر في إيصال BaridiMob.";
  if (/upload the receipt first/i.test(m)) return "لم يكتمل رفع صورة الإيصال. أعد المحاولة.";
  if (/too many payment submissions/i.test(m)) return "أرسلت دفعات كثيرة اليوم. أعد المحاولة غدًا.";
  if (/already pending or confirmed/i.test(m)) return "لديك دفعة لهذا الشهر قيد المراجعة أو مؤكَّدة.";
  if (/not a member/i.test(m)) return "لست عضوًا في هذا القسم.";
  if (/class is archived/i.test(m)) return "هذا القسم مغلق، فلا يمكن الدفع له. تواصل مع أستاذك.";
  return toArabicError(error);
}

export async function submitPayment(input: {
  classId: string;
  period: string;
  reference: string;
  receiptPath: string;
}): Promise<FormState> {
  const user = await requireStudent();
  const classId = uuid.safeParse(input.classId).data;
  if (!classId) return { error: "القسم غير موجود." };
  if (!/^\d{4}-\d{2}-01$/.test(input.period)) return { error: "اختر الشهر." };
  const reference = input.reference.trim();
  if (reference.length < 3 || reference.length > 100) return { fields: { reference: "اكتب رقم العملية كما في الإيصال." } };
  if (!input.receiptPath.startsWith(`${user.id}/`)) return { error: "مسار الإيصال غير صحيح." };

  const supabase = await createClient();
  const { data: paymentId, error } = await supabase.rpc("submit_baridimob_payment", {
    p_class: classId,
    p_period: input.period,
    p_reference: reference,
    p_receipt_path: input.receiptPath,
  });
  if (error) {
    await supabase.storage.from("payment-receipts").remove([input.receiptPath]);
    console.error("submitPayment", error.message);
    return { error: paymentError(error) };
  }
  revalidatePath(`/student/classes/${classId}`);
  // A second try after a rejection does not open the lessons before it is
  // confirmed, so ask the database instead of promising it.
  const [{ data: row }, { data: access }] = await Promise.all([
    supabase.from("payments").select("collected_by").eq("id", paymentId as string).maybeSingle(),
    supabase.rpc("my_class_access", { p_class: classId }),
  ]);
  const lessons = access === "open" ? "دروسك مفتوحة أثناء المراجعة." : "تُفتح دروسك بعد التأكيد.";
  return {
    success: row?.collected_by === "teacher"
      ? `وصل إيصالك إلى أستاذك، وسيؤكده بعد التحقق من حسابه. ${lessons}`
      : `وصلت دفعتك. ستراجعها الإدارة وتؤكدها عادة خلال 24 ساعة. ${lessons}`,
  };
}

export async function submitQuiz(_: FormState, formData: FormData): Promise<FormState> {
  await requireStudent();
  const quizId = z.uuid().safeParse(formData.get("quizId")).data;
  const count = Number(formData.get("count"));
  if (!quizId || !Number.isInteger(count) || count < 1 || count > 100) return { error: "الاختبار غير موجود." };
  const answers: number[] = [];
  const values: Record<string, string> = {};
  for (let i = 0; i < count; i++) {
    const a = Number(formData.get(`a${i}`) ?? NaN);
    answers.push(Number.isInteger(a) && a >= 0 && a < 6 ? a : -1);
    if (answers[i] >= 0) values[`a${i}`] = String(answers[i]);
  }
  const missing = answers.findIndex((a) => a < 0);
  if (missing >= 0) return { error: `أجب على كل الأسئلة قبل التسليم (السؤال ${missing + 1} بلا إجابة).`, values };

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_quiz", { p_quiz: quizId, p_answers: answers });
  if (error) {
    console.error("submitQuiz", error.code, error.message);
    return { error: toArabicError(error), values };
  }
  redirect(`/student/quizzes/${quizId}`);
}

// ------------------------------------------------------------ parent access

export async function getParentCode(_: FormState): Promise<FormState> {
  await requireStudent();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_parent_code");
  if (error) {
    console.error("getParentCode", error.code, error.message);
    return { error: toArabicError(error) };
  }
  const d = data as { code: string; expires_at: string };
  return { success: "ok", values: { code: d.code, expires: d.expires_at } };
}

export async function removeParent(formData: FormData) {
  await requireStudent();
  const parentId = z.uuid().safeParse(formData.get("parentId")).data;
  if (!parentId) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("unlink_parent", { p_other: parentId });
  if (error) console.error("removeParent", error.message);
  revalidatePath("/student");
}

// ------------------------------------------------------------ adaptive practice

export type PracticeResult = { question_id: string; chosen: number; correct_index: number; ok: boolean }[];

export async function submitPractice(input: { classId: string; answers: { q: string; a: number }[] }): Promise<{ results: PracticeResult } | { error: string }> {
  await requireStudent();
  const classId = z.uuid().safeParse(input.classId).data;
  const answers = z.array(z.object({ q: z.uuid(), a: z.number().int().min(0).max(5) })).min(1).max(20).safeParse(input.answers).data;
  if (!classId || !answers) return { error: "أجب على كل الأسئلة قبل التصحيح." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_practice", { p_class: classId, p_answers: answers });
  if (error) {
    console.error("submitPractice", error.code, error.message);
    return { error: toArabicError(error) };
  }
  revalidatePath(`/student/classes/${classId}`);
  return { results: (data ?? []) as PracticeResult };
}

// ------------------------------------------------------------ flashcards

export async function reviewCard(input: { cardId: string; grade: number }): Promise<{ ok: true } | { error: string }> {
  await requireStudent();
  const cardId = z.uuid().safeParse(input.cardId).data;
  const grade = z.number().int().min(0).max(3).safeParse(input.grade).data;
  if (!cardId || grade === undefined) return { error: "طلب غير صالح." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("review_card", { p_card: cardId, p_grade: grade });
  if (error) {
    console.error("reviewCard", error.code, error.message);
    return { error: toArabicError(error) };
  }
  return { ok: true };
}
