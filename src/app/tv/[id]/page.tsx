import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CastList } from "@/components/movie/CastList";
import { DetailHero } from "@/components/movie/DetailHero";
import { DetailSkeleton } from "@/components/movie/DetailSkeleton";
import { EpisodeList, SeasonTabs } from "@/components/movie/EpisodeList";
import { MediaRail } from "@/components/movie/MediaRail";
import { WatchlistButtonFallback } from "@/components/library/WatchlistButton";
import { WatchlistControl } from "@/components/library/WatchlistControl";
import { SectionError } from "@/components/movie/SectionError";
import { Skeleton } from "@/components/ui/skeleton";
import { first, toPositiveInt, type SearchParams } from "@/lib/params";
import { TmdbError, getTvShow } from "@/lib/tmdb";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const id = toPositiveInt((await params).id);
  if (!id) return { title: "Series" };
  try {
    const show = await getTvShow(id);
    return { title: show.title, description: show.overview.slice(0, 200) };
  } catch {
    return { title: "Series" };
  }
}

async function TvContent({ params, searchParams }: Props) {
  const id = toPositiveInt((await params).id);
  if (!id) notFound();

  let show;
  try {
    show = await getTvShow(id);
  } catch (error) {
    if (error instanceof TmdbError && error.status === 404) notFound();
    return (
      <div className="pt-32">
        <SectionError title="Series" error={error} />
      </div>
    );
  }

  // Regular seasons first; "Specials" (season 0) last.
  const seasons = [...show.seasons].sort((a, b) => (a.seasonNumber || 999) - (b.seasonNumber || 999));
  const requested = Number.parseInt(first((await searchParams).season) ?? "", 10);
  const current = seasons.some((s) => s.seasonNumber === requested)
    ? requested
    : (seasons.find((s) => s.seasonNumber > 0) ?? seasons[0])?.seasonNumber;

  return (
    <>
      <DetailHero item={show} playSeason={current && current > 0 ? current : 1} playEpisode={1}>
        <Suspense fallback={<WatchlistButtonFallback />}>
          <WatchlistControl mediaType="tv" tmdbId={show.id} nextPath={`/tv/${show.id}`} />
        </Suspense>
      </DetailHero>
      <div className="space-y-14">
        {current !== undefined && (
          <section className="mx-auto w-full max-w-[1500px] px-5 md:px-10">
            <h2 className="mb-4 font-display text-3xl leading-none md:text-4xl">Episodes</h2>
            <SeasonTabs tvId={show.id} seasons={seasons} current={current} />
            <Suspense fallback={<Skeleton className="h-64 w-full" />}>
              <EpisodeList tvId={show.id} season={current} />
            </Suspense>
          </section>
        )}
        <CastList cast={show.cast} />
        <MediaRail title="More like this" items={show.similar.slice(0, 20)} />
        <MediaRail title="You might also like" items={show.recommended.slice(0, 20)} />
      </div>
    </>
  );
}

export default function TvPage(props: Props) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <TvContent {...props} />
    </Suspense>
  );
}
