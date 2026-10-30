import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, FileText } from "lucide-react";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConfirmButton } from "@/components/confirm-button";
import { deleteBankItem } from "../../actions";
import { BankFileUpload, BankFlagForm, BankItemEditor } from "../../forms";

export const metadata: Metadata = { title: "بنك التمارين" };

export default async function TeacherBankItemPage({ params }: { params: Promise<{ id: string }> }) {
  await requireTeacher();
  const { id } = await params;
  const supabase = await createClient();

  const { data: item } = await supabase
    .from("bank_items")
    .select("id, class_id, kind, chapter, title, exam_year, statement_path, solution_path, solution_visible, is_published, classes(name)")
    .eq("id", id)
    .maybeSingle();
  if (!item) notFound();
  const { data: access } = await supabase.rpc("my_class_access", { p_class: item.class_id });
  if (access !== "teacher") notFound();

  const [{ data: siblings }, { data: qChapters }, signed] = await Promise.all([
    supabase.from("bank_items").select("chapter").eq("class_id", item.class_id),
    supabase.from("quiz_questions").select("chapter").eq("class_id", item.class_id).neq("chapter", ""),
    (async () => {
      const paths = [item.statement_path, item.solution_path].filter(Boolean) as string[];
      if (!paths.length) return new Map<string, string>();
      const { data } = await supabase.storage.from("bank-files").createSignedUrls(paths, 600);
      return new Map((data ?? []).filter((s) => s.path && s.signedUrl).map((s) => [s.path as string, s.signedUrl]));
    })(),
  ]);
  const chapters = [...new Set([...(siblings ?? []), ...(qChapters ?? [])].map((s) => s.chapter as string).filter(Boolean))];
  const className = (item.classes as unknown as { name: string } | null)?.name ?? "القسم";

  const file = (path: string | null, label: string) =>
    path && signed.get(path) ? (
      <a href={signed.get(path) ?? undefined} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 text-sm underline">
        <FileText aria-hidden className="h-4 w-4" /> افتح {label}
      </a>
    ) : (
      <p className="text-sm text-ink-soft">لم يُرفع بعد.</p>
    );

  return (
    <>
      <Link href={`/teacher/classes/${item.class_id}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {className}
      </Link>

      <section className="glass flex flex-wrap items-center justify-between gap-4 rounded-3xl p-6">
        <div>
          <p className="text-sm text-ink-soft">
            {item.kind === "exam" ? "موضوع امتحان" : "تمرين"}{item.chapter ? ` · ${item.chapter}` : ""}{item.exam_year ? ` · ${item.exam_year}` : ""}
          </p>
          <h1 className="text-2xl font-semibold">{item.title}</h1>
        </div>
        <span className={`chip ${item.is_published ? "text-board-strong" : "text-ink-soft"}`}>{item.is_published ? "منشور" : "مسودة"}</span>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
        <section className="glass space-y-6 rounded-3xl p-6">
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">1. نص التمرين</h2>
            {file(item.statement_path, "النص")}
            <BankFileUpload itemId={item.id} classId={item.class_id} which="statement" hasFile={Boolean(item.statement_path)} />
          </div>
          <div className="space-y-3 border-t border-white/10 pt-5">
            <h2 className="text-lg font-semibold">2. الحل (اختياري)</h2>
            {file(item.solution_path, "الحل")}
            <BankFileUpload itemId={item.id} classId={item.class_id} which="solution" hasFile={Boolean(item.solution_path)} />
          </div>
          <details className="border-t border-white/10 pt-5">
            <summary className="cursor-pointer font-medium">تعديل المعلومات</summary>
            <div className="mt-4">
              <BankItemEditor itemId={item.id} chapters={chapters} item={{ title: item.title, kind: item.kind, chapter: item.chapter, exam_year: item.exam_year }} />
            </div>
          </details>
        </section>

        <div className="space-y-5">
          <section className="glass space-y-3 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">3. النشر</h2>
            <p className="text-sm text-ink-soft">{item.is_published ? "طلاب القسم يرون هذا العنصر." : "مخفي عن الطلاب. ارفع النص ثم انشره."}</p>
            <BankFlagForm itemId={item.id} flag="is_published" on={item.is_published} labels={["انشر للطلاب", "أخفِ عن الطلاب"]} />
          </section>
          {item.solution_path ? (
            <section className="glass space-y-3 rounded-3xl p-6">
              <h2 className="text-lg font-semibold">ظهور الحل</h2>
              <p className="text-sm text-ink-soft">
                {item.solution_visible ? "الطلاب يستطيعون تحميل الحل." : "الحل مخفي. أظهره بعد أن يحاول الطلاب حل التمرين."}
              </p>
              <BankFlagForm itemId={item.id} flag="solution_visible" on={item.solution_visible} labels={["أظهر الحل للطلاب", "أخفِ الحل"]} />
            </section>
          ) : null}
          <section className="glass space-y-3 rounded-3xl p-6">
            <h2 className="text-lg font-semibold">حذف</h2>
            <form action={deleteBankItem}>
              <input type="hidden" name="itemId" value={item.id} />
              <input type="hidden" name="classId" value={item.class_id} />
              <ConfirmButton confirmText="نعم، احذفه نهائيًا">احذف من البنك</ConfirmButton>
            </form>
          </section>
        </div>
      </div>
    </>
  );
}
