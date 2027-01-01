import { z } from "zod";
import type { MessageParser, ParseResult, PlaybackTarget, StreamingProvider } from "../types";

/**
 * BingeAPI embed adapter. Source of truth: https://bingeapi.com/docs/
 *
 * - Routes take TMDB ids: /embed/movie/{id}, /embed/tv/{id}/{season}/{episode} (season and episode start at 1).
 * - Events arrive as objects (not strings): { source: "bingeapi_player", event, info }.
 *   `time` and `duration` are separate events, so the parser remembers the duration.
 * - There is no start-position URL option. We pass `resume=0` and seek with a postMessage command instead.
 * - Commands: { source: "bingeapi_player_command", command: "seek", value: seconds }.
 */

export const BINGEAPI_BASE_URL = "https://bingeapi.st";
const DEFAULT_ORIGINS = ["https://bingeapi.st"] as const;

/** The docs do not state the exact origin the player posts from; extras can be added without a code change. */
export function getBingeApiOrigins(): string[] {
  const extra = (process.env.NEXT_PUBLIC_BINGEAPI_EXTRA_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter((o) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o));
  return [...DEFAULT_ORIGINS, ...extra];
}

export const BINGEAPI_IFRAME_ALLOW = "autoplay; fullscreen; picture-in-picture; encrypted-media";

const idSchema = z.number().int().positive();
const colorSchema = z.string().regex(/^[0-9a-fA-F]{6}$/);

export function supportsBingeApi(target: PlaybackTarget): boolean {
  // Season 0 (specials) is not available on BingeAPI.
  return target.type === "movie" || (target.season >= 1 && target.episode >= 1);
}

export function buildBingeApiUrl(target: PlaybackTarget, options: { color?: string } = {}): string {
  const id = idSchema.parse(target.tmdbId);
  const path =
    target.type === "movie"
      ? `/embed/movie/${id}`
      : `/embed/tv/${id}/${idSchema.parse(target.season)}/${idSchema.parse(target.episode)}`;
  const url = new URL(path, BINGEAPI_BASE_URL);
  url.searchParams.set("resume", "0"); // we restore position ourselves
  url.searchParams.set("autoplay", "1");
  if (options.color) url.searchParams.set("color", colorSchema.parse(options.color).toUpperCase());
  if (target.type === "tv") {
    // Keep the parent's episode state authoritative: no in-player episode switching or auto-next.
    url.searchParams.set("episodes", "0");
    url.searchParams.set("next", "0");
    url.searchParams.set("autonext", "0");
  }
  return url.toString();
}

const seconds = z.number().finite().nonnegative();
const MAX_TEXT = 200;

/** Errors the docs describe as ending playback for this title (as opposed to one server failing and the next being tried). */
const FATAL_ERROR = /all servers|no (streaming )?sources|could not be found|isn'?t available|not available/i;

export function createBingeApiParser(allowed: () => string[] = getBingeApiOrigins): MessageParser {
  let duration: number | null = null;
  let lastTime = 0;

  const player = (event: "timeupdate" | "play" | "pause" | "ended"): ParseResult => ({
    ok: true,
    message: { kind: "player", event, currentTime: lastTime, duration },
  });
  const invalid = (detail: string): ParseResult => ({ ok: false, reason: "invalid_payload", detail });

  return {
    parse(data, origin) {
      if (!allowed().includes(origin)) return { ok: false, reason: "origin_not_allowed", detail: origin };
      if (typeof data !== "object" || data === null) return { ok: false, reason: "not_an_object" };
      const record = data as Record<string, unknown>;
      if (record.source !== "bingeapi_player") return { ok: false, reason: "wrong_source" };
      if (typeof record.event !== "string" || record.event.length > 40) return invalid("event");
      const { event, info } = record;

      switch (event) {
        case "time": {
          const t = seconds.safeParse(info);
          if (!t.success) return invalid("time");
          lastTime = t.data;
          return player("timeupdate");
        }
        case "duration": {
          const d = seconds.safeParse(info);
          if (!d.success || d.data === 0) return invalid("duration");
          duration = d.data;
          return { ok: true, message: { kind: "duration", seconds: d.data } };
        }
        case "play":
        case "pause":
        case "ended":
          return player(event);
        case "seek": {
          const t = seconds.safeParse(info);
          if (!t.success) return invalid("seek");
          lastTime = t.data;
          return { ok: true, message: { kind: "alive", detail: "seek" } };
        }
        case "buffering": {
          if (typeof info !== "boolean") return invalid("buffering");
          return { ok: true, message: { kind: "buffering", buffering: info } };
        }
        case "error": {
          const message = typeof info === "string" ? info.slice(0, MAX_TEXT) : "Playback error";
          return { ok: true, message: { kind: "error", message, fatal: FATAL_ERROR.test(message) } };
        }
        case "serverchange":
          return { ok: true, message: { kind: "alive", detail: typeof info === "string" ? `server ${info.slice(0, 40)}` : "serverchange" } };
        case "volume":
        case "mute":
        case "unmute":
        case "fullscreen":
        case "exitfullscreen":
          return { ok: true, message: { kind: "alive", detail: event } };
        default:
          return { ok: false, reason: "unrecognized_message", detail: event };
      }
    },
  };
}

export const bingeApiProvider: StreamingProvider = {
  id: "bingeapi",
  label: "BingeAPI",
  allowedOrigins: getBingeApiOrigins,
  iframeAllow: BINGEAPI_IFRAME_ALLOW,
  supports: supportsBingeApi,
  resume: "command",
  buildUrl: (target, { color }) => buildBingeApiUrl(target, { color }),
  createParser: () => createBingeApiParser(),
  sendSeek(frame, origin, secondsTo) {
    frame.postMessage({ source: "bingeapi_player_command", command: "seek", value: Math.max(0, Math.floor(secondsTo)) }, origin);
  },
};
