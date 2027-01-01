import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { z } from "zod";
import { PLAYER_WIDTH, WatchClient } from "@/components/player/WatchClient";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { first, toPositiveInt, type SearchParams } from "@/lib/params";
import type { PlaybackTarget } from "@/lib/streaming";
import { getDetails, getSeasonEpisodes } from "@/lib/tmdb";
import { getResumePosition } from "@/lib/library/history";
import { getCurrentUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { detailsHref, watchHref } from "@/lib/links";
import { tmdbImage } from "@/lib/tmdb/images";
import type { Episode, MediaDetails, TvDetails } from "@/types/media";

export const metadata: Metadata = { title: "Watch" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

const watchQuery = z.object({
  type: z.enum(["movie", "tv"]).catch("movie"),
  s: z.number().int().min(0).max(999),
  e: z.number().int().min(0).max(9999),
});

async function safe<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

/** Previous/next episode, crossing season boundaries when the show has more seasons. */
async function episodeNeighbours(show: TvDetails, season: number, episode: number, episodes: Episode[] | null) {
  if (!episodes) return {};
  const idx = episodes.findIndex((ep) => ep.episodeNumber === episode);
  if (idx === -1) return {};
  const link = (s: number, e: number) => watchHref("tv", show.id, s, e);

  let prevHref: string | undefined;
  if (idx > 0) prevHref = link(season, episodes[idx - 1].episodeNumber);
  else {
    const prevSeason = [...show.seasons].filter((x) => x.seasonNumber > 0 && x.seasonNumber < season).sort((a, b) => b.seasonNumber - a.seasonNumber)[0];
    const prevEpisodes = prevSeason ? await safe(getSeasonEpisodes(show.id, prevSeason.seasonNumber)) : null;
    const last = prevEpisodes?.at(-1);
    if (prevSeason && last) prevHref = link(prevSeason.seasonNumber, last.episodeNumber);
  }

  let nextHref: string | undefined;
  if (idx < episodes.length - 1) nextHref = link(season, episodes[idx + 1].episodeNumber);
  else {
    const nextSeason = show.seasons.filter((x) => x.seasonNumber > season).sort((a, b) => a.seasonNumber - b.seasonNumber)[0];
    if (nextSeason) nextHref = link(nextSeason.seasonNumber, 1);
  }
  return { prevHref, nextHref };
}

function WatchHeader({ heading, subheading, backHref, prevHref, nextHref }: {
  heading: string;
  subheading?: string;
  backHref: string;
  prevHref?: string;
  nextHref?: string;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <Link href={backHref} className="group/back mb-2 inline-flex items-center gap-1 text-sm text-muted transition-colors duration-200 hover:text-accent">
          <ChevronLeft className="size-4 transition-transform duration-200 group-hover/back:-translate-x-0.5 motion-reduce:transition-none" /> Back to details
        </Link>
        <h1 className="text-balance font-display text-3xl leading-tight tracking-tight md:text-4xl">{heading}</h1>
        {subheading && <p className="mt-1 text-sm text-muted md:text-base">{subheading}</p>}
      </div>
      {(prevHref || nextHref) && (
        <div className="flex flex-wrap gap-2">
          {prevHref && (
            <Link href={prevHref} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              <ChevronLeft /> Previous
            </Link>
          )}
          {nextHref && (
            <Link href={nextHref} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              Next <ChevronRight />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

async function WatchContent({ params, searchParams }: Props) {
  const id = toPositiveInt((await params).id);
  if (!id) notFound();
  const sp = await searchParams;
  const query = watchQuery.parse({
    type: first(sp.type),
    s: Number.parseInt(first(sp.s) ?? "1", 10) || 1,
    e: Number.parseInt(first(sp.e) ?? "1", 10) || 1,
  });

  // Playback only needs the TMDB id. Metadata enriches the page but never blocks it.
  const details: MediaDetails | null = await safe(getDetails(query.type, id));
  const title = details?.title ?? (query.type === "movie" ? `Movie ${id}` : `Series ${id}`);

  let target: PlaybackTarget;
  let subheading: string | undefined;
  let neighbours: { prevHref?: string; nextHref?: string } = {};

  if (query.type === "tv") {
    target = { type: "tv", tmdbId: id, season: query.s, episode: query.e };
    const episodes = await safe(getSeasonEpisodes(id, query.s));
    const current = episodes?.find((ep) => ep.episodeNumber === query.e);
    subheading = `Season ${query.s}, episode ${query.e}${current ? `: ${current.name}` : ""}`;
    if (details?.mediaType === "tv") neighbours = await episodeNeighbours(details, query.s, query.e, episodes);
  } else {
    target = { type: "movie", tmdbId: id };
    subheading = details?.year ? String(details.year) : undefined;
  }

  // Signed in: progress lives in the database. Signed out (or accounts not configured): this browser.
  const user = await getCurrentUser();
  const season = query.type === "tv" ? query.s : null;
  const episode = query.type === "tv" ? query.e : null;
  const resumeAt = user
    ? await getResumePosition(await createClient(), user.id, query.type, id, season, episode).catch(() => 0)
    : 0;

  const ambient = tmdbImage(details?.backdropPath, "w780");

  return (
    <>
      {ambient && (
        // A heavily blurred, dimmed copy of the artwork behind the page, like the light spilling from a screen in a dark room.
        <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
          <Image src={ambient} alt="" fill sizes="50vw" className="scale-125 object-cover opacity-50 blur-3xl saturate-150" />
          <div className="absolute inset-0 bg-gradient-to-b from-background/10 via-background/55 to-background" />
        </div>
      )}
    <WatchClient
      persistence={user ? { mode: "server", resumeAt } : { mode: "local" }}
      // Remount per title/episode so each gets a fresh player and progress lookup.
      key={`${query.type}-${id}-${query.s}-${query.e}`}
      target={target}
      meta={{
        mediaType: query.type,
        tmdbId: id,
        season: query.type === "tv" ? query.s : null,
        episode: query.type === "tv" ? query.e : null,
        title,
        posterPath: details?.posterPath ?? null,
        backdropPath: details?.backdropPath ?? null,
      }}
      title={title}
    >
      <WatchHeader
        heading={title}
        subheading={subheading}
        backHref={detailsHref(query.type, id)}
        {...neighbours}
      />
    </WatchClient>
    </>
  );
}

export default function WatchPage(props: Props) {
  return (
    <div className="pt-16">
      <Suspense
        fallback={
          <div className="px-3 pt-4 sm:px-6">
            <Skeleton className="mx-auto aspect-video rounded-xl" style={{ width: PLAYER_WIDTH }} aria-busy="true" aria-label="Loading player" />
          </div>
        }
      >
        <WatchContent {...props} />
      </Suspense>
    </div>
  );
}
