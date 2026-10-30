import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type AccountType = "student" | "teacher" | "parent";

export type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  accountType: AccountType;
  isAdmin: boolean;
};

// Data access layer: the single place that decides who the user is.
// getClaims() verifies the JWT, then the profile is read under RLS.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const claims = claimsData?.claims;
  if (!claims?.sub) return null;

  const [{ data: profile }, { data: admin }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, account_type, suspended_at")
      .eq("id", claims.sub)
      .maybeSingle(),
    supabase.from("platform_admins").select("user_id").eq("user_id", claims.sub).maybeSingle(),
  ]);

  // A suspended account is hidden by RLS, so profile is null here too.
  if (!profile || profile.suspended_at) return null;

  return {
    id: profile.id,
    email: String(claims.email ?? ""),
    fullName: profile.full_name,
    accountType: profile.account_type,
    isAdmin: Boolean(admin),
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireTeacher(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.accountType !== "teacher") redirect("/dashboard");
  return user;
}

export async function requireStudent(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.accountType !== "student") redirect("/dashboard");
  return user;
}

export async function requireParent(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.accountType !== "parent") redirect("/dashboard");
  return user;
}

export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/dashboard");
  return user;
}
