import "server-only";
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

export const getDisplayName = cache(async (userId: string): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle();
  return (data?.display_name as string | null | undefined) ?? null;
});

export async function updateDisplayName(supabase: SupabaseClient, userId: string, name: string) {
  const { error } = await supabase.from("profiles").upsert({ id: userId, display_name: name }, { onConflict: "id" });
  if (error) throw new Error("Could not update your profile.");
}

export async function getLibraryCounts(supabase: SupabaseClient, userId: string) {
  const [history, watchlist] = await Promise.all([
    supabase.from("watch_history").select("*", { count: "exact", head: true }).eq("user_id", userId),
    supabase.from("watchlist").select("*", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  return { history: history.count ?? 0, watchlist: watchlist.count ?? 0 };
}
