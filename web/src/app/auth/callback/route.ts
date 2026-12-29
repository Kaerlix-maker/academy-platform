import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-redirect";

// Landing point for Supabase's default email links ({{ .ConfirmationURL }}).
// Exchanges the one-time code for a session, then continues to `next`.
// The exchange only works in the browser that asked for the email; our own
// templates use /auth/confirm instead, which works on any device.
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const next = safeNext(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(`${origin}${next}`);
    console.error("exchangeCodeForSession failed", error.message);
    // Supabase gives a code only after it accepted the link, so the email itself is
    // confirmed even when the session cannot be opened in this browser.
    return NextResponse.redirect(`${origin}${next === "/reset-password" ? "/forgot-password?error=device" : "/login?notice=confirmed"}`);
  }
  return NextResponse.redirect(`${origin}${next === "/reset-password" ? "/forgot-password?error=link" : "/login?error=link"}`);
}
