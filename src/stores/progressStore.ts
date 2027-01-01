import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import type { ProgressEntry } from "@/types/library";
import { FINISHED_RATIO, MIN_RESUME_SECONDS, isResumable, progressKey } from "@/lib/library/resume";

/**
 * Local playback progress (Phase 1). Phase 2 moves this to Supabase `watch_history`
 * behind the same shape, keyed by TMDB id.
 */
export type { ProgressEntry };
export { FINISHED_RATIO, MIN_RESUME_SECONDS, isResumable, progressKey };

interface ProgressState {
  entries: Record<string, ProgressEntry>;
  save: (entry: Omit<ProgressEntry, "updatedAt">) => void;
  remove: (key: string) => void;
}

const MAX_ENTRIES = 200;

export const useProgressStore = create<ProgressState>()(
  persist(
    (set) => ({
      entries: {},
      save: (entry) =>
        set((s) => {
          const entries = { ...s.entries, [entry.key]: { ...entry, updatedAt: Date.now() } };
          const keys = Object.keys(entries);
          if (keys.length > MAX_ENTRIES) {
            keys
              .sort((a, b) => entries[a].updatedAt - entries[b].updatedAt)
              .slice(0, keys.length - MAX_ENTRIES)
              .forEach((k) => delete entries[k]);
          }
          return { entries };
        }),
      remove: (key) =>
        set((s) => {
          const entries = { ...s.entries };
          delete entries[key];
          return { entries };
        }),
    }),
    {
      name: "streamline:progress:v1",
      storage: createJSONStorage(() => localStorage),
      skipHydration: true, // hydrated on the client after mount to avoid SSR mismatches
      version: 1,
    },
  ),
);
