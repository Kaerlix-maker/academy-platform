"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { FileUp, Receipt } from "lucide-react";
import {
  createAcademy,
  createAssignment,
  createClass,
  createLesson,
  createLiveSession,
  createQuiz,
  createBankItem,
  updateBankItem,
  recordBankFile,
  setBankFlag,
  createDeck,
  addCards,
  setDeckPublished,
  addQuestion,
  setQuizPublished,
  gradeSubmission,
  joinSchool,
  recordLessonFile,
  recordStaffPayout,
  submitFeeSettlement,
  teacherReviewPayment,
  updateCollection,
  updateAssignment,
  updateLesson,
} from "./actions";
import { Field, FormMessage, SubmitButton, type FormState } from "@/components/form";
import { createClient } from "@/lib/supabase/client";
import { ACCEPT_ATTR, checkFile, storageKey } from "@/lib/media";
import { checkReceipt, compressReceipt, receiptExtension, RECEIPT_ACCEPT } from "@/lib/receipt";
import { groupRip } from "@/lib/period";
import { ReviewDecision } from "@/components/review-form";

function useResetOnSuccess(state: FormState) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.success) ref.current?.reset();
  }, [state]);
  return ref;
}

export function CreateAcademyForm() {
  const [state, action] = useActionState(createAcademy, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <Field label="اسم الأكاديمية أو المدرسة" name="name" required state={state} placeholder="مثال: مدرسة النجاح للدعم" />
      <div className="space-y-1.5">
        <label htmlFor="f-description" className="block text-sm font-medium">وصف قصير (اختياري)</label>
        <textarea id="f-description" name="description" rows={2} className="field" defaultValue={state?.values?.description} />
      </div>
      <SubmitButton pendingText="جارٍ الإنشاء…">أنشئ الأكاديمية</SubmitButton>
    </form>
  );
}

export function JoinSchoolForm() {
  const [state, action] = useActionState(joinSchool, null as FormState);
  const ref = useResetOnSuccess(state);
  const error = state?.fields?.code;
  return (
    <form ref={ref} action={action} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <label htmlFor="school-code" className="block text-sm font-medium">كود المدرسة (من صاحب المدرسة)</label>
      <div className="flex flex-wrap gap-3">
        <input
          id="school-code"
          name="code"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          maxLength={14}
          placeholder="T-XXXXXXXXX"
          defaultValue={state?.values?.code}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "school-code-err" : undefined}
          className="field w-60 text-center font-semibold uppercase tracking-widest"
        />
        <SubmitButton pendingText="جارٍ الانضمام…">انضم إلى المدرسة</SubmitButton>
      </div>
      {error ? <p id="school-code-err" className="text-sm text-pen">{error}</p> : null}
    </form>
  );
}

export function CreateClassForm({ academyId }: { academyId?: string }) {
  // Several of these forms can share the teacher page (own academy + schools).
  const prefix = academyId ? `s${academyId.slice(0, 8)}` : "f";
  const [state, action] = useActionState(createClass, null as FormState);
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={action} className="space-y-4" noValidate>
      {academyId ? <input type="hidden" name="academyId" value={academyId} /> : null}
      <FormMessage state={state} />
      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field idPrefix={prefix} label="اسم القسم" name="name" required state={state} placeholder="مثال: رياضيات 3 ثانوي" />
        <Field
          idPrefix={prefix}
          label="السعر الشهري (دج)"
          name="monthlyPrice"
          type="number"
          inputMode="numeric"
          min={500}
          max={50000}
          step={1}
          dir="ltr"
          required
          state={state}
          hint="500 دج منها للمنصة"
        />
      </div>
      <SubmitButton pendingText="جارٍ الإنشاء…">أضف القسم</SubmitButton>
    </form>
  );
}

