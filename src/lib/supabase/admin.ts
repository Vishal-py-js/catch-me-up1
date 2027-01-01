import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client. It BYPASSES Row Level Security, so it is only for server-side access to tables that
 * have no client policies (ai_summaries, subtitle_tracks). Never import it from client code or use it with user input as a filter
 * on user-owned tables.
 */
export function isAdminConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase service role is not configured.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
