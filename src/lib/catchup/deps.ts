import "server-only";
import { llmFromEnv } from "@/lib/ai/client";
import { MemorySubtitleStore, MemorySummaryStore } from "@/lib/cache/memory";
import { SupabaseSubtitleStore, SupabaseSummaryStore } from "@/lib/cache/supabase";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { openSubtitlesFromEnv } from "@/lib/subtitles/providers/opensubtitles";
import { getMovie, getSeasonEpisodes, getTvShow } from "@/lib/tmdb";
import type { CatchUpDeps } from "./service";

const g = globalThis as { __lumenCatchUp?: CatchUpDeps };

/** Video length from TMDB, used only to sanity-check subtitle timing when the player did not report a duration. */
async function resolveDuration(req: { mediaType: "movie" | "tv"; tmdbId: number; season: number | null; episode: number | null }) {
  if (req.mediaType === "movie") {
    const movie = await getMovie(req.tmdbId);
    return movie.runtime ? movie.runtime * 60 : null;
  }
  const episodes = await getSeasonEpisodes(req.tmdbId, req.season ?? 1);
  const runtime = episodes.find((e) => e.episodeNumber === req.episode)?.runtime ?? (await getTvShow(req.tmdbId)).runtime;
  return runtime ? runtime * 60 : null;
}

/**
 * Wires real dependencies once per server instance (and survives dev hot reloads).
 * With the Supabase service key, subtitles and recaps are cached durably and shared across users and
 * instances. Without it, a bounded in-memory cache is used, which is fine for development.
 */
export function getCatchUpDeps(): CatchUpDeps {
  if (!g.__lumenCatchUp) {
    const durable = isAdminConfigured();
    const db = durable ? createAdminClient() : null;
    g.__lumenCatchUp = {
      subtitleProviders: [openSubtitlesFromEnv()],
      subtitleStore: db ? new SupabaseSubtitleStore(db) : new MemorySubtitleStore(),
      summaryStore: db ? new SupabaseSummaryStore(db) : new MemorySummaryStore(),
      llm: llmFromEnv(),
      resolveDuration,
    };
  }
  return g.__lumenCatchUp;
}
