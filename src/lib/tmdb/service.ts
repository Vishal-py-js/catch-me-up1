import { cacheLife } from "next/cache";
import { z } from "zod";
import type {
  Episode,
  Genre,
  MediaDetails,
  MediaSummary,
  MediaType,
  MovieDetails,
  Paged,
  SortKey,
  TvDetails,
} from "@/types/media";
import { tmdbFetch } from "./client";
import {
  normalizeItem,
  normalizeMovieDetails,
  normalizeSeason,
  normalizeTvDetails,
} from "./normalize";
import {
  genreListSchema,
  movieDetailsSchema,
  movieItemSchema,
  pagedSchema,
  seasonSchema,
  tvDetailsSchema,
  tvItemSchema,
} from "./schemas";

/**
 * TMDB service module. All TMDB access in the app goes through here.
 * Every function validates its input, validates TMDB's response, and returns
 * normalized, UI-ready types. Results are cached with `use cache`.
 */

const idSchema = z.number().int().positive();
const pageSchema = z.number().int().min(1).transform((p) => Math.min(p, 500)); // TMDB max page
const typeSchema = z.enum(["movie", "tv"]);

function itemSchemaFor(type: MediaType) {
  return pagedSchema(type === "movie" ? movieItemSchema : tvItemSchema);
}

function toPaged(
  type: MediaType,
  data: z.output<ReturnType<typeof itemSchemaFor>>,
): Paged<MediaSummary> {
  return {
    page: data.page,
    totalPages: Math.min(data.total_pages, 500),
    totalResults: data.total_results,
    results: data.results.map((r) => normalizeItem(type, r as never)),
  };
}

export async function getTrending(
  type: MediaType,
  window: "day" | "week" = "week",
): Promise<MediaSummary[]> {
  "use cache";
  cacheLife("hours");
  typeSchema.parse(type);
  const data = await tmdbFetch(`/trending/${type}/${window}`, itemSchemaFor(type));
  return toPaged(type, data).results;
}

export type Collection = "popular" | "top_rated" | "now_playing" | "on_the_air";

export async function getCollection(
  type: MediaType,
  collection: Collection,
  page = 1,
): Promise<Paged<MediaSummary>> {
  "use cache";
  cacheLife("hours");
  typeSchema.parse(type);
  const valid: Record<MediaType, Collection[]> = {
    movie: ["popular", "top_rated", "now_playing"],
    tv: ["popular", "top_rated", "on_the_air"],
  };
  if (!valid[type].includes(collection)) throw new Error(`Invalid collection ${collection} for ${type}`);
  const data = await tmdbFetch(`/${type}/${collection}`, itemSchemaFor(type), {
    page: pageSchema.parse(page),
  });
  return toPaged(type, data);
}

export async function getGenres(type: MediaType): Promise<Genre[]> {
  "use cache";
  cacheLife("days");
  typeSchema.parse(type);
  const data = await tmdbFetch(`/genre/${type}/list`, genreListSchema);
  return data.genres;
}

export interface DiscoverOptions {
  type: MediaType;
  genre?: number;
  sort?: SortKey;
  page?: number;
}

export async function discover(opts: DiscoverOptions): Promise<Paged<MediaSummary>> {
  "use cache";
  cacheLife("hours");
  const { type } = opts;
  typeSchema.parse(type);
  const sort = opts.sort ?? "popularity";
  const today = new Date().toISOString().slice(0, 10);
  const dateField = type === "movie" ? "primary_release_date" : "first_air_date";
  const sortBy = {
    popularity: "popularity.desc",
    rating: "vote_average.desc",
    newest: `${dateField}.desc`,
  }[sort];
  const data = await tmdbFetch(`/discover/${type}`, itemSchemaFor(type), {
    page: pageSchema.parse(opts.page ?? 1),
    sort_by: sortBy,
    with_genres: opts.genre ? idSchema.parse(opts.genre) : undefined,
    // Avoid unrated one-vote titles dominating "top rated", and unreleased titles in "newest".
    "vote_count.gte": sort === "rating" ? 300 : undefined,
    [`${dateField}.lte`]: sort === "newest" ? today : undefined,
    include_adult: false,
  });
  return toPaged(type, data);
}

export async function searchMedia(
  type: MediaType,
  query: string,
  page = 1,
): Promise<Paged<MediaSummary>> {
  "use cache";
  cacheLife("minutes");
  typeSchema.parse(type);
  const q = z.string().trim().min(1).max(100).parse(query);
  const data = await tmdbFetch(`/search/${type}`, itemSchemaFor(type), {
    query: q,
    page: pageSchema.parse(page),
    include_adult: false,
  });
  return toPaged(type, data);
}

export async function getMovie(id: number): Promise<MovieDetails> {
  "use cache";
  cacheLife("hours");
  const data = await tmdbFetch(`/movie/${idSchema.parse(id)}`, movieDetailsSchema, {
    append_to_response: "credits,similar,recommendations",
  });
  return normalizeMovieDetails(data);
}

export async function getTvShow(id: number): Promise<TvDetails> {
  "use cache";
  cacheLife("hours");
  const data = await tmdbFetch(`/tv/${idSchema.parse(id)}`, tvDetailsSchema, {
    append_to_response: "credits,similar,recommendations",
  });
  return normalizeTvDetails(data);
}

export async function getSeasonEpisodes(tvId: number, season: number): Promise<Episode[]> {
  "use cache";
  cacheLife("hours");
  const data = await tmdbFetch(
    `/tv/${idSchema.parse(tvId)}/season/${z.number().int().min(0).parse(season)}`,
    seasonSchema,
  );
  return normalizeSeason(data);
}

export async function getDetails(type: MediaType, id: number): Promise<MediaDetails> {
  return type === "movie" ? getMovie(id) : getTvShow(id);
}
