"use client";

import { useEffect, useMemo, useReducer, useState } from "react";
import { Button } from "@/components/ui/button";
import { PROVIDERS, type PlaybackTarget, type StreamingProvider } from "@/lib/streaming";
import { formatTimestamp } from "@/lib/utils";
import { usePlayerStore } from "@/stores/playerStore";
import { VideoPlayer, type RawPlayerMessage } from "./VideoPlayer";

interface LogLine {
  at: number;
  provider: string;
  origin: string;
  fromOurFrame: boolean;
  outcome: string;
  preview: string;
}

interface Stats {
  total: number;
  accepted: Record<string, number>;
  rejected: Record<string, number>;
  origins: string[];
  providersSeen: string[];
  foreignFrame: number;
  /** Wall-clock gaps (ms) between recent timeupdate events. */
  gaps: number[];
  lastTimeupdateAt: number | null;
  /** Count of timeupdates where currentTime went backwards while playing (seeks are expected). */
  backwards: number;
  lastTime: number | null;
  firstMessageAt: number | null;
  log: LogLine[];
}

const emptyStats = (): Stats => ({
  total: 0,
  accepted: {},
  rejected: {},
  origins: [],
  providersSeen: [],
  foreignFrame: 0,
  gaps: [],
  lastTimeupdateAt: null,
  backwards: 0,
  lastTime: null,
  firstMessageAt: null,
  log: [],
});

type Action = { type: "message"; msg: RawPlayerMessage } | { type: "reset" };

function preview(data: unknown): string {
  const s = typeof data === "string" ? data : JSON.stringify(data);
  // MEDIA_DATA carries the viewer's local history; keep the log short.
  return s.length > 140 ? `${s.slice(0, 140)}… (${s.length} chars)` : s;
}

function reducer(state: Stats, action: Action): Stats {
  if (action.type === "reset") return emptyStats();
  const { msg } = action;
  const next: Stats = { ...state, total: state.total + 1, firstMessageAt: state.firstMessageAt ?? msg.receivedAt };
  if (!state.origins.includes(msg.origin)) next.origins = [...state.origins, msg.origin];
  if (!state.providersSeen.includes(msg.providerId)) next.providersSeen = [...state.providersSeen, msg.providerId];
  if (!msg.fromOurFrame) next.foreignFrame = state.foreignFrame + 1;

  let outcome: string;
  if (msg.result.ok) {
    const m = msg.result.message;
    const name = m.kind === "player" ? m.event : m.kind === "alive" ? (m.detail ?? "alive") : m.kind;
    next.accepted = { ...state.accepted, [name]: (state.accepted[name] ?? 0) + 1 };
    outcome = `ok ${name}${m.kind === "player" ? ` t=${m.currentTime.toFixed(1)}s dur=${m.duration ?? "?"}` : ""}${m.kind === "error" ? ` "${m.message}" fatal=${m.fatal}` : ""}`;
    if (m.kind === "player" && m.event === "timeupdate") {
      if (state.lastTimeupdateAt !== null) next.gaps = [...state.gaps, msg.receivedAt - state.lastTimeupdateAt].slice(-30);
      next.lastTimeupdateAt = msg.receivedAt;
      if (state.lastTime !== null && m.currentTime < state.lastTime - 0.5) next.backwards = state.backwards + 1;
      next.lastTime = m.currentTime;
    }
  } else {
    next.rejected = { ...state.rejected, [msg.result.reason]: (state.rejected[msg.result.reason] ?? 0) + 1 };
    outcome = `rejected: ${msg.result.reason}`;
  }
  const line: LogLine = {
    at: msg.receivedAt,
    provider: msg.providerId,
    origin: msg.origin,
    fromOurFrame: msg.fromOurFrame,
    outcome,
    preview: preview(msg.data),
  };
  next.log = [line, ...state.log].slice(0, 100);
  return next;
}

function Check({ ok, pending, label, detail }: { ok: boolean; pending?: boolean; label: string; detail?: string }) {
  return (
    <li className="flex items-start gap-3 text-sm">
      <span
        className={`mt-1.5 size-2.5 shrink-0 rounded-full ${pending ? "bg-line" : ok ? "bg-accent" : "bg-danger"}`}
        aria-hidden
      />
      <span>
        <span className="sr-only">{pending ? "Pending: " : ok ? "Pass: " : "Fail: "}</span>
        {label}
        {detail && <span className="block text-xs text-muted">{detail}</span>}
      </span>
    </li>
  );
}

