import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatAlgiers } from "@/lib/time";
import { PayoutForm } from "../forms";

export const metadata: Metadata = { title: "مستحقات الأساتذة" };

const dzd = new Intl.NumberFormat("ar-DZ");

type Balance = { teacher_id: string; full_name: string; academy_name: string | null; earned_dzd: number; paid_out_dzd: number; balance_dzd: number };
type Fees = { teacher_id: string; full_name: string; academy_name: string | null; owed_dzd: number; settled_dzd: number; pending_dzd: number; balance_dzd: number; due_dzd: number; overdue: boolean };
type Payout = { id: string; amount_dzd: number; reference: string; note: string | null; paid_at: string; teacher: { full_name: string } | null };

export default async function AdminTeachers() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: balances, error }, { data: payouts }, { data: feesRaw }] = await Promise.all([
    supabase.rpc("admin_teacher_balances"),
    supabase
      .from("teacher_payouts")
      .select("id, amount_dzd, reference, note, paid_at, teacher:profiles!teacher_payouts_teacher_id_fkey(full_name)")
      .order("paid_at", { ascending: false })
      .limit(30),
    supabase.rpc("admin_teacher_fees"),
  ]);
  const fees = (feesRaw ?? []) as Fees[];
  if (error) console.error("admin teachers", error.message);
  const rows = (balances ?? []) as Balance[];

  return (
    <>
      <section className="space-y-4">
        <h1 className="text-2xl">مستحقات الأساتذة</h1>
        <p className="text-ink-soft">الرصيد = حصة الأستاذ من الدفعات المؤكَّدة − ما حوّلته له. حوّل المبلغ من حسابك أولًا، ثم سجّله هنا بمرجع العملية.</p>
        {error ? <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل الأرصدة.</p> : null}
        {rows.length === 0 ? (
          <p className="glass rounded-2xl p-5 text-ink-soft">لا مستحقات بعد. تظهر هنا بعد تأكيد أول دفعة.</p>
        ) : (
          <ul className="space-y-4">
            {rows.map((r) => (
              <li key={r.teacher_id} className="glass space-y-4 rounded-3xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg">{r.full_name}</h2>
                    <p className="text-sm text-ink-soft">{r.academy_name ?? "—"}</p>
                  </div>
                  <dl className="flex flex-wrap gap-4 text-sm">
                    <div><dt className="text-ink-soft">كسب</dt><dd>{dzd.format(r.earned_dzd)} دج</dd></div>
                    <div><dt className="text-ink-soft">حُوِّل له</dt><dd>{dzd.format(r.paid_out_dzd)} دج</dd></div>
                    <div><dt className="text-ink-soft">الرصيد</dt><dd className="font-display text-xl text-board-strong">{dzd.format(r.balance_dzd)} دج</dd></div>
                  </dl>
                </div>
                <PayoutForm teacherId={r.teacher_id} balance={Number(r.balance_dzd)} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {fees.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-2xl">عمولات عند الأساتذة</h2>
          <p className="text-ink-soft">أساتذة يستلمون دفعات طلابهم مباشرة. عمولة كل شهر تُدفع في بداية الشهر التالي، وإن تأخرت يتوقف الأستاذ عن تأكيد دفعات جديدة حتى يدفع.</p>
          <ul className="space-y-3">
            {fees.map((f) => (
              <li key={f.teacher_id} className="glass flex flex-wrap items-center justify-between gap-3 rounded-3xl p-5">
                <div>
                  <h3 className="text-lg">{f.full_name}</h3>
                  <p className="text-sm text-ink-soft">{f.academy_name ?? "—"}</p>
                </div>
                <dl className="flex flex-wrap gap-4 text-sm">
                  <div><dt className="text-ink-soft">مجموع العمولات</dt><dd>{dzd.format(f.owed_dzd)} دج</dd></div>
                  <div><dt className="text-ink-soft">دفع</dt><dd>{dzd.format(f.settled_dzd)} دج</dd></div>
                  {f.pending_dzd > 0 ? <div><dt className="text-ink-soft">قيد المراجعة</dt><dd>{dzd.format(f.pending_dzd)} دج</dd></div> : null}
                  <div><dt className="text-ink-soft">الباقي</dt><dd className={`font-display text-xl ${f.overdue ? "text-pen" : "text-board-strong"}`}>{dzd.format(f.balance_dzd)} دج</dd></div>
                </dl>
                {f.overdue ? <span className="chip text-pen">متأخر</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {(payouts ?? []).length > 0 ? (
        <section className="glass space-y-3 rounded-3xl p-6">
          <h2 className="text-lg">آخر التحويلات</h2>
          <ul className="divide-y divide-white/10 text-sm">
            {((payouts ?? []) as unknown as Payout[]).map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>{p.teacher?.full_name} · {dzd.format(p.amount_dzd)} دج{p.note ? ` · ${p.note}` : ""}</span>
                <span className="text-ink-soft"><span dir="ltr">{p.reference}</span> · {formatAlgiers(p.paid_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
