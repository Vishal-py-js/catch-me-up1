import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CastList } from "@/components/movie/CastList";
import { DetailHero } from "@/components/movie/DetailHero";
import { DetailSkeleton } from "@/components/movie/DetailSkeleton";
import { MediaRail } from "@/components/movie/MediaRail";
import { WatchlistButtonFallback } from "@/components/library/WatchlistButton";
import { WatchlistControl } from "@/components/library/WatchlistControl";
import { SectionError } from "@/components/movie/SectionError";
import { toPositiveInt } from "@/lib/params";
import { TmdbError, getMovie } from "@/lib/tmdb";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = toPositiveInt((await params).id);
  if (!id) return { title: "Movie" };
  try {
    const movie = await getMovie(id);
    return { title: movie.title, description: movie.overview.slice(0, 200) };
  } catch {
    return { title: "Movie" };
  }
}

async function MovieContent({ params }: Props) {
  const id = toPositiveInt((await params).id);
  if (!id) notFound();

  let movie;
  try {
    movie = await getMovie(id);
  } catch (error) {
    if (error instanceof TmdbError && error.status === 404) notFound();
    return (
      <div className="pt-32">
        <SectionError title="Movie" error={error} />
      </div>
    );
  }

  return (
    <>
      <DetailHero item={movie}>
        <Suspense fallback={<WatchlistButtonFallback />}>
          <WatchlistControl mediaType="movie" tmdbId={movie.id} nextPath={`/movie/${movie.id}`} />
        </Suspense>
      </DetailHero>
      <div className="space-y-14">
        <CastList cast={movie.cast} />
        <MediaRail title="More like this" items={movie.similar.slice(0, 20)} />
        <MediaRail title="You might also like" items={movie.recommended.slice(0, 20)} />
      </div>
    </>
  );
}

export default function MoviePage(props: Props) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <MovieContent {...props} />
    </Suspense>
  );
}
