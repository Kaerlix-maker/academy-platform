import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, ChevronRight } from "lucide-react";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteQuestion, deleteQuiz } from "../../actions";
import { PublishQuizForm, QuestionForm } from "../../forms";

export const metadata: Metadata = { title: "اختبار QCM" };

const LETTERS = ["أ", "ب", "ج", "د", "هـ", "و"];

type Attempt = { student_id: string; score: number; total: number; submitted_at: string; profiles: { full_name: string } | null };

export default async function TeacherQuizPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTeacher();
  const { id } = await params;
  const supabase = await createClient();

  const { data: quiz } = await supabase.from("quizzes").select("id, class_id, title, is_published, kind, classes(name)").eq("id", id).maybeSingle();
  if (!quiz) notFound();
  const { data: access } = await supabase.rpc("my_class_access", { p_class: quiz.class_id });
  if (access !== "teacher") notFound();

  const [{ data: questions }, { data: attemptsRaw }, { data: classChapters }] = await Promise.all([
    supabase.from("quiz_questions").select("id, prompt, choices, correct_index, chapter").eq("quiz_id", id).order("position").order("created_at"),
    supabase
      .from("quiz_attempts")
      .select("student_id, score, total, submitted_at, profiles!quiz_attempts_student_id_fkey(full_name)")
      .eq("quiz_id", id)
      .order("submitted_at"),
    supabase.from("quiz_questions").select("chapter").eq("class_id", quiz.class_id).neq("chapter", ""),
  ]);
  // chapters already used in this class's questions AND exercise bank, so names match
  const { data: bankChapters } = await supabase.from("bank_items").select("chapter").eq("class_id", quiz.class_id).neq("chapter", "");
  const chapters = [...new Set([...(classChapters ?? []), ...(bankChapters ?? [])].map((c) => c.chapter as string))].sort((a, b) => a.localeCompare(b, "ar"));
  const practice = quiz.kind === "practice";
  const attempts = (attemptsRaw ?? []) as unknown as Attempt[];
  const locked = attempts.length > 0;
  const className = (quiz.classes as unknown as { name: string } | null)?.name ?? "القسم";
  const avg = attempts.length ? attempts.reduce((s, a) => s + a.score / a.total, 0) / attempts.length : null;

  return (
    <>
      <Link href={`/teacher/classes/${quiz.class_id}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {className}
      </Link>

      <section className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div>
          <p className="text-sm text-ink-soft">{practice ? "بنك تدريب (بلا علامة)" : "اختبار QCM بعلامة"} · {(questions ?? []).length} سؤال</p>
          <h1 className="text-2xl font-semibold">{quiz.title}</h1>
        </div>
        <span className={`chip ${quiz.is_published ? "text-board-strong" : "text-ink-soft"}`}>{quiz.is_published ? "منشور" : "مسودة"}</span>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="glass space-y-5 rounded-3xl p-6">
          <h2 className="text-lg font-semibold">الأسئلة</h2>
          {(questions ?? []).length === 0 ? (
            <p className="text-ink-soft">لا أسئلة بعد. اكتب أول سؤال من الأسفل.</p>
          ) : (
            <ol className="space-y-3">
              {(questions ?? []).map((q, n) => (
                <li key={q.id} className="space-y-2 rounded-2xl border border-white/10 bg-black/20 p-4">
                  <p className="font-medium"><span className="text-ink-soft">{n + 1}. </span>{q.prompt}</p>
                  {q.chapter ? <p className="chip text-ink-soft">{q.chapter}</p> : <p className="text-xs text-marker">بلا فصل: لن يُحسب في نقاط الضعف بدقة</p>}
                  <ul className="grid gap-1 sm:grid-cols-2">
                    {(q.choices as string[]).map((c, i) => (
                      <li key={i} className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm ${i === q.correct_index ? "bg-board/15 text-board-strong" : "text-ink-soft"}`}>
                        <span>{LETTERS[i]}</span><span className="min-w-0 flex-1">{c}</span>
                        {i === q.correct_index ? <Check aria-label="الإجابة الصحيحة" className="h-4 w-4 shrink-0" /> : null}
                      </li>
                    ))}
                  </ul>
                  {!locked ? (
                    <form action={deleteQuestion}>
                      <input type="hidden" name="questionId" value={q.id} />
                      <input type="hidden" name="quizId" value={quiz.id} />
                      <ConfirmButton confirmText="نعم، احذفه" className="py-1 text-sm">حذف السؤال</ConfirmButton>
                    </form>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
          {locked ? (
            <p className="rounded-2xl bg-white/5 p-4 text-sm text-ink-soft">أجاب طلاب على هذا الاختبار، فأُقفلت أسئلته حتى تبقى العلامات عادلة.</p>
          ) : (
            <div className="space-y-4 border-t border-white/10 pt-5">
              <h3 className="font-medium">سؤال جديد</h3>
              <QuestionForm quizId={quiz.id} chapters={chapters} />
            </div>
          )}
        </section>

        <div className="space-y-5">
          <section className="glass space-y-4 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">النشر</h2>
            <p className="text-sm text-ink-soft">
              {practice
                ? quiz.is_published ? "أسئلة هذا البنك تغذّي «التدريب على نقاط الضعف» لطلاب القسم." : "انشره لتدخل أسئلته في تدريب الطلاب."
                : quiz.is_published ? "طلاب القسم يرون الاختبار ويجيبون عليه. التصحيح تلقائي، ثم تدخل أسئلته في تدريبهم." : "الاختبار مخفي عن الطلاب حتى تنشره."}
            </p>
            <PublishQuizForm quizId={quiz.id} published={quiz.is_published} />
          </section>

          <section className="glass space-y-3 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">النتائج ({attempts.length})</h2>
            {avg !== null ? <p className="text-sm text-ink-soft">المعدل: {Math.round(avg * 100)}%</p> : null}
            {attempts.length === 0 ? (
              <p className="text-ink-soft">لم يجب أي طالب بعد.</p>
            ) : (
              <ul className="divide-y divide-white/10">
                {attempts.map((a) => (
                  <li key={a.student_id} className="flex items-center justify-between gap-2 py-2">
                    <span>{a.profiles?.full_name ?? "طالب"}</span>
                    <span dir="ltr" className="chip text-board-strong">{a.score} / {a.total}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="glass space-y-3 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">حذف الاختبار</h2>
            <p className="text-sm text-ink-soft">يُحذف الاختبار مع أسئلته ونتائج الطلاب نهائيًا.</p>
            <form action={deleteQuiz}>
              <input type="hidden" name="quizId" value={quiz.id} />
              <input type="hidden" name="classId" value={quiz.class_id} />
              <ConfirmButton confirmText="نعم، احذف الاختبار">حذف الاختبار</ConfirmButton>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
