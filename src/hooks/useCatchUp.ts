"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SummaryMode } from "@/lib/ai/modes";
import type { CatchUpErrorCode, CatchUpResult } from "@/lib/catchup/schemas";
import type { ProgressMeta } from "@/hooks/useProgressRecorder";

export interface CatchUpSnapshot {
  /** Position in seconds when the viewer asked. */
  position: number;
  duration: number | null;
}

export type CatchUpState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; result: CatchUpResult }
  | { status: "error"; code: CatchUpErrorCode | "network"; message: string; retryAfterSeconds?: number; hint?: string; httpStatus?: number };

type Target = Pick<ProgressMeta, "mediaType" | "tmdbId" | "season" | "episode">;

const FALLBACK_MESSAGE = "Something went wrong. Try again.";

/**
 * Requests recaps from /api/catch-up. The position is a snapshot taken when the viewer asked (not a live value), so
 * switching modes does not shift what is covered. Results are remembered per mode and minute while the panel is open.
 */
export function useCatchUp(target: Target) {
  const [state, setState] = useState<CatchUpState>({ status: "idle" });
  const controller = useRef<AbortController | null>(null);
  const memo = useRef(new Map<string, CatchUpResult>());
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  });

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
  }, []);

  useEffect(() => cancel, [cancel]);

  const run = useCallback(
    async (mode: SummaryMode, snapshot: CatchUpSnapshot) => {
      cancel();
      const t = targetRef.current;
      const key = `${mode}|${Math.floor(snapshot.position / 60)}`;
      const hit = memo.current.get(key);
      if (hit) {
        setState({ status: "success", result: hit });
        return;
      }

      const ctrl = new AbortController();
      controller.current = ctrl;
      setState({ status: "loading" });
      try {
        const res = await fetch("/api/catch-up", {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            mediaType: t.mediaType,
            tmdbId: t.tmdbId,
            season: t.season,
            episode: t.episode,
            position: snapshot.position,
            duration: snapshot.duration,
            mode,
            language: "en",
          }),
        });
        const body: unknown = await res.json().catch(() => null);
        if (res.ok && body && typeof (body as CatchUpResult).summary === "string") {
          const result = body as CatchUpResult;
          memo.current.set(key, result);
          setState({ status: "success", result });
        } else {
          const e = (body ?? {}) as { error?: CatchUpErrorCode; message?: string; hint?: string };
          setState({
            status: "error",
            code: e.error ?? "ai_unavailable",
            message: e.message ?? FALLBACK_MESSAGE,
            hint: typeof e.hint === "string" ? e.hint : undefined,
            httpStatus: res.status,
            retryAfterSeconds: Number(res.headers.get("Retry-After")) || undefined,
          });
        }
      } catch (error) {
        if ((error as Error).name === "AbortError") return; // superseded by a newer request
        setState({ status: "error", code: "network", message: "Couldn't reach the server. Check your connection and try again." });
      }
    },
    [cancel],
  );

  return { state, run, cancel };
}
