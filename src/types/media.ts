export type MediaType = "movie" | "tv";

export interface MediaSummary {
  id: number; // TMDB id
  mediaType: MediaType;
  title: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  year: number | null;
  rating: number | null; // 0-10, one decimal
  voteCount: number;
  genreIds: number[];
}

export interface Genre {
  id: number;
  name: string;
}

export interface CastMember {
  id: number;
  name: string;
  character: string;
  profilePath: string | null;
}

export interface SeasonSummary {
  id: number;
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
  posterPath: string | null;
}

export interface Episode {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  name: string;
  overview: string;
  airDate: string | null;
  runtime: number | null;
  stillPath: string | null;
  rating: number | null;
}

interface DetailsBase extends MediaSummary {
  tagline: string;
  genres: Genre[];
  status: string | null;
  runtime: number | null; // minutes (movie runtime, or typical episode runtime)
  cast: CastMember[];
  credits: string[]; // directors (movie) or creators (tv)
  similar: MediaSummary[];
  recommended: MediaSummary[];
}

export interface MovieDetails extends DetailsBase {
  mediaType: "movie";
}

export interface TvDetails extends DetailsBase {
  mediaType: "tv";
  seasons: SeasonSummary[];
  numberOfSeasons: number;
  numberOfEpisodes: number;
}

export type MediaDetails = MovieDetails | TvDetails;

export interface Paged<T> {
  page: number;
  totalPages: number;
  totalResults: number;
  results: T[];
}

export type SortKey = "popularity" | "rating" | "newest";
