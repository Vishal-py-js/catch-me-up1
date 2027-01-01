import Image from "next/image";
import Link from "next/link";
import { Play, Star } from "lucide-react";
import { detailsHref } from "@/lib/links";
import { tmdbImage } from "@/lib/tmdb/images";
import type { MediaSummary } from "@/types/media";

export function PosterCard({ item, priority = false }: { item: MediaSummary; priority?: boolean }) {
  const poster = tmdbImage(item.posterPath, "w342");
  return (
    <Link
      href={detailsHref(item.mediaType, item.id)}
      className="group/card block w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-4 focus-visible:ring-offset-background"
      aria-label={`${item.title}${item.year ? `, ${item.year}` : ""}`}
    >
      <div
        className="relative aspect-[2/3] overflow-hidden rounded-md bg-surface ring-1 ring-white/10 transition-[transform,box-shadow] duration-300 ease-out card-on:-translate-y-1.5 card-on:shadow-[0_24px_48px_-16px_rgba(0,0,0,0.95),0_0_0_2px_rgba(227,164,58,0.85)] motion-reduce:transition-none motion-reduce:transform-none"
      >
        {poster ? (
          <Image
            src={poster}
            alt=""
            fill
            sizes="(min-width: 1024px) 200px, (min-width: 640px) 170px, 140px"
            priority={priority}
            className="object-cover transition-transform duration-500 ease-out card-on:scale-[1.07] motion-reduce:transition-none motion-reduce:transform-none"
          />
        ) : (
          <div className="flex size-full items-end p-3 font-display text-xl leading-tight text-muted">{item.title}</div>
        )}

        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent opacity-0 transition-opacity duration-300 card-on:opacity-100 motion-reduce:transition-none"
        />
        <span
          aria-hidden
          className="absolute left-1/2 top-1/2 flex size-12 -translate-x-1/2 -translate-y-1/2 scale-75 items-center justify-center rounded-full bg-accent text-accent-ink opacity-0 shadow-xl transition-[opacity,transform] duration-300 ease-out card-on:scale-100 card-on:opacity-100 motion-reduce:transition-none"
        >
          <Play className="ml-0.5 size-5 fill-current" />
        </span>
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 flex items-center gap-2 p-3 text-xs font-medium text-white/90 opacity-0 transition-[opacity,transform] duration-300 ease-out translate-y-2 card-on:translate-y-0 card-on:opacity-100 motion-reduce:transition-none"
        >
          <span className="rounded bg-white/15 px-1.5 py-0.5 backdrop-blur">{item.mediaType === "movie" ? "Movie" : "Series"}</span>
          {item.year && <span>{item.year}</span>}
        </div>
      </div>

      <div className="mt-3 flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-medium transition-colors duration-200 card-on:text-accent">{item.title}</p>
        {item.rating !== null && (
          <p className="flex shrink-0 items-center gap-1 text-xs text-muted">
            <Star className="size-3 fill-accent text-accent" aria-hidden />
            {item.rating.toFixed(1)}
          </p>
        )}
      </div>
      {item.year && <p className="text-xs text-muted">{item.year}</p>}
    </Link>
  );
}
