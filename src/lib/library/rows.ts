import type { ProgressEntry } from "@/types/library";
import type { MediaType } from "@/types/media";
import type { ProgressInput } from "./schemas";
import { isFinished, progressKey } from "./resume";

export interface HistoryRow {
  media_type: MediaType;
  tmdb_id: number;
  season: number;
  episode: number;
  title: string;
  poster_path: string | null;
  backdrop_path: string | null;
  position_seconds: number;
  duration_seconds: number;
  completed: boolean;
  last_watched_at: string;
}

export const COLUMNS =
  "media_type, tmdb_id, season, episode, title, poster_path, backdrop_path, position_seconds, duration_seconds, completed, last_watched_at";

export function fromRow(r: HistoryRow): ProgressEntry {
  const tv = r.media_type === "tv";
  return {
    key: progressKey(r.media_type, r.tmdb_id, tv ? r.season : null, tv ? r.episode : null),
    mediaType: r.media_type,
    tmdbId: r.tmdb_id,
    season: tv ? r.season : null,
    episode: tv ? r.episode : null,
    title: r.title,
    posterPath: r.poster_path,
    backdropPath: r.backdrop_path,
    position: r.position_seconds,
    duration: r.duration_seconds,
    completed: r.completed,
    updatedAt: Date.parse(r.last_watched_at),
  };
}

export function toRow(userId: string, input: ProgressInput, now = Date.now()) {
  const position = Math.floor(input.position);
  const duration = Math.floor(input.duration);
  // Imports keep the original timestamp, but never one in the future.
  const watchedAt = input.watchedAt ? Math.min(input.watchedAt, now) : now;
  return {
    user_id: userId,
    media_type: input.mediaType,
    tmdb_id: input.tmdbId,
    season: input.mediaType === "tv" ? (input.season ?? 0) : 0,
    episode: input.mediaType === "tv" ? (input.episode ?? 0) : 0,
    title: input.title,
    poster_path: input.posterPath,
    backdrop_path: input.backdropPath,
    position_seconds: position,
    duration_seconds: duration,
    completed: input.completed === true || isFinished(position, duration),
    last_watched_at: new Date(watchedAt).toISOString(),
  };
}

