import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Trash2 } from "lucide-react";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteCard, deleteDeck } from "../../actions";
import { AddCardsForm, PublishDeckForm } from "../../forms";

export const metadata: Metadata = { title: "بطاقات الذاكرة" };

export default async function DeckPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTeacher();
  const { id } = await params;
  const supabase = await createClient();
  const { data: deck } = await supabase.from("flashcard_decks").select("id, class_id, title, is_published, classes(name)").eq("id", id).maybeSingle();
  if (!deck) notFound();
  const { data: access } = await supabase.rpc("my_class_access", { p_class: deck.class_id });
  if (access !== "teacher") notFound();
  const { data: cards } = await supabase.from("flashcards").select("id, front, back").eq("deck_id", id).order("position").order("created_at");
  const className = (deck.classes as unknown as { name: string } | null)?.name ?? "القسم";

  return (
    <>
      <Link href={`/teacher/classes/${deck.class_id}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {className}
      </Link>
      <section className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div>
          <p className="text-sm text-ink-soft">بطاقات الذاكرة · {(cards ?? []).length} بطاقة</p>
          <h1 className="text-2xl font-semibold">{deck.title}</h1>
        </div>
        <span className={`chip ${deck.is_published ? "text-board-strong" : "text-ink-soft"}`}>{deck.is_published ? "منشورة" : "مسودة"}</span>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="glass space-y-5 rounded-3xl p-6">
          <AddCardsForm deckId={deck.id} />
          {(cards ?? []).length ? (
            <ol className="divide-y divide-white/10 border-t border-white/10">
              {(cards ?? []).map((c, n) => (
                <li key={c.id} className="flex items-start justify-between gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium"><span className="text-ink-soft">{n + 1}. </span>{c.front}</span>
                    <span className="block text-sm text-board-strong" dir="auto">{c.back}</span>
                  </span>
                  <form action={deleteCard}>
                    <input type="hidden" name="cardId" value={c.id} />
                    <input type="hidden" name="deckId" value={deck.id} />
                    <ConfirmButton confirmText="احذف" className="px-3 py-1.5 text-sm"><Trash2 aria-label="حذف البطاقة" className="h-4 w-4" /></ConfirmButton>
                  </form>
                </li>
              ))}
            </ol>
          ) : null}
        </section>
        <div className="space-y-5">
          <section className="glass space-y-3 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">النشر</h2>
            <p className="text-sm text-ink-soft">
              {deck.is_published ? "تظهر البطاقات في المراجعة اليومية لطلابك: 10 جديدة يوميًا، والمنسية تعود في وقتها." : "مخفية عن الطلاب حتى تنشرها."}
            </p>
            <PublishDeckForm deckId={deck.id} published={deck.is_published} />
          </section>
          <section className="glass space-y-3 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">حذف المجموعة</h2>
            <form action={deleteDeck}>
              <input type="hidden" name="deckId" value={deck.id} />
              <input type="hidden" name="classId" value={deck.class_id} />
              <ConfirmButton confirmText="نعم، احذف المجموعة">حذف المجموعة</ConfirmButton>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
