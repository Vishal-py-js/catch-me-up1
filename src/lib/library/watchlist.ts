import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WatchlistItem } from "@/types/library";
import type { MediaType } from "@/types/media";

interface WatchlistRow {
  media_type: MediaType;
  tmdb_id: number;
  title: string;
  poster_path: string | null;
  backdrop_path: string | null;
  added_at: string;
}

export async function getWatchlist(supabase: SupabaseClient, userId: string): Promise<WatchlistItem[]> {
  const { data, error } = await supabase
    .from("watchlist")
    .select("media_type, tmdb_id, title, poster_path, backdrop_path, added_at")
    .eq("user_id", userId)
    .order("added_at", { ascending: false })
    .limit(500);
  if (error) throw new Error("Could not load your watchlist.");
  return (data as WatchlistRow[]).map((r) => ({
    mediaType: r.media_type,
    tmdbId: r.tmdb_id,
    title: r.title,
    posterPath: r.poster_path,
    backdropPath: r.backdrop_path,
    addedAt: Date.parse(r.added_at),
  }));
}

export async function isInWatchlist(supabase: SupabaseClient, userId: string, type: MediaType, tmdbId: number) {
  const { data, error } = await supabase
    .from("watchlist")
    .select("tmdb_id")
    .eq("user_id", userId)
    .eq("media_type", type)
    .eq("tmdb_id", tmdbId)
    .maybeSingle();
  return !error && data !== null;
}

export async function addToWatchlist(
  supabase: SupabaseClient,
  userId: string,
  item: { mediaType: MediaType; tmdbId: number; title: string; posterPath: string | null; backdropPath: string | null },
) {
  const { error } = await supabase.from("watchlist").upsert(
    {
      user_id: userId,
      media_type: item.mediaType,
      tmdb_id: item.tmdbId,
      title: item.title,
      poster_path: item.posterPath,
      backdrop_path: item.backdropPath,
    },
    { onConflict: "user_id,media_type,tmdb_id", ignoreDuplicates: true },
  );
  if (error) throw new Error("Could not add to your watchlist.");
}

export async function removeFromWatchlist(supabase: SupabaseClient, userId: string, type: MediaType, tmdbId: number) {
  const { error } = await supabase
    .from("watchlist")
    .delete()
    .eq("user_id", userId)
    .eq("media_type", type)
    .eq("tmdb_id", tmdbId);
  if (error) throw new Error("Could not remove from your watchlist.");
}
