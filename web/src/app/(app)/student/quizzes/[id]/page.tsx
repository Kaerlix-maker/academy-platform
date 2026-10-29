import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, ChevronRight, X } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { QuizForm } from "./quiz-form";

export const metadata: Metadata = { title: "اختبار QCM" };

const LETTERS = ["أ", "ب", "ج", "د", "هـ", "و"];

type Result = { prompt: string; choices: string[]; chosen: number; correct: number };

export default async function StudentQuizPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStudent();
  const { id } = await params;
  const supabase = await createClient();

  // RLS: only published quizzes of classes this student may open are visible.
  const { data: quiz } = await supabase.from("quizzes").select("id, class_id, title, classes(name)").eq("id", id).maybeSingle();
  if (!quiz) notFound();
  const className = (quiz.classes as unknown as { name: string } | null)?.name ?? "القسم";

  const { data: attempt } = await supabase
    .from("quiz_attempts")
    .select("score, total")
    .eq("quiz_id", id)
    .eq("student_id", user.id)
    .maybeSingle();

  const back = (
    <Link href={`/student/classes/${quiz.class_id}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
      <ChevronRight aria-hidden className="h-4 w-4" /> {className}
    </Link>
  );

  if (attempt) {
    const { data: result } = await supabase.rpc("quiz_result", { p_quiz: id });
    const rows = (result ?? []) as Result[];
    const pct = Math.round((attempt.score / attempt.total) * 100);
    return (
      <>
        {back}
        <section className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
          <div>
            <p className="text-sm text-ink-soft">نتيجتك</p>
            <h1 className="text-2xl font-semibold">{quiz.title}</h1>
          </div>
          <div className="text-center">
            <p dir="ltr" className="font-display text-3xl text-marker">{attempt.score} / {attempt.total}</p>
            <p className="text-sm text-ink-soft">{pct}%</p>
          </div>
        </section>
        <ol className="space-y-3">
          {rows.map((r, n) => {
            const ok = r.chosen === r.correct;
            return (
              <li key={n} className="glass space-y-3 rounded-3xl p-5">
                <p className="flex items-start gap-2 font-medium">
                  {ok ? <Check aria-label="صحيح" className="mt-1 h-5 w-5 shrink-0 text-board-strong" /> : <X aria-label="خطأ" className="mt-1 h-5 w-5 shrink-0 text-pen" />}
                  <span><span className="text-ink-soft">{n + 1}. </span>{r.prompt}</span>
                </p>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {r.choices.map((c, i) => (
                    <li key={i} className={`flex items-center gap-3 rounded-2xl border p-3 text-sm ${
                      i === r.correct ? "border-board/50 bg-board/15" : i === r.chosen ? "border-pen/50 bg-pen/10" : "border-white/10 bg-black/20 text-ink-soft"
                    }`}>
                      <span>{LETTERS[i]}</span>
                      <span className="min-w-0 flex-1">{c}</span>
                      {i === r.correct ? <span className="text-xs text-board-strong">الصحيحة</span> : i === r.chosen ? <span className="text-xs text-pen">إجابتك</span> : null}
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      </>
    );
  }

  const { data: questions, error } = await supabase.rpc("quiz_for_student", { p_quiz: id });
  if (error) {
    console.error("student quiz", error.message);
    notFound();
  }
  return (
    <>
      {back}
      <section className="glass rounded-3xl p-6">
        <p className="text-sm text-ink-soft">اختبار QCM · {(questions ?? []).length} سؤال</p>
        <h1 className="text-2xl font-semibold">{quiz.title}</h1>
      </section>
      <QuizForm quizId={quiz.id} questions={(questions ?? []) as { question_id: string; prompt: string; choices: string[] }[]} />
    </>
  );
}
