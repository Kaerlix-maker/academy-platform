import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { signOut } from "../actions";

export const metadata: Metadata = { title: "الحساب غير متاح" };

// Signed in, but the account is suspended or has no profile. It must not be sent
// to /login: the proxy would send it straight back, forever.
export default async function AccountUnavailablePage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <div className="space-y-5 text-center">
      <h1 className="text-2xl font-bold">حسابك غير متاح</h1>
      <p className="text-ink-soft">هذا الحساب موقوف أو لم يكتمل إنشاؤه. راسل إدارة المنصة لحل المشكلة، أو اخرج وادخل بحساب آخر.</p>
      <form action={signOut}><button type="submit" className="btn btn-primary w-full">خروج</button></form>
    </div>
  );
}
