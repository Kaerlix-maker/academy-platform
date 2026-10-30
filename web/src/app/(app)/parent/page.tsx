import type { Metadata } from "next";
import { BookOpenCheck, CalendarCheck, ClipboardCheck, ListChecks, Wallet } from "lucide-react";
import { requireParent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConfirmButton } from "@/components/confirm-button";
import { formatAlgiers } from "@/lib/time";
import { unlinkChild } from "./actions";
import { LinkChildForm } from "./link-form";

export const metadata: Metadata = { title: "أبنائي" };

type Report = {
  student: { id: string; full_name: string };
  classes: {
    class_id: string; class_name: string; academy: string; teacher: string; monthly_price_dzd: number;
    access: "open" | "locked"; paid_this_month: boolean; pending_this_month: boolean;
    lessons_published: number; lessons_viewed: number; last_activity: string | null;
    live: { held: number; attended: number };
    assignments: { title: string; due_at: string | null; max_score: number; submitted: boolean; score: number | null; graded: boolean }[];
    quizzes: { title: string; score: number | null; total: number | null; done: boolean }[];
  }[];
};

type Mastery = { class_id: string; chapter: string; accuracy: number; answered: number };

const dzd = new Intl.NumberFormat("ar-DZ");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

function Bar({ value }: { value: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-white/10" aria-hidden>
      <div className={`h-full ${value >= 70 ? "bg-board" : value >= 40 ? "bg-marker" : "bg-pen"}`} style={{ width: `${value}%` }} />
    </div>
  );
}

