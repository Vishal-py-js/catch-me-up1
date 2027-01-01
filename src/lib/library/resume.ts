import type { MediaType } from "@/types/media";

export const MIN_RESUME_SECONDS = 15;
export const FINISHED_RATIO = 0.95;

export function progressKey(type: MediaType, tmdbId: number, season?: number | null, episode?: number | null) {
  return type === "movie" ? `movie:${tmdbId}` : `tv:${tmdbId}:${season ?? 1}:${episode ?? 1}`;
}

export function parseProgressKey(
  key: string,
): { mediaType: MediaType; tmdbId: number; season: number | null; episode: number | null } | null {
  const movie = /^movie:(\d{1,9})$/.exec(key);
  if (movie) return { mediaType: "movie", tmdbId: Number(movie[1]), season: null, episode: null };
  const tv = /^tv:(\d{1,9}):(\d{1,4}):(\d{1,5})$/.exec(key);
  if (tv) return { mediaType: "tv", tmdbId: Number(tv[1]), season: Number(tv[2]), episode: Number(tv[3]) };
  return null;
}

export function isFinished(position: number, duration: number): boolean {
  return duration > 0 && position / duration >= FINISHED_RATIO;
}

export function isResumable(e: { position: number; duration: number; completed?: boolean }): boolean {
  return !e.completed && e.position >= MIN_RESUME_SECONDS && !isFinished(e.position, e.duration);
}
