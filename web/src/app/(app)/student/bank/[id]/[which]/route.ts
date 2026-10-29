import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// Short-lived download link for a bank file. Storage row-level security decides:
// unpaid students, other classes and hidden solutions get a 404.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; which: string }> }) {
  const { id, which } = await params;
  if (!z.uuid().safeParse(id).success || (which !== "statement" && which !== "solution")) {
    return new NextResponse("Not found", { status: 404 });
  }
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims) return NextResponse.redirect(new URL(`/login?next=/student`, request.url));

  const { data: item } = await supabase.from("bank_items").select("class_id, statement_path, solution_path").eq("id", id).maybeSingle();
  const path = which === "statement" ? item?.statement_path : item?.solution_path;
  if (!path) return new NextResponse("Not found", { status: 404 });

  const { data, error } = await supabase.storage.from("bank-files").createSignedUrl(path, 300, { download: true });
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
