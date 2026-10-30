"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import type { FormState } from "@/components/form";

// Row-level security decides who may post, delete, pin or mark answers.
const uuid = z.uuid();
const flood = (m: string) => (/too many posts/i.test(m) ? "نشرت كثيرًا في وقت قصير. انتظر قليلًا ثم أعد المحاولة." : null);

export async function createThread(_: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const classId = uuid.safeParse(formData.get("classId")).data;
  const values = {
    title: String(formData.get("title") ?? "").trim(),
    body: String(formData.get("body") ?? "").trim(),
    chapter: String(formData.get("chapter") ?? "").trim(),
  };
  if (!classId) return { error: "القسم غير موجود.", values };
  const fields: Record<string, string> = {};
  if (values.title.length < 3 || values.title.length > 200) fields.title = "اكتب سؤالك في 3 أحرف على الأقل (200 كحد أقصى).";
  if (values.body.length > 5000) fields.body = "التفاصيل طويلة جدًا.";
  if (values.chapter.length > 120) fields.chapter = "اسم الفصل طويل جدًا.";
  if (Object.keys(fields).length) return { fields, values };
  const supabase = await createClient();
  const { data, error } = await supabase.from("discussion_threads").insert({ class_id: classId, ...values }).select("id").single();
  if (error) {
    console.error("createThread", error.code, error.message);
    return { error: flood(error.message) ?? toArabicError(error), values };
  }
  redirect(`/discussion/${classId}/${data.id}`);
}

export async function createReply(_: FormState, formData: FormData): Promise<FormState> {
  await requireUser();
  const threadId = uuid.safeParse(formData.get("threadId")).data;
  const classId = uuid.safeParse(formData.get("classId")).data;
  const body = String(formData.get("body") ?? "").trim();
  if (!threadId || !classId) return { error: "السؤال غير موجود.", values: { body } };
  if (!body || body.length > 5000) return { fields: { body: "اكتب ردك (5000 حرف كحد أقصى)." }, values: { body } };
  const supabase = await createClient();
  const { error } = await supabase.from("discussion_replies").insert({ thread_id: threadId, body });
  if (error) {
    console.error("createReply", error.code, error.message);
    return { error: flood(error.message) ?? toArabicError(error), values: { body } };
  }
  revalidatePath(`/discussion/${classId}/${threadId}`);
  return { success: "نُشر ردك." };
}

export async function markAnswer(formData: FormData) {
  await requireUser();
  const replyId = uuid.safeParse(formData.get("replyId")).data;
  const path = String(formData.get("path") ?? "");
  if (!replyId) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_answer", { p_reply: replyId, p_on: formData.get("on") === "1" });
  if (error) console.error("markAnswer", error.message);
  if (path.startsWith("/discussion/")) revalidatePath(path);
}

export async function togglePin(formData: FormData) {
  await requireUser();
  const threadId = uuid.safeParse(formData.get("threadId")).data;
  const classId = uuid.safeParse(formData.get("classId")).data;
  if (!threadId || !classId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("discussion_threads").update({ is_pinned: formData.get("on") === "1" }).eq("id", threadId);
  if (error) console.error("togglePin", error.message);
  revalidatePath(`/discussion/${classId}/${threadId}`);
}

export async function deleteReply(formData: FormData) {
  await requireUser();
  const replyId = uuid.safeParse(formData.get("replyId")).data;
  const path = String(formData.get("path") ?? "");
  if (!replyId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("discussion_replies").delete().eq("id", replyId);
  if (error) console.error("deleteReply", error.message);
  if (path.startsWith("/discussion/")) revalidatePath(path);
}

export async function deleteThread(formData: FormData) {
  await requireUser();
  const threadId = uuid.safeParse(formData.get("threadId")).data;
  const classId = uuid.safeParse(formData.get("classId")).data;
  if (!threadId || !classId) return;
  const supabase = await createClient();
  const { error } = await supabase.from("discussion_threads").delete().eq("id", threadId);
  if (error) return console.error("deleteThread", error.message);
  redirect(`/discussion/${classId}`);
}
