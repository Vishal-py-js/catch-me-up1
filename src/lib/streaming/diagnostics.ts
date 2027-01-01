import type { ParseResult, ProviderId } from "./types";

/** What the player component saw on a `message` event, before and after parsing. Used for diagnostics only. */
export interface RawPlayerMessage {
  providerId: ProviderId;
  origin: string;
  /** True when the message came from the iframe's own window (false for a nested frame inside it). */
  fromOurFrame: boolean;
  data: unknown;
  result: ParseResult;
  receivedAt: number;
}

export interface LoggedMessage {
  at: number;
  providerId: string;
  origin: string;
  fromOurFrame: boolean;
  outcome: string;
  preview: string;
}

export interface MessageLogSnapshot {
  total: number;
  accepted: Record<string, number>;
  rejected: Record<string, number>;
  /** Up to three examples of each distinct outcome, so rare messages are not buried by timeupdates. */
  samples: LoggedMessage[];
  recent: LoggedMessage[];
}

const MAX_RECENT = 25;
const SAMPLES_PER_OUTCOME = 3;
const MAX_OUTCOMES = 14;
const PREVIEW_CHARS = 200;

interface State {
  total: number;
  accepted: Record<string, number>;
  rejected: Record<string, number>;
  samples: Map<string, LoggedMessage[]>;
  recent: LoggedMessage[];
}

const fresh = (): State => ({ total: 0, accepted: {}, rejected: {}, samples: new Map(), recent: [] });
let state = fresh();

export function describeOutcome(result: ParseResult): { key: string; text: string } {
  if (!result.ok) return { key: `rejected:${result.reason}`, text: `rejected: ${result.reason}${result.detail ? ` (${result.detail})` : ""}` };
  const m = result.message;
  const name = m.kind === "player" ? m.event : m.kind === "alive" ? (m.detail ?? "alive") : m.kind;
  const extra = m.kind === "player" ? ` t=${m.currentTime.toFixed(1)}s dur=${m.duration ?? "?"}` : "";
  return { key: `ok:${name}`, text: `ok ${name}${extra}` };
}

function preview(data: unknown): string {
  let text: string;
  try {
    text = typeof data === "string" ? data : (JSON.stringify(data) ?? String(data));
  } catch {
    text = String(data);
  }
  // MEDIA_DATA carries the viewer's own watch history; a short prefix shows its shape.
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}… (${text.length} chars)` : text;
}

/** Called for every message from an allowed origin or our iframe. Cheap and bounded in memory. */
export function recordRawMessage(msg: RawPlayerMessage) {
  const { key, text } = describeOutcome(msg.result);
  const entry: LoggedMessage = {
    at: msg.receivedAt,
    providerId: msg.providerId,
    origin: msg.origin,
    fromOurFrame: msg.fromOurFrame,
    outcome: text,
    preview: preview(msg.data),
  };

  state.total += 1;
  const bucket = msg.result.ok ? state.accepted : state.rejected;
  const name = msg.result.ok ? key.slice(3) : key.slice(9);
  bucket[name] = (bucket[name] ?? 0) + 1;

  const seen = state.samples.get(key);
  if (seen) {
    if (seen.length < SAMPLES_PER_OUTCOME) seen.push(entry);
  } else if (state.samples.size < MAX_OUTCOMES) {
    state.samples.set(key, [entry]);
  }

  state.recent.push(entry);
  if (state.recent.length > MAX_RECENT) state.recent.shift();
}

export function getMessageLog(): MessageLogSnapshot {
  return {
    total: state.total,
    accepted: { ...state.accepted },
    rejected: { ...state.rejected },
    samples: [...state.samples.values()].flat(),
    recent: [...state.recent],
  };
}

export function resetMessageLog() {
  state = fresh();
}
