import Link from "next/link";
import { Brand } from "@/components/brand";

const STEPS = [
  { title: "أنشئ أكاديميتك", text: "أستاذ مستقل أو مدرسة دعم بعدة أساتذة." },
  { title: "أضف أقسامك", text: "لكل قسم سعره الشهري وكود انضمام خاص." },
  { title: "شارك الكود", text: "يكتبه الطالب فيصل إلى الدروس والواجبات." },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-6 px-4 py-4">
      <header className="glass flex items-center justify-between gap-3 rounded-full py-2 pe-2 ps-4">
        <Brand />
        <div className="flex gap-2">
          <Link href="/login" className="btn btn-quiet py-2 text-sm">تسجيل الدخول</Link>
          <Link href="/signup" className="btn btn-primary py-2 text-sm">ابدأ مجانًا</Link>
        </div>
      </header>

      <section className="glass relative overflow-hidden rounded-[2rem] px-6 py-12 sm:px-12 sm:py-16">
        <div className="grid items-center gap-12 lg:grid-cols-[1.15fr_1fr]">
          <div className="space-y-7">
            <span className="chip text-ink-soft">منصة تعليمية للأساتذة والطلاب في الجزائر</span>
            <h1 className="text-5xl font-semibold leading-[1.15] tracking-tight sm:text-6xl">
              قسمك الدراسي،
              <br />
              في كود واحد.
            </h1>
            <p className="max-w-[48ch] text-lg text-ink-soft">
              أنشئ أكاديميتك وأقسامك بسعرك الشهري، وأعطِ كل قسم كودًا يدخله طلابك. الدروس والملفات والواجبات تصلهم في حساباتهم.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link href="/signup" className="btn btn-primary px-6 py-3">أنشئ حسابك</Link>
              <Link href="/login" className="btn btn-quiet px-6 py-3">لدي حساب</Link>
            </div>
          </div>

          <figure className="glass mx-auto w-full max-w-sm space-y-5 rounded-3xl p-6" aria-label="مثال على بطاقة قسم">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-lg font-semibold">رياضيات 3 ثانوي</p>
                <p className="text-sm text-ink-soft">أكاديمية الأستاذ أحمد</p>
              </div>
              <span className="chip text-board-strong">مثال</span>
            </div>
            <div className="ticket py-4 text-center text-3xl font-bold">K7QM-4XPA</div>
            <figcaption className="text-sm text-ink-soft">يكتب الطالب هذا الكود فينضم إلى القسم مباشرة.</figcaption>
          </figure>
        </div>

        <ol className="mt-14 grid gap-3 sm:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-white/10 bg-black/20 p-4">
              <p className="text-sm text-ink-soft">الخطوة {i + 1}</p>
              <p className="font-semibold">{s.title}</p>
              <p className="text-sm text-ink-soft">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <footer className="pb-2 text-center text-sm text-ink-soft">صُنع للأساتذة والطلاب في الجزائر</footer>
    </main>
  );
}
