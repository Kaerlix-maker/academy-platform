import Link from "next/link";
import { Brand } from "@/components/brand";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col px-4 py-6">
      <header className="flex items-center justify-between gap-3">
        <Brand />
        <Link href="/login" className="btn btn-quiet">تسجيل الدخول</Link>
      </header>

      <section className="grid flex-1 items-center gap-10 py-12 md:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          <h1 className="text-4xl font-bold leading-tight sm:text-5xl">
            قسمك الدراسي،
            <br />
            في كود واحد.
          </h1>
          <p className="max-w-[46ch] text-lg text-ink-soft">
            أنشئ أكاديميتك، وأضف أقسامك بسعرك الشهري، ثم أعطِ كل قسم كودًا يدخله طلابك. الدروس والملفات والواجبات تصلهم في حساباتهم.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/signup" className="btn btn-primary">أنشئ حسابك مجانًا</Link>
            <Link href="/login" className="btn btn-quiet">لدي حساب</Link>
          </div>
        </div>

        <figure className="glass mx-auto w-full max-w-sm rotate-[-2deg] space-y-4 rounded-3xl p-6" aria-label="مثال على بطاقة قسم">
          <div>
            <p className="text-lg font-semibold">رياضيات 3 ثانوي</p>
            <p className="text-sm text-ink-soft">أكاديمية الأستاذ أحمد</p>
          </div>
          <div className="ticket py-4 text-center text-3xl font-bold">K7QM-4XPA</div>
          <figcaption className="text-sm text-ink-soft">يكتب الطالب هذا الكود فينضم إلى القسم مباشرة.</figcaption>
        </figure>
      </section>

      <footer className="py-4 text-center text-sm text-white/90">صُنع للأساتذة والطلاب في الجزائر</footer>
    </main>
  );
}
