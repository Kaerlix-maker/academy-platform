import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, ChevronRight, MessageCircle, Pin } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatAlgiers } from "@/lib/time";
import { NewThreadForm } from "../forms";

export const metadata: Metadata = { title: "النقاش" };

type Thread = { id: string; title: string; author_name: string; author_is_teacher: boolean; chapter: string; is_pinned: boolean; is_resolved: boolean; reply_count: number; last_activity_at: string };

export default async function DiscussionPage({ params, searchParams }: { params: Promise<{ classId: string }>; searchParams: Promise<{ f?: string }> }) {
  await requireUser();
  const { classId } = await params;
  const { f } = await searchParams;
  const supabase = await createClient();
  const { data: access } = await supabase.rpc("my_class_access", { p_class: classId });
  if (access !== "teacher" && access !== "open") notFound();

  let query = supabase
    .from("discussion_threads")
    .select("id, title, author_name, author_is_teacher, chapter, is_pinned, is_resolved, reply_count, last_activity_at")
    .eq("class_id", classId)
    .order("is_pinned", { ascending: false })
    .order("last_activity_at", { ascending: false })
    .limit(100);
  if (f === "open") query = query.eq("is_resolved", false);
  const [{ data: cls }, { data, error }] = await Promise.all([supabase.from("classes").select("name").eq("id", classId).single(), query]);
  if (error) console.error("discussion list", error.message);
  const threads = (data ?? []) as Thread[];
  const chapters = [...new Set(threads.map((t) => t.chapter).filter(Boolean))];
  const back = access === "teacher" ? `/teacher/classes/${classId}` : `/student/classes/${classId}`;

  return (
    <>
      <Link href={back} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {cls?.name ?? "القسم"}
      </Link>
      <section className="glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-6">
        <div>
          <h1 className="text-2xl font-semibold">النقاش</h1>
          <p className="text-sm text-ink-soft">اسأل، وساعد زملاءك. يراه أستاذ القسم وطلابه فقط.</p>
        </div>
        <nav aria-label="تصفية" className="flex gap-1 rounded-full bg-black/20 p-1 text-sm">
          <Link href={`/discussion/${classId}`} className={`rounded-full px-3 py-1.5 ${f !== "open" ? "bg-white/15" : ""}`}>الكل</Link>
          <Link href={`/discussion/${classId}?f=open`} className={`rounded-full px-3 py-1.5 ${f === "open" ? "bg-white/15" : ""}`}>بلا جواب</Link>
        </nav>
      </section>

      {threads.length === 0 ? (
        <p className="glass rounded-2xl p-5 text-ink-soft">{f === "open" ? "كل الأسئلة مُجابة 👏" : "لا أسئلة بعد. كن أول من يسأل!"}</p>
      ) : (
        <ul className="space-y-2">
          {threads.map((t) => (
            <li key={t.id}>
              <Link href={`/discussion/${classId}/${t.id}`} className="glass flex items-center justify-between gap-3 rounded-2xl p-4 transition-colors hover:bg-white/10">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-medium">
                    {t.is_pinned ? <Pin aria-label="مثبّت" className="h-4 w-4 shrink-0 text-marker" /> : null}
                    <span className="truncate">{t.title}</span>
                  </span>
                  <span className="block text-xs text-ink-soft">
                    {t.author_name}{t.author_is_teacher ? " (الأستاذ)" : ""}{t.chapter ? ` · ${t.chapter}` : ""} · {formatAlgiers(t.last_activity_at)}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-sm">
                  {t.is_resolved ? <CheckCircle2 aria-label="مُجاب" className="h-5 w-5 text-board-strong" /> : null}
                  <span className="inline-flex items-center gap-1 text-ink-soft"><MessageCircle aria-hidden className="h-4 w-4" />{t.reply_count}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="glass space-y-4 rounded-3xl p-6">
        <h2 className="text-lg font-semibold">اطرح سؤالًا</h2>
        <NewThreadForm classId={classId} chapters={chapters} />
      </section>
    </>
  );
}
