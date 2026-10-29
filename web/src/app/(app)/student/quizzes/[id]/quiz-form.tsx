"use client";

import { useActionState } from "react";
import { submitQuiz } from "../../actions";
import { FormMessage, SubmitButton, type FormState } from "@/components/form";

const LETTERS = ["أ", "ب", "ج", "د", "هـ", "و"];

type Q = { question_id: string; prompt: string; choices: string[] };

export function QuizForm({ quizId, questions }: { quizId: string; questions: Q[] }) {
  const [state, action] = useActionState(submitQuiz, null as FormState);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="quizId" value={quizId} />
      <input type="hidden" name="count" value={questions.length} />
      {questions.map((q, n) => (
        <fieldset key={q.question_id} className="glass space-y-3 rounded-3xl p-5">
          <legend className="sr-only">السؤال {n + 1}</legend>
          <p className="font-medium"><span className="text-ink-soft">{n + 1}. </span>{q.prompt}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {q.choices.map((c, i) => (
              <label key={i} className="flex cursor-pointer items-center gap-3 rounded-2xl border border-white/10 bg-black/20 p-3 has-[:checked]:border-marker/60 has-[:checked]:bg-marker/10">
                <input type="radio" name={`a${n}`} value={i} required defaultChecked={state?.values?.[`a${n}`] === String(i)}
                  className="h-5 w-5 shrink-0 accent-[var(--marker)]" />
                <span className="text-ink-soft">{LETTERS[i]}</span>
                <span className="min-w-0 flex-1">{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      <FormMessage state={state} />
      <p className="text-sm text-ink-soft">لديك محاولة واحدة فقط. راجع إجاباتك قبل التسليم.</p>
      <SubmitButton pendingText="جارٍ التصحيح…">سلّم الإجابات</SubmitButton>
    </form>
  );
}
