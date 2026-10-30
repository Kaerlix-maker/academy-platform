import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Download, ExternalLink, FileText } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatBytes, youtubeEmbed } from "@/lib/media";
import { VideoPlayer, type LessonVideo } from "@/components/lesson-videos";
import { ProtectedFrame } from "@/components/protected-frame";
import { studentCode } from "@/lib/watermark";
import { videoEnabled } from "@/lib/r2";

export const metadata: Metadata = { title: "الدرس" };

export default async function StudentLessonPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStudent();
  const watermark = { name: user.fullName, code: studentCode(user.id) };
  const { id } = await params;
  const supabase = await createClient();

  // RLS only returns published lessons of classes the student has access to.
  const { data: lesson } = await supabase
    .from("lessons")
    .select("id, class_id, title, body, video_url, classes(name)")
    .eq("id", id)
    .maybeSingle();
  if (!lesson) notFound();

  const [, { data: files }, { data: videosRaw }] = await Promise.all([
    // record the visit for the parent report (the database ignores drafts and locked classes)
    supabase.rpc("mark_lesson_viewed", { p_lesson: id }).then(({ error }) => { if (error) console.error("mark_lesson_viewed", error.message); }),
    supabase.from("lesson_files").select("id, file_name, size_bytes, storage_path").eq("lesson_id", id).order("created_at"),
    // RLS: only ready videos, and only for students who may open this class
    videoEnabled()
      ? supabase.from("lesson_videos").select("id, title, duration_seconds, size_bytes, status").eq("lesson_id", id).order("position")
      : Promise.resolve({ data: [] }),
  ]);
  const videos = (videosRaw ?? []) as LessonVideo[];

  // Short-lived download links; Storage RLS re-checks access for each file.
  const links = await Promise.all(
    (files ?? []).map(async (f) => {
      const { data } = await supabase.storage
        .from("lesson-files")
        .createSignedUrl(f.storage_path, 60 * 10, { download: f.file_name });
      return { ...f, url: data?.signedUrl ?? null };
    }),
  );

  const embed = lesson.video_url ? youtubeEmbed(lesson.video_url) : null;
  const paragraphs: string[] = String(lesson.body ?? "").split(/\n\s*\n/).map((p: string) => p.trim()).filter(Boolean);

  return (
    <>
      <Link href={`/student/classes/${lesson.class_id}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {(lesson.classes as unknown as { name: string } | null)?.name ?? "القسم"}
      </Link>

      <article className="space-y-5">
        <h1 className="text-3xl font-semibold leading-snug">{lesson.title}</h1>

        {videos.length > 0 ? (
          <div className="glass space-y-5 rounded-3xl p-3">
            {videos.map((v) => <VideoPlayer key={v.id} video={v} watermark={watermark} />)}
          </div>
        ) : null}

        {embed ? (
          <div className="glass overflow-hidden rounded-3xl p-2">
            <ProtectedFrame watermark={watermark}>
              <iframe
                src={`${embed}?fs=0&rel=0&modestbranding=1&playsinline=1`}
                title={`فيديو: ${lesson.title}`}
                className="h-full w-full"
                loading="lazy"
                allow="encrypted-media"
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </ProtectedFrame>
          </div>
        ) : lesson.video_url ? (
          <a href={lesson.video_url} target="_blank" rel="noopener noreferrer" className="btn btn-quiet">
            <ExternalLink aria-hidden className="h-4 w-4" /> شاهد الفيديو
          </a>
        ) : null}

        {paragraphs.length > 0 ? (
          <div className="paper space-y-4 p-6 text-lg leading-9 sm:p-8">
            {paragraphs.map((p, i) => (
              <p key={i} className="whitespace-pre-line">{p}</p>
            ))}
          </div>
        ) : null}

        {links.length > 0 ? (
          <section className="glass space-y-3 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">ملفات الدرس</h2>
            <ul className="space-y-2">
              {links.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/20 p-3">
                  <span className="flex min-w-0 items-center gap-2">
                    <FileText aria-hidden className="h-4 w-4 shrink-0 text-ink-soft" />
                    <span className="truncate">{f.file_name}</span>
                    <span className="shrink-0 text-xs text-ink-soft">{formatBytes(f.size_bytes)}</span>
                  </span>
                  {f.url ? (
                    <a href={f.url} className="btn btn-primary py-1.5 text-sm">
                      <Download aria-hidden className="h-4 w-4" /> تحميل
                    </a>
                  ) : (
                    <span className="text-sm text-pen">غير متاح الآن</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </article>
    </>
  );
}
