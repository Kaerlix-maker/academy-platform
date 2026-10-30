"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireParent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import type { FormState } from "@/components/form";

export async function linkChild(_: FormState, formData: FormData): Promise<FormState> {
  await requireParent();
  const raw = String(formData.get("code") ?? "");
  const code = raw.replace(/[\s-]/g, "").toUpperCase();
  if (!/^P[A-Z0-9]{9}$/.test(code)) return { fields: { code: "الرمز يبدأ بحرف P ويتكون من 10 خانات. اطلبه من ابنك." }, values: { code: raw } };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("link_child", { p_code: code });
  if (error) {
    console.error("linkChild", error.code, error.message);
    const m = error.message;
    return { error: /too many parents/i.test(m) ? "هذا الطالب مرتبط بعدد كبير من الأولياء." : toArabicError(error), values: { code: raw } };
  }
  if (!data) return { error: "الرمز غير صحيح أو انتهت صلاحيته. اطلب من ابنك رمزًا جديدًا.", values: { code: raw } };
  revalidatePath("/parent");
  return { success: "تمّ الربط. يظهر تقرير ابنك في الأسفل." };
}

export async function unlinkChild(formData: FormData) {
  await requireParent();
  const studentId = z.uuid().safeParse(formData.get("studentId")).data;
  if (!studentId) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("unlink_parent", { p_other: studentId });
  if (error) console.error("unlinkChild", error.message);
  revalidatePath("/parent");
}
