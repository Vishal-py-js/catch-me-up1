import Image from "next/image";
import Link from "next/link";
import { Play } from "lucide-react";
import { watchHref } from "@/lib/links";
import { tmdbImage } from "@/lib/tmdb/images";
import { cn } from "@/lib/utils";
import type { Episode, SeasonSummary } from "@/types/media";
import { SectionError } from "./SectionError";
import { getSeasonEpisodes } from "@/lib/tmdb";

export function SeasonTabs({ tvId, seasons, current }: { tvId: number; seasons: SeasonSummary[]; current: number }) {
  return (
    <ul className="rail mb-6 flex gap-2 overflow-x-auto" aria-label="Seasons">
      {seasons.map((s) => (
        <li key={s.id}>
          <Link
            href={`/tv/${tvId}?season=${s.seasonNumber}`}
            scroll={false}
            aria-current={s.seasonNumber === current ? "true" : undefined}
            className={cn(
              "block whitespace-nowrap rounded-full border px-4 py-1.5 text-sm transition-[color,background-color,border-color,transform] duration-200 hover:-translate-y-px",
              s.seasonNumber === current
                ? "border-accent bg-accent font-semibold text-accent-ink"
                : "border-line text-foreground/90 hover:border-muted",
            )}
          >
            {s.seasonNumber === 0 ? "Specials" : `Season ${s.seasonNumber}`}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export async function EpisodeList({ tvId, season }: { tvId: number; season: number }) {
  let episodes: Episode[];
  try {
    episodes = await getSeasonEpisodes(tvId, season);
  } catch (error) {
    return <SectionError title="Episodes" error={error} />;
  }
  if (episodes.length === 0) return <p className="text-muted">No episodes are listed for this season yet.</p>;

  return (
    <ol className="divide-y divide-white/10 border-y border-white/10">
      {episodes.map((e) => {
        const still = tmdbImage(e.stillPath, "w300");
        return (
          <li key={e.id}>
            <Link
              href={watchHref("tv", tvId, e.seasonNumber, e.episodeNumber)}
              className="group/ep -mx-3 flex gap-4 rounded-lg px-3 py-4 transition-colors duration-200 hover:bg-white/[0.06] focus-visible:bg-white/[0.06] md:gap-6"
            >
              <div className="relative aspect-video w-36 shrink-0 overflow-hidden rounded-md bg-surface ring-1 ring-white/10 md:w-56">
                {still && <Image src={still} alt="" fill sizes="224px" className="object-cover transition-transform duration-500 ease-out group-hover/ep:scale-105 motion-reduce:transition-none" />}
                <div className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition duration-300 group-hover/ep:bg-black/50 group-hover/ep:opacity-100 group-focus-visible/ep:bg-black/50 group-focus-visible/ep:opacity-100">
                  <span className="flex size-11 scale-75 items-center justify-center rounded-full bg-accent text-accent-ink transition-transform duration-300 group-hover/ep:scale-100 group-focus-visible/ep:scale-100">
                    <Play className="ml-0.5 size-5 fill-current" aria-hidden />
                  </span>
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium transition-colors duration-200 group-hover/ep:text-accent">
                  <span className="text-muted">{e.episodeNumber}.</span> {e.name}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {[e.airDate, e.runtime ? `${e.runtime} min` : null].filter(Boolean).join(", ")}
                </p>
                {e.overview && <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-foreground/80">{e.overview}</p>}
              </div>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
