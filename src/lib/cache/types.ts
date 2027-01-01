import type { SubtitleTrack } from "@/lib/subtitles/types";
import type { SummaryMode } from "@/lib/ai/modes";

export interface TrackKey {
  mediaType: "movie" | "tv";
  tmdbId: number;
  season: number; // 0 for movies
  episode: number; // 0 for movies
  language: string;
  provider: string;
}

export type StoredTrack =
  | { status: "found"; track: SubtitleTrack; fetchedAt: number }
  | { status: "not_found"; fetchedAt: number };

/** Persistent cache of subtitle lookups. Protects the provider's download quota. */
export interface SubtitleStore {
  get(key: TrackKey): Promise<StoredTrack | null>;
  putFound(key: TrackKey, track: SubtitleTrack): Promise<void>;
  putMissing(key: TrackKey): Promise<void>;
}

export interface SummaryKey {
  mediaType: "movie" | "tv";
  tmdbId: number;
  season: number;
  episode: number;
  mode: SummaryMode;
  rangeStartSeconds: number;
  rangeEndSeconds: number;
  subtitleSource: string;
  language: string;
  promptVersion: string;
  model: string;
}

export interface CachedSummary {
  summary: string;
  warnings: string[];
  release: string | null;
  provider: string;
}

export interface SummaryStore {
  get(key: SummaryKey): Promise<CachedSummary | null>;
  put(key: SummaryKey, value: CachedSummary): Promise<void>;
}

export const trackKeyString = (k: TrackKey) =>
  [k.provider, k.mediaType, k.tmdbId, k.season, k.episode, k.language].join("|");

export const summaryKeyString = (k: SummaryKey) =>
  [k.mediaType, k.tmdbId, k.season, k.episode, k.mode, k.rangeStartSeconds, k.rangeEndSeconds, k.subtitleSource, k.language, k.promptVersion, k.model].join("|");
