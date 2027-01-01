"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  FAIL_REASON_TEXT,
  checkHealth,
  describeHealth,
  getFailoverConfig,
  getPreferredProvider,
  initHealth,
  markLoaded,
  reduceHealth,
  recordRawMessage,
  rememberProvider,
  resolveProviderChain,
  type FailReason,
  type FailoverConfig,
  type HealthState,
  type RawPlayerMessage,
  type PlaybackTarget,
  type PlayerEvent,
  type ProviderId,
  type StreamingProvider,
} from "@/lib/streaming";
import { cn } from "@/lib/utils";

export type { RawPlayerMessage };

export interface ProviderChange {
  from: ProviderId;
  to: ProviderId;
  /** Why we left `from`. "manual" when the viewer chose to switch. */
  reason: FailReason | "manual";
  detail?: string;
}

export interface VideoPlayerProps {
  target: PlaybackTarget;
  /** Resume position in seconds. Read once on mount; remount (change `key`) to apply a new one. */
  startAt?: number;
  title: string;
  /** 6-digit hex without '#'. */
  color?: string;
  className?: string;
  /** Validated playback events, identical for every provider. */
  onPlayerEvent?: (event: PlayerEvent) => void;
  /** Every message from an allowed origin or our frame, including rejected ones. For diagnostics. */
  onRawMessage?: (message: RawPlayerMessage) => void;
  /** Called whenever playback moves to another provider. */
  onProviderChange?: (change: ProviderChange) => void;
  /** Called whenever a provider is judged unhealthy, whether or not there is another to switch to. */
  onFailure?: (failure: { provider: ProviderId; reason: FailReason; detail?: string }) => void;
  /** Override the provider chain (tests, diagnostics). Defaults to NEXT_PUBLIC_STREAM_PROVIDERS. */
  providers?: StreamingProvider[];
  /** Override failover timeouts. Defaults to environment-configured values. */
  failover?: FailoverConfig;
  /**
   * Let the player move to the next provider by itself when it judges one unhealthy. Off by default: the viewer chooses the
   * source (see SourceTabs), and a heuristic must not change it. Failures are still recorded for diagnostics.
   */
  autoSwitch?: boolean;
  /** Rendered over the video area (for example the Catch Me Up panel). */
  overlay?: React.ReactNode;
}

const REWIND_ON_SWITCH_SECONDS = 3;

function hasUserActivation(): boolean {
  return typeof navigator !== "undefined" && navigator.userActivation?.hasBeenActive === true;
}

const noopSubscribe = () => () => undefined;

/**
 * Reusable player with automatic failover between streaming providers.
 *
 * - Never touches an iframe's DOM; communication is postMessage only.
 * - Accepts messages only from the active provider's allowed origins AND from that iframe's own window.
 * - Watches each provider's health and, when it fails to load, goes silent, stalls or keeps buffering,
 *   moves to the next provider at (almost) the same position.
 */
export function VideoPlayer(props: VideoPlayerProps) {
  // Providers are chosen on the client (the remembered fallback lives in localStorage),
  // so nothing provider-specific is rendered on the server.
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!isClient) return <PlayerShell className={props.className} />;
  return <FailoverPlayer {...props} />;
}

function PlayerShell({ className }: { className?: string }) {
  return (
    <div className={cn("relative aspect-video w-full overflow-hidden rounded-xl bg-black ring-1 ring-white/10", className)}>
      <div className="absolute inset-0 flex items-center justify-center text-muted" aria-hidden>
        <Loader2 className="size-6 animate-spin" />
      </div>
    </div>
  );
}

