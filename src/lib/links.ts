import type { MediaType } from "@/types/media";

export function detailsHref(type: MediaType, id: number) {
  return `/${type}/${id}`;
}

export function watchHref(type: MediaType, id: number, season?: number, episode?: number) {
  const params = new URLSearchParams({ type });
  if (type === "tv") {
    params.set("s", String(season ?? 1));
    params.set("e", String(episode ?? 1));
  }
  return `/watch/${id}?${params.toString()}`;
}

/** Well-known TMDB genre ids used to build homepage genre collections. */
export const GENRE = { scifi: 878, thriller: 53, comedy: 35, animation: 16 } as const;
