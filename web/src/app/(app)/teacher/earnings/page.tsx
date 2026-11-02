import type { Metadata } from "next";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatAlgiers } from "@/lib/time";
import { formatPeriod, STATUS_LABEL, type PaymentStatus } from "@/lib/period";
import { CollectionForm, FeeSettlementForm, StaffPayoutForm, TeacherReviewForm } from "../forms";
import { ReceiptPreview } from "@/components/receipt-preview";

export const metadata: Metadata = { title: "مداخيلي" };

const dzd = new Intl.NumberFormat("ar-DZ");

type Pay = { id: string; period_month: string; amount_dzd: number; teacher_share_dzd: number; platform_fee_dzd: number; collected_by: "platform" | "teacher"; reference: string | null; receipt_path: string | null; status: PaymentStatus; submitted_at: string; student: { full_name: string } | null; classes: { name: string } | null };
type Fees = { owed_dzd: number; settled_dzd: number; pending_dzd: number; balance_dzd: number; due_dzd: number; overdue: boolean; due_day: number };
type Collection = { direct: boolean; name: string | null; rip: string | null; ccp: string | null };
type Staff = { teacher_id: string; profiles: { full_name: string } | null };
type StaffPayout = { id: string; amount_dzd: number; note: string | null; paid_at: string; teacher_id: string; academies: { name: string } | null };

