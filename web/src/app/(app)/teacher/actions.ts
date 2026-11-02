"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import { ALLOWED_FILE_TYPES, MAX_FILE_BYTES } from "@/lib/media";
import { academySchema, assignmentSchema, classSchema, fieldErrors, gradeSchema, lessonSchema, liveSessionSchema, bankItemSchema, questionSchema, quizTitleSchema, schoolCodeSchema } from "@/lib/validation";
import { algiersLocalToIso } from "@/lib/time";
import { parseCards } from "@/lib/flashcards";
import type { FormState } from "@/components/form";

// Every action re-checks the session; the database (RLS) has the final say
// on whether this teacher may touch this academy, class or lesson.

const uuid = z.uuid();
const id = (v: FormDataEntryValue | null) => uuid.safeParse(v).data ?? null;

// ------------------------------------------------------------ academy & school

export async function createAcademy(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireTeacher();
  const raw = { name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") };
  const parsed = academySchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: raw };

  const supabase = await createClient();
  const { error } = await supabase.from("academies").insert({
    owner_id: user.id,
    name: parsed.data.name,
    description: parsed.data.description || null,
  });
  if (error) {
    console.error("createAcademy", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath("/teacher");
  return { success: "أُنشئت أكاديميتك." };
}

export async function joinSchool(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const raw = String(formData.get("code") ?? "");
  const parsed = schoolCodeSchema.safeParse(raw);
  if (!parsed.success) return { fields: { code: parsed.error.issues[0].message }, values: { code: raw } };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_academy_as_teacher", { p_code: parsed.data });
  if (error) return { error: toArabicError(error), values: { code: raw } };
  if (!data) return { error: "لا توجد مدرسة بهذا الكود. اطلبه من صاحب المدرسة.", values: { code: raw } };
  revalidatePath("/teacher");
  return { success: "انضممت إلى المدرسة. تستطيع الآن إنشاء أقسامك فيها." };
}

export async function regenerateInviteCode() {
  await requireTeacher();
  const supabase = await createClient();
  const { error } = await supabase.rpc("regenerate_teacher_invite_code");
  if (error) console.error("regenerateInviteCode", error.message);
  revalidatePath("/teacher");
}

export async function setStaffStatus(formData: FormData) {
  await requireTeacher();
  const teacherId = id(formData.get("teacherId"));
  const academyId = id(formData.get("academyId"));
  const status = formData.get("status") === "active" ? "active" : "removed";
  if (!teacherId || !academyId) return;
  const supabase = await createClient();
  const { error } = await supabase
    .from("academy_teachers")
    .update({ status })
    .eq("academy_id", academyId)
    .eq("teacher_id", teacherId);
  if (error) console.error("setStaffStatus", error.message);
  revalidatePath("/teacher");
}

// ------------------------------------------------------------ classes

export async function createClass(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireTeacher();
  const raw = {
    name: String(formData.get("name") ?? ""),
    description: String(formData.get("description") ?? ""),
    monthlyPrice: String(formData.get("monthlyPrice") ?? ""),
  };
  const parsed = classSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: raw };

  const supabase = await createClient();
  let academyId = id(formData.get("academyId"));
  if (!academyId) {
    const { data } = await supabase.from("academies").select("id").eq("owner_id", user.id).maybeSingle();
    academyId = data?.id ?? null;
  }
  if (!academyId) return { error: "أنشئ أكاديميتك أولًا.", values: raw };

  const { error } = await supabase.from("classes").insert({
    academy_id: academyId,
    teacher_id: user.id,
    name: parsed.data.name,
    description: parsed.data.description || null,
    monthly_price_dzd: parsed.data.monthlyPrice,
  });
  if (error) {
    console.error("createClass", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath("/teacher");
  return { success: `أُنشئ القسم "${parsed.data.name}". شارك كوده مع طلابك.` };
}

export async function regenerateCode(formData: FormData) {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  if (!classId) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("regenerate_join_code", { p_class: classId });
  if (error) console.error("regenerateCode", error.message);
  revalidatePath("/teacher");
  revalidatePath(`/teacher/classes/${classId}`);
}

export async function assignClassTeacher(formData: FormData) {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  const teacherId = id(formData.get("teacherId"));
  if (!classId || !teacherId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("classes").update({ teacher_id: teacherId }).eq("id", classId);
  if (error) console.error("assignClassTeacher", error.message);
  revalidatePath("/teacher");
}

export async function removeStudent(formData: FormData) {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  const studentId = id(formData.get("studentId"));
  if (!classId || !studentId) return;
  const supabase = await createClient();
  const { error } = await supabase
    .from("class_members")
    .update({ status: "removed" })
    .eq("class_id", classId)
    .eq("student_id", studentId);
  if (error) console.error("removeStudent", error.message);
  revalidatePath(`/teacher/classes/${classId}`);
}

// ------------------------------------------------------------ lessons

function readLesson(formData: FormData) {
  return {
    title: String(formData.get("title") ?? ""),
    body: String(formData.get("body") ?? ""),
    videoUrl: String(formData.get("videoUrl") ?? ""),
    publish: formData.get("publish") === "on",
  };
}

export async function createLesson(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  const raw = readLesson(formData);
  const values = { title: raw.title, body: raw.body, videoUrl: raw.videoUrl };
  if (!classId) return { error: "القسم غير موجود.", values };
  const parsed = lessonSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data: last } = await supabase
    .from("lessons")
    .select("position")
    .eq("class_id", classId)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data, error } = await supabase
    .from("lessons")
    .insert({
      class_id: classId,
      title: parsed.data.title,
      body: parsed.data.body,
      video_url: parsed.data.videoUrl || null,
      is_published: parsed.data.publish,
      position: (last?.position ?? 0) + 1,
    })
    .select("id")
    .single();
  if (error) {
    console.error("createLesson", error.code, error.message);
    return { error: toArabicError(error), values };
  }
  redirect(`/teacher/lessons/${data.id}`);
}

export async function updateLesson(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const lessonId = id(formData.get("lessonId"));
  const raw = readLesson(formData);
  const values = { title: raw.title, body: raw.body, videoUrl: raw.videoUrl };
  if (!lessonId) return { error: "الدرس غير موجود.", values };
  const parsed = lessonSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lessons")
    .update({
      title: parsed.data.title,
      body: parsed.data.body,
      video_url: parsed.data.videoUrl || null,
      is_published: parsed.data.publish,
    })
    .eq("id", lessonId)
    .select("id, class_id")
    .maybeSingle();
  if (error) return { error: toArabicError(error), values };
  if (!data) return { error: "ليست لديك صلاحية على هذا الدرس.", values };
  revalidatePath(`/teacher/lessons/${lessonId}`);
  revalidatePath(`/teacher/classes/${data.class_id}`);
  return { success: parsed.data.publish ? "حُفظ الدرس، وهو منشور للطلاب." : "حُفظ الدرس كمسودة. الطلاب لا يرونه بعد.", values };
}

export async function deleteLesson(formData: FormData) {
  await requireTeacher();
  const lessonId = id(formData.get("lessonId"));
  if (!lessonId) return;
  const supabase = await createClient();
  const { data: lesson } = await supabase.from("lessons").select("class_id").eq("id", lessonId).maybeSingle();
  if (!lesson) return;
  const { data: files } = await supabase.from("lesson_files").select("storage_path").eq("lesson_id", lessonId);
  if (files?.length) await supabase.storage.from("lesson-files").remove(files.map((f) => f.storage_path));
  const { error } = await supabase.from("lessons").delete().eq("id", lessonId);
  if (error) {
    console.error("deleteLesson", error.message);
    return;
  }
  redirect(`/teacher/classes/${lesson.class_id}`);
}

// ------------------------------------------------------------ lesson files

// Called after the browser uploaded the file straight to Storage. We read the
// real size and type back from Storage instead of trusting the browser.
export async function recordLessonFile(input: { lessonId: string; path: string; fileName: string }): Promise<FormState> {
  await requireTeacher();
  const lessonId = id(input.lessonId);
  if (!lessonId) return { error: "الدرس غير موجود." };
  const supabase = await createClient();
  const { data: lesson } = await supabase.from("lessons").select("id, class_id").eq("id", lessonId).maybeSingle();
  if (!lesson || !input.path.startsWith(`${lesson.class_id}/${lesson.id}/`)) return { error: "ليست لديك صلاحية على هذا الدرس." };

  const bucket = supabase.storage.from("lesson-files");
  const { data: info, error: infoError } = await bucket.info(input.path);
  if (infoError || !info) {
    console.error("recordLessonFile info", infoError?.message);
    return { error: "لم يكتمل رفع الملف. أعد المحاولة." };
  }
  const size = Number(info.size ?? info.metadata?.size ?? 0);
  const type = String(info.contentType ?? info.metadata?.mimetype ?? "");
  if (!ALLOWED_FILE_TYPES[type] || size <= 0 || size > MAX_FILE_BYTES) {
    await bucket.remove([input.path]);
    return { error: "الملف مرفوض: النوع أو الحجم غير مسموح." };
  }

  const name = input.fileName.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 255) || "ملف";
  const { error } = await supabase.from("lesson_files").insert({
    lesson_id: lesson.id,
    class_id: lesson.class_id,
    storage_path: input.path,
    file_name: name,
    mime_type: type,
    size_bytes: size,
  });
  if (error) {
    await bucket.remove([input.path]);
    console.error("recordLessonFile insert", error.message);
    return { error: toArabicError(error) };
  }
  revalidatePath(`/teacher/lessons/${lesson.id}`);
  return { success: `أُضيف الملف "${name}".` };
}

export async function deleteLessonFile(formData: FormData) {
  await requireTeacher();
  const fileId = id(formData.get("fileId"));
  if (!fileId) return;
  const supabase = await createClient();
  const { data: file } = await supabase.from("lesson_files").select("storage_path, lesson_id").eq("id", fileId).maybeSingle();
  if (!file) return;
  const { error } = await supabase.from("lesson_files").delete().eq("id", fileId);
  if (error) {
    console.error("deleteLessonFile", error.message);
    return;
  }
  await supabase.storage.from("lesson-files").remove([file.storage_path]);
  revalidatePath(`/teacher/lessons/${file.lesson_id}`);
}

// ------------------------------------------------------------ assignments

function readAssignment(formData: FormData) {
  return {
    title: String(formData.get("title") ?? ""),
    instructions: String(formData.get("instructions") ?? ""),
    dueAt: String(formData.get("dueAt") ?? ""),
    maxScore: String(formData.get("maxScore") ?? "20"),
    publish: formData.get("publish") === "on",
  };
}

export async function createAssignment(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  const raw = readAssignment(formData);
  const values = { title: raw.title, instructions: raw.instructions, dueAt: raw.dueAt, maxScore: raw.maxScore };
  if (!classId) return { error: "القسم غير موجود.", values };
  const parsed = assignmentSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };
  const due = parsed.data.dueAt ? algiersLocalToIso(parsed.data.dueAt) : null;
  if (due && new Date(due) < new Date()) return { fields: { dueAt: "الموعد النهائي في الماضي" }, values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assignments")
    .insert({
      class_id: classId,
      title: parsed.data.title,
      instructions: parsed.data.instructions,
      due_at: due,
      max_score: parsed.data.maxScore,
      is_published: parsed.data.publish,
    })
    .select("id")
    .single();
  if (error) {
    console.error("createAssignment", error.code, error.message);
    return { error: toArabicError(error), values };
  }
  redirect(`/teacher/assignments/${data.id}`);
}

export async function updateAssignment(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const assignmentId = id(formData.get("assignmentId"));
  const raw = readAssignment(formData);
  const values = { title: raw.title, instructions: raw.instructions, dueAt: raw.dueAt, maxScore: raw.maxScore };
  if (!assignmentId) return { error: "الواجب غير موجود.", values };
  const parsed = assignmentSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assignments")
    .update({
      title: parsed.data.title,
      instructions: parsed.data.instructions,
      due_at: parsed.data.dueAt ? algiersLocalToIso(parsed.data.dueAt) : null,
      max_score: parsed.data.maxScore,
      is_published: parsed.data.publish,
    })
    .eq("id", assignmentId)
    .select("id, class_id")
    .maybeSingle();
  if (error) return { error: toArabicError(error), values };
  if (!data) return { error: "ليست لديك صلاحية على هذا الواجب.", values };
  revalidatePath(`/teacher/assignments/${assignmentId}`);
  revalidatePath(`/teacher/classes/${data.class_id}`);
  return { success: parsed.data.publish ? "حُفظ الواجب، وهو منشور للطلاب." : "حُفظ الواجب كمسودة.", values };
}

export async function gradeSubmission(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const submissionId = id(formData.get("submissionId"));
  const raw = { score: String(formData.get("score") ?? ""), feedback: String(formData.get("feedback") ?? "") };
  if (!submissionId) return { error: "التسليم غير موجود.", values: raw };
  const parsed = gradeSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: raw };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("submissions")
    .update({ score: parsed.data.score, feedback: parsed.data.feedback || null })
    .eq("id", submissionId)
    .select("assignment_id")
    .maybeSingle();
  if (error) {
    const msg = /score exceeds max score/i.test(error.message) ? "العلامة أكبر من العلامة القصوى للواجب." : toArabicError(error);
    return { error: msg, values: raw };
  }
  if (!data) return { error: "ليست لديك صلاحية على هذا التسليم.", values: raw };
  revalidatePath(`/teacher/assignments/${data.assignment_id}`);
  return { success: "حُفظت العلامة.", values: raw };
}