function FailoverPlayer({
  target,
  startAt = 0,
  title,
  color,
  className,
  onPlayerEvent,
  onRawMessage,
  onProviderChange,
  onFailure,
  providers,
  failover,
  autoSwitch = false,
  overlay,
}: VideoPlayerProps) {
  const [chain] = useState(() => providers ?? resolveProviderChain(target, undefined, getPreferredProvider()));
  const [config] = useState(() => failover ?? getFailoverConfig());

  const [index, setIndex] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [resumeAt, setResumeAt] = useState(Math.max(0, Math.floor(startAt)));
  const [loaded, setLoaded] = useState(false);
  const [exhausted, setExhausted] = useState<{ id: ProviderId; reason: FailReason }[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const position = useRef(Math.max(0, startAt));
  const failures = useRef<{ id: ProviderId; reason: FailReason }[]>([]);

  const provider = chain[index];

  const handleEvent = useCallback(
    (e: PlayerEvent) => {
      if (e.currentTime > 0) position.current = e.currentTime;
      onPlayerEvent?.(e);
    },
    [onPlayerEvent],
  );

  const moveTo = useCallback(
    (nextIndex: number, change: Omit<ProviderChange, "to">) => {
      setResumeAt(Math.max(0, Math.floor(position.current - REWIND_ON_SWITCH_SECONDS)));
      setLoaded(false);
      setExhausted(null);
      setIndex(nextIndex);
      onProviderChange?.({ ...change, to: chain[nextIndex].id });
    },
    [chain, onProviderChange],
  );

  const handleFail = useCallback(
    (reason: FailReason, detail?: string) => {
      const from = chain[index];
      failures.current.push({ id: from.id, reason });
      onFailure?.({ provider: from.id, reason, detail });
      if (!autoSwitch) {
        console.debug(`[player] ${from.label} ${FAIL_REASON_TEXT[reason]} (${reason}); automatic switching is off. ${detail ?? ""}`);
        return;
      }
      const nextIndex = index + 1;
      if (nextIndex < chain.length) {
        // Leaves a trail for diagnosing a wrong call: which rule fired and what the player had reported.
        console.warn(`[player] ${from.label} ${FAIL_REASON_TEXT[reason]} (${reason}). ${detail ?? ""}`);
        setNotice(`${from.label} ${FAIL_REASON_TEXT[reason]}. Switched to ${chain[nextIndex].label}.`);
        moveTo(nextIndex, { from: from.id, reason, detail });
      } else if (chain.length > 1) {
        // Every provider has been tried. The player stays mounted (the health check is a heuristic, and tearing down a
        // working video would be worse than a note under it) and the viewer can retry any provider.
        console.warn(`[player] ${from.label} ${FAIL_REASON_TEXT[reason]} (${reason}). ${detail ?? ""}`);
        setNotice(null);
        setExhausted([...failures.current]);
      } else {
        // A single provider: there is nothing to switch to, so a warning could only get in the way of a video that is
        // slow to load or waiting for a click. Record it for diagnostics and leave the player and the page alone.
        console.debug(`[player] ${from.label} ${FAIL_REASON_TEXT[reason]} (${reason}); no banner shown. ${detail ?? ""}`);
      }
    },
    [chain, index, moveTo, onFailure, autoSwitch],
  );

  const handlePlaying = useCallback(() => {
    // A fallback that actually played is worth trying first next time (for a while).
    if (index > 0) rememberProvider(chain[index].id);
  }, [chain, index]);

  function switchManually() {
    if (chain.length < 2) return;
    const nextIndex = (index + 1) % chain.length;
    setNotice(`Switched to ${chain[nextIndex].label}.`);
    moveTo(nextIndex, { from: provider.id, reason: "manual" });
  }

  function retry(i: number) {
    failures.current = [];
    setNotice(null);
    setAttempt((n) => n + 1);
    if (i === index) {
      // Reload the same provider, near where we were.
      setResumeAt(Math.max(0, Math.floor(position.current - REWIND_ON_SWITCH_SECONDS)));
      setLoaded(false);
      setExhausted(null);
    } else {
      moveTo(i, { from: provider.id, reason: "manual" });
    }
  }

  if (!provider) {
    return (
      <div className={cn("flex aspect-video w-full items-center justify-center bg-black p-6 text-center text-muted", className)}>
        <p role="alert">No playback source is available for this title.</p>
      </div>
    );
  }

  return (
    <div className={cn("w-full overflow-hidden rounded-xl bg-black shadow-[0_40px_90px_-30px_rgba(0,0,0,0.95)] ring-1 ring-white/10", className)}>
      <div className="relative aspect-video w-full overflow-hidden bg-black">
        <ProviderFrame
          // A fresh frame per provider and attempt: new listeners, parser and health state.
          key={`${provider.id}-${index}-${attempt}`}
          provider={provider}
          target={target}
          startAt={resumeAt}
          color={color}
          title={title}
          config={config}
          onPlayerEvent={handleEvent}
          onRawMessage={onRawMessage}
          onFail={handleFail}
          onPlaying={handlePlaying}
          onLoaded={() => setLoaded(true)}
        />

        {!exhausted && !loaded && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 text-muted" aria-hidden>
            <Loader2 className="size-6 animate-spin" />
            {notice && <p className="px-6 text-center text-sm text-foreground">{notice}</p>}
          </div>
        )}

        {overlay}
      </div>

      {exhausted ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-white/10 bg-surface px-4 py-3 text-sm">
          <p className="max-w-xl">
            {`We couldn't start playback from any source. ${exhausted
              .map((f) => `${chain.find((p) => p.id === f.id)?.label ?? f.id} ${FAIL_REASON_TEXT[f.reason]}.`)
              .join(" ")}`}
          </p>
          <div className="flex flex-wrap gap-2">
            {chain.map((p, i) => (
              <Button key={p.id} size="sm" variant="outline" onClick={() => retry(i)}>
                <RefreshCw /> Try {p.label}
              </Button>
            ))}
          </div>
        </div>
      ) : (
        (chain.length > 1 || notice) && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/10 bg-surface px-4 py-2 text-xs text-muted">
            <p role="status" aria-live="polite">
              {notice ?? `Source: ${provider.label}`}
            </p>
            {chain.length > 1 && (
              <button type="button" onClick={switchManually} className="rounded px-1 text-foreground underline underline-offset-4 hover:text-accent">
                Not playing? Switch source
              </button>
            )}
          </div>
        )
      )}
    </div>
  );
}

