import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "./config";

const PROTECTED_PREFIXES = ["/watchlist", "/history", "/profile"];

function isProtected(pathname: string) {
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/**
 * Refreshes the Supabase session on each request and forwards the refreshed
 * cookies to both Server Components (request) and the browser (response).
 * Signed-out visitors to account pages get a real 307 to /login. Those pages also
 * check the session themselves, so this is a second layer rather than the only one.
 */
export async function updateSession(request: NextRequest) {
  const env = getSupabaseEnv();
  let response = NextResponse.next({ request });
  if (!env) return response;

  const supabase = createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        // Keep CDNs from caching a response that carries a user's session cookies.
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // Verifies the JWT and refreshes it when close to expiry. Do not run code between client creation and this call.
  const { data } = await supabase.auth.getClaims();

  const { pathname, search } = request.nextUrl;
  if (!data?.claims && isProtected(pathname)) {
    const redirect = NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(pathname + search)}`, request.url));
    // Carry over any cookies/headers set while verifying the session.
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    response.headers.forEach((value, key) => {
      if (["cache-control", "expires", "pragma"].includes(key)) redirect.headers.set(key, value);
    });
    return redirect;
  }
  return response;
}
