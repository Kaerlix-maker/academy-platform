import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, ChevronRight, Pin } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatAlgiers } from "@/lib/time";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteReply, deleteThread, markAnswer, togglePin } from "../../actions";
import { ReplyForm } from "../../forms";

export const metadata: Metadata = { title: "سؤال" };

type Reply = { id: string; author_id: string; author_name: string; author_is_teacher: boolean; body: string; is_answer: boolean; created_at: string };

export default async function ThreadPage({ params }: { params: Promise<{ classId: string; threadId: string }> }) {
  const user = await requireUser();
  const { classId, threadId } = await params;
  const supabase = await createClient();
  const [{ data: access }, { data: t }, { data: repliesRaw }] = await Promise.all([
    supabase.rpc("my_class_access", { p_class: classId }),
    supabase.from("discussion_threads").select("id, class_id, title, body, chapter, author_id, author_name, author_is_teacher, is_pinned, is_resolved, created_at")
      .eq("id", threadId).eq("class_id", classId).maybeSingle(),
    supabase.from("discussion_replies").select("id, author_id, author_name, author_is_teacher, body, is_answer, created_at")
      .eq("thread_id", threadId).order("is_answer", { ascending: false }).order("created_at"),
  ]);
  if (!t || (access !== "teacher" && access !== "open")) notFound();
  const replies = (repliesRaw ?? []) as Reply[];
  const teacher = access === "teacher";
  const asker = t.author_id === user.id;
  const path = `/discussion/${classId}/${threadId}`;

  return (
    <>
      <Link href={`/discussion/${classId}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> النقاش
      </Link>

      <article className="glass space-y-3 rounded-3xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            {t.is_pinned ? <Pin aria-label="مثبّت" className="h-5 w-5 shrink-0 text-marker" /> : null}
            {t.title}
          </h1>
          {t.is_resolved ? <span className="chip text-board-strong">تمّت الإجابة</span> : <span className="chip text-marker">بانتظار جواب</span>}
        </div>
        {t.body ? <p className="whitespace-pre-wrap leading-8" dir="auto">{t.body}</p> : null}
        <p className="text-xs text-ink-soft">
          {t.author_name}{t.author_is_teacher ? " (الأستاذ)" : ""}{t.chapter ? ` · ${t.chapter}` : ""} · {formatAlgiers(t.created_at)}
        </p>
        <div className="flex flex-wrap gap-2">
          {teacher ? (
            <form action={togglePin}>
              <input type="hidden" name="threadId" value={t.id} />
              <input type="hidden" name="classId" value={classId} />
              <input type="hidden" name="on" value={t.is_pinned ? "0" : "1"} />
              <button type="submit" className="btn btn-quiet py-1 text-sm">{t.is_pinned ? "إلغاء التثبيت" : "ثبّت السؤال"}</button>
            </form>
          ) : null}
          {teacher || asker ? (
            <form action={deleteThread}>
              <input type="hidden" name="threadId" value={t.id} />
              <input type="hidden" name="classId" value={classId} />
              <ConfirmButton confirmText="نعم، احذف السؤال" className="py-1 text-sm">حذف السؤال</ConfirmButton>
            </form>
          ) : null}
        </div>
      </article>

      <section className="space-y-3" aria-label="الردود">
        <h2 className="text-lg">{replies.length ? `${replies.length} رد` : "لا ردود بعد"}</h2>
        {replies.map((r) => (
          <article key={r.id} className={`glass space-y-2 rounded-3xl p-5 ${r.is_answer ? "border border-board/50" : r.author_is_teacher ? "border border-marker/40" : ""}`}>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-medium">{r.author_name}</span>
              {r.author_is_teacher ? <span className="chip text-marker">الأستاذ</span> : null}
              {r.is_answer ? <span className="chip text-board-strong"><CheckCircle2 aria-hidden className="h-3.5 w-3.5" /> أفضل جواب</span> : null}
              <span className="text-xs text-ink-soft">{formatAlgiers(r.created_at)}</span>
            </p>
            <p className="whitespace-pre-wrap leading-8" dir="auto">{r.body}</p>
            <div className="flex flex-wrap gap-2">
              {teacher || asker ? (
                <form action={markAnswer}>
                  <input type="hidden" name="replyId" value={r.id} />
                  <input type="hidden" name="path" value={path} />
                  <input type="hidden" name="on" value={r.is_answer ? "0" : "1"} />
                  <button type="submit" className="btn btn-quiet py-1 text-sm">{r.is_answer ? "إلغاء أفضل جواب" : "أفضل جواب"}</button>
                </form>
              ) : null}
              {teacher || r.author_id === user.id ? (
                <form action={deleteReply}>
                  <input type="hidden" name="replyId" value={r.id} />
                  <input type="hidden" name="path" value={path} />
                  <ConfirmButton confirmText="احذف" className="py-1 text-sm">حذف</ConfirmButton>
                </form>
              ) : null}
            </div>
          </article>
        ))}
      </section>

      <section className="glass rounded-3xl p-6">
        <ReplyForm classId={classId} threadId={t.id} />
      </section>
    </>
  );
}
