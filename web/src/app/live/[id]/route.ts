import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { MEETING_URL_RE } from "@/lib/validation";

// Student "join" button: the database records attendance (around the session
// time) and returns the meeting link, then we forward the student to it.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims) return NextResponse.redirect(new URL(`/login?next=/live/${id}`, request.url));
  let { data: url, error } = await supabase.rpc("join_live_session", { p_session: id });
  if (error?.code === "PGRST202") {
    // attendance function not installed yet: still let the student in (RLS decides who sees the session)
    const row = await supabase.from("live_sessions").select("meeting_url").eq("id", id).maybeSingle();
    url = row.data?.meeting_url ?? null;
    error = row.error;
  }
  if (error || typeof url !== "string" || !MEETING_URL_RE.test(url)) return new NextResponse("Not found", { status: 404 });
  const res = NextResponse.redirect(url, 302);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
