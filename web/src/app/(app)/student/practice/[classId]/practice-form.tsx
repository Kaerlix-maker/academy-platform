"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, RotateCw, X } from "lucide-react";
import { submitPractice, type PracticeResult } from "../../actions";

const LETTERS = ["أ", "ب", "ج", "د", "هـ", "و"];
type Q = { question_id: string; chapter: string; prompt: string; choices: string[] };

export function PracticeForm({ classId, questions }: { classId: string; questions: Q[] }) {
  const router = useRouter();
  // Radios are uncontrolled and read from the form when grading: taps made while
  // the page is still loading (slow phones) are never lost.
  const form = useRef<HTMLFormElement>(null);
  const [done, setDone] = useState(0);
  const [results, setResults] = useState<Map<string, PracticeResult[number]> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const count = () => setDone(questions.filter((q) => new FormData(form.current!).get(`p-${q.question_id}`) !== null).length);

  function grade(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const answers = questions.map((q) => ({ q: q.question_id, a: Number(data.get(`p-${q.question_id}`)) }));
    const missing = questions.filter((q) => data.get(`p-${q.question_id}`) === null).length;
    if (missing) return setError(`أجب على كل الأسئلة (بقي ${missing}).`);
    setError(null);
    start(async () => {
      const r = await submitPractice({ classId, answers });
      if ("error" in r) return setError(r.error);
      setResults(new Map(r.results.map((x) => [x.question_id, x])));
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  const score = results ? [...results.values()].filter((x) => x.ok).length : 0;
  return (
    <form ref={form} onSubmit={grade} onChange={count} className="space-y-4">
      {results ? (
        <section role="status" className="glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5">
          <p className="text-lg">
            النتيجة: <span dir="ltr" className="font-display text-marker">{score} / {questions.length}</span>
            {score === questions.length ? " ممتاز! 🎉" : score >= questions.length / 2 ? " جيد، واصل." : " لا بأس، الخطأ هنا للتعلّم."}
          </p>
          <span className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" onClick={() => router.refresh()}>
              <RotateCw aria-hidden className="h-4 w-4" /> مجموعة جديدة
            </button>
            <Link href={`/student/classes/${classId}`} className="btn btn-quiet">تقدّمي</Link>
          </span>
        </section>
      ) : null}

      {questions.map((q, n) => {
        const r = results?.get(q.question_id);
        return (
          <fieldset key={q.question_id} className="glass space-y-3 rounded-3xl p-5" disabled={Boolean(results)}>
            <legend className="sr-only">السؤال {n + 1}</legend>
            <p className="flex items-start gap-2 font-medium">
              {r ? (r.ok ? <Check aria-label="صحيح" className="mt-1 h-5 w-5 shrink-0 text-board-strong" /> : <X aria-label="خطأ" className="mt-1 h-5 w-5 shrink-0 text-pen" />) : null}
              <span><span className="text-ink-soft">{n + 1}. </span>{q.prompt}</span>
            </p>
            <p className="chip text-ink-soft">{q.chapter}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {q.choices.map((c, i) => {
                const tone = r ? (i === r.correct_index ? "border-board/50 bg-board/15" : i === r.chosen ? "border-pen/50 bg-pen/10" : "border-white/10 bg-black/20 text-ink-soft")
                  : "border-white/10 bg-black/20 has-[:checked]:border-marker/60 has-[:checked]:bg-marker/10";
                return (
                  <label key={i} className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3 ${tone}`}>
                    <input type="radio" name={`p-${q.question_id}`} value={i} className="h-5 w-5 shrink-0 accent-[var(--marker)]" />
                    <span className="text-ink-soft">{LETTERS[i]}</span>
                    <span className="min-w-0 flex-1">{c}</span>
                    {r && i === r.correct_index ? <span className="text-xs text-board-strong">الصحيحة</span> : null}
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      })}

      {!results ? (
        <div className="space-y-2">
          {error ? <p role="alert" className="rounded-xl bg-pen/10 px-4 py-3 text-sm text-pen">{error}</p> : null}
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "جارٍ التصحيح…" : `صحّح إجاباتي (${done}/${questions.length})`}
          </button>
        </div>
      ) : null}
    </form>
  );
}
