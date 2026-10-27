"use server";

import { revalidatePath } from "next/cache";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import { joinCodeSchema } from "@/lib/validation";
import type { FormState } from "@/components/form";

export async function joinClass(_: FormState, formData: FormData): Promise<FormState> {
  await requireStudent();
  const raw = String(formData.get("code") ?? "");
  const parsed = joinCodeSchema.safeParse(raw);
  if (!parsed.success) return { fields: { code: parsed.error.issues[0].message }, values: { code: raw } };

  const supabase = await createClient();
  const { data: classId, error } = await supabase.rpc("join_class", { p_code: parsed.data });
  if (error) return { error: toArabicError(error), values: { code: raw } };
  // The database returns null for a wrong code (and records the attempt).
  if (!classId) return { error: "لا يوجد قسم بهذا الكود. تأكد منه مع أستاذك.", values: { code: raw } };

  revalidatePath("/student");
  return { success: "انضممت إلى القسم." };
}
