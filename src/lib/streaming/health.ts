import type { ProviderMessage } from "./types";

/**
 * Pure health model for one mounted provider player. The React layer feeds it messages and
 * asks `checkHealth` once a second. Cross-origin iframes cannot be inspected, so health is
 * inferred from what the player tells us (and from silence).
 */

export interface FailoverConfig {
  /** iframe `load` event must fire within this time of mounting. */
  loadTimeoutMs: number;
  /** After load, at least one valid message must arrive within this time (only when autoplay is expected). */
  silenceTimeoutMs: number;
  /** While playing, the position must advance at least this often. */
  stallTimeoutMs: number;
  /** A provider-reported buffering state may last at most this long. */
  bufferingTimeoutMs: number;
}

export const DEFAULT_FAILOVER_CONFIG: FailoverConfig = {
  loadTimeoutMs: 10_000,
  silenceTimeoutMs: 8_000,
  stallTimeoutMs: 12_000,
  bufferingTimeoutMs: 10_000,
};

export type FailReason =
  | "load_timeout"
  | "silent"
  | "stalled"
  | "buffering_timeout"
  | "provider_error";

export interface HealthState {
  mountedAt: number;
  loadedAt: number | null;
  lastMessageAt: number | null;
  status: "idle" | "playing" | "paused" | "ended";
  everPlayed: boolean;
  /**
   * The position at the last moment that counted as movement. New updates are compared with THIS, not with the
   * previous update, so a player that reports its position many times a second (each step tiny) still registers progress.
   */
  anchorTime: number | null;
  /** Last moment the playback position advanced (or playback began). */
  lastProgressAt: number | null;
  bufferingSince: number | null;
  fatalError: string | null;
  /**
   * True when the page has had a user gesture, so autoplay should work. Without one the player may
   * legitimately sit waiting for a click, so silence and slow starts are not treated as failures.
   */
  expectAutoplay: boolean;
}

/** Seconds of video that must pass, in total, to count as movement. */
const PROGRESS_EPSILON = 0.5;

export function initHealth(now: number, expectAutoplay: boolean): HealthState {
  return {
    mountedAt: now,
    loadedAt: null,
    lastMessageAt: null,
    status: "idle",
    everPlayed: false,
    anchorTime: null,
    lastProgressAt: null,
    bufferingSince: null,
    fatalError: null,
    expectAutoplay,
  };
}

export function markLoaded(state: HealthState, now: number): HealthState {
  return state.loadedAt === null ? { ...state, loadedAt: now } : state;
}

export function reduceHealth(state: HealthState, message: ProviderMessage, now: number): HealthState {
  const next: HealthState = { ...state, lastMessageAt: now };

  switch (message.kind) {
    case "error":
      if (message.fatal) next.fatalError = message.message;
      return next;
    case "buffering":
      next.bufferingSince = message.buffering ? (state.bufferingSince ?? now) : null;
      return next;
    case "player": {
      const { event, currentTime } = message;
      if (event === "play") {
        next.status = "playing";
        next.everPlayed = true;
        next.lastProgressAt = now;
        next.anchorTime = currentTime;
      } else if (event === "pause") {
        next.status = "paused";
        next.bufferingSince = null;
      } else if (event === "ended") {
        next.status = "ended";
        next.bufferingSince = null;
      } else {
        // timeupdate: only an *advancing* position proves playback. A lone first update may just report where
        // the player is waiting, so it only sets the reference point.
        if (state.anchorTime === null) {
          next.anchorTime = currentTime;
        } else if (Math.abs(currentTime - state.anchorTime) >= PROGRESS_EPSILON) {
          next.anchorTime = currentTime;
          next.lastProgressAt = now;
          if (state.status === "idle") next.status = "playing";
          next.everPlayed = true;
          next.bufferingSince = null;
        }
      }
      return next;
    }
    default:
      return next;
  }
}

export interface Failure {
  reason: FailReason;
  detail?: string;
}

/** Returns why this player should be abandoned, or null while it looks healthy. */
export function checkHealth(s: HealthState, now: number, cfg: FailoverConfig): Failure | null {
  if (s.fatalError) return { reason: "provider_error", detail: s.fatalError };
  if (s.status === "ended") return null;

  if (s.loadedAt === null) {
    return now - s.mountedAt > cfg.loadTimeoutMs ? { reason: "load_timeout" } : null;
  }

  if (s.bufferingSince !== null && now - s.bufferingSince > cfg.bufferingTimeoutMs) {
    return { reason: "buffering_timeout" };
  }

  if (s.status === "playing" && s.lastProgressAt !== null && now - s.lastProgressAt > cfg.stallTimeoutMs) {
    return { reason: "stalled" };
  }

  // A page that is alive but has not started playing is NOT a failure: the video may simply be slow to load, or waiting
  // for a click. Only total silence from a player that should be autoplaying counts.
  if (s.expectAutoplay && !s.everPlayed && s.lastMessageAt === null && now - s.loadedAt > cfg.silenceTimeoutMs) {
    return { reason: "silent" };
  }
  return null;
}

export const FAIL_REASON_TEXT: Record<FailReason, string> = {
  load_timeout: "didn't load in time",
  silent: "didn't respond",
  stalled: "stopped playing",
  buffering_timeout: "kept buffering",
  provider_error: "reported an error",
};

/** One-line snapshot for logs and the diagnostics page: why a switch happened. */
export function describeHealth(s: HealthState, now: number): string {
  const ago = (t: number | null) => (t === null ? "never" : `${Math.round((now - t) / 100) / 10}s ago`);
  return [
    `status=${s.status}`,
    `loaded=${ago(s.loadedAt)}`,
    `lastMessage=${ago(s.lastMessageAt)}`,
    `lastProgress=${ago(s.lastProgressAt)}`,
    `everPlayed=${s.everPlayed}`,
    `buffering=${s.bufferingSince === null ? "no" : ago(s.bufferingSince)}`,
    `autoplayExpected=${s.expectAutoplay}`,
  ].join(" ");
}
