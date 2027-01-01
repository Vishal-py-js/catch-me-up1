import { DEFAULT_FAILOVER_CONFIG, type FailoverConfig } from "./health";
import { bingeApiProvider } from "./providers/bingeapi";
import { vidyProvider } from "./providers/vidy";
import type { PlaybackTarget, ProviderId, StreamingProvider } from "./types";

/** Registered playback providers. To add one, implement StreamingProvider and list it here. */
export const PROVIDERS: Record<ProviderId, StreamingProvider> = {
  vidy: vidyProvider,
  bingeapi: bingeApiProvider,
};

export const DEFAULT_PROVIDER_ORDER: ProviderId[] = ["vidy", "bingeapi"];

/** Every registered provider in the configured order, each marked with whether it can play `target` (for the source tabs). */
export function listProviders(
  target: PlaybackTarget,
  order: string | undefined = process.env.NEXT_PUBLIC_STREAM_PROVIDERS,
  registry: Record<ProviderId, StreamingProvider> = PROVIDERS,
  defaults: ProviderId[] = DEFAULT_PROVIDER_ORDER,
): { provider: StreamingProvider; supported: boolean }[] {
  const ids = (order ?? "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => Object.hasOwn(registry, s));
  return [...new Set(ids.length > 0 ? ids : defaults)].map((id) => ({ provider: registry[id], supported: registry[id].supports(target) }));
}

/**
 * Ordered, de-duplicated providers that can play `target`.
 * `order` is a comma-separated list of ids (NEXT_PUBLIC_STREAM_PROVIDERS); unknown ids are ignored.
 * `preferred` (a recently successful fallback) is moved to the front.
 * `registry` is injectable for tests.
 */
export function resolveProviderChain(
  target: PlaybackTarget,
  order: string | undefined = process.env.NEXT_PUBLIC_STREAM_PROVIDERS,
  preferred?: ProviderId | null,
  registry: Record<ProviderId, StreamingProvider> = PROVIDERS,
  defaults: ProviderId[] = DEFAULT_PROVIDER_ORDER,
): StreamingProvider[] {
  const ids = (order ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => Object.hasOwn(registry, s));
  const base = ids.length > 0 ? ids : defaults;
  const unique = [...new Set(base)].map((id) => registry[id]).filter((p) => p?.supports(target));
  if (preferred) {
    const i = unique.findIndex((p) => p.id === preferred);
    if (i > 0) unique.unshift(...unique.splice(i, 1));
  }
  return unique;
}

function num(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/** Timeouts in milliseconds, overridable per deployment. */
export function getFailoverConfig(): FailoverConfig {
  const d = DEFAULT_FAILOVER_CONFIG;
  return {
    loadTimeoutMs: num(process.env.NEXT_PUBLIC_FAILOVER_LOAD_MS, d.loadTimeoutMs, 2_000, 60_000),
    silenceTimeoutMs: num(process.env.NEXT_PUBLIC_FAILOVER_SILENCE_MS, d.silenceTimeoutMs, 2_000, 60_000),
    stallTimeoutMs: num(process.env.NEXT_PUBLIC_FAILOVER_STALL_MS, d.stallTimeoutMs, 3_000, 120_000),
    bufferingTimeoutMs: num(process.env.NEXT_PUBLIC_FAILOVER_BUFFERING_MS, d.bufferingTimeoutMs, 3_000, 120_000),
  };
}
