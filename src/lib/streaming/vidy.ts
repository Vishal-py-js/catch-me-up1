import { z } from "zod";
import type { PlaybackTarget, PlayerEvent } from "./types";

export type { PlaybackTarget };

/**
 * Vidy embed integration (client-safe; no secrets, no server-only imports).
 * Source of truth: https://www.vidy.st/#docs ("Embed Vidy on your site").
 *
 * - Routes take TMDB ids: /movie/{id}, /tv/{id}/{season}/{episode}
 * - The player posts JSON *strings* to window.parent.
 * - Playback events: { event: "timeupdate"|"play"|"pause"|"ended", currentTime, duration, ... }
 * - MEDIA_DATA: { type: "MEDIA_DATA", data: "<serialized local history>" } (~1/sec)
 */

export const VIDY_BASE_URL = "https://vidy.st";

/** Copied exactly from Vidy's docs. The `*` after autoplay/fullscreen matters if the player redirects domains. */
export const VIDY_IFRAME_ALLOW = "encrypted-media; autoplay *; fullscreen *";

/** Origins that may send us playback messages. vidy.st may redirect to www.vidy.st. */
export const VIDY_DEFAULT_ORIGINS = ["https://vidy.st", "https://www.vidy.st"] as const;

export function getAllowedOrigins(): string[] {
  const extra = (process.env.NEXT_PUBLIC_VIDY_EXTRA_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter((o) => /^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o));
  return [...VIDY_DEFAULT_ORIGINS, ...extra];
}

// ---------------------------------------------------------------------------
// Embed URL
// ---------------------------------------------------------------------------

export interface VidyEmbedOptions {
  /** Start position in seconds (Vidy `progress` flag). */
  progress?: number;
  /** 6-digit hex without '#'. */
  color?: string;
  autoplay?: boolean;
  /** TV only. Keep off unless the parent can track in-player episode changes. */
  nextEpisode?: boolean;
  episodeSelector?: boolean;
  autoplayNextEpisode?: boolean;
}

const idSchema = z.number().int().positive();
const epSchema = z.number().int().min(0);
const colorSchema = z.string().regex(/^[0-9a-fA-F]{6}$/);

export function buildVidyUrl(target: PlaybackTarget, options: VidyEmbedOptions = {}): string {
  const id = idSchema.parse(target.tmdbId);
  const path =
    target.type === "movie"
      ? `/movie/${id}`
      : `/tv/${id}/${epSchema.parse(target.season)}/${epSchema.parse(target.episode)}`;

  const url = new URL(path, VIDY_BASE_URL);
  if (options.color) url.searchParams.set("color", colorSchema.parse(options.color).toUpperCase());
  if (options.progress && options.progress > 0) {
    url.searchParams.set("progress", String(Math.floor(options.progress)));
  }
  if (options.autoplay) url.searchParams.set("autoplay", "true");
  if (target.type === "tv") {
    if (options.nextEpisode) url.searchParams.set("nextEpisode", "true");
    if (options.episodeSelector) url.searchParams.set("episodeSelector", "true");
    if (options.autoplayNextEpisode) url.searchParams.set("autoplayNextEpisode", "true");
  }
  return url.toString();
}

// ---------------------------------------------------------------------------
// Messages from the player
// ---------------------------------------------------------------------------

export const PLAYER_EVENT_NAMES = ["timeupdate", "play", "pause", "ended"] as const;
/**
 * Vidy reports the playback position as `currentTime` on some messages and as `timestamp` (also in seconds) on others;
 * play, pause and ended arrive only in the second form. A `timestamp` that is not a plausible position, such as epoch
 * milliseconds, is ignored rather than misread.
 */
const MAX_PLAYBACK_SECONDS = 172_800;
function playbackTimestamp(value: unknown): number | undefined {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n < MAX_PLAYBACK_SECONDS ? n : undefined;
}

/** Position reports we accept but map onto `timeupdate`. */
const POSITION_EVENT_ALIASES = ["seeked"] as const;
export type VidyPlayerEventName = (typeof PLAYER_EVENT_NAMES)[number];

/** Seconds as number or numeric string; finite and non-negative. */
const secondsSchema = z
  .union([z.number(), z.string().trim().min(1).transform(Number)])
  .pipe(z.number().finite().nonnegative());

const playerEventSchema = z.looseObject({
  event: z.enum([...PLAYER_EVENT_NAMES, ...POSITION_EVENT_ALIASES]),
  currentTime: secondsSchema,
  duration: secondsSchema.nullish(),
});

export interface VidyMediaData {
  kind: "media_data";
  /** Size of the opaque payload. Contents are intentionally not retained. */
  bytes: number;
}

export type VidyMessage = PlayerEvent | VidyMediaData;

export type VidyRejectReason =
  | "origin_not_allowed"
  | "not_a_string"
  | "invalid_json"
  | "unrecognized_message"
  | "invalid_payload";

export type VidyParseResult =
  | { ok: true; message: VidyMessage }
  | { ok: false; reason: VidyRejectReason; detail?: string };

/**
 * Validate and parse a window `message` event payload.
 * Never throws. Checks origin first, then shape, and returns a typed message.
 */
export function parseVidyMessage(
  data: unknown,
  origin: string,
  allowedOrigins: readonly string[] = getAllowedOrigins(),
): VidyParseResult {
  if (!allowedOrigins.includes(origin)) {
    return { ok: false, reason: "origin_not_allowed", detail: origin };
  }
  if (typeof data !== "string") return { ok: false, reason: "not_a_string" };

  let json: unknown;
  try {
    json = JSON.parse(data);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }
  if (typeof json !== "object" || json === null) {
    return { ok: false, reason: "unrecognized_message" };
  }

  const record = json as Record<string, unknown>;

  if (record.type === "MEDIA_DATA") {
    // Vidy's periodic heartbeat (a serialized copy of local watch history). Contents are never kept.
    return { ok: true, message: { kind: "media_data", bytes: typeof record.data === "string" ? record.data.length : 0 } };
  }

  // Events arrive either flat ({ event, currentTime, duration }) as documented, or wrapped by players of the same
  // family as { type: "PLAYER_EVENT", data: { event, currentTime, duration, ... } }. Both are accepted.
  let payload: Record<string, unknown> = record;
  if (record.type === "PLAYER_EVENT") {
    if (typeof record.data !== "object" || record.data === null || Array.isArray(record.data)) {
      return { ok: false, reason: "unrecognized_message" };
    }
    payload = record.data as Record<string, unknown>;
  }

  const known = [...PLAYER_EVENT_NAMES, ...POSITION_EVENT_ALIASES] as readonly string[];
  if (typeof payload.event === "string" && known.includes(payload.event)) {
    const parsed = playerEventSchema.safeParse({ ...payload, currentTime: payload.currentTime ?? playbackTimestamp(payload.timestamp) });
    if (!parsed.success) {
      return { ok: false, reason: "invalid_payload", detail: parsed.error.issues[0]?.path.join(".") };
    }
    const { event, currentTime, duration } = parsed.data;
    return {
      ok: true,
      message: {
        kind: "player",
        event: event === "seeked" ? "timeupdate" : event,
        currentTime,
        duration: duration && duration > 0 ? duration : null,
      },
    };
  }

  return { ok: false, reason: "unrecognized_message" };
}