export function NewLessonForm({ classId }: { classId: string }) {
  const [state, action] = useActionState(createLesson, null as FormState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" noValidate>
      <input type="hidden" name="classId" value={classId} />
      <div className="min-w-56 flex-1">
        <Field label="عنوان درس جديد" name="title" required state={state} placeholder="مثال: الدوال الأسية" />
      </div>
      <SubmitButton pendingText="جارٍ الإنشاء…">أنشئ الدرس</SubmitButton>
      <div className="w-full"><FormMessage state={state} /></div>
    </form>
  );
}

type Lesson = { id: string; title: string; body: string; video_url: string | null; is_published: boolean };

// Recorded videos are uploaded to the platform; the external link field only
// shows while upload is off, or to let a teacher clear an old link.
export function LessonEditor({ lesson, linkField = true }: { lesson: Lesson; linkField?: boolean }) {
  const [state, action] = useActionState(updateLesson, null as FormState);
  const v = state?.values;
  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="lessonId" value={lesson.id} />
      <FormMessage state={state} />
      <Field label="العنوان" name="title" required state={state} defaultValue={v?.title ?? lesson.title} />
      <div className="space-y-1.5">
        <label htmlFor="f-body" className="block text-sm font-medium">نص الدرس</label>
        <textarea
          id="f-body"
          name="body"
          rows={12}
          className="field leading-8"
          defaultValue={v?.body ?? lesson.body}
          placeholder="اكتب الشرح هنا. اترك سطرًا فارغًا بين الفقرات."
        />
        {state?.fields?.body ? <p className="text-sm text-pen">{state.fields.body}</p> : null}
      </div>
      {linkField ? <Field
        label="رابط فيديو (اختياري)"
        name="videoUrl"
        type="url"
        dir="ltr"
        state={state}
        defaultValue={v?.videoUrl ?? lesson.video_url ?? ""}
        placeholder="https://youtu.be/..."
        hint="YouTube (يُعرض داخل الدرس)، أو Google Drive، أو Vimeo"
      /> : null}
      <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/20 p-4">
        <input type="checkbox" name="publish" defaultChecked={lesson.is_published} className="h-5 w-5 accent-[var(--board)]" />
        <span>
          <span className="block font-medium">منشور للطلاب</span>
          <span className="block text-sm text-ink-soft">أزل العلامة لإبقائه مسودة لا يراها الطلاب.</span>
        </span>
      </label>
      <SubmitButton pendingText="جارٍ الحفظ…">احفظ الدرس</SubmitButton>
    </form>
  );
}

