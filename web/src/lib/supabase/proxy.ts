import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseEnv } from "@/lib/env";
import { safeNext } from "@/lib/safe-redirect";

const PROTECTED_PREFIXES = ["/dashboard", "/teacher", "/student", "/parent", "/discussion", "/admin"];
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
  const { data, error } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);
  const path = request.nextUrl.pathname;

  // Only page visits are redirected. Redirecting a POST would replay a form
  // (Server Action) on a page that does not know it; actions check the user themselves.
  if (request.method !== "GET" && request.method !== "HEAD") return response;
  // Supabase unreachable: we do not know who this is, so let the page show its error.
  if (isAuthRetryableFetchError(error)) return response;

  const redirectTo = (target: string) => {
    const res = NextResponse.redirect(new URL(target, request.nextUrl));
    for (const c of response.cookies.getAll()) res.cookies.set(c);
    return res;
  };

  if (!signedIn && PROTECTED_PREFIXES.some((p) => path === p || path.startsWith(p + "/"))) {
    // Next.js adds _rsc to in-app navigations; it must not end up in the address.
    const query = new URLSearchParams(request.nextUrl.search);
    query.delete("_rsc");
    const back = path + (query.size ? `?${query}` : "");
    return redirectTo(`/login?next=${encodeURIComponent(back)}`);
  }
  if (signedIn && AUTH_PAGES.includes(path)) {
    const next = safeNext(request.nextUrl.searchParams.get("next"));
    return redirectTo(AUTH_PAGES.includes(next.split(/[?#]/)[0]) ? "/dashboard" : next);
  }
  return response;
}
