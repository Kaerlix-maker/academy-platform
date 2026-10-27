import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, FileImage, Trash2 } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatAlgiers } from "@/lib/time";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteSubmissionFile } from "../../actions";
import { AnswerForm, SubmissionUploader } from "./forms";

export const metadata: Metadata = { title: "الواجب" };

export default async function StudentAssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStudent();
  const { id } = await params;
  const supabase = await createClient();

  // RLS: only published assignments of classes the student can access.
  const { data: a } = await supabase
    .from("assignments")
    .select("id, class_id, title, instructions, due_at, max_score, classes(name)")
    .eq("id", id)
    .maybeSingle();
  if (!a) notFound();

  const { data: sub } = await supabase
    .from("submissions")
    .select("id, content, submitted_at, score, feedback, graded_at, submission_files(id, file_name, storage_path, mime_type)")
    .eq("assignment_id", id)
    .eq("student_id", user.id)
    .maybeSingle();
  const files = (sub?.submission_files ?? []) as { id: string; file_name: string; storage_path: string; mime_type: string }[];
  const signed = files.length
    ? (await supabase.storage.from("submission-files").createSignedUrls(files.map((f) => f.storage_path), 600)).data ?? []
    : [];
  const urlFor = new Map(signed.map((s) => [s.path, s.signedUrl]));

  const closed = Boolean(a.due_at && new Date(a.due_at) < new Date());
  const graded = Boolean(sub?.graded_at);
  const hasAnswer = Boolean(sub && (sub.content.trim() || files.length));
  const editable = !closed && !graded;
  const max = Number(a.max_score);

  return (
    <>
      <Link href={`/student/classes/${a.class_id}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {(a.classes as unknown as { name: string } | null)?.name ?? "القسم"}
      </Link>

      <section className="glass space-y-3 rounded-3xl p-6">
        <h1 className="text-2xl">{a.title}</h1>
        <p className="text-sm text-ink-soft">
          {a.due_at ? <>آخر أجل: {formatAlgiers(a.due_at)}</> : "بلا موعد نهائي"} · على {max}
        </p>
        {a.instructions?.trim() ? <p className="paper whitespace-pre-line p-5 leading-8">{a.instructions}</p> : null}
      </section>

      {graded ? (
        <section className="glass space-y-2 rounded-3xl p-6" aria-live="polite">
          <p className="text-sm text-ink-soft">علامتك</p>
          <p dir="ltr" className="text-end font-display text-4xl">{Number(sub!.score)} <span className="text-xl text-ink-soft">/ {max}</span></p>
          {sub!.feedback ? <p className="text-ink-soft">ملاحظة الأستاذ: {sub!.feedback}</p> : null}
        </section>
      ) : hasAnswer ? (
        <p className="glass rounded-2xl p-4 text-board-strong">سلّمت هذا الواجب {formatAlgiers(sub!.submitted_at)}. في انتظار التصحيح.</p>
      ) : closed ? (
        <p className="glass rounded-2xl p-4 text-pen">انتهى الموعد النهائي ولم تسلّم هذا الواجب.</p>
      ) : null}

      <section className="glass space-y-5 rounded-3xl p-6">
        {editable ? (
          <AnswerForm assignmentId={a.id} content={sub?.content ?? ""} submitted={hasAnswer} />
        ) : sub?.content.trim() ? (
          <div className="space-y-2">
            <h2 className="text-lg">إجابتك</h2>
            <p className="paper whitespace-pre-line p-4 leading-8">{sub.content}</p>
          </div>
        ) : null}

        {files.length ? (
          <ul className="flex flex-wrap gap-3">
            {files.map((f) => {
              const url = urlFor.get(f.storage_path);
              return (
                <li key={f.id} className="space-y-2">
                  {url && f.mime_type.startsWith("image/") ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={url} alt={f.file_name} className="h-32 w-32 rounded-2xl border border-white/10 object-cover" />
                  ) : (
                    <span className="chip"><FileImage aria-hidden className="h-4 w-4" /> {f.file_name}</span>
                  )}
                  {editable ? (
                    <form action={deleteSubmissionFile}>
                      <input type="hidden" name="fileId" value={f.id} />
                      <input type="hidden" name="assignmentId" value={a.id} />
                      <ConfirmButton confirmText="احذف" className="px-3 py-1 text-xs">
                        <Trash2 aria-label="حذف الصورة" className="h-4 w-4" />
                      </ConfirmButton>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}

        {editable ? <SubmissionUploader assignmentId={a.id} /> : null}
      </section>
    </>
  );
}