export function FileUploader({ lessonId, classId }: { lessonId: string; classId: string }) {
  const [status, setStatus] = useState<FormState>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const problem = checkFile(file);
    if (problem) {
      setStatus({ error: problem });
      e.target.value = "";
      return;
    }
    setBusy(true);
    setStatus(null);
    const path = storageKey(classId, lessonId, file.name, crypto.randomUUID());
    const { error } = await createClient()
      .storage.from("lesson-files")
      .upload(path, file, { contentType: file.type, upsert: false });
    if (error) {
      setBusy(false);
      setStatus({ error: "تعذّر رفع الملف. تحقق من الإنترنت وأعد المحاولة." });
      return;
    }
    const result = await recordLessonFile({ lessonId, path, fileName: file.name });
    setBusy(false);
    setStatus(result);
    if (input.current) input.current.value = "";
  }

  return (
    <div className="space-y-3">
      <FormMessage state={status} />
      <label className={`btn btn-quiet cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <FileUp aria-hidden className="h-4 w-4" />
        {busy ? "جارٍ الرفع…" : "أضف ملفًا"}
        <input ref={input} type="file" accept={ACCEPT_ATTR} className="sr-only" onChange={onChange} disabled={busy} />
      </label>
      <p className="text-sm text-ink-soft">PDF، صور، Word، PowerPoint، حتى 10 ميغابايت للملف.</p>
    </div>
  );
}

type AssignmentInput = {
  id?: string;
  title: string;
  instructions: string;
  dueLocal: string;
  max_score: number;
  is_published: boolean;
};

function AssignmentFields({ state, a }: { state: FormState; a?: AssignmentInput }) {
  const v = state?.values;
  return (
    <>
      <Field idPrefix="a" label="عنوان الواجب" name="title" required state={state} defaultValue={v?.title ?? a?.title ?? ""} placeholder="مثال: تمارين الصفحة 45" />
      <div className="space-y-1.5">
        <label htmlFor="a-instructions" className="block text-sm font-medium">التعليمات (اختياري)</label>
        <textarea
          id="a-instructions"
          name="instructions"
          rows={4}
          className="field leading-8"
          defaultValue={v?.instructions ?? a?.instructions ?? ""}
          placeholder="ماذا يجب أن يحل الطالب؟"
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          idPrefix="a"
          label="الموعد النهائي (اختياري)"
          name="dueAt"
          type="datetime-local"
          dir="ltr"
          state={state}
          defaultValue={v?.dueAt ?? a?.dueLocal ?? ""}
          hint="بتوقيت الجزائر"
        />
        <Field
          idPrefix="a"
          label="العلامة القصوى"
          name="maxScore"
          type="number"
          inputMode="decimal"
          min={1}
          max={1000}
          step="0.5"
          dir="ltr"
          state={state}
          defaultValue={v?.maxScore ?? String(a?.max_score ?? 20)}
        />
      </div>
      <label className="flex items-center gap-3 rounded-2xl border border-white/10 bg-black/20 p-4">
        <input type="checkbox" name="publish" defaultChecked={a?.is_published ?? false} className="h-5 w-5 accent-[var(--board)]" />
        <span>
          <span className="block font-medium">منشور للطلاب</span>
          <span className="block text-sm text-ink-soft">أزل العلامة لإبقائه مسودة لا يراها الطلاب.</span>
        </span>
      </label>
    </>
  );
}

export function NewAssignmentForm({ classId }: { classId: string }) {
  const [state, action] = useActionState(createAssignment, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="classId" value={classId} />
      <FormMessage state={state} />
      <AssignmentFields state={state} />
      <SubmitButton pendingText="جارٍ الإنشاء…">أنشئ الواجب</SubmitButton>
    </form>
  );
}

export function AssignmentEditor({ assignment }: { assignment: AssignmentInput & { id: string } }) {
  const [state, action] = useActionState(updateAssignment, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="assignmentId" value={assignment.id} />
      <FormMessage state={state} />
      <AssignmentFields state={state} a={assignment} />
      <SubmitButton pendingText="جارٍ الحفظ…">احفظ الواجب</SubmitButton>
    </form>
  );
}

export function GradeForm({ submissionId, maxScore, score, feedback }: {
  submissionId: string;
  maxScore: number;
  score: number | null;
  feedback: string | null;
}) {
  const [state, action] = useActionState(gradeSubmission, null as FormState);
  const sid = submissionId.slice(0, 8);
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="submissionId" value={submissionId} />
      <FormMessage state={state} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-36 space-y-1.5">
          <label htmlFor={`score-${sid}`} className="block text-sm font-medium">العلامة / {maxScore}</label>
          <input
            id={`score-${sid}`}
            name="score"
            type="number"
            inputMode="decimal"
            min={0}
            max={maxScore}
            step="0.25"
            dir="ltr"
            className="field"
            defaultValue={state?.values?.score ?? (score ?? "")}
            aria-invalid={state?.fields?.score ? true : undefined}
          />
        </div>
        <div className="min-w-48 flex-1 space-y-1.5">
          <label htmlFor={`fb-${sid}`} className="block text-sm font-medium">ملاحظة للطالب (اختياري)</label>
          <input id={`fb-${sid}`} name="feedback" className="field" defaultValue={state?.values?.feedback ?? (feedback ?? "")} />
        </div>
        <SubmitButton pendingText="جارٍ الحفظ…">{score === null ? "صحّح" : "عدّل العلامة"}</SubmitButton>
      </div>
      {state?.fields?.score ? <p className="text-sm text-pen">{state.fields.score}</p> : null}
    </form>
  );
}

export function StaffPayoutForm({ staff }: { staff: { id: string; name: string }[] }) {
  const [state, action] = useActionState(recordStaffPayout, null as FormState);
  const ref = useResetOnSuccess(state);
  return (
    <form ref={ref} action={action} className="space-y-3" noValidate>
      <FormMessage state={state} />
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem_1fr_auto] sm:items-end">
        <div className="space-y-1.5">
          <label htmlFor="sp-teacher" className="block text-sm font-medium">الأستاذ</label>
          <select id="sp-teacher" name="teacherId" className="field" defaultValue="">
            <option value="" disabled>اختر…</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {state?.fields?.teacherId ? <p className="text-sm text-pen">{state.fields.teacherId}</p> : null}
        </div>
        <Field idPrefix="sp" label="المبلغ (دج)" name="amount" type="number" inputMode="numeric" min={1} dir="ltr" state={state} />
        <Field idPrefix="sp" label="ملاحظة (اختياري)" name="note" state={state} placeholder="مثال: أجرة أكتوبر" />
        <SubmitButton pendingText="جارٍ التسجيل…">سجّل</SubmitButton>
      </div>
    </form>
  );
}

export function NewLiveSessionForm({ classId }: { classId: string }) {
  const [state, action] = useActionState(createLiveSession, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="classId" value={classId} />
      <FormMessage state={state} />
      <Field idPrefix="live" label="عنوان الحصة" name="title" state={state} required placeholder="مثال: مراجعة الدوال الأسية" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field idPrefix="live" label="الموعد (بتوقيت الجزائر)" name="startsAt" type="datetime-local" state={state} required dir="ltr" />
        <Field idPrefix="live" label="المدة بالدقائق" name="durationMin" type="number" inputMode="numeric" min={10} max={300} state={state}
          defaultValue={state?.values?.durationMin ?? "60"} dir="ltr" />
      </div>
      <Field idPrefix="live" label="رابط الحصة" name="meetingUrl" type="url" state={state} required dir="ltr"
        placeholder="https://meet.google.com/abc-defg-hij"
        hint="أنشئ الحصة في Google Meet أو Jitsi أو Zoom، ثم الصق رابطها هنا." />
      <SubmitButton pendingText="جارٍ الإضافة…">أضف الحصة</SubmitButton>
    </form>
  );
}

export function NewQuizForm({ classId }: { classId: string }) {
  const [state, action] = useActionState(createQuiz, null as FormState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" noValidate>
      <input type="hidden" name="classId" value={classId} />
      <div className="min-w-56 flex-1">
        <Field idPrefix="quiz" label="عنوان اختبار جديد" name="title" required state={state} placeholder="مثال: اختبار الدوال الأسية" />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="quiz-kind" className="block text-sm font-medium">النوع</label>
        <select id="quiz-kind" name="kind" className="field" defaultValue="exam">
          <option value="exam">اختبار بعلامة</option>
          <option value="practice">بنك تدريب (بلا علامة)</option>
        </select>
      </div>
      <SubmitButton pendingText="جارٍ الإنشاء…">أنشئ الاختبار</SubmitButton>
      <div className="w-full"><FormMessage state={state} /></div>
    </form>
  );
}

const CHOICE_LABELS = ["أ", "ب", "ج", "د", "هـ", "و"];

export function QuestionForm({ quizId, chapters = [] }: { quizId: string; chapters?: string[] }) {
  const [state, action] = useActionState(addQuestion, null as FormState);
  const [extra, setExtra] = useState(false);
  const v = state?.success ? undefined : state?.values;
  const count = extra ? 6 : 4;
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="quizId" value={quizId} />
      <FormMessage state={state} />
      <div className="space-y-1.5">
        <label htmlFor="q-prompt" className="block text-sm font-medium">نص السؤال</label>
        <textarea id="q-prompt" name="prompt" rows={3} className="field" defaultValue={v?.prompt}
          aria-invalid={state?.fields?.prompt ? true : undefined} aria-describedby={state?.fields?.prompt ? "q-prompt-err" : undefined} />
        {state?.fields?.prompt ? <p id="q-prompt-err" className="text-sm text-pen">{state.fields.prompt}</p> : null}
      </div>
      <div className="space-y-1.5">
        <label htmlFor="q-chapter" className="block text-sm font-medium">الفصل</label>
        <input id="q-chapter" name="chapter" className="field" list="q-chapters" maxLength={120} placeholder="مثال: الاحتمالات"
          defaultValue={state?.values?.chapter ?? ""} key={state?.values?.chapter ?? ""} />
        <datalist id="q-chapters">{chapters.map((c) => <option key={c} value={c} />)}</datalist>
        <p className="text-xs text-ink-soft">به تعرف المنصة نقاط ضعف كل طالب، وتولّد له تدريبًا على فصوله الضعيفة.</p>
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">الاختيارات: اكتبها، ثم علّم الإجابة الصحيحة</legend>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <input type="radio" name="correct" value={i} id={`q-correct${i}`} defaultChecked={v?.correct === String(i)}
              className="h-5 w-5 shrink-0 accent-[var(--marker)]" aria-label={`الاختيار ${CHOICE_LABELS[i]} هو الصحيح`} />
            <label htmlFor={`q-choice${i}`} className="w-6 shrink-0 text-center text-ink-soft">{CHOICE_LABELS[i]}</label>
            <input id={`q-choice${i}`} name={`choice${i}`} className="field" defaultValue={v?.[`choice${i}`]} maxLength={300} />
          </div>
        ))}
        {state?.fields?.choices ? <p className="text-sm text-pen">{state.fields.choices}</p> : null}
        {state?.fields?.correct ? <p className="text-sm text-pen">{state.fields.correct}</p> : null}
        {!extra ? (
          <button type="button" className="text-sm text-ink-soft underline" onClick={() => setExtra(true)}>+ اختياران إضافيان</button>
        ) : null}
      </fieldset>
      <SubmitButton pendingText="جارٍ الإضافة…">أضف السؤال</SubmitButton>
    </form>
  );
}

export function PublishQuizForm({ quizId, published }: { quizId: string; published: boolean }) {
  const [state, action] = useActionState(setQuizPublished, null as FormState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="quizId" value={quizId} />
      <input type="hidden" name="publish" value={published ? "0" : "1"} />
      <FormMessage state={state} />
      <SubmitButton pendingText="…">{published ? "أخفِ الاختبار عن الطلاب" : "انشر الاختبار للطلاب"}</SubmitButton>
    </form>
  );
}

// ------------------------------------------------------------ exercise bank

type BankInput = { title: string; kind: string; chapter: string; exam_year: number | null };

function BankFields({ state, item, chapters }: { state: FormState; item?: BankInput; chapters: string[] }) {
  const v = state?.values;
  const kind = v?.kind ?? item?.kind ?? "exercise";
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field idPrefix="bank" label="العنوان" name="title" required state={state} defaultValue={v?.title ?? item?.title ?? ""} placeholder="مثال: تمرين 3 حول النهايات" />
        <div className="space-y-1.5">
          <label htmlFor="bank-kind" className="block text-sm font-medium">النوع</label>
          <select id="bank-kind" name="kind" className="field" defaultValue={kind}>
            <option value="exercise">تمرين</option>
            <option value="exam">موضوع امتحان</option>
          </select>
        </div>
        <Field idPrefix="bank" label="الفصل" name="chapter" state={state} defaultValue={v?.chapter ?? item?.chapter ?? ""} list="bank-chapters"
          placeholder="مثال: الدوال الأسية" hint="العناصر تُرتَّب للطلاب حسب الفصل." />
        <Field idPrefix="bank" label="السنة (للمواضيع، اختياري)" name="examYear" inputMode="numeric" dir="ltr" state={state}
          defaultValue={v?.examYear ?? (item?.exam_year ? String(item.exam_year) : "")} placeholder="2023" />
      </div>
      <datalist id="bank-chapters">{chapters.map((c) => <option key={c} value={c} />)}</datalist>
    </>
  );
}

export function NewBankItemForm({ classId, chapters }: { classId: string; chapters: string[] }) {
  const [state, action] = useActionState(createBankItem, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="classId" value={classId} />
      <FormMessage state={state} />
      <BankFields state={state} chapters={chapters} />
      <SubmitButton pendingText="جارٍ الإنشاء…">أضف إلى البنك</SubmitButton>
    </form>
  );
}

export function BankItemEditor({ itemId, item, chapters }: { itemId: string; item: BankInput; chapters: string[] }) {
  const [state, action] = useActionState(updateBankItem, null as FormState);
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="itemId" value={itemId} />
      <FormMessage state={state} />
      <BankFields state={state} item={item} chapters={chapters} />
      <SubmitButton pendingText="جارٍ الحفظ…">احفظ المعلومات</SubmitButton>
    </form>
  );
}

export function BankFileUpload({ itemId, classId, which, hasFile }: { itemId: string; classId: string; which: "statement" | "solution"; hasFile: boolean }) {
  const [status, setStatus] = useState<FormState>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const label = which === "statement" ? "نص التمرين" : "الحل";

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf" || file.size > 10 * 1024 * 1024) {
      setStatus({ error: "الملف يجب أن يكون PDF حتى 10 ميغابايت." });
      e.target.value = "";
      return;
    }
    setBusy(true);
    setStatus(null);
    const { error } = await createClient()
      .storage.from("bank-files")
      .upload(`${classId}/${itemId}/${which}.pdf`, file, { contentType: "application/pdf", upsert: true });
    if (error) {
      setBusy(false);
      setStatus({ error: "تعذّر رفع الملف. تحقق من الإنترنت وأعد المحاولة." });
      return;
    }
    const result = await recordBankFile({ itemId, which });
    setBusy(false);
    setStatus(result);
    if (input.current) input.current.value = "";
  }

  return (
    <div className="space-y-2">
      <FormMessage state={status} />
      <label className={`btn btn-quiet cursor-pointer ${busy ? "pointer-events-none opacity-60" : ""}`}>
        <FileUp aria-hidden className="h-4 w-4" />
        {busy ? "جارٍ الرفع…" : hasFile ? `استبدل ${label}` : `ارفع ${label} (PDF)`}
        <input ref={input} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={onChange} disabled={busy}
          aria-label={`ملف ${label}`} />
      </label>
    </div>
  );
}

export function BankFlagForm({ itemId, flag, on, labels }: { itemId: string; flag: "is_published" | "solution_visible"; on: boolean; labels: [string, string] }) {
  const [state, action] = useActionState(setBankFlag, null as FormState);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="flag" value={flag} />
      <input type="hidden" name="value" value={on ? "0" : "1"} />
      <FormMessage state={state} />
      <SubmitButton pendingText="…">{on ? labels[1] : labels[0]}</SubmitButton>
    </form>
  );
}

// ------------------------------------------------------------ flashcards

export function NewDeckForm({ classId }: { classId: string }) {
  const [state, action] = useActionState(createDeck, null as FormState);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" noValidate>
      <input type="hidden" name="classId" value={classId} />
      <div className="min-w-56 flex-1">
        <Field idPrefix="deck" label="عنوان مجموعة بطاقات جديدة" name="title" required state={state} placeholder="مثال: قوانين الكهرباء" />
      </div>
      <SubmitButton pendingText="جارٍ الإنشاء…">أنشئ المجموعة</SubmitButton>
      <div className="w-full"><FormMessage state={state} /></div>
    </form>
  );
}

export function AddCardsForm({ deckId }: { deckId: string }) {
  const [state, action] = useActionState(addCards, null as FormState);
  const error = state?.fields?.cards;
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="deckId" value={deckId} />
      <FormMessage state={state} />
      <label htmlFor="cards-text" className="block text-sm font-medium">بطاقة في كل سطر: السؤال | الجواب</label>
      <textarea id="cards-text" name="cards" rows={8} className="field font-normal leading-7" dir="auto"
        defaultValue={state?.success ? "" : state?.values?.cards} key={state?.success ?? "form"}
        placeholder={"قانون نيوتن الثاني | F = m × a\nتاريخ اندلاع الثورة التحريرية | 1 نوفمبر 1954\nمشتقة ln(x) | 1/x"}
        aria-invalid={error ? true : undefined} aria-describedby={error ? "cards-text-err" : "cards-text-hint"} />
      {error ? <p id="cards-text-err" className="text-sm text-pen">{error}</p>
        : <p id="cards-text-hint" className="text-xs text-ink-soft">يمكنك النسخ من Excel أو Word: عمود للسؤال وعمود للجواب.</p>}
      <SubmitButton pendingText="جارٍ الإضافة…">أضف البطاقات</SubmitButton>
    </form>
  );
}

export function PublishDeckForm({ deckId, published }: { deckId: string; published: boolean }) {
  const [state, action] = useActionState(setDeckPublished, null as FormState);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="deckId" value={deckId} />
      <input type="hidden" name="publish" value={published ? "0" : "1"} />
      <FormMessage state={state} />
      <SubmitButton pendingText="…">{published ? "أخفِ عن الطلاب" : "انشر للطلاب"}</SubmitButton>
    </form>
  );
}

// ------------------------------------------------------------ collecting payments directly

export function CollectionForm({ initial }: { initial: { direct: boolean; name: string | null; rip: string | null; ccp: string | null } }) {
  const [state, action] = useActionState(updateCollection, null as FormState);
  const v = state?.values;
  const [direct, setDirect] = useState(v ? v.direct === "on" : initial.direct);
  return (
    <form action={action} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <fieldset className="space-y-2">
        <legend className="mb-1 font-medium">أين يدفع طلابك؟</legend>
        <label className="flex items-start gap-3 rounded-2xl border border-white/10 p-3">
          <input type="radio" name="mode" checked={!direct} onChange={() => setDirect(false)} className="mt-1.5" />
          <span><b>للمنصة</b><br /><span className="text-sm text-ink-soft">الإدارة تراجع الإيصالات وتحوّل لك حصتك.</span></span>
        </label>
        <label className="flex items-start gap-3 rounded-2xl border border-white/10 p-3">
          <input type="radio" name="mode" checked={direct} onChange={() => setDirect(true)} className="mt-1.5" />
          <span><b>لي مباشرة</b><br /><span className="text-sm text-ink-soft">يصلك المال فورًا وتؤكد الإيصالات بنفسك، وتدفع للمنصة 500 دج عن كل دفعة مؤكَّدة في بداية الشهر التالي.</span></span>
        </label>
      </fieldset>
      {direct ? <input type="hidden" name="direct" value="on" /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field idPrefix="col" label="اسم صاحب الحساب" name="name" state={state} defaultValue={v?.name ?? initial.name ?? ""} maxLength={100} />
        <Field idPrefix="col" label="رقم RIP (بريدي موب)" name="rip" state={state} defaultValue={v?.rip ?? initial.rip ?? ""} dir="ltr" inputMode="numeric"
          hint="20 رقمًا، يظهر لطلابك عند الدفع." />
        <Field idPrefix="col" label="رقم CCP (اختياري)" name="ccp" state={state} defaultValue={v?.ccp ?? initial.ccp ?? ""} dir="ltr" />
      </div>
      <SubmitButton pendingText="جارٍ الحفظ…">احفظ</SubmitButton>
    </form>
  );
}

export function TeacherReviewForm({ paymentId }: { paymentId: string }) {
  return <ReviewDecision action={teacherReviewPayment} id={paymentId} />;
}

export function FeeSettlementForm({ userId, owed, payee }: {
  userId: string;
  owed: number;
  payee: { name: string | null; rip: string | null; ccp: string | null };
}) {
  const [amount, setAmount] = useState(String(owed));
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<FormState>(null);
  const [busy, setBusy] = useState(false);

  if (!payee.rip) return <p className="text-sm text-ink-soft">لم تُضبط بعد معلومات الدفع للمنصة. تواصل مع الإدارة.</p>;
  if (state?.success) return <FormMessage state={state} />;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const n = Number(amount);
    const fields: Record<string, string> = {};
    if (!Number.isInteger(n) || n <= 0) fields.amount = "أدخل مبلغًا صحيحًا بالدينار.";
    else if (n > owed) fields.amount = "المبلغ أكبر مما عليك للمنصة.";
    if (reference.trim().length < 3) fields.reference = "اكتب رقم العملية كما في الإيصال.";
    const bad = checkReceipt(file);
    if (bad) fields.receipt = bad;
    if (Object.keys(fields).length) return setState({ fields });

    setBusy(true);
    setState(null);
    try {
      const small = await compressReceipt(file!);
      const path = `${userId}/fees-${crypto.randomUUID()}.${receiptExtension(small)}`;
      const { error } = await createClient().storage.from("payment-receipts").upload(path, small, { contentType: small.type });
      if (error) return setState({ error: "تعذّر رفع صورة الإيصال. تحقق من الإنترنت وأعد المحاولة." });
      setState(await submitFeeSettlement({ amount: n, reference, receiptPath: path }));
    } catch {
      setState({ error: "انقطع الاتصال أثناء الإرسال. حدّث الصفحة وتحقق من القائمة قبل أن تعيد الإرسال." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <FormMessage state={state} />
      <div className="space-y-1 rounded-2xl border border-white/10 bg-black/25 p-4">
        <p className="text-sm text-ink-soft">حوّل العمولة عبر BaridiMob إلى حساب المنصة{payee.name ? ` (${payee.name})` : ""}:</p>
        <p dir="ltr" data-testid="platform-rip" className="text-lg font-bold tracking-wider">{groupRip(payee.rip)}</p>
        {payee.ccp ? <p className="text-sm text-ink-soft">أو CCP: <span dir="ltr">{payee.ccp}</span></p> : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="fee-amount" className="block text-sm font-medium">المبلغ (دج)</label>
          <input id="fee-amount" value={amount} onChange={(e) => setAmount(e.target.value)} type="number" min={1} max={owed} inputMode="numeric" dir="ltr" className="field"
            aria-invalid={state?.fields?.amount ? true : undefined} />
          {state?.fields?.amount ? <p className="text-sm text-pen">{state.fields.amount}</p> : null}
        </div>
        <div className="space-y-1.5">
          <label htmlFor="fee-reference" className="block text-sm font-medium">رقم العملية</label>
          <input id="fee-reference" value={reference} onChange={(e) => setReference(e.target.value)} dir="ltr" maxLength={100} className="field"
            aria-invalid={state?.fields?.reference ? true : undefined} />
          {state?.fields?.reference ? <p className="text-sm text-pen">{state.fields.reference}</p> : null}
        </div>
      </div>
      <div className="space-y-1.5">
        <label className="btn btn-quiet cursor-pointer">
          <Receipt aria-hidden className="h-4 w-4" />
          {file ? file.name : "اختر صورة الإيصال"}
          <input type="file" accept={RECEIPT_ACCEPT} className="sr-only" aria-label="صورة إيصال العمولة"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {state?.fields?.receipt ? <p className="text-sm text-pen">{state.fields.receipt}</p> : null}
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "جارٍ الإرسال…" : "أرسل العمولة للمراجعة"}</button>
    </form>
  );
}
