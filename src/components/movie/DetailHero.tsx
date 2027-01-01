import Image from "next/image";
import Link from "next/link";
import { Play, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { watchHref } from "@/lib/links";
import { tmdbImage } from "@/lib/tmdb/images";
import { formatRuntime } from "@/lib/utils";
import type { MediaDetails } from "@/types/media";

export function DetailHero({ item, playSeason, playEpisode, children }: {
  item: MediaDetails;
  playSeason?: number;
  playEpisode?: number;
  children?: React.ReactNode;
}) {
  const backdrop = tmdbImage(item.backdropPath, "original");
  const poster = tmdbImage(item.posterPath, "w500");
  const runtime = formatRuntime(item.runtime);
  const meta = [
    item.year,
    item.mediaType === "tv" && item.numberOfSeasons
      ? `${item.numberOfSeasons} season${item.numberOfSeasons === 1 ? "" : "s"}`
      : null,
    runtime ? (item.mediaType === "tv" ? `${runtime} per episode` : runtime) : null,
    item.status && item.mediaType === "tv" ? item.status : null,
  ].filter(Boolean);

  return (
    <section data-hero className="relative isolate overflow-hidden">
      {backdrop && <Image src={backdrop} alt="" fill priority sizes="100vw" className="-z-10 object-cover object-[center_20%]" />}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-background via-background/85 to-background/35" />
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-t from-background via-background/40 to-black/40" />
      <div className="animate-fade-up mx-auto flex w-full max-w-[1500px] flex-col gap-8 px-5 pb-14 pt-28 md:flex-row md:gap-12 md:px-10 md:pb-16 md:pt-40">
        <div className="relative mx-auto aspect-[2/3] w-48 shrink-0 overflow-hidden rounded-lg bg-surface shadow-[0_30px_70px_-20px_rgba(0,0,0,0.95)] ring-1 ring-white/15 md:mx-0 md:w-72">
          {poster && <Image src={poster} alt={`Poster for ${item.title}`} fill priority sizes="288px" className="object-cover" />}
        </div>
        <div className="max-w-2xl">
          <h1 className="text-balance font-display text-5xl leading-[1.05] tracking-tight md:text-7xl">{item.title}</h1>
          {item.tagline && <p className="mt-3 font-display text-2xl italic text-muted">{item.tagline}</p>}
          <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
            {item.rating ? (
              <span className="flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 font-medium text-foreground backdrop-blur">
                <Star className="size-3.5 fill-accent text-accent" aria-hidden />
                {item.rating.toFixed(1)}
                <span className="sr-only"> from {item.voteCount.toLocaleString("en-US")} votes</span>
              </span>
            ) : null}
            {meta.map((m, i) => (
              <span key={i}>{m}</span>
            ))}
          </p>
          {item.genres.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {item.genres.map((g) => (
                <li key={g.id}>
                  <Link
                    href={`/explore?type=${item.mediaType}&genre=${g.id}`}
                    className="block rounded-full border border-white/20 px-3 py-1 text-xs text-foreground/90 transition-[color,background-color,border-color,transform] duration-200 hover:-translate-y-px hover:border-accent hover:bg-accent/10 hover:text-accent motion-reduce:transition-none"
                  >
                    {g.name}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-6 text-pretty text-base leading-relaxed text-foreground/90 md:text-lg">
            {item.overview || "No description is available yet."}
          </p>
          {item.credits.length > 0 && (
            <p className="mt-5 text-sm text-muted">
              {item.mediaType === "movie" ? "Directed by" : "Created by"}{" "}
              <span className="text-foreground">{item.credits.join(", ")}</span>
            </p>
          )}
          <div className="mt-8 flex flex-wrap items-start gap-3">
            <Button asChild size="lg">
              <Link href={watchHref(item.mediaType, item.id, playSeason, playEpisode)}>
                <Play className="fill-current" />
                {item.mediaType === "tv" ? `Play S${playSeason ?? 1} E${playEpisode ?? 1}` : "Play"}
              </Link>
            </Button>
            {children}
          </div>
        </div>
      </div>
    </section>
  );
}
