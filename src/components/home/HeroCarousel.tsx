"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Info, Play, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { detailsHref, watchHref } from "@/lib/links";
import { cn } from "@/lib/utils";
import type { MediaType } from "@/types/media";

export interface HeroItem {
  key: string;
  mediaType: MediaType;
  id: number;
  title: string;
  overview: string;
  backdrop: string;
  year: number | null;
  rating: number | null;
}

export const HERO_INTERVAL_MS = 8000;

function subscribeReducedMotion(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const reducedMotionNow = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Full-width banner that rotates through the top trending titles. It pauses while the pointer or keyboard focus is
 * inside it, never auto-rotates for people who prefer reduced motion, and always finishes with a fade into the page
 * (no content is pulled up over it).
 */
export function HeroCarousel({ items }: { items: HeroItem[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduced = useSyncExternalStore(subscribeReducedMotion, reducedMotionNow, () => false);
  const many = items.length > 1;

  useEffect(() => {
    if (!many || paused || reduced) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % items.length), HERO_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [index, paused, reduced, many, items.length]);

  const item = items[index];
  if (!item) return null;

  return (
    <section
      data-hero
      aria-roledescription="carousel"
      aria-label="Featured titles"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className="relative isolate h-[clamp(460px,76dvh,820px)] w-full overflow-hidden"
    >
      {items.map((it, i) => (
        <div
          key={it.key}
          aria-hidden={i !== index}
          className={cn(
            "absolute inset-0 -z-10 transition-opacity duration-1000 ease-in-out motion-reduce:transition-none",
            i === index ? "opacity-100" : "opacity-0",
          )}
        >
          <Image
            src={it.backdrop}
            alt=""
            fill
            priority={i === 0}
            sizes="100vw"
            className={cn("object-cover object-[center_22%]", i === index && !reduced && "animate-kenburns")}
          />
        </div>
      ))}

      {/* Scrims: text legibility on the left, a fade into the page at the bottom, a little shade under the header. */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-gradient-to-r from-background via-background/60 to-transparent" />
      <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-2/5 bg-gradient-to-t from-background via-background/80 to-transparent" />
      <div aria-hidden className="absolute inset-x-0 top-0 -z-10 h-28 bg-gradient-to-b from-black/50 to-transparent" />

      <div className="absolute inset-x-0 bottom-0">
        <div className="mx-auto w-full max-w-[1500px] px-5 pb-10 md:px-10 md:pb-14">
          <div key={item.key} className="animate-fade-up max-w-3xl">
            <p className="mb-4 flex items-center gap-3 text-sm text-foreground/80">
              <span className="rounded bg-white/15 px-2 py-0.5 text-xs font-semibold uppercase tracking-wider backdrop-blur">
                {item.mediaType === "movie" ? "Movie" : "Series"}
              </span>
              {item.year && <span>{item.year}</span>}
              {item.rating !== null && (
                <span className="flex items-center gap-1">
                  <Star className="size-4 fill-accent text-accent" aria-hidden />
                  {item.rating.toFixed(1)}
                </span>
              )}
            </p>
            <h1 className="text-balance font-display text-5xl leading-[1.05] tracking-tight sm:text-6xl lg:text-7xl xl:text-8xl">{item.title}</h1>
            <p className="mt-5 line-clamp-3 max-w-xl text-pretty text-base leading-relaxed text-foreground/85 md:text-lg">{item.overview}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href={watchHref(item.mediaType, item.id)}>
                  <Play className="fill-current" /> Play
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="bg-black/30 backdrop-blur">
                <Link href={detailsHref(item.mediaType, item.id)}>
                  <Info /> Details
                </Link>
              </Button>
            </div>
          </div>

          {many && (
            <div className="mt-8 flex items-center gap-1" role="group" aria-label="Choose a featured title">
              {items.map((it, i) => (
                <button
                  key={it.key}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Show ${it.title}`}
                  aria-current={i === index ? "true" : undefined}
                  className="group/dot flex h-6 w-10 items-center rounded outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-14"
                >
                  <span className="relative block h-[3px] w-full overflow-hidden rounded-full bg-white/25 transition-colors duration-200 group-hover/dot:bg-white/45">
                    {i === index && (
                      <span
                        // Restarts whenever the timer does (slide change or un-pause), so the bar and the timer agree.
                        key={`${index}-${paused}`}
                        className={cn("absolute inset-0 origin-left rounded-full bg-accent", !reduced && !paused && "animate-hero-progress")}
                        style={{ ["--hero-interval" as string]: `${HERO_INTERVAL_MS}ms`, transform: reduced || paused ? "scaleX(1)" : undefined }}
                      />
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
