import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { isSupabaseConfigured } from "./config";
import { createClient } from "./server";

export interface CurrentUser {
  id: string;
  email: string | null;
}

/**
 * The signed-in user, verified via the JWT signature (getClaims), or null.
 * Reads cookies, so callers must sit behind <Suspense> or be Server Actions / Route Handlers.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  if (!isSupabaseConfigured()) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims || typeof claims.sub !== "string") return null;
  const sub = claims.sub;
  const email = claims.email;
  return { id: sub, email: typeof email === "string" ? email : null };
});

export async function requireUser(returnTo: string): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  return user;
}
