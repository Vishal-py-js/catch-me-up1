export type PosterSize = "w185" | "w342" | "w500" | "w780";
export type BackdropSize = "w780" | "w1280" | "original";
export type ProfileSize = "w185" | "h632";
export type StillSize = "w185" | "w300" | "w780";

const BASE = "https://image.tmdb.org/t/p";

export function tmdbImage(
  path: string | null | undefined,
  size: PosterSize | BackdropSize | ProfileSize | StillSize,
): string | null {
  return path ? `${BASE}${size === "original" ? "/original" : `/${size}`}${path}` : null;
}
