import type { Metadata } from "next";
import { Suspense } from "react";
import { X } from "lucide-react";
import { removeWatchlistItem } from "@/app/actions/library";
import { PosterCard } from "@/components/movie/PosterCard";
import { SectionError } from "@/components/movie/SectionError";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getWatchlist } from "@/lib/library/watchlist";
import { requireUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import type { WatchlistItem } from "@/types/library";
import type { MediaSummary } from "@/types/media";

export const metadata: Metadata = { title: "Watchlist", robots: { index: false } };

function toSummary(i: WatchlistItem): MediaSummary {
  return {
    id: i.tmdbId,
    mediaType: i.mediaType,
    title: i.title,
    overview: "",
    posterPath: i.posterPath,
    backdropPath: i.backdropPath,
    releaseDate: null,
    year: null,
    rating: null,
    voteCount: 0,
    genreIds: [],
  };
}

async function WatchlistContent() {
  const user = await requireUser("/watchlist");
  let items: WatchlistItem[];
  try {
    items = await getWatchlist(await createClient(), user.id);
  } catch (error) {
    return <SectionError title="Watchlist" error={error} />;
  }
  if (items.length === 0) {
    return (
      <p className="max-w-md text-muted">
        Nothing here yet. Use the Watchlist button on any movie or series to save it for later.
      </p>
    );
  }
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {items.map((item) => (
        <li key={`${item.mediaType}-${item.tmdbId}`} className="group relative">
          <PosterCard item={toSummary(item)} />
          <form action={removeWatchlistItem} className="absolute right-2 top-2">
            <input type="hidden" name="mediaType" value={item.mediaType} />
            <input type="hidden" name="tmdbId" value={item.tmdbId} />
            <button
              type="submit"
              aria-label={`Remove ${item.title} from watchlist`}
              className="hidden size-8 items-center justify-center rounded-full bg-black/80 hover:bg-raised group-hover:flex focus-visible:flex"
            >
              <X className="size-4" />
            </button>
          </form>
        </li>
      ))}
    </ul>
  );
}

export default function WatchlistPage() {
  return (
    <div className="mx-auto w-full max-w-[1500px] px-5 pb-8 pt-28 md:px-10">
      <PageHeader eyebrow="Your library" title="Watchlist" description="Everything you have saved for later." />
      <Suspense fallback={<Skeleton className="h-64 w-full" aria-busy="true" />}>
        <WatchlistContent />
      </Suspense>
    </div>
  );
}
