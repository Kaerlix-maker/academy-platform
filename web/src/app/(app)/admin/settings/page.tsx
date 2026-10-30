import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { MonitoringTestForm, SettingsForm } from "../forms";

export const metadata: Metadata = { title: "إعدادات المنصة" };

type Audit = { id: number; action: string; created_at: string; details: Record<string, unknown> };

const ACTIONS: Record<string, string> = {
  "payment.confirm": "تأكيد دفعة",
  "payment.reject": "رفض دفعة",
  "payout.record": "تحويل لأستاذ",
  "account.suspend": "إيقاف حساب",
  "account.unsuspend": "رفع إيقاف",
  "settings.platform_fee": "تغيير العمولة",
  "settings.payment_details": "تغيير معلومات الدفع",
  "settings.video": "تغيير إعدادات الفيديو",
  "teacher.video_hours": "ساعات فيديو خاصة لأستاذ",
};

const fmt = new Intl.DateTimeFormat("ar-DZ", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Algiers" });

export default async function AdminSettings() {
  await requireAdmin();
  const supabase = await createClient();
  const [{ data: s }, { data: audit }] = await Promise.all([
    supabase.from("platform_settings").select("platform_fee_dzd, payee_name, baridimob_rip, ccp_account").single(),
    supabase.from("admin_audit_log").select("id, action, created_at, details").order("created_at", { ascending: false }).limit(20),
  ]);

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="glass rounded-3xl p-6">
        <h1 className="mb-5 text-2xl">إعدادات المنصة</h1>
        <SettingsForm fee={s?.platform_fee_dzd ?? 500} name={s?.payee_name ?? ""} rip={s?.baridimob_rip ?? ""} ccp={s?.ccp_account ?? ""} />
      </section>
      <section className="glass space-y-3 rounded-3xl p-6">
        <h2 className="text-lg">سجل الإدارة</h2>
        <p className="text-sm text-ink-soft">كل عملية مالية أو إدارية تُسجَّل هنا، ولا يمكن حذفها.</p>
        {(audit ?? []).length === 0 ? (
          <p className="text-ink-soft">لا عمليات بعد.</p>
        ) : (
          <ul className="divide-y divide-white/10 text-sm">
            {((audit ?? []) as Audit[]).map((a) => (
              <li key={a.id} className="flex justify-between gap-3 py-2">
                <span>{ACTIONS[a.action] ?? a.action}</span>
                <span className="text-ink-soft">{fmt.format(new Date(a.created_at))}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="glass space-y-3 rounded-3xl p-6">
        <h2 className="text-lg">مراقبة الأخطاء</h2>
        <p className="text-sm text-ink-soft">أخطاء المستخدمين تُرسل تلقائيًا إلى Sentry. استعمل هذا الزر للتأكد أن الربط يعمل.</p>
        <MonitoringTestForm />
      </section>
    </div>
  );
}
