import type { MediaType } from "@/types/media";

/** One timed line of dialogue. Times are seconds from the start of the video. */
export interface SubtitleSegment {
  start: number;
  end: number;
  text: string;
}

export interface SubtitleRequest {
  mediaType: MediaType;
  tmdbId: number;
  /** TV only. */
  season: number | null;
  /** TV only. */
  episode: number | null;
  /** ISO 639-1 code, for example "en". */
  language: string;
}

/** Standardized subtitles, whatever the source. This is the only shape the rest of the app sees. */
export interface SubtitleTrack {
  provider: string;
  providerTrackId: string;
  language: string;
  releaseName: string | null;
  /** End time of the last cue; used to check the track matches the video's length. */
  lastCueEnd: number;
  segments: SubtitleSegment[];
  /** Bump when parsing or cleaning changes, so cached tracks and summaries are rebuilt. */
  parserVersion: string;
  /** Identifies exactly which subtitles a summary was built from. Part of the summary cache key. */
  sourceKey: string;
}

/**
 * A source of subtitles. Implementations know nothing about playback providers (such as Vidy),
 * and Catch Me Up knows nothing about implementations: add or replace sources without touching it.
 */
export interface SubtitleProvider {
  readonly id: string;
  /** Returns null when the source has nothing for this title. Throws SubtitleError for operational failures. */
  find(request: SubtitleRequest): Promise<SubtitleTrack | null>;
}