interface FrameProps {
  provider: StreamingProvider;
  target: PlaybackTarget;
  startAt: number;
  color?: string;
  title: string;
  config: FailoverConfig;
  onPlayerEvent: (e: PlayerEvent) => void;
  onRawMessage?: (m: RawPlayerMessage) => void;
  onFail: (reason: FailReason, detail?: string) => void;
  onPlaying: () => void;
  onLoaded: () => void;
}

function ProviderFrame(props: FrameProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const healthRef = useRef<HealthState | null>(null);
  // The embed URL is fixed for this frame's lifetime, so progress saves never reload the player.
  const [src] = useState(() => props.provider.buildUrl(props.target, { startAt: props.startAt, color: props.color }));

  // Latest callbacks and config without re-subscribing listeners.
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  useEffect(() => {
    const { provider, startAt } = latest.current;
    const parser = provider.createParser();
    const origins = provider.allowedOrigins();
    healthRef.current ??= initHealth(Date.now(), hasUserActivation());

    let failed = false;
    let playingReported = false;
    // Providers without a start-position URL option are sent a seek command once their player is up.
    let pendingSeek: number | null = provider.resume === "command" && startAt > 0 ? startAt : null;
    let seekAttempts = 0;

    const fail = (reason: FailReason, detail?: string) => {
      if (failed) return;
      failed = true;
      const snapshot = healthRef.current ? describeHealth(healthRef.current, Date.now()) : "";
      latest.current.onFail(reason, [detail, snapshot].filter(Boolean).join(" | "));
    };

    function handleMessage(event: MessageEvent) {
      const frame = frameRef.current;
      const fromOurFrame = event.source !== null && event.source === frame?.contentWindow;
      if (!fromOurFrame && !origins.includes(event.origin)) return; // unrelated traffic (extensions, other sites)

      const result = parser.parse(event.data, event.origin);
      const raw: RawPlayerMessage = {
        providerId: provider.id,
        origin: event.origin,
        fromOurFrame,
        data: event.data,
        result,
        receivedAt: Date.now(),
      };
      recordRawMessage(raw);
      latest.current.onRawMessage?.(raw);
      // Trust comes from the origin check inside the parser (only the provider's own pages can post from that origin).
      // A message from a frame nested inside the player's page (fromOurFrame === false) is therefore still valid.
      if (!result.ok) return;

      const message = result.message;
      const now = Date.now();
      const health = healthRef.current ?? initHealth(now, hasUserActivation());
      healthRef.current = reduceHealth(health, message, now);

      if (message.kind === "player") latest.current.onPlayerEvent(message);

      if (pendingSeek !== null && provider.sendSeek && frame?.contentWindow) {
        const wantsSeek =
          (message.kind === "duration" && seekAttempts === 0) ||
          (message.kind === "player" && message.event === "timeupdate" && message.currentTime < pendingSeek - 3 && seekAttempts < 3);
        if (wantsSeek) {
          provider.sendSeek(frame.contentWindow, event.origin, pendingSeek);
          seekAttempts += 1;
        } else if (message.kind === "player" && message.event === "timeupdate") {
          pendingSeek = null; // reached the target, or gave up after three tries
        }
      }

      if (!playingReported && healthRef.current.everPlayed) {
        playingReported = true;
        latest.current.onPlaying();
      }
    }

    const timer = setInterval(() => {
      const state = healthRef.current;
      if (!state) return;
      const failure = checkHealth(state, Date.now(), latest.current.config);
      if (failure) fail(failure.reason, failure.detail);
    }, 1000);

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      clearInterval(timer);
    };
  }, []);

  return (
    <iframe
      ref={frameRef}
      src={src}
      title={props.title}
      className="absolute inset-0 size-full border-0"
      allow={props.provider.iframeAllow}
      allowFullScreen
      referrerPolicy="origin"
      onLoad={() => {
        healthRef.current = markLoaded(healthRef.current ?? initHealth(Date.now(), hasUserActivation()), Date.now());
        props.onLoaded();
      }}
    />
  );
}
