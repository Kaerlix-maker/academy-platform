import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck, ListChecks, Video } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { buildSchedule, type ScheduleItem } from "@/lib/schedule";
import { sessionsWindowStart, upcomingSessions, type LiveSession } from "@/components/live-sessions";

export const metadata: Metadata = { title: "جدولي" };

type Sub = { student_id: string; content: string; submission_files: { count: number }[] };
const name = (c: unknown) => (c as { name: string } | null)?.name ?? "";

// Everything ahead in the next 14 days, from every class this student may open.
// Row-level security already hides locked classes, drafts and other students' work.
export default async function SchedulePage() {
  const user = await requireStudent();
  const supabase = await createClient();
  const since = sessionsWindowStart();
  const until = new Date(new Date(since).getTime() + 15 * 86_400_000).toISOString();
  const weekAgo = new Date(new Date(since).getTime() - 7 * 86_400_000).toISOString();

  const [{ data: sessions }, { data: assignments }, { data: quizzes }] = await Promise.all([
    supabase.from("live_sessions").select("id, title, starts_at, duration_min, meeting_url, classes(name)")
      .gte("starts_at", since).lt("starts_at", until).order("starts_at"),
    supabase.from("assignments").select("id, title, due_at, classes(name), submissions(student_id, content, submission_files(count))")
      .gte("due_at", weekAgo).lt("due_at", until).order("due_at"),
    supabase.from("quizzes").select("id, title, classes(name), quiz_attempts(student_id)").eq("kind", "exam").order("created_at", { ascending: false }),
  ]);

  const live = upcomingSessions((sessions ?? []) as unknown as LiveSession[]);
  const className = new Map((sessions ?? []).map((s) => [s.id, name(s.classes)]));
  const nowMs = new Date(since).getTime() + 6 * 3600_000;

  const items: ScheduleItem[] = [
    ...live.map((s) => ({
      kind: "live" as const, id: s.id, title: s.title, className: className.get(s.id) ?? "", at: s.starts_at,
      durationMin: s.duration_min, url: s.meeting_url, live: s.live,
    })),
    ...(assignments ?? []).flatMap((a) => {
      const mine = ((a.submissions as unknown as Sub[]) ?? []).find((x) => x.student_id === user.id);
      const done = Boolean(mine && (mine.content.trim() || (mine.submission_files?.[0]?.count ?? 0) > 0));
      const past = new Date(a.due_at!).getTime() < nowMs;
      if (past && done) return []; // handed in and over: nothing left to do
      const late = past && !done;  // missed in the last 7 days: still shown, in red
      return [{ kind: "due" as const, id: a.id, title: a.title, className: name(a.classes), at: a.due_at!, done, late }];
    }),
  ];
  const days = buildSchedule(items);
  const pendingQuizzes = (quizzes ?? []).filter(
    (q) => !((q.quiz_attempts as unknown as { student_id: string }[]) ?? []).some((x) => x.student_id === user.id),
  );

  return (
    <>
      <section className="glass rounded-3xl p-6">
        <h1 className="text-2xl font-semibold">جدولي</h1>
        <p className="text-ink-soft">حصصك المباشرة وآجال واجباتك في الأسبوعين القادمين، من كل أقسامك.</p>
      </section>

      {pendingQuizzes.length > 0 ? (
        <section className="glass space-y-3 rounded-3xl p-6">
          <h2 className="flex items-center gap-2 text-lg"><ListChecks aria-hidden className="h-5 w-5 text-marker" /> اختبارات بانتظار إجابتك</h2>
          <ul className="space-y-2">
            {pendingQuizzes.map((q) => (
              <li key={q.id}>
                <Link href={`/student/quizzes/${q.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/20 p-3 hover:bg-white/5">
                  <span className="min-w-0"><span className="block truncate font-medium">{q.title}</span><span className="block text-xs text-ink-soft">{name(q.classes)}</span></span>
                  <span className="chip shrink-0 text-marker">أجب الآن</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {days.length === 0 ? (
        <p className="glass rounded-2xl p-5 text-ink-soft">لا حصص ولا آجال في الأسبوعين القادمين.</p>
      ) : (
        days.map((d) => (
          <section key={d.key} className="space-y-2">
            <h2 className={`text-lg ${d.label === "اليوم" ? "text-marker" : ""}`}>{d.label}</h2>
            <ul className="space-y-2">
              {d.items.map((it) => (
                <li key={`${it.kind}-${it.id}`} className={`glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 ${it.kind === "live" && it.live ? "border border-marker/60" : ""}`}>
                  <span className="flex min-w-0 items-center gap-3">
                    <span dir="ltr" className="w-14 shrink-0 text-sm text-ink-soft">{it.time}</span>
                    {it.kind === "live" ? <Video aria-label="حصة مباشرة" className="h-5 w-5 shrink-0 text-marker" /> : <ClipboardCheck aria-label="آخر أجل واجب" className="h-5 w-5 shrink-0 text-ink-soft" />}
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{it.title}</span>
                      <span className="block text-xs text-ink-soft">{it.className}{it.kind === "live" ? ` · ${it.durationMin} دقيقة` : " · آخر أجل للواجب"}</span>
                    </span>
                  </span>
                  {it.kind === "live" ? (
                    <a href={`/live/${it.id}`} target="_blank" rel="noopener noreferrer" className={`btn ${it.live ? "btn-primary" : "btn-quiet"} py-1.5 text-sm`}>
                      {it.live ? "الآن · ادخل" : "ادخل الحصة"}
                    </a>
                  ) : it.done ? (
                    <span className="chip text-board-strong">سُلِّم</span>
                  ) : (
                    <Link href={`/student/assignments/${it.id}`} className={`chip ${it.late ? "text-pen" : "text-marker"}`}>{it.late ? "فات الأجل" : "للإنجاز"}</Link>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}
