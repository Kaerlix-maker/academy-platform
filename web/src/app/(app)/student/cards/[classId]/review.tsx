"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Brain, RotateCw } from "lucide-react";
import { reviewCard } from "../../actions";
import { intervalLabel, sm2Next } from "@/lib/flashcards";

export type DueCard = { card_id: string; deck_title: string; front: string; back: string; is_new: boolean; ease: number; interval_days: number; repetitions: number };

const GRADES = [
  { g: 0, label: "نسيت", tone: "bg-pen/20 text-pen" },
  { g: 1, label: "صعب", tone: "bg-marker/15 text-marker" },
  { g: 2, label: "جيد", tone: "bg-board/20 text-board-strong" },
  { g: 3, label: "سهل", tone: "bg-white/15" },
] as const;

export function Review({ classId, cards }: { classId: string; cards: DueCard[] }) {
  const router = useRouter();
  const [queue, setQueue] = useState(cards);
  const [shown, setShown] = useState(false);
  const [done, setDone] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef<Promise<unknown>[]>([]);
  const card = queue[0];

  if (!cards.length) {
    return (
      <section className="glass space-y-3 rounded-3xl p-8 text-center">
        <Brain aria-hidden className="mx-auto h-10 w-10 text-board-strong" />
        <h1 className="text-xl font-semibold">لا بطاقات للمراجعة الآن</h1>
        <p className="text-ink-soft">أحسنت! عُد غدًا: البطاقات تعود في الوقت الذي توشك أن تنساها فيه.</p>
        <Link href={`/student/classes/${classId}`} className="btn btn-quiet">العودة إلى القسم</Link>
      </section>
    );
  }
  if (!card) {
    return (
      <section role="status" className="glass space-y-3 rounded-3xl p-8 text-center">
        <h1 className="text-xl font-semibold">انتهت مراجعة اليوم 🎉</h1>
        <p className="text-ink-soft">راجعت {done} بطاقة.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className="btn btn-primary" onClick={() => router.refresh()}><RotateCw aria-hidden className="h-4 w-4" /> هل بقي شيء؟</button>
          <Link href={`/student/classes/${classId}`} className="btn btn-quiet">العودة إلى القسم</Link>
        </div>
      </section>
    );
  }

  async function grade(g: 0 | 1 | 2 | 3) {
    const current = card;
    const last = queue.length === 1 && g !== 0;
    setShown(false);
    // ratings are saved in the background so the next card shows at once...
    const save = reviewCard({ cardId: current.card_id, grade: g }).then((r) => { if ("error" in r) setError(r.error); });
    pending.current.push(save);
    if (last) {
      // ...but the end screen only appears once every rating is saved
      setSaving(true);
      await Promise.all(pending.current);
      setSaving(false);
    }
    setDone((d) => d + 1);
    // forgotten cards come back at the end of this session
    setQueue((q) => (g === 0 ? [...q.slice(1), { ...current, repetitions: 0, interval_days: 0.007, is_new: false }] : q.slice(1)));
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">
        بقي {queue.length} · راجعت {done}
        {card.is_new ? <span className="chip ms-2 text-marker">جديدة</span> : null}
      </p>
      {error ? <p role="alert" className="rounded-xl bg-pen/10 px-4 py-3 text-sm text-pen">{error}</p> : null}
      <section className="glass space-y-5 rounded-3xl p-6" aria-live="polite">
        <p className="text-xs text-ink-soft">{card.deck_title}</p>
        <p data-testid="card-front" className="text-center text-2xl font-semibold leading-relaxed" dir="auto">{card.front}</p>
        {saving ? (
          <p role="status" className="text-center text-ink-soft">جارٍ حفظ مراجعتك…</p>
        ) : shown ? (
          <>
            <hr className="border-white/10" />
            <p data-testid="card-back" className="text-center text-xl text-board-strong" dir="auto">{card.back}</p>
            <p className="text-center text-sm text-ink-soft">كيف تذكّرتها؟</p>
            <div className="grid grid-cols-4 gap-2">
              {GRADES.map(({ g, label, tone }) => (
                <button key={g} type="button" onClick={() => grade(g)} className={`rounded-2xl px-2 py-3 text-sm font-medium ${tone}`}>
                  <span className="block">{label}</span>
                  <span className="block text-[11px] opacity-80">{intervalLabel(sm2Next(Number(card.ease), Number(card.interval_days), card.repetitions, g).interval)}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <button type="button" className="btn btn-primary w-full" onClick={() => setShown(true)}>اقلب البطاقة</button>
        )}
      </section>
    </div>
  );
}
