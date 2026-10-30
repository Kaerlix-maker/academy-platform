"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import {
  MAX_VIDEO_BYTES, PART_SIZE, abortMultipart, completeMultipart, createMultipart, deleteObject,
  objectSize, partCount, presignPart, videoEnabled,
} from "@/lib/r2";

// Upload flow: start (row + multipart) -> sign parts in batches -> browser PUTs parts
// straight to R2 -> finish (complete + check real size + mark ready).

const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/x-m4v": "m4v" };

const startSchema = z.object({
  lessonId: z.uuid(),
  title: z.string().trim().min(1, "اكتب عنوانًا للفيديو").max(200, "العنوان طويل جدًا"),
  size: z.number().int().positive().max(MAX_VIDEO_BYTES, "الفيديو أكبر من 6 جيغابايت"),
  type: z.string().refine((t) => t in VIDEO_TYPES, "صيغة غير مدعومة. استعمل MP4"),
  duration: z.number().int().min(1, "تعذّر قراءة مدة الفيديو").max(21600, "الفيديو أطول من 6 ساعات"),
});

type Started = { ok: true; videoId: string; parts: number; partSize: number } | { ok: false; error: string };

export async function startVideoUpload(input: z.input<typeof startSchema>): Promise<Started> {
  await requireTeacher();
  if (!videoEnabled()) return { ok: false, error: "رفع الفيديو غير مفعّل بعد." };
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { lessonId, title, size, type, duration } = parsed.data;

  const supabase = await createClient();
  const { data: lesson } = await supabase.from("lessons").select("id, class_id").eq("id", lessonId).maybeSingle();
  if (!lesson) return { ok: false, error: "الدرس غير موجود." };
  const { data: access } = await supabase.rpc("my_class_access", { p_class: lesson.class_id });
  if (access !== "teacher") return { ok: false, error: "ليست لديك صلاحية على هذا الدرس." };

  const videoId = crypto.randomUUID();
  const key = `${lesson.class_id}/${lesson.id}/${videoId}.${VIDEO_TYPES[type]}`;
  const { count } = await supabase.from("lesson_videos").select("id", { count: "exact", head: true }).eq("lesson_id", lessonId);
  const { error } = await supabase.from("lesson_videos").insert({
    id: videoId, lesson_id: lesson.id, title, object_key: key, size_bytes: size, duration_seconds: duration, position: (count ?? 0) + 1,
  });
  if (error) {
    console.error("startVideoUpload", error.code, error.message);
    return { ok: false, error: toArabicError(error) };
  }
  try {
    const uploadId = await createMultipart(key, type);
    await supabase.from("lesson_videos").update({ upload_id: uploadId }).eq("id", videoId);
  } catch (e) {
    console.error("startVideoUpload r2", e);
    await supabase.from("lesson_videos").delete().eq("id", videoId);
    return { ok: false, error: "تعذّر الاتصال بخادم الفيديو. أعد المحاولة." };
  }
  return { ok: true, videoId, parts: partCount(size), partSize: PART_SIZE };
}

async function uploadingRow(videoId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("lesson_videos")
    .select("id, lesson_id, object_key, upload_id, status, size_bytes")
    .eq("id", videoId)
    .maybeSingle();
  return { supabase, row: data && data.status === "uploading" && data.upload_id ? data : null };
}

export async function signVideoParts(input: { videoId: string; parts: number[] }): Promise<{ urls: Record<number, string> } | { error: string }> {
  await requireTeacher();
  const videoId = z.uuid().safeParse(input.videoId).data;
  const parts = z.array(z.number().int().min(1).max(10000)).max(20).safeParse(input.parts).data;
  if (!videoId || !parts) return { error: "طلب غير صالح." };
  const { row } = await uploadingRow(videoId); // RLS: only the class teacher gets the row
  if (!row) return { error: "هذا الرفع لم يعد موجودًا. ابدأ من جديد." };
  if (parts.some((n) => n > partCount(row.size_bytes))) return { error: "طلب غير صالح." };
  const urls: Record<number, string> = {};
  for (const n of parts) urls[n] = await presignPart(row.object_key, row.upload_id!, n);
  return { urls };
}

export async function finishVideoUpload(input: { videoId: string; parts: { n: number; etag: string }[] }): Promise<{ ok: true } | { error: string }> {
  await requireTeacher();
  const videoId = z.uuid().safeParse(input.videoId).data;
  const parts = z.array(z.object({ n: z.number().int().min(1).max(10000), etag: z.string().min(1).max(200) })).max(10000).safeParse(input.parts).data;
  if (!videoId || !parts) return { error: "طلب غير صالح." };
  const { supabase, row } = await uploadingRow(videoId);
  if (!row) return { error: "هذا الرفع لم يعد موجودًا. ابدأ من جديد." };
  if (parts.length !== partCount(row.size_bytes)) return { error: "لم تُرفع كل أجزاء الفيديو بعد." };
  try {
    await completeMultipart(row.object_key, row.upload_id!, parts);
  } catch (e) {
    console.error("finishVideoUpload complete", e);
    return { error: "تعذّر إنهاء الرفع. أعد المحاولة." };
  }
  const real = await objectSize(row.object_key);
  if (!real || real !== row.size_bytes) {
    await deleteObject(row.object_key);
    await supabase.from("lesson_videos").delete().eq("id", videoId);
    return { error: "الملف المرفوع لا يطابق الفيديو المختار. أعد الرفع." };
  }
  const { error } = await supabase.from("lesson_videos").update({ status: "ready", upload_id: null }).eq("id", videoId);
  if (error) return { error: toArabicError(error) };
  revalidatePath(`/teacher/lessons/${row.lesson_id}`);
  return { ok: true };
}

export async function cancelVideoUpload(input: { videoId: string }) {
  await requireTeacher();
  const videoId = z.uuid().safeParse(input.videoId).data;
  if (!videoId) return;
  const { supabase, row } = await uploadingRow(videoId);
  if (!row) return;
  await abortMultipart(row.object_key, row.upload_id!).catch(() => {});
  await supabase.from("lesson_videos").delete().eq("id", videoId);
}

export async function deleteVideo(formData: FormData) {
  await requireTeacher();
  const videoId = z.uuid().safeParse(formData.get("videoId")).data;
  if (!videoId) return;
  const supabase = await createClient();
  const { data: row } = await supabase.from("lesson_videos").select("id, lesson_id, object_key, upload_id, status").eq("id", videoId).maybeSingle();
  if (!row) return;
  if (videoEnabled()) {
    if (row.status === "uploading" && row.upload_id) await abortMultipart(row.object_key, row.upload_id).catch(() => {});
    else await deleteObject(row.object_key).catch((e) => console.error("deleteVideo r2", e));
  }
  const { error } = await supabase.from("lesson_videos").delete().eq("id", videoId);
  if (error) console.error("deleteVideo", error.message);
  revalidatePath(`/teacher/lessons/${row.lesson_id}`);
}
