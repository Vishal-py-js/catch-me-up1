"use client";

import Image from "next/image";
import Link from "next/link";
import { useMemo } from "react";
import { Play, X } from "lucide-react";
import { Rail } from "@/components/movie/Rail";
import { RailHeading } from "@/components/movie/MediaRail";
import { useProgressHydrated } from "@/hooks/useProgressHydrated";
import { watchHref } from "@/lib/links";
import { tmdbImage } from "@/lib/tmdb/images";
import { formatTimestamp } from "@/lib/utils";
import { isResumable, useProgressStore, type ProgressEntry } from "@/stores/progressStore";

/** Presentational rail shared by the local (signed-out) and account (signed-in) variants. */
export function ContinueRail({ items, onRemove }: { items: ProgressEntry[]; onRemove: (key: string) => void }) {
  if (items.length === 0) return null;
  return (
    <section className="mx-auto w-full max-w-[1500px] px-5 md:px-10">
      <RailHeading title="Continue watching" />
      <Rail label="Continue watching">
        {items.map((e) => {
          const img = tmdbImage(e.backdropPath ?? e.posterPath, "w780");
          const pct = e.duration > 0 ? Math.min(100, (e.position / e.duration) * 100) : 0;
          return (
            <li key={e.key} className="group/cw relative w-[260px] shrink-0 snap-start sm:w-[300px]">
              <Link href={watchHref(e.mediaType, e.tmdbId, e.season ?? undefined, e.episode ?? undefined)} className="block">
                <div className="relative aspect-video overflow-hidden rounded-md bg-surface ring-1 ring-white/10 transition-[transform,box-shadow] duration-300 ease-out group-hover/cw:-translate-y-1 group-hover/cw:shadow-[0_22px_44px_-16px_rgba(0,0,0,0.95),0_0_0_2px_rgba(227,164,58,0.85)] motion-reduce:transition-none">
                  {img && <Image src={img} alt="" fill sizes="300px" className="object-cover transition-transform duration-500 ease-out group-hover/cw:scale-105 motion-reduce:transition-none" />}
                  <span aria-hidden className="absolute left-1/2 top-1/2 flex size-11 -translate-x-1/2 -translate-y-1/2 scale-75 items-center justify-center rounded-full bg-accent text-accent-ink opacity-0 shadow-xl transition-[opacity,transform] duration-300 group-hover/cw:scale-100 group-hover/cw:opacity-100">
                    <Play className="ml-0.5 size-5 fill-current" />
                  </span>
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/70">
                    <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <p className="mt-3 truncate text-sm font-medium transition-colors duration-200 group-hover/cw:text-accent">{e.title}</p>
                <p className="text-xs text-muted">
                  {e.mediaType === "tv" ? `Season ${e.season}, episode ${e.episode}. ` : ""}
                  Resume at {formatTimestamp(e.position)}
                </p>
              </Link>
              <button
                type="button"
                onClick={() => onRemove(e.key)}
                aria-label={`Remove ${e.title} from continue watching`}
                className="absolute right-2 top-2 hidden size-7 items-center justify-center rounded-full bg-black/80 hover:bg-raised group-hover:flex focus-visible:flex"
              >
                <X className="size-4" />
              </button>
            </li>
          );
        })}
      </Rail>
    </section>
  );
}

/** Signed-out variant: resumable titles from this device. */
export function ContinueWatching() {
  const hydrated = useProgressHydrated();
  const entries = useProgressStore((s) => s.entries);
  const remove = useProgressStore((s) => s.remove);

  const items = useMemo(
    () =>
      Object.values(entries)
        .filter(isResumable)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 20),
    [entries],
  );

  if (!hydrated) return null;
  return <ContinueRail items={items} onRemove={remove} />;
}
