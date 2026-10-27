"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireTeacher } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import { academySchema, classSchema, fieldErrors } from "@/lib/validation";
import type { FormState } from "@/components/form";

export async function createAcademy(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireTeacher();
  const raw = { name: String(formData.get("name") ?? ""), description: String(formData.get("description") ?? "") };
  const parsed = academySchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: raw };

  const supabase = await createClient();
  const { error } = await supabase.from("academies").insert({
    owner_id: user.id,
    name: parsed.data.name,
    description: parsed.data.description || null,
  });
  if (error) {
    console.error("createAcademy", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath("/teacher");
  return { success: "أُنشئت أكاديميتك." };
}

export async function createClass(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requireTeacher();
  const raw = {
    name: String(formData.get("name") ?? ""),
    description: String(formData.get("description") ?? ""),
    monthlyPrice: String(formData.get("monthlyPrice") ?? ""),
  };
  const parsed = classSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: raw };

  const supabase = await createClient();
  // RLS guarantees the academy belongs to this teacher.
  const { data: academy } = await supabase.from("academies").select("id").eq("owner_id", user.id).maybeSingle();
  if (!academy) return { error: "أنشئ أكاديميتك أولًا.", values: raw };

  const { error } = await supabase.from("classes").insert({
    academy_id: academy.id,
    name: parsed.data.name,
    description: parsed.data.description || null,
    monthly_price_dzd: parsed.data.monthlyPrice,
  });
  if (error) {
    console.error("createClass", error.code, error.message);
    return { error: toArabicError(error), values: raw };
  }
  revalidatePath("/teacher");
  return { success: `أُنشئ القسم "${parsed.data.name}". شارك كوده مع طلابك.` };
}

export async function regenerateCode(formData: FormData) {
  await requireTeacher();
  const classId = z.uuid().safeParse(formData.get("classId"));
  if (!classId.success) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("regenerate_join_code", { p_class: classId.data });
  if (error) console.error("regenerateCode", error.message);
  revalidatePath("/teacher");
}
