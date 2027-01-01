import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";
import { PosterCard } from "@/components/movie/PosterCard";
import { Pagination } from "@/components/movie/Pagination";
import { SectionError } from "@/components/movie/SectionError";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { first, toPositiveInt, type SearchParams } from "@/lib/params";
import { discover, getGenres, searchMedia } from "@/lib/tmdb";
import { cn } from "@/lib/utils";
import type { MediaSummary, Paged, SortKey } from "@/types/media";

export const metadata: Metadata = { title: "Explore" };

const querySchema = z.object({
  q: z.string().trim().max(100).optional(),
  type: z.enum(["all", "movie", "tv"]).catch("movie"),
  genre: z.number().int().positive().optional(),
  sort: z.enum(["popularity", "rating", "newest"]).catch("popularity"),
  page: z.number().int().min(1).max(500),
});

type Query = z.infer<typeof querySchema>;

function parseQuery(sp: SearchParams): Query {
  const q = first(sp.q)?.trim() || undefined;
  const rawType = first(sp.type);
  return querySchema.parse({
    q,
    // With a search term and no explicit type we search both catalogues.
    type: rawType ?? (q ? "all" : "movie"),
    genre: toPositiveInt(sp.genre) ?? undefined,
    sort: first(sp.sort),
    page: toPositiveInt(sp.page) ?? 1,
  });
}

function href(query: Query, patch: Partial<Record<keyof Query, string | number | undefined>>) {
  const merged: Record<string, string | number | undefined> = { ...query, ...patch };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(merged)) {
    if (v === undefined || v === "") continue;
    if (k === "page" && Number(v) === 1) continue;
    if (k === "sort" && v === "popularity") continue;
    if (k === "type" && v === (query.q || patch.q ? "all" : "movie") && !("type" in patch)) continue;
    params.set(k, String(v));
  }
  const s = params.toString();
  return s ? `/explore?${s}` : "/explore";
}

async function loadResults(query: Query): Promise<Paged<MediaSummary>> {
  if (query.q) {
    if (query.type === "all") {
      const [movies, shows] = await Promise.all([
        searchMedia("movie", query.q, query.page),
        searchMedia("tv", query.q, query.page),
      ]);
      const merged: MediaSummary[] = [];
      for (let i = 0; i < Math.max(movies.results.length, shows.results.length); i++) {
        if (movies.results[i]) merged.push(movies.results[i]);
        if (shows.results[i]) merged.push(shows.results[i]);
      }
      return {
        page: query.page,
        totalPages: Math.max(movies.totalPages, shows.totalPages),
        totalResults: movies.totalResults + shows.totalResults,
        results: merged,
      };
    }
    return searchMedia(query.type, query.q, query.page);
  }
  return discover({
    type: query.type === "tv" ? "tv" : "movie",
    genre: query.genre,
    sort: query.sort as SortKey,
    page: query.page,
  });
}

function Chip({ active, href: to, children }: { active: boolean; href: string; children: React.ReactNode }) {
  return (
    <Link
      href={to}
      aria-current={active ? "true" : undefined}
      className={cn(
        "block whitespace-nowrap rounded-full border px-4 py-1.5 text-sm transition-[color,background-color,border-color,transform,box-shadow] duration-200 hover:-translate-y-px motion-reduce:transition-none",
        active ? "border-accent bg-accent font-semibold text-accent-ink" : "border-white/15 text-foreground/90 hover:border-white/40 hover:bg-white/10",
      )}
    >
      {children}
    </Link>
  );
}

async function ExploreContent({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = parseQuery(await searchParams);
  const searching = Boolean(query.q);
  const browseType = query.type === "tv" ? "tv" : "movie";

  let genres: Awaited<ReturnType<typeof getGenres>> = [];
  try {
    genres = searching ? [] : await getGenres(browseType);
  } catch {
    /* filters degrade gracefully; results below surface the real error */
  }

  let data: Paged<MediaSummary> | null = null;
  let error: unknown;
  try {
    data = await loadResults(query);
  } catch (e) {
    error = e;
  }

  const activeGenre = genres.find((g) => g.id === query.genre);

  return (
    <>
      <PageHeader
        eyebrow={searching ? "Search results" : browseType === "tv" ? "Series" : "Movies"}
        title={searching ? `“${query.q}”` : activeGenre ? activeGenre.name : "Explore"}
        description={data ? `${data.totalResults.toLocaleString("en-US")} titles` : undefined}
      />

      <div className="mb-10 space-y-4">
        <div className="flex flex-wrap items-center gap-x-8 gap-y-3">
          <ul className="flex gap-2" aria-label="Type">
            {searching && (
              <li>
                <Chip active={query.type === "all"} href={href(query, { type: "all", page: 1 })}>All</Chip>
              </li>
            )}
            <li>
              <Chip active={query.type === "movie"} href={href(query, { type: "movie", genre: undefined, page: 1 })}>
                Movies
              </Chip>
            </li>
            <li>
              <Chip active={query.type === "tv"} href={href(query, { type: "tv", genre: undefined, page: 1 })}>
                Series
              </Chip>
            </li>
          </ul>
          {!searching && (
            <ul className="flex gap-2" aria-label="Sort by">
              {(
                [
                  ["popularity", "Popular"],
                  ["rating", "Top rated"],
                  ["newest", "Newest"],
                ] as const
              ).map(([key, label]) => (
                <li key={key}>
                  <Chip active={query.sort === key} href={href(query, { sort: key, page: 1 })}>{label}</Chip>
                </li>
              ))}
            </ul>
          )}
        </div>
        {!searching && genres.length > 0 && (
          <ul className="rail -mx-5 flex gap-2 overflow-x-auto px-5 pb-1 md:mx-0 md:flex-wrap md:px-0" aria-label="Genre">
            <li>
              <Chip active={!query.genre} href={href(query, { genre: undefined, page: 1 })}>All genres</Chip>
            </li>
            {genres.map((g) => (
              <li key={g.id}>
                <Chip active={query.genre === g.id} href={href(query, { genre: g.id, page: 1 })}>{g.name}</Chip>
              </li>
            ))}
          </ul>
        )}
        {searching && (
          <p className="text-sm text-muted">
            Genre and sort filters apply when browsing.{" "}
            <Link href={href(query, { q: undefined, type: browseType, page: 1 })} className="text-foreground underline underline-offset-4">
              Clear search
            </Link>
          </p>
        )}
      </div>

      {error ? (
        <SectionError title="Titles" error={error} />
      ) : data && data.results.length > 0 ? (
        <>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {data.results.map((item, i) => (
              <li key={`${item.mediaType}-${item.id}`}>
                <PosterCard item={item} priority={i < 6} />
              </li>
            ))}
          </ul>
          <Pagination page={data.page} totalPages={data.totalPages} hrefFor={(p) => href(query, { page: p })} />
        </>
      ) : (
        <p className="max-w-md text-muted">
          Nothing matched. Try a different spelling, or switch between movies and series.
        </p>
      )}
    </>
  );
}

function ExploreSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading titles">
      <Skeleton className="mb-10 h-14 w-64" />
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i}>
            <Skeleton className="aspect-[2/3] rounded-sm" />
            <Skeleton className="mt-3 h-3 w-3/4" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ExplorePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <div className="mx-auto w-full max-w-[1500px] px-5 pb-8 pt-28 md:px-10">
      <Suspense fallback={<ExploreSkeleton />}>
        <ExploreContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
