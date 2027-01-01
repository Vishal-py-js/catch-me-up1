import { create } from "zustand";
import type { PlayerEvent } from "@/lib/streaming";

/**
 * Live playback state, fed by Vidy postMessage events.
 * This is the single source of truth for "where is the viewer right now",
 * which Catch Me Up (Phase 3) will read to bound subtitle extraction.
 */
export type PlaybackStatus = "idle" | "playing" | "paused" | "ended";

interface PlayerState {
  status: PlaybackStatus;
  /** Seconds. */
  currentTime: number;
  /** Seconds; null until the player reports one. */
  duration: number | null;
  /** performance.now()-style wall clock (ms) of the last accepted event. */
  lastEventAt: number | null;
  applyEvent: (e: PlayerEvent) => void;
  reset: () => void;
}

const initial = { status: "idle" as PlaybackStatus, currentTime: 0, duration: null, lastEventAt: null };

export const usePlayerStore = create<PlayerState>((set) => ({
  ...initial,
  applyEvent: (e) =>
    set((s) => ({
      status:
        e.event === "play" ? "playing" : e.event === "pause" ? "paused" : e.event === "ended" ? "ended" : s.status === "idle" ? "playing" : s.status,
      currentTime: e.currentTime,
      duration: e.duration ?? s.duration,
      lastEventAt: Date.now(),
    })),
  reset: () => set(initial),
}));
