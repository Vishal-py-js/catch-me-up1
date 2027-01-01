"use client";

import { useCallback, useEffect, useRef } from "react";
import type { PlayerEvent } from "@/lib/streaming";
import { FINISHED_RATIO, progressKey } from "@/lib/library/resume";
import { usePlayerStore } from "@/stores/playerStore";
import { useProgressStore, type ProgressEntry } from "@/stores/progressStore";

export type ProgressMeta = Pick<
  ProgressEntry,
  "mediaType" | "tmdbId" | "season" | "episode" | "title" | "posterPath" | "backdropPath"
>;

/** `server` saves to the signed-in user's Supabase history; `local` keeps progress in this browser. */
export type PersistenceMode = "local" | "server";

const SAVE_INTERVAL_MS: Record<PersistenceMode, number> = { local: 5_000, server: 15_000 };

function saveLocal(meta: ProgressMeta, position: number, duration: number, finished: boolean) {
  const key = progressKey(meta.mediaType, meta.tmdbId, meta.season, meta.episode);
  if (finished) useProgressStore.getState().remove(key);
  else if (position > 0) useProgressStore.getState().save({ ...meta, key, position, duration });
}

function saveServer(meta: ProgressMeta, position: number, duration: number, finished: boolean) {
  void fetch("/api/history", {
    method: "POST",
    headers: { "content-type": "application/json" },
    keepalive: true, // lets the final save complete while the tab is closing
    body: JSON.stringify({
      entry: {
        mediaType: meta.mediaType,
        tmdbId: meta.tmdbId,
        season: meta.season,
        episode: meta.episode,
        title: meta.title,
        posterPath: meta.posterPath,
        backdropPath: meta.backdropPath,
        position,
        duration,
        completed: finished,
      },
    }),
  })
    .then((res) => {
      // Session expired mid-watch: keep the position on this device instead of losing it.
      if (res.status === 401) saveLocal(meta, position, duration, finished);
    })
    .catch(() => undefined);
}

/**
 * Feeds Vidy events into the live player store and persists progress
 * (throttled, plus on pause / end / tab hide / unmount).
 */
export function useProgressRecorder(meta: ProgressMeta, mode: PersistenceMode = "local") {
  const metaRef = useRef(meta);
  const modeRef = useRef(mode);
  const lastSave = useRef(0);
  const latest = useRef<{ position: number; duration: number } | null>(null);

  useEffect(() => {
    metaRef.current = meta;
    modeRef.current = mode;
  });

  const flush = useCallback((ended = false) => {
    const snap = latest.current;
    if (!snap) return;
    const position = Math.floor(snap.position);
    const duration = Math.floor(snap.duration);
    const finished = ended || (duration > 0 && position / duration >= FINISHED_RATIO);
    if (modeRef.current === "server") saveServer(metaRef.current, position, duration, finished);
    else saveLocal(metaRef.current, position, duration, finished);
    lastSave.current = Date.now();
  }, []);

  useEffect(() => {
    const onHide = () => document.visibilityState === "hidden" && flush();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide as () => void);
    const reset = usePlayerStore.getState().reset;
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide as () => void);
      flush();
      reset();
    };
  }, [flush]);

  return useCallback(
    (e: PlayerEvent) => {
      usePlayerStore.getState().applyEvent(e);
      const duration = e.duration ?? usePlayerStore.getState().duration ?? 0;
      latest.current = { position: e.currentTime, duration };
      if (e.event === "ended") flush(true);
      else if (e.event === "pause") flush();
      else if (Date.now() - lastSave.current >= SAVE_INTERVAL_MS[modeRef.current]) flush();
    },
    [flush],
  );
}
