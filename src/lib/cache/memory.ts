import type { SubtitleTrack } from "@/lib/subtitles/types";
import {
  summaryKeyString,
  trackKeyString,
  type CachedSummary,
  type StoredTrack,
  type SubtitleStore,
  type SummaryKey,
  type SummaryStore,
  type TrackKey,
} from "./types";

/** Bounded insertion-ordered map: the oldest entry is evicted first. */
class Bounded<V> {
  private readonly map = new Map<string, V>();
  constructor(private readonly max: number) {}
  get(key: string) {
    return this.map.get(key);
  }
  set(key: string, value: V) {
    this.map.delete(key);
    this.map.set(key, value);
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value as string);
  }
}

/** Process-local fallback used when Supabase service credentials are not configured (local development). */
export class MemorySubtitleStore implements SubtitleStore {
  private readonly entries = new Bounded<StoredTrack>(100);
  constructor(private readonly now: () => number = Date.now) {}
  async get(key: TrackKey) {
    return this.entries.get(trackKeyString(key)) ?? null;
  }
  async putFound(key: TrackKey, track: SubtitleTrack) {
    this.entries.set(trackKeyString(key), { status: "found", track, fetchedAt: this.now() });
  }
  async putMissing(key: TrackKey) {
    this.entries.set(trackKeyString(key), { status: "not_found", fetchedAt: this.now() });
  }
}

export class MemorySummaryStore implements SummaryStore {
  private readonly entries = new Bounded<CachedSummary>(500);
  async get(key: SummaryKey) {
    return this.entries.get(summaryKeyString(key)) ?? null;
  }
  async put(key: SummaryKey, value: CachedSummary) {
    this.entries.set(summaryKeyString(key), value);
  }
}
