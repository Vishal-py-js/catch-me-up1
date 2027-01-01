import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SubtitleSegment, SubtitleTrack } from "@/lib/subtitles/types";
import type { CachedSummary, StoredTrack, SubtitleStore, SummaryKey, SummaryStore, TrackKey } from "./types";

type Triple = [number, number, string];

const toTriples = (segments: SubtitleSegment[]): Triple[] =>
  segments.map((s) => [Math.round(s.start * 1000), Math.round(s.end * 1000), s.text]);

function fromTriples(raw: unknown): SubtitleSegment[] | null {
  if (!Array.isArray(raw)) return null;
  const out: SubtitleSegment[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || typeof row[0] !== "number" || typeof row[1] !== "number" || typeof row[2] !== "string") return null;
    out.push({ start: row[0] / 1000, end: row[1] / 1000, text: row[2] });
  }
  return out;
}

const trackFilter = (k: TrackKey) => ({
  media_type: k.mediaType,
  tmdb_id: k.tmdbId,
  season: k.season,
  episode: k.episode,
  language: k.language,
  provider: k.provider,
});

export class SupabaseSubtitleStore implements SubtitleStore {
  constructor(private readonly db: SupabaseClient) {}

  async get(key: TrackKey): Promise<StoredTrack | null> {
    const { data, error } = await this.db.from("subtitle_tracks").select("*").match(trackFilter(key)).maybeSingle();
    if (error || !data) return null;
    const fetchedAt = Date.parse(data.fetched_at);
    if (data.status === "not_found") return { status: "not_found", fetchedAt };
    const segments = fromTriples(data.segments);
    if (!segments || segments.length === 0) return null; // corrupt row: treat as a miss and refetch
    const track: SubtitleTrack = {
      provider: key.provider,
      providerTrackId: data.provider_track_id,
      language: key.language,
      releaseName: data.release_name,
      lastCueEnd: segments[segments.length - 1].end,
      segments,
      parserVersion: data.parser_version,
      sourceKey: `${key.provider}:${data.provider_track_id}:${data.parser_version}`,
    };
    return { status: "found", track, fetchedAt };
  }

  async putFound(key: TrackKey, track: SubtitleTrack) {
    const { error } = await this.db.from("subtitle_tracks").upsert(
      {
        ...trackFilter(key),
        status: "found",
        provider_track_id: track.providerTrackId,
        release_name: track.releaseName?.slice(0, 300) ?? null,
        last_cue_end_seconds: Math.ceil(track.lastCueEnd),
        parser_version: track.parserVersion,
        segments: toTriples(track.segments),
        fetched_at: new Date().toISOString(),
      },
      { onConflict: "media_type,tmdb_id,season,episode,language,provider" },
    );
    if (error) throw new Error("Could not store subtitles.");
  }

  async putMissing(key: TrackKey) {
    const { error } = await this.db.from("subtitle_tracks").upsert(
      {
        ...trackFilter(key),
        status: "not_found",
        provider_track_id: null,
        release_name: null,
        last_cue_end_seconds: null,
        parser_version: null,
        segments: null,
        fetched_at: new Date().toISOString(),
      },
      { onConflict: "media_type,tmdb_id,season,episode,language,provider" },
    );
    if (error) throw new Error("Could not store subtitle lookup.");
  }
}

const summaryFilter = (k: SummaryKey) => ({
  media_type: k.mediaType,
  tmdb_id: k.tmdbId,
  season: k.season,
  episode: k.episode,
  mode: k.mode,
  range_start_seconds: k.rangeStartSeconds,
  range_end_seconds: k.rangeEndSeconds,
  subtitle_source: k.subtitleSource,
  language: k.language,
  prompt_version: k.promptVersion,
  model: k.model,
});

export class SupabaseSummaryStore implements SummaryStore {
  constructor(private readonly db: SupabaseClient) {}

  async get(key: SummaryKey): Promise<CachedSummary | null> {
    const { data, error } = await this.db.from("ai_summaries").select("content").match(summaryFilter(key)).maybeSingle();
    if (error || !data) return null;
    try {
      const v = JSON.parse(data.content) as Partial<CachedSummary>;
      if (typeof v.summary !== "string") return null;
      return {
        summary: v.summary,
        warnings: Array.isArray(v.warnings) ? v.warnings.filter((w): w is string => typeof w === "string") : [],
        release: typeof v.release === "string" ? v.release : null,
        provider: typeof v.provider === "string" ? v.provider : "unknown",
      };
    } catch {
      return null;
    }
  }

  async put(key: SummaryKey, value: CachedSummary) {
    const { error } = await this.db
      .from("ai_summaries")
      .upsert({ ...summaryFilter(key), content: JSON.stringify(value) }, {
        onConflict: "media_type,tmdb_id,season,episode,mode,range_start_seconds,range_end_seconds,subtitle_source,language,prompt_version,model",
        ignoreDuplicates: true,
      });
    if (error) throw new Error("Could not store summary.");
  }
}
