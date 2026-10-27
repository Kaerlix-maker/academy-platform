import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/env";

const PROTECTED_PREFIXES = ["/dashboard", "/teacher", "/student", "/admin"];
const AUTH_PAGES = ["/login", "/signup"];

// Refreshes the Supabase session on every request and performs optimistic
// redirects. Real authorization is enforced by the database (RLS) and by
// every page/action re-checking the user.
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const { url, key } = supabaseEnv();

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // getClaims validates the JWT; do not put code between client creation and this call.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;

  const redirectTo = (target: string) => {
    const dest = request.nextUrl.clone();
    dest.pathname = target;
    dest.search = "";
    if (target === "/login") dest.searchParams.set("next", path);
    const res = NextResponse.redirect(dest);
    for (const c of response.cookies.getAll()) res.cookies.set(c);
    return res;
  };

  if (!signedIn && PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(p + "/"))) {
    return redirectTo("/login");
  }
  if (signedIn && AUTH_PAGES.includes(path)) {
    return redirectTo("/dashboard");
  }
  return response;
}
