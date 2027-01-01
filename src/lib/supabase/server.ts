import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { getSupabaseEnv } from "./config";

/** Per-request Supabase client for Server Components, Server Actions and Route Handlers. */
export async function createClient() {
  const env = getSupabaseEnv();
  if (!env) throw new Error("Supabase is not configured.");
  // The Supabase client reads the clock (Date.now) to check token expiry. With Cache Components, a clock read that
  // follows request data without real I/O in between is rejected while prerendering, so mark everything after this
  // point as request-time work. It resolves immediately in Route Handlers, Server Actions and real requests.
  await io();
  const cookieStore = await cookies();
  return createServerClient(env.url, env.key, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component, which cannot write cookies. proxy.ts refreshes the session instead.
        }
      },
    },
  });
}
