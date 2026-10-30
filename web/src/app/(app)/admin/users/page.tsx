import type { Metadata } from "next";
import { studentCode } from "@/lib/watermark";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConfirmButton } from "@/components/confirm-button";
import { setSuspended } from "../actions";

export const metadata: Metadata = { title: "الحسابات" };

type U = { id: string; full_name: string; email: string; account_type: "student" | "teacher" | "parent"; is_admin: boolean; suspended_at: string | null; created_at: string };

const dateFmt = new Intl.DateTimeFormat("ar-DZ", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Algiers" });

export default async function AdminUsers({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await requireAdmin();
  const { q = "" } = await searchParams;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_list_users", { p_search: q.slice(0, 100), p_limit: 100 });
  if (error) console.error("admin users", error.message);
  const users = (data ?? []) as U[];

  return (
    <section className="space-y-4">
      <h1 className="text-2xl">الحسابات</h1>
      <form className="flex flex-wrap gap-2" role="search">
        <label htmlFor="q" className="sr-only">ابحث بالاسم أو البريد</label>
        <input id="q" name="q" defaultValue={q} placeholder="ابحث بالاسم أو البريد أو رمز العلامة المائية" className="field max-w-sm" />
        <button type="submit" className="btn btn-quiet">بحث</button>
      </form>
      {error ? <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل الحسابات.</p> : null}
      {users.length === 0 ? (
        <p className="glass rounded-2xl p-5 text-ink-soft">لا نتائج.</p>
      ) : (
        <ul className="glass divide-y divide-white/10 rounded-3xl px-5">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block">
                  {u.full_name}
                  <span className="chip ms-2">{u.account_type === "teacher" ? "أستاذ" : u.account_type === "parent" ? "وليّ" : "طالب"}</span>
                  {u.is_admin ? <span className="chip ms-1 text-board-strong">مدير</span> : null}
                  {u.suspended_at ? <span className="chip ms-1 text-pen">موقوف</span> : null}
                </span>
                <span className="block truncate text-sm text-ink-soft" dir="ltr">{u.email} · <span className="font-mono">{studentCode(u.id)}</span></span>
                <span className="block text-xs text-ink-soft">منذ {dateFmt.format(new Date(u.created_at))}</span>
              </span>
              {u.id !== me.id ? (
                <form action={setSuspended}>
                  <input type="hidden" name="userId" value={u.id} />
                  <input type="hidden" name="suspend" value={u.suspended_at ? "false" : "true"} />
                  {u.suspended_at ? (
                    <button type="submit" className="btn btn-quiet py-1.5 text-sm">رفع الإيقاف</button>
                  ) : (
                    <ConfirmButton confirmText="نعم، أوقفه" className="py-1.5 text-sm">إيقاف الحساب</ConfirmButton>
                  )}
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
