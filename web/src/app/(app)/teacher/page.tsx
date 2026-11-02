import type { Metadata } from "next";
import Link from "next/link";
import { RefreshCw, Users } from "lucide-react";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ConfirmButton } from "@/components/confirm-button";
import { assignClassTeacher, regenerateCode, regenerateInviteCode, setStaffStatus } from "./actions";
import { CreateAcademyForm, CreateClassForm, JoinSchoolForm } from "./forms";

export const metadata: Metadata = { title: "أكاديميتي" };

const dzd = new Intl.NumberFormat("ar-DZ");

type ClassRow = {
  id: string;
  name: string;
  join_code: string;
  monthly_price_dzd: number;
  is_archived: boolean;
  teacher_id: string;
  teacher: { full_name: string } | null;
  class_members: { status: string }[];
};

type Staff = { teacher_id: string; status: "active" | "removed"; profiles: { full_name: string } | null };

const CLASS_FIELDS =
  "id, name, join_code, monthly_price_dzd, is_archived, teacher_id, teacher:profiles!classes_teacher_id_fkey(full_name), class_members(status)";

function groupCode(code: string) {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : `${code.slice(0, 1)}-${code.slice(1)}`;
}

function ClassCard({ c, staff, ownerId, isOwner }: { c: ClassRow; staff: Staff[]; ownerId: string; isOwner: boolean }) {
  const students = c.class_members.filter((m) => m.status === "active").length;
  const activeStaff = staff.filter((s) => s.status === "active");
  return (
    <li className="glass flex flex-col gap-4 rounded-3xl p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold">{c.name}</h3>
          <p className="text-sm text-ink-soft">
            {dzd.format(c.monthly_price_dzd)} دج شهريًا{c.teacher?.full_name ? ` · ${c.teacher.full_name}` : ""}
          </p>
        </div>
        <span className="chip shrink-0"><Users aria-hidden className="h-4 w-4" /> {dzd.format(students)} طالب</span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="ticket px-4 py-2 text-2xl font-bold" aria-label={`كود الانضمام ${c.join_code.split("").join(" ")}`}>
          {groupCode(c.join_code)}
        </div>
        <form action={regenerateCode}>
          <input type="hidden" name="classId" value={c.id} />
          <button type="submit" className="btn btn-quiet text-sm" title="الكود القديم يتوقف عن العمل">
            <RefreshCw aria-hidden className="h-4 w-4" /> كود جديد
          </button>
        </form>
      </div>

      {isOwner && activeStaff.length > 0 ? (
        <form action={assignClassTeacher} className="flex flex-wrap items-center gap-2 text-sm">
          <input type="hidden" name="classId" value={c.id} />
          <label htmlFor={`t-${c.id}`} className="text-ink-soft">أستاذ القسم</label>
          <select id={`t-${c.id}`} name="teacherId" defaultValue={c.teacher_id} className="field w-auto py-1.5">
            <option value={ownerId}>أنا (صاحب المدرسة)</option>
            {activeStaff.map((s) => (
              <option key={s.teacher_id} value={s.teacher_id}>{s.profiles?.full_name ?? "أستاذ"}</option>
            ))}
          </select>
          <button type="submit" className="btn btn-quiet py-1.5 text-sm">تعيين</button>
        </form>
      ) : null}

      <Link href={`/teacher/classes/${c.id}`} className="btn btn-primary self-start text-sm">الدروس والطلاب</Link>
    </li>
  );
}

