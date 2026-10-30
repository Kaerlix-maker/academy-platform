import type { Metadata } from "next";
import Link from "next/link";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { JoinForm } from "./join-form";
import { ParentCodeForm } from "./parent-access";
import { removeParent } from "./actions";
import { ConfirmButton } from "@/components/confirm-button";

export const metadata: Metadata = { title: "أقسامي" };

const dzd = new Intl.NumberFormat("ar-DZ");

type Row = {
  status: "active" | "removed";
  classes: {
    id: string;
    name: string;
    monthly_price_dzd: number;
    academies: { name: string } | null;
    teacher: { full_name: string } | null;
  } | null;
};

export default async function StudentHome() {
  const user = await requireStudent();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("class_members")
    .select(
      "status, classes(id, name, monthly_price_dzd, academies(name), teacher:profiles!classes_teacher_id_fkey(full_name))",
    )
    .eq("student_id", user.id)
    .eq("status", "active")
    .order("joined_at", { ascending: false });
  if (error) console.error("student classes", error.message);
  const rows = ((data ?? []) as unknown as Row[]).filter((r) => r.classes);
  const [{ data: parents }, cardCounts] = await Promise.all([
    supabase.rpc("my_parent_links"),
    // cards to review today, per class (shown as a badge)
    Promise.all(rows.map(async ({ classes: c }) => {
      const { data } = await supabase.rpc("cards_summary", { p_class: c!.id });
      const d = data as { due: number; new: number } | null;
      return [c!.id, d ? d.due + d.new : 0] as const;
    })).then((x) => new Map(x)),
  ]);

  return (
    <>
      <section className="glass rounded-3xl p-6">
        <h1 className="mb-1 text-2xl font-bold">مرحبًا {user.fullName}</h1>
        <p className="mb-5 text-ink-soft">انضم إلى قسم بالكود الذي أعطاك إياه أستاذك.</p>
        <JoinForm />
      </section>

      {error ? (
        <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل أقسامك. حدّث الصفحة.</p>
      ) : rows.length === 0 ? (
        <p className="glass rounded-2xl p-5 text-ink-soft">لم تنضم إلى أي قسم بعد.</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {rows.map(({ classes: c }) => (
            <li key={c!.id}>
              <Link href={`/student/classes/${c!.id}`} className="glass block rounded-3xl p-5 transition-colors hover:bg-white/10">
              <h2 className="text-lg font-semibold">{c!.name}</h2>
              <p className="text-sm text-ink-soft">
                {c!.academies?.name}
                {c!.teacher?.full_name ? ` · ${c!.teacher.full_name}` : ""}
              </p>
              <p className="mt-3 flex items-center justify-between gap-2 text-sm">
                <span>{dzd.format(c!.monthly_price_dzd)} دج شهريًا</span>
                {cardCounts.get(c!.id) ? <span className="chip text-board-strong">🧠 {cardCounts.get(c!.id)} بطاقة اليوم</span> : null}
              </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <section className="glass space-y-4 rounded-3xl p-6">
        <h2 className="text-lg font-semibold">متابعة الوليّ</h2>
        <p className="text-sm text-ink-soft">
          يستطيع وليّك متابعة حضورك ودروسك وعلاماتك واشتراكك من حسابه، ولا يرى شيئًا عن زملائك.
        </p>
        {((parents ?? []) as { other_id: string; full_name: string }[]).length > 0 ? (
          <ul className="divide-y divide-white/10">
            {((parents ?? []) as { other_id: string; full_name: string }[]).map((p) => (
              <li key={p.other_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>{p.full_name}</span>
                <form action={removeParent}>
                  <input type="hidden" name="parentId" value={p.other_id} />
                  <ConfirmButton confirmText="نعم، أوقف المتابعة" className="py-1 text-sm">إيقاف المتابعة</ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
        ) : null}
        <ParentCodeForm />
      </section>
    </>
  );
}
