import { trackKeyString, type SubtitleStore, type TrackKey } from "@/lib/cache/types";
import { SubtitleError } from "./errors";
import type { SubtitleProvider, SubtitleRequest, SubtitleTrack } from "./types";

export interface SubtitleLookupDeps {
  /** Tried in order. Add or replace sources here; nothing else changes. */
  providers: SubtitleProvider[];
  store: SubtitleStore;
  now?: () => number;
  /** How long "no subtitles found" is remembered before looking again. */
  notFoundTtlMs?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const inFlight = new Map<string, Promise<SubtitleTrack | null>>();

export function trackKey(req: SubtitleRequest, provider: string): TrackKey {
  return {
    mediaType: req.mediaType,
    tmdbId: req.tmdbId,
    season: req.mediaType === "tv" ? (req.season ?? 1) : 0,
    episode: req.mediaType === "tv" ? (req.episode ?? 1) : 0,
    language: req.language.toLowerCase(),
    provider,
  };
}

/**
 * Finds subtitles for a title: store first, then each provider in turn, remembering both hits and misses.
 * Returns null only when every provider answered and none had subtitles. If a provider failed
 * (quota, outage) and nothing was found, that failure is thrown instead, because "no subtitles exist" would be a false claim.
 */
export function getSubtitleTrack(req: SubtitleRequest, deps: SubtitleLookupDeps): Promise<SubtitleTrack | null> {
  const flightKey = deps.providers.map((p) => trackKeyString(trackKey(req, p.id))).join(">");
  const existing = inFlight.get(flightKey);
  if (existing) return existing;
  const promise = lookup(req, deps).finally(() => inFlight.delete(flightKey));
  inFlight.set(flightKey, promise);
  return promise;
}

async function lookup(req: SubtitleRequest, deps: SubtitleLookupDeps): Promise<SubtitleTrack | null> {
  const now = deps.now ?? Date.now;
  const ttl = deps.notFoundTtlMs ?? DAY_MS;
  let failure: SubtitleError | null = null;

  for (const provider of deps.providers) {
    const key = trackKey(req, provider.id);

    const stored = await deps.store.get(key).catch(() => null);
    if (stored?.status === "found") return stored.track;
    if (stored?.status === "not_found" && now() - stored.fetchedAt < ttl) continue;

    try {
      const track = await provider.find(req);
      if (track) {
        await deps.store.putFound(key, track).catch(() => undefined); // a failed cache write must not fail the request
        return track;
      }
      await deps.store.putMissing(key).catch(() => undefined);
    } catch (error) {
      if (!(error instanceof SubtitleError)) throw error;
      failure = failure ?? error;
    }
  }
  if (failure) throw failure;
  return null;
}
