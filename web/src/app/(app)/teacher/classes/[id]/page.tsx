import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, FileText, PlayCircle } from "lucide-react";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteLiveSession, removeStudent } from "../../actions";
import { NewAssignmentForm, NewBankItemForm, NewDeckForm, NewLessonForm, NewLiveSessionForm, NewQuizForm } from "../../forms";
import { BankList, type BankRow } from "@/components/bank-list";
import { LiveSessionList, sessionsWindowStart, type LiveSession } from "@/components/live-sessions";
import { formatAlgiers } from "@/lib/time";

export const metadata: Metadata = { title: "إدارة القسم" };

const dateFmt = new Intl.DateTimeFormat("ar-DZ", { day: "numeric", month: "long" });

type Member = { student_id: string; joined_at: string; status: string; profiles: { full_name: string } | null };

export default async function ClassPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTeacher();
  const { id } = await params;
  const supabase = await createClient();

  const { data: access } = await supabase.rpc("my_class_access", { p_class: id });
  if (access !== "teacher") notFound();

  const [
    { data: cls },
    { data: lessons, error: lessonsError },
    { data: members, error: membersError },
    { data: assignments, error: assignmentsError },
    { data: sessions, error: sessionsError },
    { data: quizzes, error: quizzesError },
    { data: bank, error: bankError },
    { data: mastery },
    { data: decks },
    { data: deckStats },
    { count: openQuestions },
  ] = await Promise.all([
    supabase.from("classes").select("id, name, join_code, academies(name)").eq("id", id).single(),
    supabase
      .from("lessons")
      .select("id, title, is_published, video_url, position, updated_at, lesson_files(count)")
      .eq("class_id", id)
      .order("position"),
    supabase
      .from("class_members")
      .select("student_id, joined_at, status, profiles(full_name)")
      .eq("class_id", id)
      .eq("status", "active")
      .order("joined_at"),
    supabase
      .from("assignments")
      .select("id, title, due_at, is_published, submissions(graded_at)")
      .eq("class_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("live_sessions")
      .select("id, title, starts_at, duration_min, meeting_url")
      .eq("class_id", id)
      .gte("starts_at", sessionsWindowStart())
      .order("starts_at"),
    supabase
      .from("quizzes")
      .select("id, title, is_published, kind, quiz_questions(count), quiz_attempts(count)")
      .eq("class_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("bank_items")
      .select("id, kind, chapter, title, exam_year, statement_path, solution_path, solution_visible, is_published")
      .eq("class_id", id),
    supabase.rpc("class_mastery", { p_class: id }),
    supabase.from("flashcard_decks").select("id, title, is_published").eq("class_id", id).order("created_at"),
    supabase.rpc("deck_stats", { p_class: id }),
    supabase.from("discussion_threads").select("id", { count: "exact", head: true }).eq("class_id", id).eq("is_resolved", false),
  ]);
  // chapter names from the bank and from QCM questions, so both use the same names
  const { data: questionChapters } = await supabase.from("quiz_questions").select("chapter").eq("class_id", id).neq("chapter", "");
  const bankChapterOptions = [...new Set([...(bank ?? []), ...(questionChapters ?? [])].map((b) => b.chapter as string).filter(Boolean))];
  const stats = new Map(((deckStats ?? []) as { deck_id: string; cards: number; students: number; learned: number }[]).map((d) => [d.deck_id, d]));
  if (!cls) notFound();
  if (lessonsError || membersError || assignmentsError || sessionsError || quizzesError || bankError)
    console.error("class page", lessonsError?.message, membersError?.message, assignmentsError?.message, sessionsError?.message, quizzesError?.message, bankError?.message);
  const roster = (members ?? []) as unknown as Member[];

  return (
    <>
      <Link href="/teacher" className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> أكاديميتي
      </Link>

      <section className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div>
          <p className="text-sm text-ink-soft">{(cls.academies as unknown as { name: string } | null)?.name}</p>
          <h1 className="text-2xl font-semibold">{cls.name}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href={`/discussion/${cls.id}`} className="btn btn-quiet py-2 text-sm">
            النقاش{openQuestions ? <span className="chip ms-1 text-marker">{openQuestions} بلا جواب</span> : null}
          </Link>
          <div className="ticket px-4 py-2 text-xl font-bold">{cls.join_code.slice(0, 4)}-{cls.join_code.slice(4)}</div>
        </div>
      </section>

      {lessonsError || membersError || assignmentsError || sessionsError || quizzesError || bankError ? (
        <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل بعض البيانات. حدّث الصفحة.</p>
      ) : null}

      <section className="glass space-y-5 rounded-3xl p-6">
        <h2 className="text-lg font-semibold">الحصص المباشرة</h2>
        <LiveSessionList
          sessions={(sessions ?? []) as LiveSession[]}
          emptyText="لا حصص قادمة. أضف حصة وسيراها طلاب القسم مع رابطها."
          deleteAction={deleteLiveSession}
          classId={cls.id}
        />
        <details className="border-t border-white/10 pt-5">
          <summary className="cursor-pointer font-medium">حصة مباشرة جديدة</summary>
          <div className="mt-4"><NewLiveSessionForm classId={cls.id} /></div>
        </details>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="glass space-y-5 rounded-3xl p-6">
          <h2 className="text-lg font-semibold">الدروس</h2>
          {(lessons ?? []).length === 0 ? (
            <p className="text-ink-soft">لا دروس بعد. اكتب عنوان أول درس من الأسفل.</p>
          ) : (
            <ol className="space-y-2">
              {(lessons ?? []).map((l, i) => {
                const files = (l.lesson_files as unknown as { count: number }[])?.[0]?.count ?? 0;
                return (
                  <li key={l.id}>
                    <Link
                      href={`/teacher/lessons/${l.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 transition-colors hover:bg-white/5"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="text-sm text-ink-soft">{i + 1}</span>
                        <span className="truncate font-medium">{l.title}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-ink-soft">
                        {l.video_url ? <PlayCircle aria-label="فيه فيديو" className="h-4 w-4" /> : null}
                        {files > 0 ? <span className="inline-flex items-center gap-1 text-sm"><FileText aria-hidden className="h-4 w-4" />{files}</span> : null}
                        <span className={`chip ${l.is_published ? "text-board-strong" : "text-ink-soft"}`}>
                          {l.is_published ? "منشور" : "مسودة"}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
          <div className="border-t border-white/10 pt-5">
            <NewLessonForm classId={cls.id} />
          </div>
        </section>

        <section className="glass space-y-5 rounded-3xl p-6 xl:col-span-2 xl:row-start-2">
          <h2 className="text-lg font-semibold">الواجبات</h2>
          {(assignments ?? []).length === 0 ? (
            <p className="text-ink-soft">لا واجبات بعد.</p>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {(assignments ?? []).map((a) => {
                const subs = (a.submissions as unknown as { graded_at: string | null }[]) ?? [];
                const toGrade = subs.filter((x) => !x.graded_at).length;
                return (
                  <li key={a.id}>
                    <Link
                      href={`/teacher/assignments/${a.id}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 transition-colors hover:bg-white/5"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{a.title}</span>
                        <span className="block text-xs text-ink-soft">{a.due_at ? `آخر أجل: ${formatAlgiers(a.due_at)}` : "بلا موعد نهائي"}</span>
                      </span>
                      <span className="flex shrink-0 gap-2">
                        {toGrade > 0 ? <span className="chip text-marker">للتصحيح {toGrade}</span> : null}
                        <span className={`chip ${a.is_published ? "text-board-strong" : "text-ink-soft"}`}>{a.is_published ? "منشور" : "مسودة"}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <details className="border-t border-white/10 pt-5">
            <summary className="cursor-pointer font-medium">واجب جديد</summary>
            <div className="mt-4"><NewAssignmentForm classId={cls.id} /></div>
          </details>
        </section>

        {((mastery ?? []) as { chapter: string; students: number; avg_accuracy: number; struggling: number; answers: number }[]).length > 0 ? (
          <section className="glass space-y-4 rounded-3xl p-6 xl:col-span-2">
            <h2 className="text-lg font-semibold">مستوى القسم حسب الفصول</h2>
            <p className="text-sm text-ink-soft">من إجابات طلابك في الاختبارات والتدريب (آخر 10 إجابات لكل طالب في كل فصل). الأضعف أولًا.</p>
            <ul className="grid gap-3 md:grid-cols-2">
              {((mastery ?? []) as { chapter: string; students: number; avg_accuracy: number; struggling: number; answers: number }[]).map((m) => (
                <li key={m.chapter} className="space-y-1.5 rounded-2xl border border-white/10 bg-black/20 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{m.chapter}</span>
                    <span dir="ltr" className={`chip ${m.avg_accuracy >= 70 ? "text-board-strong" : m.avg_accuracy >= 50 ? "text-marker" : "text-pen"}`}>{m.avg_accuracy}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-white/10" aria-hidden>
                    <div className={`h-full ${m.avg_accuracy >= 70 ? "bg-board" : m.avg_accuracy >= 50 ? "bg-marker" : "bg-pen"}`} style={{ width: `${m.avg_accuracy}%` }} />
                  </div>
                  <p className="text-xs text-ink-soft">
                    {m.students} طالب أجاب{m.struggling ? ` · ${m.struggling} يحتاجون مساعدة (أقل من 50%)` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <section className="glass space-y-5 rounded-3xl p-6 xl:col-span-2">
          <h2 className="text-lg font-semibold">بطاقات الذاكرة</h2>
          {(decks ?? []).length === 0 ? (
            <p className="text-ink-soft">لا بطاقات بعد. قوانين، مصطلحات، تواريخ: يراجعها طلابك يوميًا في الوقت الذي يوشكون فيه على نسيانها.</p>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {(decks ?? []).map((d) => {
                const st = stats.get(d.id);
                return (
                  <li key={d.id}>
                    <Link href={`/teacher/decks/${d.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 transition-colors hover:bg-white/5">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{d.title}</span>
                        <span className="block text-xs text-ink-soft">{st?.cards ?? 0} بطاقة{st?.students ? ` · ${st.students} طالب يراجع` : ""}</span>
                      </span>
                      <span className={`chip shrink-0 ${d.is_published ? "text-board-strong" : "text-ink-soft"}`}>{d.is_published ? "منشورة" : "مسودة"}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t border-white/10 pt-5"><NewDeckForm classId={cls.id} /></div>
        </section>

        <section className="glass space-y-5 rounded-3xl p-6 xl:col-span-2">
          <h2 className="text-lg font-semibold">بنك التمارين والمواضيع</h2>
          {(bank ?? []).length === 0 ? (
            <p className="text-ink-soft">البنك فارغ. أضف تمارين ومواضيع امتحانات مع حلولها، مرتبة حسب الفصول.</p>
          ) : (
            <BankList rows={(bank ?? []) as BankRow[]} mode="teacher" />
          )}
          <details className="border-t border-white/10 pt-5">
            <summary className="cursor-pointer font-medium">أضف تمرينًا أو موضوعًا</summary>
            <div className="mt-4">
              <NewBankItemForm classId={cls.id} chapters={bankChapterOptions} />
            </div>
          </details>
        </section>

        <section className="glass space-y-5 rounded-3xl p-6 xl:col-span-2">
          <h2 className="text-lg font-semibold">اختبارات QCM</h2>
          {(quizzes ?? []).length === 0 ? (
            <p className="text-ink-soft">لا اختبارات بعد. أنشئ اختبارًا وأضف أسئلته، والتصحيح تلقائي.</p>
          ) : (
            <ul className="grid gap-2 md:grid-cols-2">
              {(quizzes ?? []).map((q) => {
                const nQ = (q.quiz_questions as unknown as { count: number }[])?.[0]?.count ?? 0;
                const nA = (q.quiz_attempts as unknown as { count: number }[])?.[0]?.count ?? 0;
                return (
                  <li key={q.id}>
                    <Link href={`/teacher/quizzes/${q.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 transition-colors hover:bg-white/5">
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{q.title}</span>
                        <span className="block text-xs text-ink-soft">{q.kind === "practice" ? `بنك تدريب · ${nQ} سؤال` : `${nQ} سؤال · ${nA} إجابة`}</span>
                      </span>
                      <span className={`chip shrink-0 ${q.is_published ? "text-board-strong" : "text-ink-soft"}`}>{q.is_published ? "منشور" : "مسودة"}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="border-t border-white/10 pt-5"><NewQuizForm classId={cls.id} /></div>
        </section>

        <section className="glass space-y-4 rounded-3xl p-6">
          <h2 className="text-lg font-semibold">الطلاب ({roster.length})</h2>
          {roster.length === 0 ? (
            <p className="text-ink-soft">لم ينضم أحد بعد. أرسل كود القسم لطلابك.</p>
          ) : (
            <ul className="divide-y divide-white/10">
              {roster.map((m) => (
                <li key={m.student_id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span>
                    <span className="block">{m.profiles?.full_name ?? "طالب"}</span>
                    <span className="block text-xs text-ink-soft">انضم {dateFmt.format(new Date(m.joined_at))}</span>
                  </span>
                  <form action={removeStudent}>
                    <input type="hidden" name="classId" value={cls.id} />
                    <input type="hidden" name="studentId" value={m.student_id} />
                    <ConfirmButton confirmText="نعم، أخرجه" className="py-1.5 text-sm">إخراج</ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