export default async function ParentHome() {
  const user = await requireParent();
  const supabase = await createClient();
  const { data: links } = await supabase.rpc("my_parent_links");
  const children = (links ?? []) as { other_id: string; full_name: string }[];
  const reports = await Promise.all(
    children.map(async (c) => {
      const [{ data, error }, { data: mastery }] = await Promise.all([
        supabase.rpc("parent_child_report", { p_student: c.other_id }),
        supabase.rpc("parent_child_mastery", { p_student: c.other_id }),
      ]);
      if (error) console.error("parent report", error.message);
      return data ? { ...(data as Report), mastery: (mastery ?? []) as Mastery[] } : null;
    }),
  );

  return (
    <>
      <section className="glass rounded-3xl p-6">
        <h1 className="mb-1 text-2xl font-bold">مرحبًا {user.fullName}</h1>
        <p className="mb-5 text-ink-soft">تابع حضور أبنائك ودروسهم وعلاماتهم واشتراكاتهم.</p>
        <LinkChildForm />
      </section>

      {children.length === 0 ? (
        <p className="glass rounded-2xl p-5 text-ink-soft">لم تربط حسابك بأي طالب بعد. اطلب من ابنك «رمز المتابعة» من حسابه.</p>
      ) : (
        reports.map((r, i) =>
          !r ? (
            <p key={children[i].other_id} role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل تقرير {children[i].full_name}.</p>
          ) : (
            <section key={r.student.id} className="space-y-4" aria-label={`تقرير ${r.student.full_name}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-semibold">{r.student.full_name}</h2>
                <form action={unlinkChild}>
                  <input type="hidden" name="studentId" value={r.student.id} />
                  <ConfirmButton confirmText="نعم، أوقف المتابعة" className="py-1 text-sm">إيقاف المتابعة</ConfirmButton>
                </form>
              </div>
              {r.classes.length === 0 ? (
                <p className="glass rounded-2xl p-5 text-ink-soft">لم ينضم {r.student.full_name} إلى أي قسم بعد.</p>
              ) : (
                <ul className="grid gap-4 lg:grid-cols-2">
                  {r.classes.map((c) => {
                    const lessons = pct(c.lessons_viewed, c.lessons_published);
                    const live = pct(c.live.attended, c.live.held);
                    const graded = c.assignments.filter((a) => a.graded && a.score !== null);
                    const avg = graded.length ? Math.round(graded.reduce((s, a) => s + (a.score! / a.max_score) * 20, 0) / graded.length * 10) / 10 : null;
                    const late = c.assignments.filter((a) => !a.submitted && a.due_at && new Date(a.due_at) < new Date()).length;
                    return (
                      <li key={c.class_id} className="glass space-y-4 rounded-3xl p-5">
                        <div>
                          <h3 className="text-lg font-semibold">{c.class_name}</h3>
                          <p className="text-sm text-ink-soft">{c.academy} · {c.teacher}</p>
                        </div>

                        <p className={`flex items-center gap-2 rounded-2xl p-3 text-sm ${c.paid_this_month ? "bg-board/10 text-board-strong" : c.pending_this_month ? "bg-marker/10 text-marker" : "bg-pen/10 text-pen"}`}>
                          <Wallet aria-hidden className="h-4 w-4 shrink-0" />
                          {c.paid_this_month ? "اشتراك هذا الشهر مدفوع."
                            : c.pending_this_month ? "دفعة هذا الشهر قيد المراجعة."
                            : `اشتراك هذا الشهر غير مدفوع (${dzd.format(c.monthly_price_dzd)} دج).${c.access === "locked" ? " الدروس مقفلة حتى الدفع." : ""}`}
                        </p>

                        <dl className="grid grid-cols-2 gap-3 text-sm">
                          <div className="space-y-1.5">
                            <dt className="flex items-center gap-1.5 text-ink-soft"><BookOpenCheck aria-hidden className="h-4 w-4" /> الدروس</dt>
                            <dd>{c.lessons_viewed} من {c.lessons_published} ({lessons}%)</dd>
                            <Bar value={lessons} />
                          </div>
                          <div className="space-y-1.5">
                            <dt className="flex items-center gap-1.5 text-ink-soft"><CalendarCheck aria-hidden className="h-4 w-4" /> الحضور المباشر</dt>
                            <dd>{c.live.held ? `${c.live.attended} من ${c.live.held} (${live}%)` : "لا حصص بعد"}</dd>
                            {c.live.held ? <Bar value={live} /> : null}
                          </div>
                          <div className="space-y-1.5">
                            <dt className="flex items-center gap-1.5 text-ink-soft"><ClipboardCheck aria-hidden className="h-4 w-4" /> معدل الواجبات</dt>
                            <dd dir="ltr" className="text-end">{avg === null ? "—" : `${avg} / 20`}</dd>
                            {late ? <p className="text-pen">{late} واجب فات أجله دون تسليم</p> : null}
                          </div>
                          <div className="space-y-1.5">
                            <dt className="flex items-center gap-1.5 text-ink-soft"><ListChecks aria-hidden className="h-4 w-4" /> اختبارات QCM</dt>
                            <dd>{c.quizzes.filter((q) => q.done).length} من {c.quizzes.length} منجزة</dd>
                          </div>
                        </dl>

                        {(() => {
                          const ms = r.mastery.filter((m) => m.class_id === c.class_id);
                          const strong = ms.filter((m) => m.accuracy >= 70);
                          const weak = ms.filter((m) => m.accuracy < 50);
                          if (!strong.length && !weak.length) return null;
                          return (
                            <div className="space-y-2 text-sm">
                              {strong.length ? (
                                <p><span className="text-board-strong">نقاط القوة: </span>{strong.map((m) => `${m.chapter} (${m.accuracy}%)`).join("، ")}</p>
                              ) : null}
                              {weak.length ? (
                                <p><span className="text-pen">يحتاج مراجعة: </span>{weak.map((m) => `${m.chapter} (${m.accuracy}%)`).join("، ")}</p>
                              ) : null}
                            </div>
                          );
                        })()}

                        {c.quizzes.some((q) => q.done) || graded.length ? (
                          <details>
                            <summary className="cursor-pointer text-sm font-medium">التفاصيل</summary>
                            <ul className="mt-2 space-y-1 text-sm">
                              {c.assignments.map((a, k) => (
                                <li key={`a${k}`} className="flex justify-between gap-2">
                                  <span className="truncate">{a.title}</span>
                                  <span dir="ltr" className="shrink-0 text-ink-soft">
                                    {a.graded && a.score !== null ? `${a.score} / ${a.max_score}` : a.submitted ? "سُلِّم" : "لم يُسلَّم"}
                                  </span>
                                </li>
                              ))}
                              {c.quizzes.map((q, k) => (
                                <li key={`q${k}`} className="flex justify-between gap-2">
                                  <span className="truncate">QCM: {q.title}</span>
                                  <span dir="ltr" className="shrink-0 text-ink-soft">{q.done ? `${q.score} / ${q.total}` : "لم يُنجز"}</span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : null}

                        <p className="text-xs text-ink-soft">
                          آخر نشاط: {c.last_activity ? formatAlgiers(c.last_activity) : "لا نشاط بعد"}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          ),
        )
      )}
    </>
  );
}
