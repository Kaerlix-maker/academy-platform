"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { safeNext } from "@/lib/safe-redirect";
import { createClient } from "@/lib/supabase/server";
import { toArabicError } from "@/lib/errors";
import { reportError } from "@/lib/monitoring";
import { emailSchema, fieldErrors, passwordSchema, signInSchema, signUpSchema } from "@/lib/validation";
import type { FormState } from "@/components/form";

async function siteUrl() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

export async function signUp(_: FormState, formData: FormData): Promise<FormState> {
  const raw = {
    fullName: String(formData.get("fullName") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    accountType: String(formData.get("accountType") ?? ""),
  };
  const values = { fullName: raw.fullName, email: raw.email, accountType: raw.accountType };
  const parsed = signUpSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.fullName, account_type: parsed.data.accountType },
      emailRedirectTo: `${await siteUrl()}/auth/callback?next=/dashboard`,
    },
  });
  if (error) {
    console.error("signUp failed", error.message);
    return { error: toArabicError(error), values };
  }
  // Supabase hides whether the email already exists: it returns a user with
  // no identities. Tell the person what to do in both cases without leaking.
  if (data.session) redirect("/dashboard");
  return {
    success: `أرسلنا رسالة تأكيد إلى ${parsed.data.email}. افتحها واضغط على الرابط لتفعيل حسابك. إذا لم تجدها، تحقق من مجلد الرسائل غير المرغوب فيها (Spam). وإن كان لديك حساب بهذا البريد من قبل، فلن تصلك رسالة: سجّل الدخول أو استرجع كلمة السر.`,
    values: { email: parsed.data.email },
  };
}

export async function signIn(_: FormState, formData: FormData): Promise<FormState> {
  const raw = { email: String(formData.get("email") ?? ""), password: String(formData.get("password") ?? "") };
  const parsed = signInSchema.safeParse(raw);
  if (!parsed.success) return { fields: fieldErrors(parsed.error), values: { email: raw.email } };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    const unconfirmed = error.code === "email_not_confirmed" || /email not confirmed/i.test(error.message);
    return { error: toArabicError(error), values: { email: raw.email, ...(unconfirmed ? { unconfirmed: "1" } : {}) } };
  }
  redirect(safeNext(formData.get("next")));
}

export async function resendConfirmation(_: FormState, formData: FormData): Promise<FormState> {
  const raw = String(formData.get("email") ?? "");
  const parsed = emailSchema.safeParse(raw);
  if (!parsed.success) return { fields: { email: parsed.error.issues[0].message }, values: { email: raw } };

  const supabase = await createClient();
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data,
    options: { emailRedirectTo: `${await siteUrl()}/auth/callback?next=/dashboard` },
  });
  if (error) {
    console.error("resendConfirmation failed", error.message);
    return { error: toArabicError(error), values: { email: raw } };
  }
  // Same answer whether or not the account exists.
  return { success: "إذا كان الحساب ينتظر التأكيد، فستصلك رسالة جديدة خلال دقائق. استعمل آخر رسالة وصلتك." };
}

const LINK_TYPES = ["email", "signup", "recovery", "email_change", "invite", "magiclink"] as const;

// Button of /auth/confirm. The token is used only when the person presses it, so
// mail scanners that open links cannot spend it, and it works on any device.
export async function confirmLink(_: FormState, formData: FormData): Promise<FormState> {
  const token_hash = String(formData.get("tokenHash") ?? "");
  const type = LINK_TYPES.find((t) => t === formData.get("type"));
  const expired = { error: "الرابط منتهي الصلاحية أو استُعمل من قبل." };
  if (!token_hash || !type) return expired;

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ token_hash, type });
  if (error) {
    console.error("confirmLink failed", error.message);
    return { error: toArabicError(error) };
  }
  redirect(type === "recovery" ? "/reset-password" : safeNext(formData.get("next")));
}

export async function requestPasswordReset(_: FormState, formData: FormData): Promise<FormState> {
  const raw = String(formData.get("email") ?? "");
  const parsed = emailSchema.safeParse(raw);
  if (!parsed.success) return { fields: { email: parsed.error.issues[0].message }, values: { email: raw } };

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${await siteUrl()}/auth/callback?next=/reset-password`,
  });
  if (error) {
    console.error("resetPasswordForEmail failed", error.message);
    // These say nothing about whether the account exists, so they can be shown.
    if (error.name === "AuthRetryableFetchError" || /rate limit|security purposes/i.test(error.message)) {
      return { error: toArabicError(error), values: { email: raw } };
    }
    await reportError(error, { runtime: "server", path: "/forgot-password" });
  }
  // Same answer whether or not the account exists, so emails cannot be probed.
  return { success: "إذا كان هذا البريد مسجّلًا، فستصلك رسالة فيها رابط لتغيير كلمة السر خلال دقائق." };
}

export async function updatePassword(_: FormState, formData: FormData): Promise<FormState> {
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) return { fields: { password: parsed.error.issues[0].message } };
  if (password !== confirm) return { fields: { confirm: "كلمتا السر غير متطابقتين" } };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data });
  if (error) return { error: toArabicError(error) };
  redirect("/dashboard");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
