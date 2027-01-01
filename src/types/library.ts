import type { MediaType } from "./media";

/** A resumable or past playback position. Used for local (signed-out) and Supabase (signed-in) history alike. */
export interface ProgressEntry {
  key: string;
  mediaType: MediaType;
  tmdbId: number;
  season: number | null;
  episode: number | null;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  /** Seconds. */
  position: number;
  /** Seconds. */
  duration: number;
  /** ms since epoch. */
  updatedAt: number;
  completed?: boolean;
}

export interface WatchlistItem {
  mediaType: MediaType;
  tmdbId: number;
  title: string;
  posterPath: string | null;
  backdropPath: string | null;
  addedAt: number;
}