// ------------------------------------------------------------ staff payouts (school owner)

export async function recordStaffPayout(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const teacherId = id(formData.get("teacherId"));
  const raw = { amount: String(formData.get("amount") ?? ""), note: String(formData.get("note") ?? "").trim() };
  if (!teacherId) return { fields: { teacherId: "اختر الأستاذ." }, values: raw };
  const amount = Number(raw.amount);
  if (!Number.isInteger(amount) || amount <= 0) return { fields: { amount: "أدخل مبلغًا صحيحًا بالدينار." }, values: raw };

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_staff_payout", { p_teacher: teacherId, p_amount: amount, p_note: raw.note || null });
  if (error) {
    const m = error.message;
    const msg = /exceeds what the academy has earned/i.test(m)
      ? "المبلغ أكبر مما استلمته المدرسة ولم توزعه بعد."
      : toArabicError(error);
    return { error: msg, values: raw };
  }
  revalidatePath("/teacher/earnings");
  return { success: "سُجِّل ما سلّمته للأستاذ، وسيراه في حسابه." };
}

// ------------------------------------------------------------ live lessons

export async function createLiveSession(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  const raw = {
    title: String(formData.get("title") ?? ""),
    startsAt: String(formData.get("startsAt") ?? ""),
    durationMin: String(formData.get("durationMin") ?? ""),
    meetingUrl: String(formData.get("meetingUrl") ?? ""),
  };
  if (!classId) return { error: "القسم غير موجود.", values: raw };
  const parsed = liveSessionSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: raw };
  const starts = algiersLocalToIso(parsed.data.startsAt);
  if (!starts) return { fields: { startsAt: "اختر تاريخًا وساعة صحيحين" }, values: raw };
  if (new Date(starts).getTime() < Date.now() - 60 * 60 * 1000)
    return { fields: { startsAt: "هذا الموعد في الماضي" }, values: raw };

  const supabase = await createClient();
  const { error } = await supabase.from("live_sessions").insert({
    class_id: classId,
    title: parsed.data.title,
    starts_at: starts,
    duration_min: parsed.data.durationMin,
    meeting_url: parsed.data.meetingUrl,
  });
  if (error) {
    console.error("createLiveSession", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath(`/teacher/classes/${classId}`);
  return { success: "أُضيفت الحصة. يراها طلاب القسم الآن." };
}

export async function deleteLiveSession(formData: FormData) {
  await requireTeacher();
  const sessionId = id(formData.get("sessionId"));
  const classId = id(formData.get("classId"));
  if (!sessionId || !classId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("live_sessions").delete().eq("id", sessionId);
  if (error) console.error("deleteLiveSession", error.message);
  revalidatePath(`/teacher/classes/${classId}`);
}

// ------------------------------------------------------------ QCM quizzes

export async function createQuiz(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  const title = String(formData.get("title") ?? "");
  const kind = formData.get("kind") === "practice" ? "practice" : "exam";
  if (!classId) return { error: "القسم غير موجود.", values: { title } };
  const parsed = quizTitleSchema.safeParse(title);
  if (!parsed.success) return { fields: { title: parsed.error.issues[0].message }, values: { title } };
  const supabase = await createClient();
  const { data, error } = await supabase.from("quizzes").insert({ class_id: classId, title: parsed.data, kind }).select("id").single();
  if (error) {
    console.error("createQuiz", error.code, error.message);
    return { error: toArabicError(error), values: { title } };
  }
  redirect(`/teacher/quizzes/${data.id}`);
}

export async function addQuestion(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const quizId = id(formData.get("quizId"));
  const choices = [0, 1, 2, 3, 4, 5].map((i) => String(formData.get(`choice${i}`) ?? ""));
  const raw = { prompt: String(formData.get("prompt") ?? ""), chapter: String(formData.get("chapter") ?? ""), choices, correct: String(formData.get("correct") ?? "") };
  const values: Record<string, string> = { prompt: raw.prompt, chapter: raw.chapter, correct: raw.correct };
  choices.forEach((c, i) => (values[`choice${i}`] = c));
  if (!quizId) return { error: "الاختبار غير موجود.", values };
  const parsed = questionSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { count } = await supabase.from("quiz_questions").select("id", { count: "exact", head: true }).eq("quiz_id", quizId);
  if ((count ?? 0) >= 100) return { error: "الحد الأقصى 100 سؤال في الاختبار.", values };
  const { error } = await supabase.from("quiz_questions").insert({
    quiz_id: quizId,
    prompt: parsed.data.prompt,
    chapter: parsed.data.chapter,
    choices: parsed.data.choices,
    correct_index: parsed.data.correct,
    position: (count ?? 0) + 1,
  });
  if (error) {
    console.error("addQuestion", error.code, error.message);
    return { error: toArabicError(error), values };
  }
  revalidatePath(`/teacher/quizzes/${quizId}`);
  return { success: "أُضيف السؤال.", values: { chapter: parsed.data.chapter } }; // keep the chapter for the next question
}

export async function deleteQuestion(formData: FormData) {
  await requireTeacher();
  const questionId = id(formData.get("questionId"));
  const quizId = id(formData.get("quizId"));
  if (!questionId || !quizId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("quiz_questions").delete().eq("id", questionId);
  if (error) console.error("deleteQuestion", error.message);
  revalidatePath(`/teacher/quizzes/${quizId}`);
}

export async function setQuizPublished(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const quizId = id(formData.get("quizId"));
  const publish = formData.get("publish") === "1";
  if (!quizId) return { error: "الاختبار غير موجود." };
  const supabase = await createClient();
  const { error } = await supabase.from("quizzes").update({ is_published: publish }).eq("id", quizId);
  if (error) {
    console.error("setQuizPublished", error.code, error.message);
    return { error: toArabicError(error) };
  }
  revalidatePath(`/teacher/quizzes/${quizId}`);
  return { success: publish ? "نُشر الاختبار. يراه طلاب القسم الآن." : "أُخفي الاختبار عن الطلاب." };
}

export async function deleteQuiz(formData: FormData) {
  await requireTeacher();
  const quizId = id(formData.get("quizId"));
  const classId = id(formData.get("classId"));
  if (!quizId || !classId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("quizzes").delete().eq("id", quizId);
  if (error) {
    console.error("deleteQuiz", error.message);
    return;
  }
  redirect(`/teacher/classes/${classId}`);
}

// ------------------------------------------------------------ exercise bank

function readBankItem(formData: FormData) {
  return {
    title: String(formData.get("title") ?? ""),
    kind: String(formData.get("kind") ?? "exercise"),
    chapter: String(formData.get("chapter") ?? ""),
    examYear: String(formData.get("examYear") ?? ""),
  };
}

export async function createBankItem(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  const raw = readBankItem(formData);
  if (!classId) return { error: "القسم غير موجود.", values: raw };
  const parsed = bankItemSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: raw };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("bank_items")
    .insert({
      class_id: classId,
      title: parsed.data.title,
      kind: parsed.data.kind,
      chapter: parsed.data.chapter,
      exam_year: parsed.data.examYear ? Number(parsed.data.examYear) : null,
    })
    .select("id")
    .single();
  if (error) {
    console.error("createBankItem", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  redirect(`/teacher/bank/${data.id}`);
}

export async function updateBankItem(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const itemId = id(formData.get("itemId"));
  const raw = readBankItem(formData);
  if (!itemId) return { error: "العنصر غير موجود.", values: raw };
  const parsed = bankItemSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: raw };
  const supabase = await createClient();
  const { error } = await supabase
    .from("bank_items")
    .update({
      title: parsed.data.title,
      kind: parsed.data.kind,
      chapter: parsed.data.chapter,
      exam_year: parsed.data.examYear ? Number(parsed.data.examYear) : null,
    })
    .eq("id", itemId);
  if (error) {
    console.error("updateBankItem", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath(`/teacher/bank/${itemId}`);
  return { success: "حُفظت المعلومات." };
}

// Called after the browser uploaded <class>/<item>/<which>.pdf to the bucket.
export async function recordBankFile(input: { itemId: string; which: "statement" | "solution" }): Promise<FormState> {
  await requireTeacher();
  const itemId = id(input.itemId);
  if (!itemId || (input.which !== "statement" && input.which !== "solution")) return { error: "العنصر غير موجود." };
  const supabase = await createClient();
  const { data: item } = await supabase.from("bank_items").select("id, class_id").eq("id", itemId).maybeSingle();
  if (!item) return { error: "ليست لديك صلاحية على هذا العنصر." };
  const path = `${item.class_id}/${item.id}/${input.which}.pdf`;
  const bucket = supabase.storage.from("bank-files");
  const { data: info, error: infoError } = await bucket.info(path);
  if (infoError || !info) {
    console.error("recordBankFile info", infoError?.message);
    return { error: "لم يكتمل رفع الملف. أعد المحاولة." };
  }
  const size = Number(info.size ?? info.metadata?.size ?? 0);
  const type = String(info.contentType ?? info.metadata?.mimetype ?? "");
  if (type !== "application/pdf" || size <= 0 || size > MAX_FILE_BYTES) {
    await bucket.remove([path]);
    return { error: "الملف مرفوض: يجب أن يكون PDF حتى 10 ميغابايت." };
  }
  const { error } = await supabase
    .from("bank_items")
    .update(input.which === "statement" ? { statement_path: path } : { solution_path: path })
    .eq("id", itemId);
  if (error) {
    console.error("recordBankFile", error.code, error.message);
    return { error: toArabicError(error) };
  }
  revalidatePath(`/teacher/bank/${itemId}`);
  return { success: input.which === "statement" ? "رُفع نص التمرين." : "رُفع الحل." };
}

export async function setBankFlag(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const itemId = id(formData.get("itemId"));
  const flag = String(formData.get("flag"));
  const on = formData.get("value") === "1";
  if (!itemId || (flag !== "is_published" && flag !== "solution_visible")) return { error: "العنصر غير موجود." };
  const supabase = await createClient();
  const { error } = await supabase.from("bank_items").update({ [flag]: on }).eq("id", itemId);
  if (error) {
    console.error("setBankFlag", error.code, error.message);
    return { error: /bank_items_check|statement_path/.test(error.message) ? "ارفع نص التمرين (PDF) أولًا ثم انشره." : toArabicError(error) };
  }
  revalidatePath(`/teacher/bank/${itemId}`);
  const msg = flag === "is_published" ? (on ? "نُشر. يراه طلاب القسم الآن." : "أُخفي عن الطلاب.") : on ? "الحل ظاهر للطلاب الآن." : "الحل مخفي عن الطلاب.";
  return { success: msg };
}

export async function deleteBankItem(formData: FormData) {
  await requireTeacher();
  const itemId = id(formData.get("itemId"));
  const classId = id(formData.get("classId"));
  if (!itemId || !classId) return;
  const supabase = await createClient();
  await supabase.storage.from("bank-files").remove([`${classId}/${itemId}/statement.pdf`, `${classId}/${itemId}/solution.pdf`]);
  const { error } = await supabase.from("bank_items").delete().eq("id", itemId);
  if (error) {
    console.error("deleteBankItem", error.message);
    return;
  }
  redirect(`/teacher/classes/${classId}`);
}

// ------------------------------------------------------------ flashcards

export async function createDeck(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const classId = id(formData.get("classId"));
  const title = String(formData.get("title") ?? "").trim();
  if (!classId) return { error: "القسم غير موجود.", values: { title } };
  if (title.length < 2 || title.length > 200) return { fields: { title: "العنوان بين حرفين و200 حرف." }, values: { title } };
  const supabase = await createClient();
  const { data, error } = await supabase.from("flashcard_decks").insert({ class_id: classId, title }).select("id").single();
  if (error) {
    console.error("createDeck", error.code, error.message);
    return { error: toArabicError(error), values: { title } };
  }
  redirect(`/teacher/decks/${data.id}`);
}

export async function addCards(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const deckId = id(formData.get("deckId"));
  const text = String(formData.get("cards") ?? "");
  if (!deckId) return { error: "المجموعة غير موجودة.", values: { cards: text } };
  const { cards, bad } = parseCards(text);
  if (bad.length) return { fields: { cards: `الأسطر ${bad.slice(0, 8).join("، ")} غير صحيحة: اكتب السؤال ثم | ثم الجواب.` }, values: { cards: text } };
  if (!cards.length) return { fields: { cards: "اكتب بطاقة واحدة على الأقل: السؤال | الجواب" }, values: { cards: text } };
  if (cards.length > 200) return { fields: { cards: "200 بطاقة كحد أقصى في المرة الواحدة." }, values: { cards: text } };
  const supabase = await createClient();
  const { count } = await supabase.from("flashcards").select("id", { count: "exact", head: true }).eq("deck_id", deckId);
  const { error } = await supabase
    .from("flashcards")
    .insert(cards.map((c, i) => ({ deck_id: deckId, front: c.front, back: c.back, position: (count ?? 0) + i + 1 })));
  if (error) {
    console.error("addCards", error.code, error.message);
    return { error: /too many cards/i.test(error.message) ? "الحد الأقصى 500 بطاقة في المجموعة." : toArabicError(error), values: { cards: text } };
  }
  revalidatePath(`/teacher/decks/${deckId}`);
  return { success: `أُضيفت ${cards.length} بطاقة.` };
}

export async function deleteCard(formData: FormData) {
  await requireTeacher();
  const cardId = id(formData.get("cardId"));
  const deckId = id(formData.get("deckId"));
  if (!cardId || !deckId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("flashcards").delete().eq("id", cardId);
  if (error) console.error("deleteCard", error.message);
  revalidatePath(`/teacher/decks/${deckId}`);
}

export async function setDeckPublished(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const deckId = id(formData.get("deckId"));
  const publish = formData.get("publish") === "1";
  if (!deckId) return { error: "المجموعة غير موجودة." };
  const supabase = await createClient();
  const { error } = await supabase.from("flashcard_decks").update({ is_published: publish }).eq("id", deckId);
  if (error) {
    console.error("setDeckPublished", error.code, error.message);
    return { error: /deck has no cards/i.test(error.message) ? "أضف بطاقة واحدة على الأقل قبل النشر." : toArabicError(error) };
  }
  revalidatePath(`/teacher/decks/${deckId}`);
  return { success: publish ? "نُشرت. تظهر البطاقات في مراجعة طلابك اليومية." : "أُخفيت عن الطلاب." };
}

export async function deleteDeck(formData: FormData) {
  await requireTeacher();
  const deckId = id(formData.get("deckId"));
  const classId = id(formData.get("classId"));
  if (!deckId || !classId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("flashcard_decks").delete().eq("id", deckId);
  if (error) return console.error("deleteDeck", error.message);
  redirect(`/teacher/classes/${classId}`);
}

// ------------------------------------------------------------ collecting payments directly

const RIP_RE = /^\d{20}$/;

export async function updateCollection(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const raw = {
    direct: formData.get("direct") === "on" ? "on" : "",
    name: String(formData.get("name") ?? "").trim(),
    rip: String(formData.get("rip") ?? "").replace(/\s/g, ""),
    ccp: String(formData.get("ccp") ?? "").trim(),
  };
  const fields: Record<string, string> = {};
  if (raw.rip && !RIP_RE.test(raw.rip)) fields.rip = "رقم RIP يتكون من 20 رقمًا.";
  if (raw.direct && !raw.rip) fields.rip = "أدخل رقم RIP ليرسل لك الطلاب المال.";
  if (raw.name.length > 100) fields.name = "الاسم طويل جدًا.";
  if (raw.ccp.length > 40) fields.ccp = "رقم CCP طويل جدًا.";
  if (Object.keys(fields).length) return { fields, values: raw };

  const supabase = await createClient();
  const { error } = await supabase.rpc("update_collection_settings", {
    p_direct: Boolean(raw.direct),
    p_name: raw.name || null,
    p_rip: raw.rip || null,
    p_ccp: raw.ccp || null,
  });
  if (error) {
    console.error("updateCollection", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath("/teacher/earnings");
  return {
    success: raw.direct
      ? "حُفظ. الدفعات الجديدة تصلك مباشرة، وتؤكدها أنت من هذه الصفحة."
      : "حُفظ. يدفع طلابك للمنصة، وتحوّل لك المنصة حصتك.",
    values: raw,
  };
}

export async function teacherReviewPayment(_: FormState, formData: FormData): Promise<FormState> {
  await requireTeacher();
  const paymentId = id(formData.get("paymentId"));
  const approve = formData.get("decision") === "approve";
  const reason = String(formData.get("reason") ?? "").trim();
  if (!paymentId) return { error: "الدفعة غير موجودة." };
  if (!approve && reason.length < 3) return { fields: { reason: "اكتب سبب الرفض ليراه الطالب." }, values: { reason } };

  const supabase = await createClient();
  const { error } = await supabase.rpc("teacher_review_payment", { p_payment: paymentId, p_approve: approve, p_reason: approve ? null : reason });
  if (error) {
    console.error("teacherReviewPayment", error.code, error.message);
    const m = error.message;
    const msg = /already reviewed/i.test(m)
      ? "رُوجعت هذه الدفعة من قبل."
      : /fees overdue/i.test(m)
        ? "عمولة المنصة للشهر الماضي لم تُدفع بعد. أرسلها من قسم «عمولة المنصة» ثم أكّد الدفعات."
        : toArabicError(error);
    return { error: msg, values: { reason } };
  }
  revalidatePath("/teacher");
  return { success: approve ? "أُكِّدت الدفعة، وفُتحت الدروس للطالب." : "رُفضت الدفعة، وسيرى الطالب السبب." };
}

export async function submitFeeSettlement(input: { amount: number; reference: string; receiptPath: string }): Promise<FormState> {
  const user = await requireTeacher();
  const reference = input.reference.trim();
  const values = { amount: String(input.amount), reference };
  if (!Number.isInteger(input.amount) || input.amount <= 0) return { fields: { amount: "أدخل مبلغًا صحيحًا بالدينار." }, values };
  if (reference.length < 3 || reference.length > 100) return { fields: { reference: "اكتب رقم العملية كما في الإيصال." }, values };
  if (!input.receiptPath.startsWith(`${user.id}/`)) return { error: "مسار الإيصال غير صحيح." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_fee_settlement", {
    p_amount: input.amount,
    p_reference: reference,
    p_receipt_path: input.receiptPath,
  });
  if (error) {
    await supabase.storage.from("payment-receipts").remove([input.receiptPath]);
    console.error("submitFeeSettlement", error.code, error.message);
    const m = error.message;
    const msg = /exceeds what you owe/i.test(m)
      ? "المبلغ أكبر مما عليك للمنصة."
      : /too many payment submissions/i.test(m)
        ? "أرسلت دفعات كثيرة اليوم. أعد المحاولة غدًا."
        : /upload the receipt first/i.test(m)
          ? "لم يكتمل رفع صورة الإيصال. أعد المحاولة."
          : toArabicError(error);
    return { error: msg, values };
  }
  revalidatePath("/teacher/earnings");
  return { success: "وصلت دفعتك. ستراجعها الإدارة وتؤكدها عادة خلال 24 ساعة." };
}
