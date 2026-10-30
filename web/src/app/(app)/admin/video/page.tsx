import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { videoEnabled } from "@/lib/r2";
import { TeacherHoursForm, VideoSettingsForm } from "../forms";

export const metadata: Metadata = { title: "الفيديو" };

type Overview = {
  bytes: number; seconds: number; cap_bytes: number; free_hours: number; paid_hours: number;
  teachers: { id: string; full_name: string; seconds: number; bytes: number; limit_seconds: number; override_hours: number | null }[];
};
const GB = 1024 ** 3;
const gb = (n: number) => (n / GB).toLocaleString("ar-DZ", { maximumFractionDigits: 2 });
const h = (s: number) => (s / 3600).toLocaleString("ar-DZ", { maximumFractionDigits: 1 });

export default async function AdminVideo() {
  await requireAdmin();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_video_overview");
  if (error) console.error("admin video", error.message);
  const o = data as Overview | null;
  if (!o) return <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل معلومات الفيديو.</p>;
  const pct = o.cap_bytes ? Math.min(100, (o.bytes / o.cap_bytes) * 100) : 100;

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="glass space-y-4 rounded-3xl p-6">
        <h1 className="text-2xl">الفيديو</h1>
        <p className={`chip ${videoEnabled() ? "text-board-strong" : "text-marker"}`}>{videoEnabled() ? "رفع الفيديو مفعّل" : "رفع الفيديو غير مفعّل بعد (R2)"}</p>
        <div className="space-y-1">
          <div className="h-3 overflow-hidden rounded-full bg-white/10" aria-hidden>
            <div className={`h-full ${pct > 85 ? "bg-pen" : "bg-board"}`} style={{ width: `${pct}%` }} />
          </div>
          <p className="text-sm text-ink-soft">مستعمل {gb(o.bytes)} من {gb(o.cap_bytes)} جيغا · {h(o.seconds)} ساعة فيديو في المنصة</p>
        </div>
        <VideoSettingsForm free={o.free_hours} paid={o.paid_hours} capGb={Math.round(o.cap_bytes / GB)} />
      </section>

      <section className="glass space-y-3 rounded-3xl p-6">
        <h2 className="text-lg">الأساتذة</h2>
        <p className="text-sm text-ink-soft">الحد تلقائي: {o.free_hours} ساعات للجديد، و{o.paid_hours} ساعة بعد أول دفعة مؤكَّدة. اكتب رقمًا لاستثناء أستاذ، أو امسحه للرجوع للتلقائي.</p>
        {o.teachers.length === 0 ? (
          <p className="text-ink-soft">لم يرفع أي أستاذ فيديو بعد.</p>
        ) : (
          <ul className="divide-y divide-white/10">
            {o.teachers.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span>
                  <span className="block">{t.full_name}</span>
                  <span className="block text-xs text-ink-soft">{h(t.seconds)} / {h(t.limit_seconds)} ساعة · {gb(t.bytes)} جيغا</span>
                </span>
                <TeacherHoursForm teacherId={t.id} override={t.override_hours} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
