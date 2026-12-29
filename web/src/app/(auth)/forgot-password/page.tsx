import type { Metadata } from "next";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = { title: "نسيت كلمة السر" };

const PROBLEMS: Record<string, string> = {
  link: "الرابط منتهي الصلاحية أو استُعمل من قبل. اطلب رابطًا جديدًا.",
  device: "افتح الرابط في نفس الجهاز والمتصفح اللذين طلبته منهما، أو اطلب رابطًا جديدًا من هنا.",
};

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const problem = error === "link" || error === "device" ? PROBLEMS[error] : undefined;
  return <ForgotForm initial={problem ? { error: problem } : null} />;
}
