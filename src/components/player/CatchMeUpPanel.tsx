"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { CatchUpSummary } from "@/components/ai/CatchUpSummary";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DiagnosticsDisclosure } from "./DiagnosticsDisclosure";
import { useCatchUp, type CatchUpSnapshot } from "@/hooks/useCatchUp";
import type { ProgressMeta } from "@/hooks/useProgressRecorder";
import { MODE_CONFIG, SUMMARY_MODES, type SummaryMode } from "@/lib/ai/modes";
import { cn, formatTimestamp } from "@/lib/utils";
import { usePlayerStore } from "@/stores/playerStore";

interface Props {
  target: Pick<ProgressMeta, "mediaType" | "tmdbId" | "season" | "episode">;
  /** Taken when the viewer pressed the button. Changing `id` asks for a fresh recap. */
  snapshot: CatchUpSnapshot & { id: number };
  /** Where to return after signing in. */
  returnTo: string;
  onClose: () => void;
  onRefresh: () => void;
}

/** Slide-in panel over the video. Recaps cover only what the viewer has already watched. */
export function CatchMeUpPanel({ target, snapshot, returnTo, onClose, onRefresh }: Props) {
  const [mode, setMode] = useState<SummaryMode>("quick");
  const { state, run } = useCatchUp(target);
  const closeRef = useRef<HTMLButtonElement>(null);
  const liveTime = usePlayerStore((s) => s.currentTime);
  const playerHeardFrom = usePlayerStore((s) => s.lastEventAt !== null);
  // Nothing to recap until the player has reported a position. The panel says so instead of staying silent.
  const noPosition = snapshot.position <= 0;

  useEffect(() => {
    if (noPosition) return;
    void run(mode, snapshot);
  }, [mode, snapshot, run, noPosition]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const behind = liveTime - snapshot.position > 90;

  return (
    <motion.aside
      role="dialog"
      aria-label="Catch me up"
      initial={{ opacity: 0, x: 28 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 28 }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="absolute inset-0 z-20 flex flex-col border-line bg-black/90 backdrop-blur-md sm:inset-y-0 sm:left-auto sm:right-0 sm:w-[390px] sm:border-l"
    >
      <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="font-display text-3xl leading-none">Catch me up</h2>
          {!noPosition && <p className="mt-1.5 text-xs text-muted">You were at {formatTimestamp(snapshot.position)}</p>}
        </div>
        <Button ref={closeRef} variant="ghost" size="icon" onClick={onClose} aria-label="Close recap">
          <X />
        </Button>
      </header>

      <div role="radiogroup" aria-label="Recap type" className="flex flex-wrap gap-2 border-b border-line px-5 py-3">
        {SUMMARY_MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => setMode(m)}
            disabled={noPosition}
            className={cn(
              "disabled:opacity-50",
              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              mode === m ? "border-accent bg-accent text-accent-ink" : "border-line text-foreground/90 hover:border-muted",
            )}
          >
            {MODE_CONFIG[m].label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5" aria-live="polite" aria-busy={state.status === "loading"}>
        {noPosition && (
          <div role="status" className="space-y-4">
            <p className="text-sm leading-relaxed">
              {playerHeardFrom
                ? "You're right at the start, so there's nothing to recap yet."
                : "Press play in the video, then choose Check again. Catch me up recaps what you've already watched, so it needs to know where you are."}
            </p>
            {!playerHeardFrom && (
              <p className="text-xs leading-relaxed text-muted">
                If the video is already playing and this doesn&apos;t change, the player isn&apos;t reporting its position, and a recap isn&apos;t possible.
              </p>
            )}
            <Button size="sm" variant="outline" onClick={onRefresh}>
              <RefreshCw /> Check again
            </Button>
          </div>
        )}

        {!noPosition && state.status === "loading" && (
          <div className="space-y-3" aria-label="Writing your recap">
            {[92, 100, 84, 96, 70].map((w, i) => (
              <Skeleton key={i} className="h-4" style={{ width: `${w}%` }} />
            ))}
          </div>
        )}

        {!noPosition && state.status === "success" && (
          <>
            <CatchUpSummary text={state.result.summary} />
            <p className="mt-6 text-xs leading-relaxed text-muted">
              {state.result.coverage.windowStartSeconds !== null
                ? `Covers ${formatTimestamp(state.result.coverage.windowStartSeconds)} to ${formatTimestamp(state.result.coverage.coveredUpToSeconds)}.`
                : `Covers everything up to ${formatTimestamp(state.result.coverage.coveredUpToSeconds)}.`}{" "}
              It stays a little behind where you are so nothing gets spoiled.
            </p>
            {state.result.warnings.includes("unverified_names") && (
              <p role="note" className="mt-3 rounded-md border border-line bg-surface p-3 text-xs text-muted">
                A few names in this recap may not come straight from the dialogue. Treat them with care.
              </p>
            )}
          </>
        )}

        {!noPosition && state.status === "error" && (
          <div role="alert" className="space-y-4">
            <p className="text-sm leading-relaxed">
              {state.code === "rate_limited" && state.retryAfterSeconds
                ? `${state.message} (about ${state.retryAfterSeconds}s)`
                : state.message}
            </p>
            {state.code === "sign_in_required" ? (
              <Button asChild size="sm">
                <Link href={`/login?next=${encodeURIComponent(returnTo)}`}>Sign in</Link>
              </Button>
            ) : state.code === "no_subtitles" || state.code === "track_mismatch" || state.code === "ai_not_configured" || state.code === "ai_blocked" ? null : (
              <Button size="sm" variant="outline" onClick={() => void run(mode, snapshot)}>
                <RefreshCw /> Try again
              </Button>
            )}
            {state.hint && (
              <p className="border-l-2 border-line pl-3 text-xs leading-relaxed text-muted">
                <span className="font-medium text-foreground/80">Setup hint (development only):</span> {state.hint}
              </p>
            )}
          </div>
        )}

        <DiagnosticsDisclosure
          lastRequest={
            state.status === "error"
              ? { httpStatus: state.httpStatus, error: state.code, message: state.message, hint: state.hint }
              : state.status === "success"
                ? { httpStatus: 200, cached: state.result.cached }
                : null
          }
        />
      </div>

      {behind && (
        <footer className="border-t border-line px-5 py-3">
          <Button variant="secondary" size="sm" className="w-full" onClick={onRefresh}>
            <RefreshCw /> Update to {formatTimestamp(liveTime)}
          </Button>
        </footer>
      )}
    </motion.aside>
  );
}
