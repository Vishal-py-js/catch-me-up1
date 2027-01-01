"use client";

import { useState, useSyncExternalStore } from "react";
import { AnimatePresence } from "motion/react";
import { RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useProgressHydrated } from "@/hooks/useProgressHydrated";
import { useProgressRecorder, type ProgressMeta } from "@/hooks/useProgressRecorder";
import { getSavedSource, listProviders, saveSource, type PlaybackTarget } from "@/lib/streaming";
import { formatTimestamp } from "@/lib/utils";
import { isResumable, progressKey, useProgressStore } from "@/stores/progressStore";
import { usePlayerStore } from "@/stores/playerStore";
import { CatchMeUpPanel } from "./CatchMeUpPanel";
import { SourceTabs } from "./SourceTabs";
import { VideoPlayer } from "./VideoPlayer";

export interface WatchClientProps {
  target: PlaybackTarget;
  meta: ProgressMeta;
  title: string;
  /** `server`: signed in, resume position comes from the database. `local`: this browser only. */
  persistence: { mode: "server"; resumeAt: number } | { mode: "local" };
  /** Server-rendered title block and episode navigation, shown under the player. */
  children?: React.ReactNode;
}

const ACCENT = "E3A43A";

/**
 * The player is as wide as the window allows without being taller than it: its height is the window height minus the
 * header and the strip beneath it (so the whole picture and its title are visible without scrolling), and its width follows
 * from the 16:9 ratio. On a narrow phone, width is the limit instead.
 */
export const PLAYER_WIDTH = "min(100%, max(20rem, calc((100dvh - 12.5rem) * 16 / 9)))";

function Column({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full px-3 pb-12 pt-4 sm:px-6">
      <div className="mx-auto" style={{ width: PLAYER_WIDTH }}>
        {children}
      </div>
    </div>
  );
}

const noopSubscribe = () => () => undefined;

export function WatchClient(props: WatchClientProps) {
  const hydrated = useProgressHydrated();
  // The chosen video source is remembered in this browser, so the player is only built after hydration (no flash of the wrong one).
  const inBrowser = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!inBrowser || (props.persistence.mode === "local" && !hydrated)) {
    return (
      <Column>
        <Skeleton className="aspect-video w-full rounded-xl" aria-busy="true" aria-label="Loading player" />
        <div className="pt-4">{props.children}</div>
      </Column>
    );
  }
  return <Stage {...props} />;
}

/** Mounted only after saved progress is loaded, so the embed URL is correct on first render. */
function Stage({ target, meta, title, persistence, children }: WatchClientProps) {
  const [initialPosition] = useState(() => {
    if (persistence.mode === "server") return persistence.resumeAt;
    const entry = useProgressStore.getState().entries[progressKey(meta.mediaType, meta.tmdbId, meta.season, meta.episode)];
    return entry && isResumable(entry) ? Math.floor(entry.position) : 0;
  });
  const [startOver, setStartOver] = useState(false);
  const onPlayerEvent = useProgressRecorder(meta, persistence.mode);

  // Video source: the viewer's saved choice if it can play this title, otherwise the first source that can.
  const [options] = useState(() => listProviders(target).map(({ provider, supported }) => ({ id: provider.id, label: provider.label, supported })));
  const [source, setSource] = useState(() => {
    const saved = getSavedSource();
    return (options.find((o) => o.id === saved && o.supported) ?? options.find((o) => o.supported) ?? options[0])?.id;
  });
  const [switchedAt, setSwitchedAt] = useState<number | null>(null); // where playback was when the viewer changed source
  const [switches, setSwitches] = useState(0);
  const activeProvider = listProviders(target).find((p) => p.provider.id === source)?.provider;

  function selectSource(id: string) {
    if (id === source) return;
    const { currentTime } = usePlayerStore.getState();
    // Pick up a few seconds before where the viewer was; with nothing played yet, start from the usual place.
    setSwitchedAt(currentTime > 5 ? Math.floor(currentTime) - 3 : null);
    setSource(id);
    setSwitches((n) => n + 1);
    saveSource(id);
  }

  const startAt = switchedAt ?? (startOver ? 0 : initialPosition);

  // Catch Me Up asks about the moment the button was pressed, not a moving target.
  const [catchUp, setCatchUp] = useState<{ id: number; position: number; duration: number | null } | null>(null);
  const openCatchUp = () => {
    const { currentTime, duration } = usePlayerStore.getState();
    setCatchUp({ id: Date.now(), position: currentTime, duration });
  };

  return (
    <Column>
      <VideoPlayer
        // A fresh player for each source (and for "start over"); nothing here ever switches sources by itself.
        key={`${source}-${switches}-${startOver ? "fresh" : "resume"}`}
        providers={activeProvider ? [activeProvider] : undefined}
        target={target}
        startAt={startAt}
        title={title}
        color={ACCENT}
        onPlayerEvent={onPlayerEvent}
        overlay={
          <AnimatePresence>
            {catchUp && (
              <CatchMeUpPanel
                key="catch-me-up"
                target={meta}
                snapshot={catchUp}
                returnTo={`${typeof window === "undefined" ? "" : window.location.pathname + window.location.search}`}
                onClose={() => setCatchUp(null)}
                onRefresh={openCatchUp}
              />
            )}
          </AnimatePresence>
        }
      />

      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 pt-5">
        <div className="min-w-0 flex-1 basis-72">{children}</div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          {options.length > 1 && source && <SourceTabs options={options} activeId={source} onSelect={selectSource} />}
          <Button variant="outline" onClick={openCatchUp} className="shrink-0 border-accent/40 text-accent hover:border-accent hover:bg-accent/10">
            <Sparkles className="group-hover:rotate-12" /> Catch me up
          </Button>
        </div>
      </div>

      {initialPosition > 0 && !startOver && switchedAt === null && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-white/10 bg-white/[0.04] px-4 py-3 text-sm backdrop-blur">
          <p>Resumed from {formatTimestamp(initialPosition)}.</p>
          <Button variant="ghost" size="sm" onClick={() => setStartOver(true)}>
            <RotateCcw /> Start over
          </Button>
        </div>
      )}
    </Column>
  );
}