export function PlayerDebug() {
  const [type, setType] = useState<"movie" | "tv">("movie");
  const [tmdbId, setTmdbId] = useState("315162");
  const [season, setSeason] = useState("1");
  const [episode, setEpisode] = useState("1");
  const [applied, setApplied] = useState<PlaybackTarget>({ type: "movie", tmdbId: 315162 });
  const [runKey, setRunKey] = useState(0);
  const [forced, setForced] = useState<string>("auto");
  const [events, setEvents] = useState<string[]>([]);
  const [stats, dispatch] = useReducer(reducer, undefined, emptyStats);
  // 0 until the first tick: Date.now() in initial state would make prerendering non-deterministic.
  const [now, setNow] = useState(0);
  const live = usePlayerStore();

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);

  function load() {
    const id = Number.parseInt(tmdbId, 10);
    if (!Number.isInteger(id) || id <= 0) return;
    const s = Math.max(0, Number.parseInt(season, 10) || 1);
    const e = Math.max(0, Number.parseInt(episode, 10) || 1);
    setApplied(type === "movie" ? { type, tmdbId: id } : { type, tmdbId: id, season: s, episode: e });
    dispatch({ type: "reset" });
    setEvents([]);
    usePlayerStore.getState().reset();
    setRunKey((k) => k + 1);
  }

  const avgGap = useMemo(
    () => (stats.gaps.length ? stats.gaps.reduce((a, b) => a + b, 0) / stats.gaps.length : null),
    [stats.gaps],
  );
  const maxGap = stats.gaps.length ? Math.max(...stats.gaps) : null;
  const timeupdates = stats.accepted.timeupdate ?? 0;
  const silentFor = stats.firstMessageAt === null || now === 0 ? null : now - (live.lastEventAt ?? stats.firstMessageAt);
  const forcedChain: StreamingProvider[] | undefined = forced === "auto" || !PROVIDERS[forced] ? undefined : [PROVIDERS[forced]];

  return (
    <div className="mx-auto w-full max-w-[1500px] px-5 pb-8 pt-24 md:px-10">
      <h1 className="font-display text-4xl md:text-5xl">Player diagnostics</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted">
        Confirms that Vidy playback events arrive reliably before any AI feature depends on them. Press play, seek around,
        pause, and watch the checks below.
      </p>

      <form
        className="mt-6 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
      >
        <label className="text-sm">
          <span className="mb-1 block text-muted">Type</span>
          <select value={type} onChange={(e) => setType(e.target.value as "movie" | "tv")} className="h-10 rounded-md border border-line bg-surface px-3">
            <option value="movie">Movie</option>
            <option value="tv">Series</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted">TMDB id</span>
          <input value={tmdbId} onChange={(e) => setTmdbId(e.target.value)} inputMode="numeric" className="h-10 w-32 rounded-md border border-line bg-surface px-3" />
        </label>
        {type === "tv" && (
          <>
            <label className="text-sm">
              <span className="mb-1 block text-muted">Season</span>
              <input value={season} onChange={(e) => setSeason(e.target.value)} inputMode="numeric" className="h-10 w-20 rounded-md border border-line bg-surface px-3" />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted">Episode</span>
              <input value={episode} onChange={(e) => setEpisode(e.target.value)} inputMode="numeric" className="h-10 w-20 rounded-md border border-line bg-surface px-3" />
            </label>
          </>
        )}
        {Object.keys(PROVIDERS).length > 1 && (
          <label className="text-sm">
            <span className="mb-1 block text-muted">Provider</span>
            <select value={forced} onChange={(e) => setForced(e.target.value)} className="h-10 rounded-md border border-line bg-surface px-3">
              <option value="auto">Automatic (with failover)</option>
              {Object.values(PROVIDERS).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} only
                </option>
              ))}
            </select>
          </label>
        )}
        <Button type="submit">Load player</Button>
      </form>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <VideoPlayer
            key={runKey}
            target={applied}
            title="Diagnostics player"
            color="E3A43A"
            providers={forcedChain}
            onPlayerEvent={(e) => usePlayerStore.getState().applyEvent(e)}
            onRawMessage={(msg) => dispatch({ type: "message", msg })}
            onProviderChange={(c) => setEvents((prev) => [...prev, `switched ${c.from} → ${c.to} (${c.reason})`])}
            onFailure={(f) => setEvents((prev) => [...prev, `${f.provider} judged unhealthy: ${f.reason}${f.detail ? ` — ${f.detail}` : ""}`])}
          />
          <section aria-label="Message log">
            <h2 className="mb-2 font-display text-2xl">Message log</h2>
            <div className="max-h-80 overflow-auto rounded-md border border-line bg-surface p-3 font-mono text-xs leading-relaxed">
              {stats.log.length === 0 ? (
                <p className="text-muted">No messages yet.</p>
              ) : (
                stats.log.map((l, i) => (
                  <p key={`${l.at}-${i}`} className="break-all border-b border-line/60 py-1 last:border-0">
                    <span className="text-muted">{new Date(l.at).toLocaleTimeString("en-GB")} </span>
                    <span className={l.outcome.startsWith("ok") ? "text-accent" : "text-danger"}>{l.outcome}</span>
                    <span className="text-muted"> [{l.provider}] from {l.origin}{l.fromOurFrame ? "" : " (not our iframe window)"}</span>
                    <span className="block text-foreground/60">{l.preview}</span>
                  </p>
                ))
              )}
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <section aria-label="Live state" className="rounded-md border border-line bg-surface p-4">
            <h2 className="mb-3 font-display text-2xl">Live state</h2>
            <dl className="grid grid-cols-2 gap-y-2 text-sm">
              <dt className="text-muted">Status</dt>
              <dd>{live.status}</dd>
              <dt className="text-muted">Current time</dt>
              <dd className="tabular-nums">{formatTimestamp(live.currentTime)} ({live.currentTime.toFixed(1)}s)</dd>
              <dt className="text-muted">Duration</dt>
              <dd className="tabular-nums">{live.duration ? formatTimestamp(live.duration) : "not reported"}</dd>
              <dt className="text-muted">Last event</dt>
              <dd className="tabular-nums">{live.lastEventAt && now ? `${Math.max(0, (now - live.lastEventAt) / 1000).toFixed(0)}s ago` : "none"}</dd>
            </dl>
          </section>

          <section aria-label="Provider health" className="rounded-md border border-line bg-surface p-4">
            <h2 className="mb-3 font-display text-2xl">Provider health</h2>
            <p className="mb-2 text-sm text-muted">Providers heard from: {stats.providersSeen.join(", ") || "none yet"}</p>
            {events.length === 0 ? (
              <p className="text-sm text-muted">No switches or failures so far.</p>
            ) : (
              <ol className="space-y-1 break-words text-sm">
                {events.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ol>
            )}
          </section>

          <section aria-label="Checks" className="rounded-md border border-line bg-surface p-4">
            <h2 className="mb-3 font-display text-2xl">Checks</h2>
            <ul className="space-y-3">
              <Check
                ok={stats.total > 0}
                pending={stats.total === 0 && (silentFor ?? 0) < 1}
                label="Messages received from the player"
                detail={stats.total === 0 ? "Nothing yet. Press play inside the player." : `${stats.total} messages`}
              />
              <Check
                ok={stats.log.some((l) => l.outcome.startsWith("ok")) && !stats.log.some((l) => l.outcome.includes("origin_not_allowed"))}
                pending={stats.origins.length === 0}
                label="Messages come from an allowed origin"
                detail={
                  stats.origins.length
                    ? `Seen: ${stats.origins.join(", ")}. If a provider's messages are rejected as origin_not_allowed, add that origin to its NEXT_PUBLIC_*_EXTRA_ORIGINS variable.`
                    : "Press play inside the player."
                }
              />
              <Check
                ok={stats.foreignFrame === 0}
                pending={stats.total === 0}
                label="Messages come from our iframe window"
                detail={stats.foreignFrame ? `${stats.foreignFrame} came from another window. Playback events from those are ignored.` : undefined}
              />
              <Check
                ok={timeupdates > 0}
                pending={stats.total === 0}
                label="timeupdate events with currentTime"
                detail={`${timeupdates} received`}
              />
              <Check
                ok={live.duration !== null}
                pending={timeupdates === 0}
                label="Duration reported"
                detail={live.duration ? `${Math.round(live.duration)}s` : undefined}
              />
              <Check
                ok={avgGap !== null && avgGap <= 2000 && (maxGap ?? 0) <= 5000}
                pending={avgGap === null}
                label="Updates arrive steadily while playing"
                detail={avgGap === null ? undefined : `Average ${Math.round(avgGap)} ms, longest gap ${Math.round(maxGap ?? 0)} ms (pauses excluded only if no events arrive)`}
              />
              <Check
                ok={Boolean(stats.accepted.play) && Boolean(stats.accepted.pause)}
                pending={!stats.accepted.play && !stats.accepted.pause}
                label="play and pause events"
                detail={`play ${stats.accepted.play ?? 0}, pause ${stats.accepted.pause ?? 0}, ended ${stats.accepted.ended ?? 0}`}
              />
              <Check
                ok={Object.keys(stats.rejected).length === 0}
                pending={stats.total === 0}
                label="No malformed or unexpected messages"
                detail={Object.entries(stats.rejected).map(([k, v]) => `${k}: ${v}`).join(", ") || undefined}
              />
            </ul>
            <p className="mt-4 text-xs text-muted">
              Backward jumps seen: {stats.backwards} (expected only when you seek). MEDIA_DATA messages: {stats.accepted.MEDIA_DATA ?? 0}.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => dispatch({ type: "reset" })}>
              Clear log
            </Button>
          </section>
        </aside>
      </div>
    </div>
  );
}
