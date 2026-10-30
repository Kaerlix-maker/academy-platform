import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { requireStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Review, type DueCard } from "./review";

export const metadata: Metadata = { title: "مراجعة البطاقات" };
export const dynamic = "force-dynamic";

export default async function CardsPage({ params }: { params: Promise<{ classId: string }> }) {
  await requireStudent();
  const { classId } = await params;
  const supabase = await createClient();
  const { data: access } = await supabase.rpc("my_class_access", { p_class: classId });
  if (access !== "open") notFound();
  const [{ data: cls }, { data: due, error }] = await Promise.all([
    supabase.from("classes").select("name").eq("id", classId).single(),
    supabase.rpc("cards_due", { p_class: classId, p_limit: 30 }),
  ]);
  if (error) console.error("cards_due", error.message);
  const cards = (due ?? []) as DueCard[];
  return (
    <>
      <Link href={`/student/classes/${classId}`} className="inline-flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
        <ChevronRight aria-hidden className="h-4 w-4" /> {cls?.name ?? "القسم"}
      </Link>
      <Review key={cards.map((c) => c.card_id).join()} classId={classId} cards={cards} />
    </>
  );
}