export default async function Earnings() {
  const user = await requireTeacher();
  const supabase = await createClient();

  const { data: academy } = await supabase.from("academies").select("id, name").eq("owner_id", user.id).maybeSingle();
  const [{ data: balance }, { data: payments }, { data: payouts }, { data: staffRows }, { data: staffPayouts }, { data: feesRaw }, { data: collection }, { data: settings }, { data: settlements }] = await Promise.all([
    supabase.rpc("teacher_balance", { p_teacher: user.id }),
    supabase
      .from("payments")
      .select("id, period_month, amount_dzd, teacher_share_dzd, platform_fee_dzd, collected_by, reference, receipt_path, status, submitted_at, student:profiles!payments_student_id_fkey(full_name), classes(name)")
      .eq("teacher_id", user.id)
      .order("submitted_at", { ascending: false })
      .limit(100),
    supabase.from("teacher_payouts").select("id, amount_dzd, reference, note, paid_at").eq("teacher_id", user.id).order("paid_at", { ascending: false }),
    academy
      ? supabase.from("academy_teachers").select("teacher_id, profiles(full_name)").eq("academy_id", academy.id).eq("status", "active")
      : Promise.resolve({ data: [] }),
    supabase.from("staff_payouts").select("id, amount_dzd, note, paid_at, teacher_id, academies(name)").order("paid_at", { ascending: false }),
    supabase.rpc("teacher_fees", { p_teacher: user.id }),
    supabase.rpc("my_collection_settings"),
    supabase.from("platform_settings").select("payee_name, baridimob_rip, ccp_account").maybeSingle(),
    supabase.from("fee_settlements").select("id, amount_dzd, reference, status, rejection_reason, submitted_at").order("submitted_at", { ascending: false }).limit(12),
  ]);
  const fees = (feesRaw as Fees[] | null)?.[0];
  const col = (collection as Collection | null) ?? { direct: false, name: null, rip: null, ccp: null };
  const b = (balance as { earned_dzd: number; paid_out_dzd: number; balance_dzd: number }[] | null)?.[0];
  const staff = ((staffRows ?? []) as unknown as Staff[]).map((s) => ({ id: s.teacher_id, name: s.profiles?.full_name ?? "أستاذ" }));
  const sp = (staffPayouts ?? []) as unknown as StaffPayout[];
  const received = sp.filter((p) => p.teacher_id === user.id);
  const given = sp.filter((p) => p.teacher_id !== user.id);
  const nameOf = new Map(staff.map((s) => [s.id, s.name]));
  const pays = (payments ?? []) as unknown as Pay[];
  const toConfirm = pays.filter((p) => p.collected_by === "teacher" && p.status === "pending").reverse();
  const receiptPaths = toConfirm.map((p) => p.receipt_path).filter((x): x is string => Boolean(x));
  const signed = receiptPaths.length ? (await supabase.storage.from("payment-receipts").createSignedUrls(receiptPaths, 600)).data ?? [] : [];
  const urlFor = new Map(signed.map((x) => [x.path, x.signedUrl]));
  const showFees = Boolean(academy && fees && (col.direct || fees.owed_dzd > 0));
  const canPay = fees ? fees.balance_dzd - fees.pending_dzd : 0;

  return (
    <>
      <h1 className="text-2xl">مداخيلي</h1>

      {toConfirm.length > 0 ? (
        <section id="confirm" className="space-y-4">
          <h2 className="text-xl">دفعات تنتظر تأكيدك ({dzd.format(toConfirm.length)})</h2>
          <p className="text-sm text-ink-soft">تحقق في تطبيق BaridiMob أن المبلغ ورقم العملية وصلا فعلًا إلى حسابك قبل التأكيد.</p>
          {fees?.overdue ? (
            <p role="alert" className="glass rounded-2xl p-4 text-pen">عمولة المنصة للشهر الماضي لم تُدفع بعد. أرسلها من قسم «عمولة المنصة» لتتمكن من تأكيد الدفعات.</p>
          ) : null}
          <ul className="grid gap-4 lg:grid-cols-2">
            {toConfirm.map((p) => (
              <li key={p.id} className="glass space-y-4 rounded-3xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg">{p.student?.full_name ?? "طالب"}</h3>
                    <p className="text-sm text-ink-soft">{p.classes?.name} · {formatPeriod(p.period_month)}</p>
                    <p className="text-sm text-ink-soft">أُرسلت {formatAlgiers(p.submitted_at)}</p>
                  </div>
                  <p className="font-display text-2xl">{dzd.format(p.amount_dzd)} دج</p>
                </div>
                <p className="text-sm">رقم العملية: <span dir="ltr" className="font-semibold">{p.reference}</span></p>
                <ReceiptPreview url={p.receipt_path ? urlFor.get(p.receipt_path) : null} path={p.receipt_path} alt={`إيصال ${p.student?.full_name ?? ""}`} />
                <TeacherReviewForm paymentId={p.id} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {academy ? (
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="glass rounded-3xl p-5"><dt className="text-sm text-ink-soft">حصتك مما استلمته المنصة</dt><dd className="font-display text-2xl">{dzd.format(b?.earned_dzd ?? 0)} دج</dd></div>
          <div className="glass rounded-3xl p-5"><dt className="text-sm text-ink-soft">حوّلته لك المنصة</dt><dd className="font-display text-2xl">{dzd.format(b?.paid_out_dzd ?? 0)} دج</dd></div>
          <div className="glass rounded-3xl p-5"><dt className="text-sm text-ink-soft">رصيدك عند المنصة</dt><dd className="font-display text-2xl text-board-strong">{dzd.format(b?.balance_dzd ?? 0)} دج</dd></div>
        </dl>
      ) : null}

      {showFees && fees ? (
        <section id="fees" className="glass space-y-4 rounded-3xl p-6">
          <h2 className="text-lg">عمولة المنصة</h2>
          <p className="text-sm text-ink-soft">
            طلابك يدفعون لك مباشرة، وللمنصة 500 دج عن كل دفعة مؤكَّدة. ادفع عمولة كل شهر قبل يوم {fees.due_day} من الشهر التالي.
          </p>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm">
            <div><dt className="text-ink-soft">مجموع العمولات</dt><dd className="font-display text-xl">{dzd.format(fees.owed_dzd)} دج</dd></div>
            <div><dt className="text-ink-soft">دفعتَ</dt><dd className="font-display text-xl">{dzd.format(fees.settled_dzd)} دج</dd></div>
            {fees.pending_dzd > 0 ? <div><dt className="text-ink-soft">قيد المراجعة</dt><dd className="font-display text-xl">{dzd.format(fees.pending_dzd)} دج</dd></div> : null}
            <div><dt className="text-ink-soft">الباقي عليك</dt><dd className={`font-display text-xl ${fees.overdue ? "text-pen" : "text-board-strong"}`} data-testid="fees-balance">{dzd.format(fees.balance_dzd)} دج</dd></div>
          </dl>
          {fees.overdue ? (
            <p role="alert" className="text-pen">تأخرت عمولة الشهر الماضي ({dzd.format(fees.due_dzd)} دج). لن تستطيع تأكيد دفعات جديدة حتى ترسلها.</p>
          ) : null}
          {canPay > 0 ? (
            <FeeSettlementForm userId={user.id} owed={canPay}
              payee={{ name: settings?.payee_name ?? null, rip: settings?.baridimob_rip ?? null, ccp: settings?.ccp_account ?? null }} />
          ) : (
            <p className="text-sm text-ink-soft">لا شيء عليك الآن.</p>
          )}
          {(settlements ?? []).length > 0 ? (
            <ul className="divide-y divide-white/10 text-sm">
              {(settlements ?? []).map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{dzd.format(f.amount_dzd)} دج · <span dir="ltr">{f.reference}</span> · {formatAlgiers(f.submitted_at)}</span>
                  <span className={`chip ${f.status === "confirmed" ? "text-board-strong" : f.status === "rejected" ? "text-pen" : "text-marker"}`}>
                    {STATUS_LABEL[f.status as PaymentStatus]}{f.status === "rejected" && f.rejection_reason ? `: ${f.rejection_reason}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {academy ? (
        <section id="collection" className="glass space-y-4 rounded-3xl p-6">
          <h2 className="text-lg">استلام دفعات الطلاب</h2>
          <CollectionForm initial={col} />
        </section>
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
                    <span>{p.collected_by === "teacher" ? `وصلتك ${dzd.format(p.amount_dzd)} دج` : `حصتك ${dzd.format(p.teacher_share_dzd)} دج`}</span>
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
