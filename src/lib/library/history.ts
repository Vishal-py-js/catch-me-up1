import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProgressEntry } from "@/types/library";
import type { MediaType } from "@/types/media";
import { COLUMNS, fromRow, toRow, type HistoryRow } from "./rows";
import type { ProgressInput } from "./schemas";
import { isResumable, parseProgressKey } from "./resume";

const CONFLICT = "user_id,media_type,tmdb_id,season,episode";

export async function saveProgress(supabase: SupabaseClient, userId: string, input: ProgressInput) {
  const { error } = await supabase.from("watch_history").upsert(toRow(userId, input), { onConflict: CONFLICT });
  if (error) throw new Error("Could not save watch progress.");
}

/** Imports local history. Rows that already exist on the server win, so newer cloud progress is never overwritten. */
export async function importProgress(supabase: SupabaseClient, userId: string, inputs: ProgressInput[]) {
  const now = Date.now();
  const rows = inputs.map((i) => toRow(userId, i, now));
  const { error } = await supabase.from("watch_history").upsert(rows, { onConflict: CONFLICT, ignoreDuplicates: true });
  if (error) throw new Error("Could not import watch history.");
}

export async function getContinueWatching(supabase: SupabaseClient, userId: string, limit = 20): Promise<ProgressEntry[]> {
  const { data, error } = await supabase
    .from("watch_history")
    .select(COLUMNS)
    .eq("user_id", userId)
    .eq("completed", false)
    .order("last_watched_at", { ascending: false })
    .limit(60);
  if (error) throw new Error("Could not load continue watching.");
  return (data as HistoryRow[]).map(fromRow).filter(isResumable).slice(0, limit);
}

export async function getHistory(supabase: SupabaseClient, userId: string, limit = 100): Promise<ProgressEntry[]> {
  const { data, error } = await supabase
    .from("watch_history")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("last_watched_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error("Could not load watch history.");
  return (data as HistoryRow[]).map(fromRow);
}

/** Seconds to resume from (0 when there is nothing worth resuming). */
export async function getResumePosition(
  supabase: SupabaseClient,
  userId: string,
  type: MediaType,
  tmdbId: number,
  season: number | null,
  episode: number | null,
): Promise<number> {
  const { data, error } = await supabase
    .from("watch_history")
    .select(COLUMNS)
    .eq("user_id", userId)
    .eq("media_type", type)
    .eq("tmdb_id", tmdbId)
    .eq("season", type === "tv" ? (season ?? 0) : 0)
    .eq("episode", type === "tv" ? (episode ?? 0) : 0)
    .maybeSingle();
  if (error || !data) return 0;
  const entry = fromRow(data as HistoryRow);
  return isResumable(entry) ? Math.floor(entry.position) : 0;
}

export async function deleteHistoryItem(supabase: SupabaseClient, userId: string, key: string) {
  const ref = parseProgressKey(key);
  if (!ref) throw new Error("Invalid history item.");
  const { error } = await supabase
    .from("watch_history")
    .delete()
    .eq("user_id", userId)
    .eq("media_type", ref.mediaType)
    .eq("tmdb_id", ref.tmdbId)
    .eq("season", ref.season ?? 0)
    .eq("episode", ref.episode ?? 0);
  if (error) throw new Error("Could not remove that item.");
}

export async function clearHistory(supabase: SupabaseClient, userId: string) {
  const { error } = await supabase.from("watch_history").delete().eq("user_id", userId);
  if (error) throw new Error("Could not clear watch history.");
}
