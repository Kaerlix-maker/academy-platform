import { z } from "zod";

// Limits mirror the database CHECK constraints, so users get a clear message
// before the database has to reject anything.

const trimmed = (min: number, max: number, tooShort: string, tooLong: string) =>
  z.string().trim().min(min, tooShort).max(max, tooLong);

export const emailSchema = z
  .string()
  // Arabic keyboards and copy-paste add invisible direction marks
  .transform((s) => s.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").trim().toLowerCase())
  .pipe(z.email("أدخل بريدًا إلكترونيًا صحيحًا"));

export const passwordSchema = z
  .string()
  .min(8, "كلمة السر يجب أن تكون 8 أحرف على الأقل")
  // Supabase counts bytes, and an Arabic letter takes two
  .refine((p) => new TextEncoder().encode(p).length <= 72, "كلمة السر طويلة جدًا (72 حرفًا لاتينيًا أو 36 حرفًا عربيًا كحد أقصى)");

export const signUpSchema = z.object({
  fullName: trimmed(2, 100, "اكتب اسمك الكامل (حرفان على الأقل)", "الاسم طويل جدًا"),
  email: emailSchema,
  password: passwordSchema,
  accountType: z.enum(["student", "teacher", "parent"], "اختر نوع الحساب: طالب أو أستاذ أو وليّ أمر"),
});

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "أدخل كلمة السر"),
});

export const academySchema = z.object({
  name: trimmed(3, 120, "اسم الأكاديمية 3 أحرف على الأقل", "اسم الأكاديمية طويل جدًا"),
  description: z.string().trim().max(2000, "الوصف طويل جدًا").optional().default(""),
});

export const PLATFORM_FEE_DZD = 500;
export const MAX_PRICE_DZD = 50000;

export const classSchema = z.object({
  name: trimmed(2, 120, "اسم القسم حرفان على الأقل", "اسم القسم طويل جدًا"),
  description: z.string().trim().max(2000, "الوصف طويل جدًا").optional().default(""),
  monthlyPrice: z.coerce
    .number("أدخل السعر بالأرقام")
    .int("السعر يجب أن يكون عددًا صحيحًا")
    .min(PLATFORM_FEE_DZD, `أقل سعر هو ${PLATFORM_FEE_DZD} دج`)
    .max(MAX_PRICE_DZD, `أعلى سعر هو ${MAX_PRICE_DZD} دج`),
});

// Join codes: 8 characters from an alphabet without 0/O/1/I. Users may type
// lowercase, spaces or dashes; we normalise before sending.
export const joinCodeSchema = z
  .string()
  .transform((s) => s.toUpperCase().replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^[A-HJ-NP-Z2-9]{8}$/, "الكود يتكون من 8 رموز (حروف لاتينية وأرقام)"));

export type FieldErrors = Record<string, string>;

export function fieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

// Teacher invite codes: "T" + 9 characters from the same unambiguous alphabet.
export const schoolCodeSchema = z
  .string()
  .transform((s) => s.toUpperCase().replace(/[\s-]/g, ""))
  .pipe(z.string().regex(/^T[A-HJ-NP-Z2-9]{9}$/, "كود المدرسة يبدأ بالحرف T ويتكون من 10 رموز"));

export const lessonSchema = z.object({
  title: trimmed(2, 200, "عنوان الدرس حرفان على الأقل", "عنوان الدرس طويل جدًا"),
  body: z.string().max(100000, "نص الدرس طويل جدًا").optional().default(""),
  videoUrl: z
    .string()
    .trim()
    .max(500, "الرابط طويل جدًا")
    .optional()
    .default("")
    .refine(
      (v) => v === "" || /^https:\/\/((www|m)\.)?(youtube\.com|youtu\.be|drive\.google\.com|vimeo\.com)\//.test(v),
      "ضع رابطًا من YouTube أو Google Drive أو Vimeo يبدأ بـ https://",
    ),
  publish: z.boolean().default(false),
});

