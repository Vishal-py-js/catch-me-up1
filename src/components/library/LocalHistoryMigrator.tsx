"use client";

import { useEffect, useRef } from "react";
import { useProgressHydrated } from "@/hooks/useProgressHydrated";
import { useProgressStore } from "@/stores/progressStore";

/**
 * After signing in, uploads progress saved in this browser (one time) so it joins the account history.
 * Existing cloud rows win. Local entries are cleared only after the server confirms the import.
 */
export function LocalHistoryMigrator() {
  const hydrated = useProgressHydrated();
  const started = useRef(false);

  useEffect(() => {
    if (!hydrated || started.current) return;
    const entries = Object.values(useProgressStore.getState().entries).slice(0, 200);
    if (entries.length === 0) return;
    started.current = true;

    void fetch("/api/history", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        import: true,
        entries: entries.map((e) => ({
          mediaType: e.mediaType,
          tmdbId: e.tmdbId,
          season: e.season,
          episode: e.episode,
          title: e.title,
          posterPath: e.posterPath,
          backdropPath: e.backdropPath,
          position: e.position,
          duration: e.duration,
          watchedAt: e.updatedAt,
        })),
      }),
    })
      .then((res) => {
        if (res.ok) entries.forEach((e) => useProgressStore.getState().remove(e.key));
      })
      .catch(() => undefined);
  }, [hydrated]);

  return null;
}
