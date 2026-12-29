import type { Metadata } from "next";
import { ConfirmForm } from "./confirm-form";

export const metadata: Metadata = { title: "تأكيد الرابط", robots: { index: false } };

// Landing page of the links in our emails (supabase/templates).
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  return <ConfirmForm tokenHash={one(sp.token_hash)} type={one(sp.type)} next={one(sp.next)} />;
}
