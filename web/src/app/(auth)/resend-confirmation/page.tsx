import type { Metadata } from "next";
import Link from "next/link";
import { ResendForm } from "../resend-form";

export const metadata: Metadata = { title: "تأكيد البريد" };

export default function ResendConfirmationPage() {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">رسالة تأكيد جديدة</h1>
      <p className="text-sm text-ink-soft">أدخل البريد الذي سجّلت به، وسنرسل لك رابط تأكيد جديدًا.</p>
      <ResendForm />
      <Link href="/login" className="block text-center text-sm text-board-strong underline-offset-4 hover:underline">العودة إلى تسجيل الدخول</Link>
    </div>
  );
}
