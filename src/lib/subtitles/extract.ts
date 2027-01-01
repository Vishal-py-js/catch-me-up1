import type { SubtitleSegment } from "./types";

/**
 * SPOILER PROTECTION. Everything the AI may see passes through this file.
 *
 * Subtitle timing is never perfectly aligned with the stream: another cut, frame rate or a
 * constant offset can put the subtitle clock BEHIND the video clock, in which case cues "at or before"
 * the viewer's position would include dialogue the viewer has not reached yet. So the position is
 * pulled back by a safety margin, then rounded DOWN to a cache bucket. Both steps can only
 * remove dialogue, never add it.
 */

export interface SpoilerPolicy {
  /** Fixed margin in seconds. */
  baseMarginSeconds: number;
  /** Extra margin per second of position (covers slow drift such as 25 vs 23.976 fps). */
  driftRatio: number;
  maxMarginSeconds: number;
  /** Cutoffs are floored to this many seconds so repeat requests share a cache entry. */
  bucketSeconds: number;
}

export const DEFAULT_SPOILER_POLICY: SpoilerPolicy = {
  baseMarginSeconds: 15,
  driftRatio: 0.01,
  maxMarginSeconds: 120,
  bucketSeconds: 60,
};

export function safetyMargin(positionSeconds: number, policy = DEFAULT_SPOILER_POLICY): number {
  return Math.min(policy.maxMarginSeconds, policy.baseMarginSeconds + policy.driftRatio * Math.max(0, positionSeconds));
}

/**
 * The latest subtitle time the AI may use for a viewer at `positionSeconds`.
 * Always <= the position, and a multiple of the bucket size.
 */
export function spoilerSafeCutoff(positionSeconds: number, policy = DEFAULT_SPOILER_POLICY): number {
  const position = Number.isFinite(positionSeconds) ? Math.max(0, positionSeconds) : 0;
  const pulledBack = Math.max(0, position - safetyMargin(position, policy));
  return Math.floor(pulledBack / policy.bucketSeconds) * policy.bucketSeconds;
}

/** Cues that START at or before the cutoff. Cues starting later are never returned. */
export function segmentsUpTo(segments: readonly SubtitleSegment[], cutoffSeconds: number): SubtitleSegment[] {
  return segments.filter((s) => s.start <= cutoffSeconds);
}

/** Cues starting in (cutoff - window, cutoff]. */
export function segmentsInWindow(
  segments: readonly SubtitleSegment[],
  cutoffSeconds: number,
  windowSeconds: number,
): SubtitleSegment[] {
  const from = cutoffSeconds - windowSeconds;
  return segments.filter((s) => s.start <= cutoffSeconds && s.start > from);
}

export interface TrackFit {
  ok: boolean;
  /** lastCueEnd / video duration, when known. */
  ratio: number | null;
  reason?: "subtitles_too_long" | "subtitles_too_short";
}

/**
 * Sanity-checks that a subtitle file belongs to this cut of the video. A file that ends long after the
 * video, or covers far less of it, is for a different version, so its timestamps cannot be trusted
 * for spoiler protection.
 */
export function assessTrackFit(lastCueEnd: number, durationSeconds: number | null | undefined): TrackFit {
  if (!durationSeconds || durationSeconds <= 0 || !Number.isFinite(durationSeconds)) return { ok: true, ratio: null };
  const ratio = lastCueEnd / durationSeconds;
  if (ratio > 1.03) return { ok: false, ratio, reason: "subtitles_too_long" };
  if (ratio < 0.6) return { ok: false, ratio, reason: "subtitles_too_short" };
  return { ok: true, ratio };
}
