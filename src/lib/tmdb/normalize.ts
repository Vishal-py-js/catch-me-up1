import type {
  CastMember,
  Episode,
  Genre,
  MediaSummary,
  MediaType,
  MovieDetails,
  SeasonSummary,
  TvDetails,
} from "@/types/media";
import type { MovieItem, TvItem } from "./schemas";
import type { z } from "zod";
import type { movieDetailsSchema, seasonSchema, tvDetailsSchema } from "./schemas";

function yearOf(date: string | null | undefined): number | null {
  if (!date) return null;
  const y = Number.parseInt(date.slice(0, 4), 10);
  return Number.isFinite(y) ? y : null;
}

function round1(n: number | null | undefined): number | null {
  return typeof n === "number" && n > 0 ? Math.round(n * 10) / 10 : null;
}

export function normalizeMovie(item: MovieItem): MediaSummary {
  return {
    id: item.id,
    mediaType: "movie",
    title: item.title,
    overview: item.overview ?? "",
    posterPath: item.poster_path ?? null,
    backdropPath: item.backdrop_path ?? null,
    releaseDate: item.release_date || null,
    year: yearOf(item.release_date),
    rating: round1(item.vote_average),
    voteCount: item.vote_count ?? 0,
    genreIds: item.genre_ids ?? [],
  };
}

export function normalizeTv(item: TvItem): MediaSummary {
  return {
    id: item.id,
    mediaType: "tv",
    title: item.name,
    overview: item.overview ?? "",
    posterPath: item.poster_path ?? null,
    backdropPath: item.backdrop_path ?? null,
    releaseDate: item.first_air_date || null,
    year: yearOf(item.first_air_date),
    rating: round1(item.vote_average),
    voteCount: item.vote_count ?? 0,
    genreIds: item.genre_ids ?? [],
  };
}

export function normalizeItem(type: MediaType, item: MovieItem | TvItem): MediaSummary {
  return type === "movie" ? normalizeMovie(item as MovieItem) : normalizeTv(item as TvItem);
}

type Credits = z.infer<typeof movieDetailsSchema>["credits"];

function mapCast(credits: Credits): CastMember[] {
  return (credits?.cast ?? [])
    .slice(0, 24)
    .map((c) => ({
      id: c.id,
      name: c.name,
      character: c.character ?? "",
      profilePath: c.profile_path ?? null,
    }));
}

function mapGenres(genres: { id: number; name: string }[]): Genre[] {
  return genres.map((g) => ({ id: g.id, name: g.name }));
}

export function normalizeMovieDetails(d: z.infer<typeof movieDetailsSchema>): MovieDetails {
  return {
    ...normalizeMovie(d),
    mediaType: "movie",
    tagline: d.tagline ?? "",
    genres: mapGenres(d.genres),
    genreIds: d.genres.map((g) => g.id),
    status: d.status ?? null,
    runtime: d.runtime || null,
    cast: mapCast(d.credits),
    credits: (d.credits?.crew ?? []).filter((c) => c.job === "Director").map((c) => c.name),
    similar: (d.similar?.results ?? []).map(normalizeMovie),
    recommended: (d.recommendations?.results ?? []).map(normalizeMovie),
  };
}

export function normalizeTvDetails(d: z.infer<typeof tvDetailsSchema>): TvDetails {
  const seasons: SeasonSummary[] = (d.seasons ?? []).map((s) => ({
    id: s.id,
    seasonNumber: s.season_number,
    name: s.name,
    episodeCount: s.episode_count ?? 0,
    airDate: s.air_date ?? null,
    posterPath: s.poster_path ?? null,
  }));
  return {
    ...normalizeTv(d),
    mediaType: "tv",
    tagline: d.tagline ?? "",
    genres: mapGenres(d.genres),
    genreIds: d.genres.map((g) => g.id),
    status: d.status ?? null,
    runtime: d.episode_run_time?.[0] ?? null,
    cast: mapCast(d.credits),
    credits: (d.created_by ?? []).map((c) => c.name),
    similar: (d.similar?.results ?? []).map(normalizeTv),
    recommended: (d.recommendations?.results ?? []).map(normalizeTv),
    seasons,
    numberOfSeasons: d.number_of_seasons ?? seasons.filter((s) => s.seasonNumber > 0).length,
    numberOfEpisodes: d.number_of_episodes ?? 0,
  };
}

export function normalizeSeason(s: z.infer<typeof seasonSchema>): Episode[] {
  return s.episodes.map((e) => ({
    id: e.id,
    seasonNumber: e.season_number,
    episodeNumber: e.episode_number,
    name: e.name,
    overview: e.overview ?? "",
    airDate: e.air_date || null,
    runtime: e.runtime || null,
    stillPath: e.still_path ?? null,
    rating: round1(e.vote_average),
  }));
}