export default async function TeacherHome() {
  const user = await requireTeacher();
  const supabase = await createClient();

  const [{ data: academy }, { data: memberships }] = await Promise.all([
    supabase.from("academies").select("id, name, description").eq("owner_id", user.id).maybeSingle(),
    supabase
      .from("academy_teachers")
      .select("academy_id, academies(id, name)")
      .eq("teacher_id", user.id)
      .eq("status", "active"),
  ]);
  const schools = ((memberships ?? []) as unknown as { academy_id: string; academies: { id: string; name: string } | null }[])
    .filter((m) => m.academies)
    .map((m) => m.academies!);

  const [ownClasses, staffRes, inviteRes, schoolClasses, toConfirmRes, feesRes] = await Promise.all([
    academy
      ? supabase.from("classes").select(CLASS_FIELDS).eq("academy_id", academy.id).eq("is_archived", false).order("created_at")
      : Promise.resolve({ data: [] as unknown[], error: null }),
    academy
      ? supabase.from("academy_teachers").select("teacher_id, status, profiles(full_name)").eq("academy_id", academy.id).order("joined_at")
      : Promise.resolve({ data: [] as unknown[], error: null }),
    academy ? supabase.rpc("my_teacher_invite_code") : Promise.resolve({ data: null, error: null }),
    schools.length
      ? supabase
          .from("classes")
          .select(CLASS_FIELDS + ", academy_id")
          .in("academy_id", schools.map((s) => s.id))
          .eq("teacher_id", user.id)
          .eq("is_archived", false)
          .order("created_at")
      : Promise.resolve({ data: [] as unknown[], error: null }),
    academy
      ? supabase.from("payments").select("id", { count: "exact", head: true })
          .eq("teacher_id", user.id).eq("collected_by", "teacher").eq("status", "pending")
      : Promise.resolve({ count: 0 }),
    academy ? supabase.rpc("teacher_fees", { p_teacher: user.id }) : Promise.resolve({ data: null }),
  ]);
  const toConfirm = toConfirmRes.count ?? 0;
  const feesOverdue = Boolean((feesRes.data as { overdue: boolean }[] | null)?.[0]?.overdue);
  const loadError = ownClasses.error || staffRes.error || schoolClasses.error;
  if (loadError) console.error("teacher home", loadError.message);

  const classes = (ownClasses.data ?? []) as unknown as ClassRow[];
  const staff = (staffRes.data ?? []) as unknown as Staff[];
  const activeStaffCount = staff.filter((s) => s.status === "active").length;
  const inviteCode = (inviteRes.data as string | null) ?? null;
  const mySchoolClasses = (schoolClasses.data ?? []) as unknown as (ClassRow & { academy_id: string })[];

  if (!academy && schools.length === 0) {
    return (
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="glass rounded-3xl p-6 sm:p-8">
          <h1 className="mb-1 text-2xl font-semibold">أنشئ أكاديميتك</h1>
          <p className="mb-6 text-ink-soft">لأستاذ مستقل، أو لصاحب مدرسة دعم يريد إضافة أساتذته.</p>
          <CreateAcademyForm />
        </section>
        <section className="glass rounded-3xl p-6 sm:p-8">
          <h2 className="mb-1 text-2xl font-semibold">أو انضم إلى مدرسة</h2>
          <p className="mb-6 text-ink-soft">إذا كنت تدرّس في مدرسة دعم، اطلب كودها من صاحبها.</p>
          <JoinSchoolForm />
        </section>
      </div>
    );
  }

  return (
    <>
      {loadError ? <p role="alert" className="glass rounded-2xl p-4 text-pen">تعذّر تحميل بعض البيانات. حدّث الصفحة.</p> : null}
      {feesOverdue ? (
        <Link href="/teacher/earnings#fees" role="alert" className="glass block rounded-2xl p-4 text-pen">
          عمولة المنصة للشهر الماضي متأخرة. ادفعها لتتمكن من تأكيد دفعات طلابك ←
        </Link>
      ) : null}
      {toConfirm > 0 ? (
        <Link href="/teacher/earnings#confirm" className="glass flex items-center justify-between gap-3 rounded-2xl p-4">
          <span><b>{dzd.format(toConfirm)}</b> {toConfirm === 1 ? "دفعة تنتظر" : "دفعات تنتظر"} تأكيدك</span>
          <span className="btn btn-primary py-1.5 text-sm">راجعها</span>
        </Link>
      ) : null}

      {academy ? (
        <>
          <section className="glass flex flex-wrap items-start justify-between gap-5 rounded-3xl p-6">
            <div>
              <h1 className="text-2xl font-semibold">{academy.name}</h1>
              {academy.description ? <p className="mt-1 text-ink-soft">{academy.description}</p> : null}
              <p className="mt-2 text-sm text-ink-soft">
                {activeStaffCount > 0 ? `مدرسة دعم · ${dzd.format(activeStaffCount + 1)} أساتذة` : "أستاذ مستقل"}
              </p>
            </div>
            {inviteCode ? (
              <div className="space-y-2 rounded-2xl border border-white/10 bg-black/25 p-4">
                <p className="text-sm text-ink-soft">كود دعوة الأساتذة إلى مدرستك</p>
                <div className="flex flex-wrap items-center gap-3">
                  <span dir="ltr" data-testid="invite-code" className="text-xl font-bold tracking-[0.2em]">{groupCode(inviteCode)}</span>
                  <form action={regenerateInviteCode}>
                    <button type="submit" className="btn btn-quiet py-1.5 text-sm" title="الكود القديم يتوقف عن العمل">
                      <RefreshCw aria-hidden className="h-4 w-4" /> كود جديد
                    </button>
                  </form>
                </div>
                <p className="text-xs text-ink-soft">أعطه للأساتذة فقط، لا للطلاب.</p>
              </div>
            ) : null}
          </section>

          {classes.length === 0 ? (
            <p className="glass rounded-2xl p-5 text-ink-soft">لا توجد أقسام بعد. أضف قسمك الأول من الأسفل، ثم أرسل كوده لطلابك.</p>
          ) : (
            <ul className="grid gap-4 lg:grid-cols-2">
              {classes.map((c) => (
                <ClassCard key={c.id} c={c} staff={staff} ownerId={user.id} isOwner />
              ))}
            </ul>
          )}

          <section className="glass rounded-3xl p-6">
            <h2 className="mb-4 text-lg font-semibold">قسم جديد</h2>
            <CreateClassForm />
          </section>

          {staff.length > 0 ? (
            <section className="glass rounded-3xl p-6">
              <h2 className="mb-4 text-lg font-semibold">أساتذة المدرسة</h2>
              <ul className="divide-y divide-white/10">
                {staff.map((s) => (
                  <li key={s.teacher_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <span>
                      {s.profiles?.full_name ?? "أستاذ"}
                      {s.status === "removed" ? <span className="chip ms-2 text-pen">أُخرج</span> : null}
                    </span>
                    <form action={setStaffStatus}>
                      <input type="hidden" name="academyId" value={academy.id} />
                      <input type="hidden" name="teacherId" value={s.teacher_id} />
                      {s.status === "active" ? (
                        <>
                          <input type="hidden" name="status" value="removed" />
                          <ConfirmButton confirmText="نعم، أخرجه" className="py-1.5 text-sm">إخراج من المدرسة</ConfirmButton>
                        </>
                      ) : (
                        <>
                          <input type="hidden" name="status" value="active" />
                          <button type="submit" className="btn btn-quiet py-1.5 text-sm">إعادته</button>
                        </>
                      )}
                    </form>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-ink-soft">الأستاذ المُخرَج يفقد الوصول إلى أقسامه، وتبقى الأقسام عندك لتسندها لغيره.</p>
            </section>
          ) : null}
        </>
      ) : null}

      {schools.map((school) => {
        const mine = mySchoolClasses.filter((c) => c.academy_id === school.id);
        return (
          <section key={school.id} className="space-y-4">
            <div className="glass rounded-3xl p-6">
              <p className="text-sm text-ink-soft">مدرسة أدرّس فيها</p>
              <h2 className="text-xl font-semibold">{school.name}</h2>
            </div>
            {mine.length > 0 ? (
              <ul className="grid gap-4 lg:grid-cols-2">
                {mine.map((c) => (
                  <ClassCard key={c.id} c={c} staff={[]} ownerId="" isOwner={false} />
                ))}
              </ul>
            ) : (
              <p className="glass rounded-2xl p-5 text-ink-soft">لا أقسام لك في هذه المدرسة بعد.</p>
            )}
            <div className="glass rounded-3xl p-6">
              <h3 className="mb-4 font-semibold">قسم جديد في {school.name}</h3>
              <CreateClassForm academyId={school.id} />
            </div>
          </section>
        );
      })}

      <details className="glass rounded-3xl p-6">
        <summary className="cursor-pointer font-semibold">أدرّس أيضًا في مدرسة دعم أخرى</summary>
        <div className="mt-4"><JoinSchoolForm /></div>
      </details>
    </>
  );
}
