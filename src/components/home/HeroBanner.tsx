import { Skeleton } from "@/components/ui/skeleton";
import { describeError } from "@/components/movie/SectionError";
import { getTrending } from "@/lib/tmdb";
import { tmdbImage } from "@/lib/tmdb/images";
import type { MediaSummary } from "@/types/media";
import { HeroCarousel, type HeroItem } from "./HeroCarousel";

const SLIDES = 5;

export function HeroSkeleton() {
  return (
    <div className="relative h-[clamp(460px,76dvh,820px)] w-full bg-surface" aria-busy="true" aria-label="Loading featured titles">
      <div className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-[1500px] space-y-4 px-5 pb-14 md:px-10">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-16 w-2/3 max-w-xl" />
        <Skeleton className="h-4 w-full max-w-md" />
        <Skeleton className="h-4 w-5/6 max-w-sm" />
      </div>
    </div>
  );
}

function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) out.push(a[i]);
    if (b[i]) out.push(b[i]);
  }
  return out;
}

export async function HeroBanner() {
  let pool: MediaSummary[];
  try {
    const [movies, shows] = await Promise.all([getTrending("movie", "day"), getTrending("tv", "day")]);
    pool = interleave(movies, shows);
  } catch (error) {
    const { message } = describeError(error);
    return (
      <div className="flex h-[clamp(320px,48dvh,480px)] items-end bg-surface px-5 pb-12 md:px-10">
        <div className="max-w-xl">
          <h1 className="font-display text-5xl">Lumen</h1>
          <p role="status" className="mt-3 text-sm text-muted">
            {message}
          </p>
        </div>
      </div>
    );
  }

  const items: HeroItem[] = pool
    .filter((m) => m.backdropPath && m.overview)
    .slice(0, SLIDES)
    .map((m) => ({
      key: `${m.mediaType}-${m.id}`,
      mediaType: m.mediaType,
      id: m.id,
      title: m.title,
      overview: m.overview,
      backdrop: tmdbImage(m.backdropPath, "original") as string,
      year: m.year,
      rating: m.rating,
    }));

  if (items.length === 0) return <HeroSkeleton />;
  return <HeroCarousel items={items} />;
}
