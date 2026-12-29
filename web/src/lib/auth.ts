import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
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
//
// "signed out", "signed in but no usable account" and "could not check" are
// three different answers. Sending the last two to /login makes a redirect loop,
// because the proxy sends every signed-in user from /login back to /dashboard.
type Session = { status: "signed-out" } | { status: "unavailable" } | { status: "ok"; user: CurrentUser };

const readSession = cache(async (): Promise<Session> => {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();
  // Supabase unreachable: show the error page (with retry), do not sign out.
  if (isAuthRetryableFetchError(claimsError)) throw new Error("auth service unreachable");
  const claims = claimsData?.claims;
  if (!claims?.sub) return { status: "signed-out" };

  const [{ data: profile, error: profileError }, { data: admin, error: adminError }] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, account_type, suspended_at")
      .eq("id", claims.sub)
      .maybeSingle(),
    supabase.from("platform_admins").select("user_id").eq("user_id", claims.sub).maybeSingle(),
  ]);

  const failed = profileError ?? adminError;
  if (failed) throw new Error(`could not load the account: ${failed.code} ${failed.message}`);
  // A suspended account is hidden by RLS, so profile is null here too.
  if (!profile || profile.suspended_at) return { status: "unavailable" };

  return {
    status: "ok",
    user: {
      id: profile.id,
      email: String(claims.email ?? ""),
      fullName: profile.full_name,
      accountType: profile.account_type,
      isAdmin: Boolean(admin),
    },
  };
});

export async function getCurrentUser(): Promise<CurrentUser | null> {
  const session = await readSession();
  return session.status === "ok" ? session.user : null;
}

export async function requireUser(): Promise<CurrentUser> {
  const session = await readSession();
  if (session.status === "unavailable") redirect("/account-unavailable");
  if (session.status === "signed-out") redirect("/login");
  return session.user;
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
