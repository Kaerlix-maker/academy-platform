import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "كلمة سر جديدة" };

// Reached from the password-reset email, which created a session. Without one the
// form could only fail after the person has typed a new password.
export default async function ResetPasswordPage() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) redirect("/forgot-password?error=link");
  return <ResetForm />;
}
