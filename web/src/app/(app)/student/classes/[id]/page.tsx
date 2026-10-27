import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, FileText, Lock, PlayCircle } from "lucide-react";
import { formatAlgiers } from "@/lib/time";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "دروس القسم" };

export default async function StudentClassPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStudent();
  const { id } = await params;
  const supabase = await createClient();

  const { data: access } = await supabase.rpc("my_class_access", { p_class: id });
  if (access !== "open" && access !== "locked") notFound();

  const { data: cls } = await supabase
    .from("classes")
    .select("id, name, monthly_price_dzd, academies(name), teacher:profiles!classes_teacher_id_fkey(full_name)")
    .eq("id", id)
    .single();
  if (!cls) notFound();
  const academy = (cls.academies as unknown as { name: string } | null)?.name;
  const teacher = (cls.teacher as unknown as { full_name: string } | null)?.full_name;

  const { data: lessons, error } =
    access === "open"
      ? await supabase
          .from("lessons")
          .select("id, title, video_url, lesson_files(count)")
          .eq("class_id", id)
          .order("position")
      : { data: [], error: null };
  if (error) console.error("student class", error.message);

  const { data: assignments } =
    access === "open"
      ? await supabase
          .from("assignments")
          .select("id, title, due_at, max_score, submissions(student_id, score, graded_at, content, submission_files(count))")
          .eq("class_id", id)
          .order("created_at", { ascending: false })
      : { data: [] };
  const now = new Date();

  return (
    <>
      <Link href="/student" className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> أقسامي
      </Link>

      <section className="glass rounded-3xl p-6">
        <p className="text-sm text-ink-soft">{academy}{teacher ? ` · ${teacher}` : ""}</p>
        <h1 className="text-2xl font-semibold">{cls.name}</h1>
      </section>

      {access === "locked" ? (
        <section className="glass flex items-start gap-4 rounded-3xl p-6">
          <Lock aria-hidden className="mt-1 h-6 w-6 shrink-0 text-marker" />
          <div>
            <h2 className="text-lg font-semibold">دروس هذا القسم مقفلة</h2>
            <p className="text-ink-soft">
              انتهت مهلة الأيام الأولى ولم يُسجَّل اشتراك هذا الشهر ({new Intl.NumberFormat("ar-DZ").format(cls.monthly_price_dzd)} دج).
              تواصل مع أستاذك أو مع إدارة المنصة لإتمام الدفع.
            </p>
          </div>
        </section>
      ) : error ? (
        <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل الدروس. حدّث الصفحة.</p>
      ) : (lessons ?? []).length === 0 ? (
        <p className="glass rounded-2xl p-5 text-ink-soft">لم ينشر أستاذك أي درس بعد.</p>
      ) : (
        <ol className="space-y-3">
          {(lessons ?? []).map((l, i) => {
            const files = (l.lesson_files as unknown as { count: number }[])?.[0]?.count ?? 0;
            return (
              <li key={l.id}>
                <Link href={`/student/lessons/${l.id}`} className="glass flex items-center justify-between gap-3 rounded-2xl p-4 transition-colors hover:bg-white/10">
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-sm">{i + 1}</span>
                    <span className="truncate font-medium">{l.title}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-ink-soft">
                    {l.video_url ? <PlayCircle aria-label="فيه فيديو" className="h-4 w-4" /> : null}
                    {files > 0 ? <span className="inline-flex items-center gap-1 text-sm"><FileText aria-hidden className="h-4 w-4" />{files}</span> : null}
                  </span>
                </Link>
              </li>
            );
          })}
        </ol>
      )}

      {access === "open" && (assignments ?? []).length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg">الواجبات</h2>
          <ul className="space-y-3">
            {(assignments ?? []).map((a) => {
              type S = { student_id: string; score: number | null; graded_at: string | null; content: string; submission_files: { count: number }[] };
              const mine = ((a.submissions as unknown as S[]) ?? []).find((x) => x.student_id === user.id);
              const done = mine && (mine.content.trim() || (mine.submission_files?.[0]?.count ?? 0) > 0);
              const late = !done && a.due_at && new Date(a.due_at) < now;
              const status = mine?.graded_at
                ? { text: `${Number(mine.score)} / ${Number(a.max_score)}`, cls: "text-board-strong" }
                : done
                  ? { text: "سُلِّم", cls: "text-ink" }
                  : late
                    ? { text: "فات الأجل", cls: "text-pen" }
                    : { text: "للإنجاز", cls: "text-marker" };
              return (
                <li key={a.id}>
                  <Link href={`/student/assignments/${a.id}`} className="glass flex items-center justify-between gap-3 rounded-2xl p-4 transition-colors hover:bg-white/10">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{a.title}</span>
                      <span className="block text-xs text-ink-soft">{a.due_at ? `آخر أجل: ${formatAlgiers(a.due_at)}` : "بلا موعد نهائي"}</span>
                    </span>
                    <span dir={mine?.graded_at ? "ltr" : undefined} className={`chip shrink-0 ${status.cls}`}>{status.text}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </>
  );
}
