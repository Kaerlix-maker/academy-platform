import type { Metadata } from "next";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "إنشاء حساب" };

export default function SignupPage() {
  return <SignupForm />;
}