export const assignmentSchema = z.object({
  title: trimmed(2, 200, "عنوان الواجب حرفان على الأقل", "عنوان الواجب طويل جدًا"),
  instructions: z.string().max(20000, "التعليمات طويلة جدًا").optional().default(""),
  dueAt: z
    .string()
    .optional()
    .default("")
    .refine((v) => v === "" || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v), "اختر تاريخًا وساعة صحيحين"),
  maxScore: z.coerce
    .number("أدخل العلامة القصوى بالأرقام")
    .positive("العلامة القصوى يجب أن تكون أكبر من 0")
    .max(1000, "العلامة القصوى كبيرة جدًا"),
  publish: z.boolean().default(false),
});

export const gradeSchema = z.object({
  score: z.coerce.number("أدخل العلامة بالأرقام").min(0, "العلامة لا تكون سالبة").max(1000, "العلامة كبيرة جدًا"),
  feedback: z.string().trim().max(10000, "الملاحظة طويلة جدًا").optional().default(""),
});

export const answerSchema = z.string().max(50000, "الإجابة طويلة جدًا");

// Live lessons: only meeting hosts teachers actually use (same rule as the database).
export const MEETING_URL_RE =
  /^https:\/\/(meet\.google\.com|meet\.jit\.si|([a-z0-9-]+\.)?zoom\.us|teams\.microsoft\.com|teams\.live\.com)\//;

export const liveSessionSchema = z.object({
  title: trimmed(2, 200, "عنوان الحصة حرفان على الأقل", "عنوان الحصة طويل جدًا"),
  startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "اختر تاريخًا وساعة صحيحين"),
  durationMin: z.coerce
    .number("أدخل المدة بالدقائق")
    .int("أدخل المدة بالدقائق")
    .min(10, "أقل مدة 10 دقائق")
    .max(300, "أطول مدة 5 ساعات"),
  meetingUrl: z
    .string()
    .trim()
    .max(500, "الرابط طويل جدًا")
    .regex(MEETING_URL_RE, "ضع رابط Google Meet أو Jitsi أو Zoom أو Teams يبدأ بـ https://"),
});

// QCM
export const quizTitleSchema = trimmed(2, 200, "عنوان الاختبار حرفان على الأقل", "عنوان الاختبار طويل جدًا");

export const questionSchema = z
  .object({
    prompt: z.string().trim().min(1, "اكتب نص السؤال").max(2000, "السؤال طويل جدًا"),
    chapter: z.string().trim().max(120, "اسم الفصل طويل جدًا").optional().default(""),
    choices: z.array(z.string().trim().max(300, "الاختيار طويل جدًا")),
    // "" (no radio checked) must not become 0
    correct: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number("اختر الإجابة الصحيحة").int("اختر الإجابة الصحيحة")),
  })
  .transform((v, ctx) => {
    // keep the filled choices, and move the "correct" index with them
    const filled = v.choices.map((c, i) => ({ c, i })).filter((x) => x.c.length > 0);
    const correct = filled.findIndex((x) => x.i === v.correct);
    if (filled.length < 2) ctx.addIssue({ code: "custom", path: ["choices"], message: "اكتب اختيارين على الأقل" });
    else if (correct < 0) ctx.addIssue({ code: "custom", path: ["correct"], message: "اختر الإجابة الصحيحة من بين الاختيارات المكتوبة" });
    return { prompt: v.prompt, chapter: v.chapter, choices: filled.map((x) => x.c), correct };
  });

// Exercise bank
export const bankItemSchema = z.object({
  title: trimmed(2, 200, "العنوان حرفان على الأقل", "العنوان طويل جدًا"),
  kind: z.enum(["exercise", "exam"], "اختر النوع"),
  chapter: z.string().trim().max(120, "اسم الفصل طويل جدًا"),
  examYear: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d{4}$/.test(v) && Number(v) >= 1990 && Number(v) <= 2100), "السنة بأربعة أرقام، مثل 2023"),
});
