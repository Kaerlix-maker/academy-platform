import type { Metadata } from "next";
import { RefreshCw, Users } from "lucide-react";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { regenerateCode } from "./actions";
import { CreateAcademyForm, CreateClassForm } from "./forms";

export const metadata: Metadata = { title: "أكاديميتي" };

const dzd = new Intl.NumberFormat("ar-DZ");

export default async function TeacherHome() {
  const user = await requireTeacher();
  const supabase = await createClient();
  const { data: academy } = await supabase
    .from("academies")
    .select("id, name, description")
    .eq("owner_id", user.id)
    .maybeSingle();

  if (!academy) {
    return (
      <section className="glass rounded-3xl p-6 sm:p-8">
        <h1 className="mb-1 text-2xl font-bold">ابدأ بإنشاء أكاديميتك</h1>
        <p className="mb-6 text-ink-soft">الأكاديمية هي واجهتك أمام طلابك. ستضيف إليها أقسامك بعد ذلك.</p>
        <CreateAcademyForm />
      </section>
    );
  }

  const { data: classes, error } = await supabase
    .from("classes")
    .select("id, name, join_code, monthly_price_dzd, is_archived, created_at, class_members(count)")
    .eq("academy_id", academy.id)
    .order("created_at", { ascending: true });
  if (error) console.error("teacher classes", error.message);

  const active = (classes ?? []).filter((c) => !c.is_archived);

  return (
    <>
      <section className="glass rounded-3xl p-6">
        <h1 className="text-2xl font-bold">{academy.name}</h1>
        {academy.description ? <p className="mt-1 text-ink-soft">{academy.description}</p> : null}
      </section>

      {error ? (
        <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل الأقسام. حدّث الصفحة.</p>
      ) : active.length === 0 ? (
        <p className="glass rounded-2xl p-5 text-ink-soft">لا توجد أقسام بعد. أضف قسمك الأول من الأسفل، ثم أرسل كوده لطلابك.</p>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {active.map((c) => {
            const members = (c.class_members as unknown as { count: number }[])?.[0]?.count ?? 0;
            return (
              <li key={c.id} className="glass flex flex-col gap-4 rounded-3xl p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold">{c.name}</h2>
                    <p className="text-sm text-ink-soft">{dzd.format(c.monthly_price_dzd)} دج شهريًا</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 chip">
                    <Users aria-hidden className="h-4 w-4" /> {dzd.format(members)} طالب
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="ticket px-4 py-2 text-2xl font-bold" aria-label={`كود الانضمام ${c.join_code.split("").join(" ")}`}>
                    {c.join_code.slice(0, 4)}-{c.join_code.slice(4)}
                  </div>
                  <form action={regenerateCode}>
                    <input type="hidden" name="classId" value={c.id} />
                    <button type="submit" className="btn btn-quiet text-sm" title="الكود القديم يتوقف عن العمل">
                      <RefreshCw aria-hidden className="h-4 w-4" /> كود جديد
                    </button>
                  </form>
                </div>
                <p className="text-xs text-ink-soft">يدخل الطالب هذا الكود من حسابه لينضم إلى القسم.</p>
              </li>
            );
          })}
        </ul>
      )}

      <section className="glass rounded-3xl p-6">
        <h2 className="mb-4 text-lg font-semibold">قسم جديد</h2>
        <CreateClassForm />
      </section>
    </>
  );
}
