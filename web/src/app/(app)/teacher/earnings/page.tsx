import type { Metadata } from "next";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatAlgiers } from "@/lib/time";
import { formatPeriod, STATUS_LABEL, type PaymentStatus } from "@/lib/period";
import { StaffPayoutForm } from "../forms";

export const metadata: Metadata = { title: "مداخيلي" };

const dzd = new Intl.NumberFormat("ar-DZ");

type Pay = { id: string; period_month: string; amount_dzd: number; teacher_share_dzd: number; status: PaymentStatus; submitted_at: string; student: { full_name: string } | null; classes: { name: string } | null };
type Staff = { teacher_id: string; profiles: { full_name: string } | null };
type StaffPayout = { id: string; amount_dzd: number; note: string | null; paid_at: string; teacher_id: string; academies: { name: string } | null };

export default async function Earnings() {
  const user = await requireTeacher();
  const supabase = await createClient();

  const { data: academy } = await supabase.from("academies").select("id, name").eq("owner_id", user.id).maybeSingle();
  const [{ data: balance }, { data: payments }, { data: payouts }, { data: staffRows }, { data: staffPayouts }] = await Promise.all([
    supabase.rpc("teacher_balance", { p_teacher: user.id }),
    supabase
      .from("payments")
      .select("id, period_month, amount_dzd, teacher_share_dzd, status, submitted_at, student:profiles!payments_student_id_fkey(full_name), classes(name)")
      .eq("teacher_id", user.id)
      .order("submitted_at", { ascending: false })
      .limit(100),
    supabase.from("teacher_payouts").select("id, amount_dzd, reference, note, paid_at").eq("teacher_id", user.id).order("paid_at", { ascending: false }),
    academy
      ? supabase.from("academy_teachers").select("teacher_id, profiles(full_name)").eq("academy_id", academy.id).eq("status", "active")
      : Promise.resolve({ data: [] }),
    supabase.from("staff_payouts").select("id, amount_dzd, note, paid_at, teacher_id, academies(name)").order("paid_at", { ascending: false }),
  ]);
  const b = (balance as { earned_dzd: number; paid_out_dzd: number; balance_dzd: number }[] | null)?.[0];
  const staff = ((staffRows ?? []) as unknown as Staff[]).map((s) => ({ id: s.teacher_id, name: s.profiles?.full_name ?? "أستاذ" }));
  const sp = (staffPayouts ?? []) as unknown as StaffPayout[];
  const received = sp.filter((p) => p.teacher_id === user.id);
  const given = sp.filter((p) => p.teacher_id !== user.id);
  const nameOf = new Map(staff.map((s) => [s.id, s.name]));
  const pays = (payments ?? []) as unknown as Pay[];

  return (
    <>
      <h1 className="text-2xl">مداخيلي</h1>

      {academy ? (
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="glass rounded-3xl p-5"><dt className="text-sm text-ink-soft">حصتك من الدفعات المؤكَّدة</dt><dd className="font-display text-2xl">{dzd.format(b?.earned_dzd ?? 0)} دج</dd></div>
          <div className="glass rounded-3xl p-5"><dt className="text-sm text-ink-soft">حوّلته لك المنصة</dt><dd className="font-display text-2xl">{dzd.format(b?.paid_out_dzd ?? 0)} دج</dd></div>
          <div className="glass rounded-3xl p-5"><dt className="text-sm text-ink-soft">رصيدك عند المنصة</dt><dd className="font-display text-2xl text-board-strong">{dzd.format(b?.balance_dzd ?? 0)} دج</dd></div>
        </dl>
      ) : null}

      {received.length > 0 ? (
        <section className="glass space-y-3 rounded-3xl p-6">
          <h2 className="text-lg">ما سلّمته لك المدرسة</h2>
          <ul className="divide-y divide-white/10 text-sm">
            {received.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{p.academies?.name} · {dzd.format(p.amount_dzd)} دج{p.note ? ` · ${p.note}` : ""}</span>
                <span className="text-ink-soft">{formatAlgiers(p.paid_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {academy && staff.length > 0 ? (
        <section className="glass space-y-4 rounded-3xl p-6">
          <h2 className="text-lg">التوزيع على أساتذة المدرسة</h2>
          <p className="text-sm text-ink-soft">سلّم الأستاذ نصيبه بطريقتك (نقدًا أو تحويلًا)، ثم سجّله هنا ليراه في حسابه.</p>
          <StaffPayoutForm staff={staff} />
          {given.length > 0 ? (
            <ul className="divide-y divide-white/10 text-sm">
              {given.map((p) => (
                <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                  <span>{nameOf.get(p.teacher_id) ?? "أستاذ"} · {dzd.format(p.amount_dzd)} دج{p.note ? ` · ${p.note}` : ""}</span>
                  <span className="text-ink-soft">{formatAlgiers(p.paid_at)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {academy ? (
        <section className="glass space-y-3 rounded-3xl p-6">
          <h2 className="text-lg">دفعات الطلاب</h2>
          {pays.length === 0 ? (
            <p className="text-ink-soft">لا دفعات بعد.</p>
          ) : (
            <ul className="divide-y divide-white/10 text-sm">
              {pays.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{p.student?.full_name} · {p.classes?.name} · {formatPeriod(p.period_month)}</span>
                  <span className="flex items-center gap-2">
                    <span>حصتك {dzd.format(p.teacher_share_dzd)} دج</span>
                    <span className={`chip ${p.status === "confirmed" ? "text-board-strong" : p.status === "rejected" ? "text-pen" : "text-marker"}`}>{STATUS_LABEL[p.status]}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {(payouts ?? []).length > 0 ? (
        <section className="glass space-y-3 rounded-3xl p-6">
          <h2 className="text-lg">تحويلات المنصة إليك</h2>
          <ul className="divide-y divide-white/10 text-sm">
            {(payouts ?? []).map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{dzd.format(p.amount_dzd)} دج{p.note ? ` · ${p.note}` : ""}</span>
                <span className="text-ink-soft"><span dir="ltr">{p.reference}</span> · {formatAlgiers(p.paid_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!academy && received.length === 0 ? (
        <p className="glass rounded-2xl p-5 text-ink-soft">تدفع المنصة لصاحب المدرسة، وهو يسلّمك نصيبك. ما يسجله لك سيظهر هنا.</p>
      ) : null}
    </>
  );
}
