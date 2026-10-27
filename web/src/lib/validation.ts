import { z } from "zod";

// Limits mirror the database CHECK constraints, so users get a clear message
// before the database has to reject anything.

const trimmed = (min: number, max: number, tooShort: string, tooLong: string) =>
  z.string().trim().min(min, tooShort).max(max, tooLong);

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("أدخل بريدًا إلكترونيًا صحيحًا"));

export const passwordSchema = z
  .string()
  .min(8, "كلمة السر يجب أن تكون 8 أحرف على الأقل")
  .max(72, "كلمة السر طويلة جدًا (72 حرفًا كحد أقصى)");

export const signUpSchema = z.object({
  fullName: trimmed(2, 100, "اكتب اسمك الكامل (حرفان على الأقل)", "الاسم طويل جدًا"),
  email: emailSchema,
  password: passwordSchema,
  accountType: z.enum(["student", "teacher"], "اختر نوع الحساب: طالب أو أستاذ"),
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
