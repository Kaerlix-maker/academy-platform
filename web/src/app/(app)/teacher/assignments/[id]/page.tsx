import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Clock, FileImage } from "lucide-react";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatAlgiers, isoToAlgiersLocal } from "@/lib/time";
import { AssignmentEditor, GradeForm } from "../../forms";

export const metadata: Metadata = { title: "الواجب" };

type Sub = {
  id: string;
  student_id: string;
  content: string;
  submitted_at: string;
  score: number | null;
  feedback: string | null;
  graded_at: string | null;
  profiles: { full_name: string } | null;
  submission_files: { id: string; file_name: string; storage_path: string; mime_type: string }[];
};

export default async function TeacherAssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTeacher();
  const { id } = await params;
  const supabase = await createClient();

  const { data: a } = await supabase
    .from("assignments")
    .select("id, class_id, title, instructions, due_at, max_score, is_published, classes(name)")
    .eq("id", id)
    .maybeSingle();
  if (!a) notFound();
  const { data: access } = await supabase.rpc("my_class_access", { p_class: a.class_id });
  if (access !== "teacher") notFound();

  const [{ data: subsRaw, error }, { data: roster }] = await Promise.all([
    supabase
      .from("submissions")
      .select("id, student_id, content, submitted_at, score, feedback, graded_at, profiles!submissions_student_id_fkey(full_name), submission_files(id, file_name, storage_path, mime_type)")
      .eq("assignment_id", id)
      .order("submitted_at"),
    supabase.from("class_members").select("student_id, profiles(full_name)").eq("class_id", a.class_id).eq("status", "active"),
  ]);
  if (error) console.error("teacher assignment", error.message);
  const subs = (subsRaw ?? []) as unknown as Sub[];

  // Signed links for the students' photos (valid 10 minutes).
  const paths = subs.flatMap((s) => s.submission_files.map((f) => f.storage_path));
  const signed = paths.length
    ? (await supabase.storage.from("submission-files").createSignedUrls(paths, 600)).data ?? []
    : [];
  const urlFor = new Map(signed.map((s) => [s.path, s.signedUrl]));

  const submitted = new Set(subs.filter((s) => s.content.trim() || s.submission_files.length).map((s) => s.student_id));
  const missing = ((roster ?? []) as unknown as { student_id: string; profiles: { full_name: string } | null }[]).filter(
    (m) => !submitted.has(m.student_id),
  );
  const real = subs.filter((s) => submitted.has(s.student_id));
  const graded = real.filter((s) => s.graded_at).length;
  const max = Number(a.max_score);

  return (
    <>
      <Link href={`/teacher/classes/${a.class_id}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {(a.classes as unknown as { name: string } | null)?.name ?? "القسم"}
      </Link>

      <section className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div>
          <h1 className="text-2xl">{a.title}</h1>
          <p className="text-sm text-ink-soft">
            {a.due_at ? <>آخر أجل: {formatAlgiers(a.due_at)}</> : "بلا موعد نهائي"} · على {max}
          </p>
        </div>
        <div className="flex gap-2">
          <span className="chip">سلّم {real.length}</span>
          <span className="chip text-board-strong">صُحِّح {graded}</span>
          {missing.length ? <span className="chip text-marker">لم يسلّم {missing.length}</span> : null}
        </div>
      </section>

      {error ? <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل التسليمات. حدّث الصفحة.</p> : null}

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="space-y-4">
          <h2 className="text-lg">التسليمات</h2>
          {real.length === 0 ? (
            <p className="glass rounded-2xl p-5 text-ink-soft">لم يسلّم أي طالب بعد.</p>
          ) : (
            real.map((s) => {
              const late = a.due_at && new Date(s.submitted_at) > new Date(a.due_at);
              return (
                <article key={s.id} className="glass space-y-4 rounded-3xl p-5" aria-label={`تسليم ${s.profiles?.full_name ?? ""}`}>
                  <header className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base">{s.profiles?.full_name ?? "طالب"}</h3>
                    <span className="flex items-center gap-2 text-sm text-ink-soft">
                      <Clock aria-hidden className="h-4 w-4" /> {formatAlgiers(s.submitted_at)}
                      {late ? <span className="chip text-pen">متأخر</span> : null}
                      {s.graded_at ? <span dir="ltr" className="chip text-board-strong">{Number(s.score)} / {max}</span> : null}
                    </span>
                  </header>
                  {s.content.trim() ? <p className="paper whitespace-pre-line p-4 leading-8">{s.content}</p> : null}
                  {s.submission_files.length ? (
                    <ul className="flex flex-wrap gap-3">
                      {s.submission_files.map((f) => {
                        const url = urlFor.get(f.storage_path);
                        return (
                          <li key={f.id}>
                            {url && f.mime_type.startsWith("image/") ? (
                              <a href={url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-2xl border border-white/10">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img src={url} alt={f.file_name} className="h-36 w-36 object-cover" />
                              </a>
                            ) : url ? (
                              <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-quiet text-sm">
                                <FileImage aria-hidden className="h-4 w-4" /> {f.file_name}
                              </a>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                  <GradeForm submissionId={s.id} maxScore={max} score={s.score === null ? null : Number(s.score)} feedback={s.feedback} />
                </article>
              );
            })
          )}
          {missing.length ? (
            <div className="glass rounded-3xl p-5">
              <h3 className="mb-2 text-base">لم يسلّموا بعد</h3>
              <p className="text-ink-soft">{missing.map((m) => m.profiles?.full_name ?? "طالب").join("، ")}</p>
            </div>
          ) : null}
        </section>

        <section className="glass rounded-3xl p-6">
          <h2 className="mb-4 text-lg">تعديل الواجب</h2>
          <AssignmentEditor
            assignment={{
              id: a.id,
              title: a.title,
              instructions: a.instructions,
              dueLocal: isoToAlgiersLocal(a.due_at),
              max_score: max,
              is_published: a.is_published,
            }}
          />
        </section>
      </div>
    </>
  );
}
