import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatAlgiers } from "@/lib/time";
import { formatPeriod } from "@/lib/period";
import { ReviewForm } from "./forms";
import { ReceiptPreview } from "@/components/receipt-preview";

export const metadata: Metadata = { title: "الإدارة" };

const dzd = new Intl.NumberFormat("ar-DZ");

type Overview = {
  pending_payments: number;
  pending_fee_settlements: number;
  fees_owed_by_teachers_dzd: number;
  month_platform_dzd: number;
  month_volume_dzd: number;
  total_platform_dzd: number;
  owed_to_teachers_dzd: number;
  teachers: number;
  students: number;
  academies: number;
  classes: number;
  paying_students_month: number;
};

type Pending = {
  id: string;
  period_month: string;
  amount_dzd: number;
  platform_fee_dzd: number;
  reference: string | null;
  receipt_path: string | null;
  submitted_at: string;
  student: { full_name: string } | null;
  classes: { name: string; academies: { name: string } | null } | null;
};

type Settlement = {
  id: string;
  amount_dzd: number;
  reference: string;
  receipt_path: string;
  submitted_at: string;
  teacher: { full_name: string } | null;
};

export default async function AdminHome() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: overview, error: ovError }, { data: pendingRaw, error }, { data: settlementsRaw }] = await Promise.all([
    supabase.rpc("admin_overview"),
    supabase
      .from("payments")
      .select("id, period_month, amount_dzd, platform_fee_dzd, reference, receipt_path, submitted_at, student:profiles!payments_student_id_fkey(full_name), classes(name, academies(name))")
      .eq("status", "pending")
      .eq("collected_by", "platform") // teachers who collect directly review their own
      .order("submitted_at")
      .limit(50),
    supabase
      .from("fee_settlements")
      .select("id, amount_dzd, reference, receipt_path, submitted_at, teacher:profiles!fee_settlements_teacher_id_fkey(full_name)")
      .eq("status", "pending")
      .order("submitted_at")
      .limit(50),
  ]);
  if (ovError || error) console.error("admin home", ovError?.message, error?.message);
  const o = (overview ?? {}) as Partial<Overview>;
  const pending = (pendingRaw ?? []) as unknown as Pending[];
  const settlements = (settlementsRaw ?? []) as unknown as Settlement[];

  const paths = [...pending.map((p) => p.receipt_path), ...settlements.map((s) => s.receipt_path)].filter((x): x is string => Boolean(x));
  const signed = paths.length ? (await supabase.storage.from("payment-receipts").createSignedUrls(paths, 600)).data ?? [] : [];
  const urlFor = new Map(signed.map((s) => [s.path, s.signedUrl]));

  const stats = [
    { label: "عمولة المنصة هذا الشهر", value: `${dzd.format(o.month_platform_dzd ?? 0)} دج` },
    { label: "طلاب دفعوا هذا الشهر", value: dzd.format(o.paying_students_month ?? 0) },
    { label: "مستحقات للأساتذة", value: `${dzd.format(o.owed_to_teachers_dzd ?? 0)} دج` },
    { label: "عمولات عند الأساتذة", value: `${dzd.format(o.fees_owed_by_teachers_dzd ?? 0)} دج` },
    { label: "أساتذة · طلاب", value: `${dzd.format(o.teachers ?? 0)} · ${dzd.format(o.students ?? 0)}` },
  ];

  return (
    <>
      {ovError || error ? <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل بعض البيانات. حدّث الصفحة.</p> : null}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {stats.map((s) => (
          <div key={s.label} className="glass rounded-3xl p-5">
            <dt className="text-sm text-ink-soft">{s.label}</dt>
            <dd className="font-display text-2xl" dir="auto">{s.value}</dd>
          </div>
        ))}
      </dl>

      <section className="space-y-4">
        <h1 className="text-2xl">دفعات تنتظر المراجعة ({dzd.format(o.pending_payments ?? pending.length)})</h1>
        {pending.length === 0 ? (
          <p className="glass rounded-2xl p-5 text-ink-soft">لا توجد دفعات تنتظر المراجعة.</p>
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {pending.map((p) => {
              const url = p.receipt_path ? urlFor.get(p.receipt_path) : null;
              return (
                <li key={p.id} className="glass space-y-4 rounded-3xl p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg">{p.student?.full_name ?? "طالب"}</h2>
                      <p className="text-sm text-ink-soft">
                        {p.classes?.name} · {p.classes?.academies?.name}
                      </p>
                      <p className="text-sm text-ink-soft">{formatPeriod(p.period_month)} · أُرسلت {formatAlgiers(p.submitted_at)}</p>
                    </div>
                    <div className="text-end">
                      <p className="font-display text-2xl">{dzd.format(p.amount_dzd)} دج</p>
                      <p className="text-xs text-ink-soft">منها {dzd.format(p.platform_fee_dzd)} للمنصة</p>
                    </div>
                  </div>
                  <p className="text-sm">رقم العملية: <span dir="ltr" className="font-semibold">{p.reference}</span></p>
                  <ReceiptPreview url={url} path={p.receipt_path} alt={`إيصال ${p.student?.full_name ?? ""}`} />
                  <p className="text-xs text-ink-soft">تحقق في حسابك أن المبلغ ورقم العملية وصلا فعلًا قبل التأكيد.</p>
                  <ReviewForm paymentId={p.id} />
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {settlements.length > 0 ? (
        <section className="space-y-4">
          <h2 className="text-2xl">عمولات أرسلها الأساتذة ({dzd.format(o.pending_fee_settlements ?? settlements.length)})</h2>
          <p className="text-ink-soft">أساتذة يستلمون دفعات طلابهم مباشرة، ويرسلون لك عمولة المنصة.</p>
          <ul className="grid gap-4 lg:grid-cols-2">
            {settlements.map((f) => (
              <li key={f.id} className="glass space-y-4 rounded-3xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg">{f.teacher?.full_name ?? "أستاذ"}</h3>
                    <p className="text-sm text-ink-soft">أُرسلت {formatAlgiers(f.submitted_at)}</p>
                  </div>
                  <p className="font-display text-2xl">{dzd.format(f.amount_dzd)} دج</p>
                </div>
                <p className="text-sm">رقم العملية: <span dir="ltr" className="font-semibold">{f.reference}</span></p>
                <ReceiptPreview url={urlFor.get(f.receipt_path)} path={f.receipt_path} alt={`إيصال ${f.teacher?.full_name ?? ""}`} />
                <ReviewForm paymentId={f.id} settlement />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
