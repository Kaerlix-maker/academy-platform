import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, FileText, Trash2 } from "lucide-react";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConfirmButton } from "@/components/confirm-button";
import { formatBytes, youtubeEmbed } from "@/lib/media";
import { deleteLesson, deleteLessonFile } from "../../actions";
import { FileUploader, LessonEditor } from "../../forms";
import { VideoUploader } from "../../video-uploader";
import { deleteVideo } from "../../video-actions";
import { VideoPlayer, formatDuration, type LessonVideo } from "@/components/lesson-videos";
import { videoEnabled } from "@/lib/r2";

export const metadata: Metadata = { title: "تعديل الدرس" };

export default async function LessonEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTeacher();
  const { id } = await params;
  const supabase = await createClient();

  const { data: lesson } = await supabase
    .from("lessons")
    .select("id, class_id, title, body, video_url, is_published, classes(name)")
    .eq("id", id)
    .maybeSingle();
  if (!lesson) notFound();
  const { data: access } = await supabase.rpc("my_class_access", { p_class: lesson.class_id });
  if (access !== "teacher") notFound();

  const [{ data: files }, { data: videosRaw }, { data: usage }] = await Promise.all([
    supabase.from("lesson_files").select("id, file_name, mime_type, size_bytes").eq("lesson_id", id).order("created_at"),
    supabase.from("lesson_videos").select("id, title, duration_seconds, size_bytes, status").eq("lesson_id", id).order("position"),
    supabase.rpc("my_video_usage"),
  ]);
  const videos = (videosRaw ?? []) as LessonVideo[];
  const enabled = videoEnabled();
  const used = (usage as { seconds?: number; limit_seconds?: number; paying?: boolean } | null) ?? {};
  const embed = lesson.video_url ? youtubeEmbed(lesson.video_url) : null;
  const className = (lesson.classes as unknown as { name: string } | null)?.name;

  return (
    <>
      <Link href={`/teacher/classes/${lesson.class_id}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {className ?? "القسم"}
      </Link>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="glass rounded-3xl p-6">
          <h1 className="mb-5 text-2xl font-semibold">تعديل الدرس</h1>
          <LessonEditor
            lesson={{ id: lesson.id, title: lesson.title, body: lesson.body, video_url: lesson.video_url, is_published: lesson.is_published }}
          />
        </section>

        <div className="space-y-5">
          <section className="glass space-y-4 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">فيديوهات الدرس</h2>
            {videos.length > 0 ? (
              <ul className="space-y-4">
                {videos.map((v) => (
                  <li key={v.id} className="space-y-2">
                    {v.status === "ready" && enabled ? (
                      <VideoPlayer video={v} />
                    ) : (
                      <p className="flex justify-between rounded-2xl border border-white/10 bg-black/20 p-3 text-sm">
                        <span>{v.title}</span>
                        <span className="text-ink-soft">{v.status === "uploading" ? "رفع غير مكتمل" : formatDuration(v.duration_seconds)}</span>
                      </p>
                    )}
                    <form action={deleteVideo}>
                      <input type="hidden" name="videoId" value={v.id} />
                      <ConfirmButton confirmText="نعم، احذف الفيديو" className="py-1 text-sm">حذف الفيديو</ConfirmButton>
                    </form>
                  </li>
                ))}
              </ul>
            ) : null}
            {enabled ? (
              <VideoUploader lessonId={lesson.id} usedSeconds={used.seconds ?? 0} limitSeconds={used.limit_seconds ?? 0} paying={used.paying ?? false} />
            ) : (
              <p className="text-sm text-ink-soft">
                رفع الفيديو مباشرة إلى المنصة سيُفعَّل قريبًا. في الأثناء، ضع رابط YouTube «غير مُدرج» في خانة الفيديو، ويشاهده الطلاب داخل الدرس.
              </p>
            )}
          </section>

          <section className="glass space-y-4 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">الملفات</h2>
            {(files ?? []).length > 0 ? (
              <ul className="space-y-2">
                {(files ?? []).map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/20 p-3">
                    <span className="flex min-w-0 items-center gap-2">
                      <FileText aria-hidden className="h-4 w-4 shrink-0 text-ink-soft" />
                      <span className="truncate">{f.file_name}</span>
                      <span className="shrink-0 text-xs text-ink-soft">{formatBytes(f.size_bytes)}</span>
                    </span>
                    <form action={deleteLessonFile}>
                      <input type="hidden" name="fileId" value={f.id} />
                      <ConfirmButton confirmText="احذف" className="px-3 py-1.5 text-sm">
                        <Trash2 aria-label="حذف الملف" className="h-4 w-4" />
                      </ConfirmButton>
                    </form>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-ink-soft">لا ملفات بعد.</p>
            )}
            <FileUploader lessonId={lesson.id} classId={lesson.class_id} />
          </section>

          {embed ? (
            <section className="glass space-y-3 rounded-3xl p-6">
              <h2 className="text-lg font-semibold">معاينة الفيديو</h2>
              <div className="aspect-video overflow-hidden rounded-2xl bg-black">
                <iframe
                  src={embed}
                  title="فيديو الدرس"
                  className="h-full w-full"
                  loading="lazy"
                  allow="encrypted-media; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              </div>
            </section>
          ) : null}

          <section className="glass space-y-3 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">حذف الدرس</h2>
            <p className="text-sm text-ink-soft">يُحذف الدرس وملفاته نهائيًا، ولا يمكن استرجاعه.</p>
            <form action={deleteLesson}>
              <input type="hidden" name="lessonId" value={lesson.id} />
              <ConfirmButton confirmText="نعم، احذف الدرس">احذف الدرس</ConfirmButton>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
