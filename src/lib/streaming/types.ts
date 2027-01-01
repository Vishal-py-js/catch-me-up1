/** Provider-neutral playback types. Every streaming provider adapts its own protocol to these. */

/** Stable identifier of a playback provider, for example "vidy". */
export type ProviderId = string;

export type PlaybackTarget =
  | { type: "movie"; tmdbId: number }
  | { type: "tv"; tmdbId: number; season: number; episode: number };

export type PlayerEventName = "timeupdate" | "play" | "pause" | "ended";

export interface PlayerEvent {
  kind: "player";
  event: PlayerEventName;
  /** Seconds. */
  currentTime: number;
  /** Seconds, or null until the provider reports one. */
  duration: number | null;
}

export type ProviderMessage =
  | PlayerEvent
  /** A valid message that proves the player page is alive but carries no playback state. */
  | { kind: "alive"; detail?: string }
  | { kind: "duration"; seconds: number }
  | { kind: "buffering"; buffering: boolean }
  /** `fatal` means this provider cannot play the title; the player should fail over. */
  | { kind: "error"; message: string; fatal: boolean };

export type RejectReason =
  | "origin_not_allowed"
  | "not_a_string"
  | "not_an_object"
  | "invalid_json"
  | "wrong_source"
  | "unrecognized_message"
  | "invalid_payload";

export type ParseResult =
  | { ok: true; message: ProviderMessage }
  | { ok: false; reason: RejectReason; detail?: string };

/** One parser per mounted player. May keep state (for example a duration reported separately from time). */
export interface MessageParser {
  parse(data: unknown, origin: string): ParseResult;
}

export interface StreamingProvider {
  id: ProviderId;
  label: string;
  /** Origins trusted to send playback messages. */
  allowedOrigins(): string[];
  /** Value for the iframe `allow` attribute, as the provider documents it. */
  iframeAllow: string;
  /** False when the provider cannot play this target (for example specials). */
  supports(target: PlaybackTarget): boolean;
  /** `url`: the embed URL carries the start position. `command`: seek by postMessage after the player loads. */
  resume: "url" | "command";
  buildUrl(target: PlaybackTarget, options: { startAt: number; color?: string }): string;
  createParser(): MessageParser;
  /** Only for `resume: "command"` providers. Must target `origin`, never "*". */
  sendSeek?(frame: Window, origin: string, seconds: number): void;
}
