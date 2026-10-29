import Link from "next/link";
import { Download, FileCheck2, Lock } from "lucide-react";

export type BankRow = {
  id: string;
  kind: "exercise" | "exam";
  chapter: string;
  title: string;
  exam_year: number | null;
  statement_path: string | null;
  solution_path: string | null;
  solution_visible: boolean;
  is_published: boolean;
};

export function groupByChapter(rows: BankRow[]) {
  const groups = new Map<string, BankRow[]>();
  for (const r of rows) {
    const key = r.chapter.trim() || "بدون فصل";
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "بدون فصل" ? 1 : b === "بدون فصل" ? -1 : a.localeCompare(b, "ar")))
    .map(([chapter, items]) => ({
      chapter,
      items: items.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "exercise" ? -1 : 1) || (b.exam_year ?? 0) - (a.exam_year ?? 0) || a.title.localeCompare(b.title, "ar")),
    }));
}

const subtitle = (r: BankRow) => `${r.kind === "exam" ? "موضوع" : "تمرين"}${r.exam_year ? ` · ${r.exam_year}` : ""}`;

export function BankList({ rows, mode }: { rows: BankRow[]; mode: "teacher" | "student" }) {
  return (
    <div className="space-y-4">
      {groupByChapter(rows).map((g) => (
        <div key={g.chapter} className="space-y-2">
          <h3 className="text-sm font-medium text-ink-soft">{g.chapter}</h3>
          <ul className="grid gap-2 md:grid-cols-2">
            {g.items.map((r) =>
              mode === "teacher" ? (
                <li key={r.id}>
                  <Link href={`/teacher/bank/${r.id}`} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 hover:bg-white/5">
                    <span className="min-w-0"><span className="block truncate font-medium">{r.title}</span><span className="block text-xs text-ink-soft">{subtitle(r)}</span></span>
                    <span className="flex shrink-0 gap-2">
                      {r.solution_path ? <span className={`chip ${r.solution_visible ? "text-board-strong" : "text-ink-soft"}`}>{r.solution_visible ? "الحل ظاهر" : "الحل مخفي"}</span> : null}
                      <span className={`chip ${r.is_published ? "text-board-strong" : "text-ink-soft"}`}>{r.is_published ? "منشور" : "مسودة"}</span>
                    </span>
                  </Link>
                </li>
              ) : (
                <li key={r.id} className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
                  <span className="min-w-0"><span className="block truncate font-medium">{r.title}</span><span className="block text-xs text-ink-soft">{subtitle(r)}</span></span>
                  <span className="flex flex-wrap gap-2">
                    <a href={`/student/bank/${r.id}/statement`} className="btn btn-quiet py-1.5 text-sm"><Download aria-hidden className="h-4 w-4" /> النص</a>
                    {r.solution_path ? (
                      r.solution_visible ? (
                        <a href={`/student/bank/${r.id}/solution`} className="btn btn-quiet py-1.5 text-sm"><FileCheck2 aria-hidden className="h-4 w-4" /> الحل</a>
                      ) : (
                        <span className="chip text-ink-soft"><Lock aria-hidden className="h-3.5 w-3.5" /> الحل لاحقًا</span>
                      )
                    ) : null}
                  </span>
                </li>
              ),
            )}
          </ul>
        </div>
      ))}
    </div>
  );
}
