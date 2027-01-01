import { Suspense } from "react";
import { ContinueWatchingSection } from "@/components/home/ContinueWatchingSection";
import { GenreCollections } from "@/components/home/GenreCollections";
import { HeroBanner, HeroSkeleton } from "@/components/home/HeroBanner";
import { MediaRailSection, MediaRailSkeleton } from "@/components/movie/MediaRail";
import { GENRE } from "@/lib/links";
import { discover, getCollection, getTrending } from "@/lib/tmdb";

function Section({
  title,
  href,
  load,
}: {
  title: string;
  href?: string;
  load: () => Promise<import("@/types/media").MediaSummary[]>;
}) {
  return (
    <Suspense fallback={<MediaRailSkeleton title={title} />}>
      <MediaRailSection title={title} href={href} load={load} />
    </Suspense>
  );
}

export default function HomePage() {
  return (
    <>
      <Suspense fallback={<HeroSkeleton />}>
        <HeroBanner />
      </Suspense>
      <div className="space-y-12 pb-4 pt-8 md:space-y-14">
        <Suspense>
          <ContinueWatchingSection />
        </Suspense>
        <Section title="Trending movies" href="/explore?type=movie" load={() => getTrending("movie")} />
        <Section
          title="Popular series"
          href="/explore?type=tv"
          load={async () => (await getCollection("tv", "popular")).results}
        />
        <Section
          title="In theatres now"
          href="/explore?type=movie&sort=newest"
          load={async () => (await getCollection("movie", "now_playing")).results}
        />
        <Section
          title="Airing now"
          href="/explore?type=tv&sort=newest"
          load={async () => (await getCollection("tv", "on_the_air")).results}
        />
        <Section
          title="Top rated movies"
          href="/explore?type=movie&sort=rating"
          load={async () => (await getCollection("movie", "top_rated")).results}
        />
        <Section
          title="Top rated series"
          href="/explore?type=tv&sort=rating"
          load={async () => (await getCollection("tv", "top_rated")).results}
        />
        <Section
          title="Science fiction"
          href={`/explore?type=movie&genre=${GENRE.scifi}`}
          load={async () => (await discover({ type: "movie", genre: GENRE.scifi })).results}
        />
        <Section
          title="Thrillers"
          href={`/explore?type=movie&genre=${GENRE.thriller}`}
          load={async () => (await discover({ type: "movie", genre: GENRE.thriller })).results}
        />
        <Suspense>
          <GenreCollections />
        </Suspense>
      </div>
    </>
  );
}
