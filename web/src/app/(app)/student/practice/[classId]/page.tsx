import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PracticeForm } from "./practice-form";

export const metadata: Metadata = { title: "تدريب على نقاط الضعف" };
export const dynamic = "force-dynamic"; // a fresh set on every visit

export default async function PracticePage({ params }: { params: Promise<{ classId: string }> }) {
  await requireStudent();
  const { classId } = await params;
  const supabase = await createClient();
  const { data: access } = await supabase.rpc("my_class_access", { p_class: classId });
  if (access !== "open") notFound();
  const [{ data: cls }, { data: questions, error }, { data: mastery }] = await Promise.all([
    supabase.from("classes").select("name").eq("id", classId).single(),
    supabase.rpc("start_practice", { p_class: classId, p_size: 10 }),
    supabase.rpc("my_mastery", { p_class: classId }),
  ]);
  if (error) console.error("start_practice", error.message);
  const qs = (questions ?? []) as { question_id: string; chapter: string; prompt: string; choices: string[] }[];
  const focus = [...new Set(qs.map((q) => q.chapter))];
  const acc = new Map(((mastery ?? []) as { chapter: string; accuracy: number | null }[]).map((m) => [m.chapter, m.accuracy]));

  return (
    <>
      <Link href={`/student/classes/${classId}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {cls?.name ?? "القسم"}
      </Link>
      <section className="glass space-y-2 rounded-3xl p-6">
        <h1 className="text-2xl font-semibold">تدريب على نقاط ضعفك</h1>
        {qs.length ? (
          <p className="text-ink-soft">
            {qs.length} أسئلة اخترناها لك من:{" "}
            {focus.map((c, i) => (
              <span key={c}>{i ? "، " : ""}<b>{c}</b>{acc.get(c) !== undefined && acc.get(c) !== null ? ` (${acc.get(c)}%)` : ""}</span>
            ))}
            . لا علامة هنا: أخطئ وتعلّم.
          </p>
        ) : (
          <p className="text-ink-soft">لا توجد أسئلة تدريب بعد في هذا القسم. أجب على اختبارات أستاذك أولًا، أو انتظر أن يضيف بنك تدريب.</p>
        )}
      </section>
      {qs.length ? <PracticeForm key={qs.map((q) => q.question_id).join()} classId={classId} questions={qs} /> : null}
    </>
  );
}
