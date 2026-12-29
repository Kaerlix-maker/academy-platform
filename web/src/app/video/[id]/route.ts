import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { presignGet, videoEnabled } from "@/lib/r2";

// The <video> tag points here. Row-level security decides who may watch
// (class teacher, or a paid student of a published lesson); the answer is a
// redirect to a 3-hour signed R2 link, so a shared link soon stops working.
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!videoEnabled() || !z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims) return NextResponse.redirect(new URL(`/login?next=/video/${id}`, request.url));
  const { data: video } = await supabase.from("lesson_videos").select("object_key, status").eq("id", id).maybeSingle();
  if (!video || video.status !== "ready") return new NextResponse("Not found", { status: 404 });
  const res = NextResponse.redirect(await presignGet(video.object_key), 302);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
