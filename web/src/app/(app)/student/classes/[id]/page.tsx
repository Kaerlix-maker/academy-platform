import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Brain, ChevronRight, FileText, Lock, PlayCircle, Target } from "lucide-react";
import { formatAlgiers } from "@/lib/time";
import { requireStudent } from "@/lib/auth";
import { formatPeriod, nextPeriod, periodOf, STATUS_LABEL, type PaymentStatus } from "@/lib/period";
import { PayForm } from "./pay-form";
import { createClient } from "@/lib/supabase/server";
import { LiveSessionList, sessionsWindowStart, type LiveSession } from "@/components/live-sessions";
import { BankList, type BankRow } from "@/components/bank-list";

export const metadata: Metadata = { title: "دروس القسم" };

type Mastery = { chapter: string; answered: number; correct: number; accuracy: number | null; available: number };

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

  // Everything for the page in one round trip. Locked students only get the
  // subscription data (the database would return nothing else anyway).
  const open = access === "open";
  const none = Promise.resolve({ data: [] as never[], error: null });
  const [
    { data: lessons, error },
    { data: assignments },
    { data: sessions },
    { data: quizzes },
    { data: bank },
    { data: mastery },
    { data: cardsSummary },
    { data: payments },
    { data: payeeRaw },
  ] = await Promise.all([
    open ? supabase.from("lessons").select("id, title, video_url, lesson_files(count)").eq("class_id", id).order("position") : none,
    open
      ? supabase
          .from("assignments")
          .select("id, title, due_at, max_score, submissions(student_id, score, graded_at, content, submission_files(count))")
          .eq("class_id", id)
          .order("created_at", { ascending: false })
      : none,
    open
      ? supabase
          .from("live_sessions")
          .select("id, title, starts_at, duration_min, meeting_url")
          .eq("class_id", id)
          .gte("starts_at", sessionsWindowStart())
          .order("starts_at")
      : none,
    open ? supabase.from("quizzes").select("id, title, quiz_attempts(student_id, score, total)").eq("class_id", id).eq("kind", "exam").order("created_at", { ascending: false }) : none,
    open
      ? supabase.from("bank_items").select("id, kind, chapter, title, exam_year, statement_path, solution_path, solution_visible, is_published").eq("class_id", id)
      : none,
    open ? supabase.rpc("my_mastery", { p_class: id }) : none,
    open ? supabase.rpc("cards_summary", { p_class: id }) : Promise.resolve({ data: null }),
    // Subscription: this student's payments for this class, and where to pay.
    supabase
      .from("payments")
      .select("id, period_month, amount_dzd, status, rejection_reason, submitted_at")
      .eq("class_id", id)
      .eq("student_id", user.id)
      .order("submitted_at", { ascending: false }),
    supabase.rpc("payee_for_class", { p_class: id }),
  ]);
  if (error) console.error("student class", error.message);
  const payee = payeeRaw as { collector: "platform" | "teacher"; name: string | null; rip: string | null; ccp: string | null } | null;
  const now = new Date();
  const thisMonth = periodOf(now);
  const months = [thisMonth, nextPeriod(thisMonth)];
  const live = new Set(
    (payments ?? []).filter((p) => p.status === "pending" || p.status === "confirmed").map((p) => p.period_month as string),
  );
  const payable = months.filter((m) => !live.has(m));
  const current = (payments ?? []).find((p) => p.period_month === thisMonth && p.status !== "rejected");
  const rejectedNow = (payments ?? []).some((p) => p.period_month === thisMonth && p.status === "rejected");

  return (
    <>
      <Link href="/student" className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> أقسامي
      </Link>

      <section className="glass rounded-3xl p-6">
        <p className="text-sm text-ink-soft">{academy}{teacher ? ` · ${teacher}` : ""}</p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">{cls.name}</h1>
          {access === "open" ? <Link href={`/discussion/${cls.id}`} className="btn btn-quiet py-2 text-sm">النقاش</Link> : null}
        </div>
      </section>

      {access === "open" && (sessions ?? []).length > 0 ? (
        <section className="glass space-y-4 rounded-3xl p-6">
          <h2 className="text-lg">الحصص المباشرة</h2>
          <LiveSessionList sessions={(sessions ?? []) as LiveSession[]} emptyText="لا حصص قادمة." />
        </section>
      ) : null}

      {access === "locked" ? (
        <section className="glass flex items-start gap-4 rounded-3xl p-6">
          <Lock aria-hidden className="mt-1 h-6 w-6 shrink-0 text-marker" />
          <div>
            <h2 className="text-lg font-semibold">دروس هذا القسم مقفلة</h2>
            <p className="text-ink-soft">
              {current ? (
                "دفعة هذا الشهر قيد المراجعة، وتُفتح الدروس بعد تأكيدها."
              ) : rejectedNow ? (
                "رُفضت دفعة هذا الشهر. السبب في سجل الدفعات في الأسفل. أرسل دفعة صحيحة، وتُفتح الدروس بعد تأكيدها."
              ) : (
                <>
                  انتهت مهلة الأيام الأولى ولم يُسجَّل اشتراك هذا الشهر ({new Intl.NumberFormat("ar-DZ").format(cls.monthly_price_dzd)} دج).
                  ادفع من قسم الاشتراك في الأسفل، وتُفتح الدروس فور إرسال الدفعة.
                </>
              )}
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

      {(() => {
        const c = cardsSummary as { due: number; new: number; learned: number; total: number } | null;
        if (access !== "open" || !c || !c.total) return null;
        const today = c.due + c.new;
        return (
          <section className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
            <div className="flex items-center gap-3">
              <Brain aria-hidden className="h-8 w-8 shrink-0 text-board-strong" />
              <div>
                <h2 className="text-lg">بطاقات الذاكرة</h2>
                <p className="text-sm text-ink-soft">حفظت {c.learned} من {c.total} · {today ? `${today} للمراجعة اليوم` : "لا شيء اليوم، أحسنت"}</p>
              </div>
            </div>
            {today ? <Link href={`/student/cards/${id}`} className="btn btn-primary py-2 text-sm">راجع الآن ({today})</Link> : null}
          </section>
        );
      })()}

      {access === "open" && ((mastery ?? []) as Mastery[]).length > 0 ? (
        <section className="glass space-y-4 rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg">تقدّمي حسب الفصول</h2>
            {((mastery ?? []) as Mastery[]).some((m) => m.available > 0) ? (
              <Link href={`/student/practice/${id}`} className="btn btn-primary py-2 text-sm">
                <Target aria-hidden className="h-4 w-4" /> تدرّب على نقاط ضعفي
              </Link>
            ) : null}
          </div>
          <ul className="space-y-3">
            {((mastery ?? []) as Mastery[]).map((m) => (
              <li key={m.chapter} data-chapter={m.chapter} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>{m.chapter}</span>
                  <span dir="ltr" className={m.accuracy === null ? "text-ink-soft" : m.accuracy >= 70 ? "text-board-strong" : m.accuracy >= 50 ? "text-marker" : "text-pen"}>
                    {m.accuracy === null ? "لم تتدرّب بعد" : `${m.accuracy}%`}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-white/10" aria-hidden>
                  <div className={`h-full ${m.accuracy === null ? "" : m.accuracy >= 70 ? "bg-board" : m.accuracy >= 50 ? "bg-marker" : "bg-pen"}`} style={{ width: `${m.accuracy ?? 0}%` }} />
                </div>
                {(() => {
                  // weak chapter: suggest the teacher's exercises of the same chapter from the bank
                  if (m.accuracy === null || m.accuracy >= 50) return null;
                  const key = (c: string) => c.trim().replace(/\s+/g, " ").toLowerCase();
                  const ex = ((bank ?? []) as BankRow[]).filter((b) => key(b.chapter) === key(m.chapter)).slice(0, 3);
                  if (!ex.length) return null;
                  return (
                    <div className="mt-1 rounded-2xl bg-pen/5 p-3 text-sm" data-testid="suggested">
                      <p className="mb-1 text-ink-soft">تمارين مقترحة لك في هذا الفصل:</p>
                      <ul className="space-y-1">
                        {ex.map((b) => (
                          <li key={b.id} className="flex flex-wrap items-center justify-between gap-2">
                            <span>{b.title}{b.exam_year ? ` (${b.exam_year})` : ""}</span>
                            <a href={`/student/bank/${b.id}/statement`} className="text-board-strong underline-offset-4 hover:underline">حمّل التمرين</a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })()}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {access === "open" && (quizzes ?? []).length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg">اختبارات QCM</h2>
          <ul className="space-y-3">
            {(quizzes ?? []).map((q) => {
              const mine = ((q.quiz_attempts as unknown as { student_id: string; score: number; total: number }[]) ?? []).find((x) => x.student_id === user.id);
              return (
                <li key={q.id}>
                  <Link href={`/student/quizzes/${q.id}`} className="glass flex items-center justify-between gap-3 rounded-2xl p-4 transition-colors hover:bg-white/10">
                    <span className="truncate font-medium">{q.title}</span>
                    {mine ? (
                      <span dir="ltr" className="chip shrink-0 text-board-strong">{mine.score} / {mine.total}</span>
                    ) : (
                      <span className="chip shrink-0 text-marker">لم تُجب بعد</span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {access === "open" && (bank ?? []).length > 0 ? (
        <section className="space-y-3">
          <h2 className="text-lg">بنك التمارين والمواضيع</h2>
          <BankList rows={(bank ?? []) as BankRow[]} mode="student" />
        </section>
      ) : null}

      <section id="subscription" className="glass space-y-5 rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg">الاشتراك الشهري</h2>
          <span className={`chip ${current?.status === "confirmed" ? "text-board-strong" : current ? "text-marker" : "text-ink-soft"}`}>
            {formatPeriod(thisMonth)}: {current ? STATUS_LABEL[current.status as PaymentStatus] : "غير مدفوع"}
          </span>
        </div>

        {payable.length > 0 ? (
          <PayForm
            classId={cls.id}
            userId={user.id}
            price={cls.monthly_price_dzd}
            periods={payable}
            payee={{
              collector: payee?.collector ?? "platform",
              name: payee?.name ?? null,
              rip: payee?.rip ?? null,
              ccp: payee?.ccp ?? null,
            }}
          />
        ) : (
          <p className="text-ink-soft">اشتراكك للشهر الحالي والقادم مسجّل.</p>
        )}

        {(payments ?? []).length > 0 ? (
          <div className="space-y-2 border-t border-white/10 pt-4">
            <h3 className="text-base">سجل الدفعات</h3>
            <ul className="space-y-2">
              {(payments ?? []).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/20 p-3 text-sm">
                  <span>{formatPeriod(p.period_month as string)} · {new Intl.NumberFormat("ar-DZ").format(p.amount_dzd)} دج</span>
                  <span className={`chip ${p.status === "confirmed" ? "text-board-strong" : p.status === "rejected" ? "text-pen" : "text-marker"}`}>
                    {STATUS_LABEL[p.status as PaymentStatus]}
                  </span>
                  {p.status === "rejected" && p.rejection_reason ? (
                    <span className="w-full text-pen">سبب الرفض: {p.rejection_reason}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </>
  );
}
