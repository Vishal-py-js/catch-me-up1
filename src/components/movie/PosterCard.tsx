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
      className="group/card block w-full"
      aria-label={`${item.title}${item.year ? `, ${item.year}` : ""}`}
    >
      <div className="relative isolate aspect-[2/3] overflow-hidden rounded-xl bg-surface transition-[translate,box-shadow] duration-700 ease-(--ease-cinematic) motion-safe:card-on:-translate-y-1.5 card-on:shadow-[0_28px_50px_-20px_rgba(0,0,0,0.9),0_10px_40px_-12px_rgba(139,92,246,0.45)]">
        {poster ? (
          <Image
            src={poster}
            alt=""
            fill
            sizes="(min-width: 1024px) 200px, (min-width: 640px) 170px, 140px"
            priority={priority}
            className="object-cover transition-[scale,filter] duration-1000 ease-(--ease-cinematic) motion-safe:card-on:scale-105 card-on:brightness-105"
          />
        ) : (
          <div className="flex size-full items-end p-3 font-display text-xl leading-tight text-muted">{item.title}</div>
        )}

        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-background/90 via-background/10 to-transparent opacity-0 transition-opacity duration-700 ease-(--ease-cinematic) card-on:opacity-100"
        />

        <span
          aria-hidden
          className="absolute left-1/2 top-1/2 flex size-14 -translate-x-1/2 -translate-y-1/2 scale-90 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white opacity-0 backdrop-blur-md transition-[opacity,scale] duration-500 ease-(--ease-cinematic) card-on:scale-100 card-on:opacity-100"
        >
          <Play className="ml-0.5 size-5 fill-current" />
        </span>

        <div
          aria-hidden
          className="absolute bottom-0 left-0 translate-y-2 p-3 opacity-0 transition-[opacity,translate] duration-500 ease-(--ease-cinematic) card-on:translate-y-0 card-on:opacity-100"
        >
          <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.14em] text-white/90 backdrop-blur-md">
            {item.mediaType === "movie" ? "Movie" : "Series"}
          </span>
        </div>

        {/* Hairline frame, drawn above the image */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-white/10 transition-shadow duration-700 ease-(--ease-cinematic) card-on:ring-accent/70"
        />
      </div>

      <div className="mt-3 flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-medium transition-colors duration-500 card-on:text-accent">{item.title}</p>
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
