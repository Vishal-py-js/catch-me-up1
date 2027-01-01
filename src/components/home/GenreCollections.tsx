import Link from "next/link";
import { getGenres } from "@/lib/tmdb";
import { RailHeading } from "@/components/movie/MediaRail";
import { SectionError } from "@/components/movie/SectionError";

export async function GenreCollections() {
  let movieGenres, tvGenres;
  try {
    [movieGenres, tvGenres] = await Promise.all([getGenres("movie"), getGenres("tv")]);
  } catch (error) {
    return <SectionError title="Browse by genre" error={error} />;
  }
  return (
      <section className="mx-auto w-full max-w-[1500px] px-5 md:px-10">
        <RailHeading title="Browse by genre" />
        <div className="space-y-5">
          {(
            [
              ["Movies", "movie", movieGenres],
              ["Series", "tv", tvGenres],
            ] as const
          ).map(([label, type, genres]) => (
            <div key={type} className="flex flex-col gap-3 md:flex-row md:items-start md:gap-6">
              <p className="w-20 shrink-0 pt-1.5 text-sm text-muted">{label}</p>
              <ul className="flex flex-wrap gap-2">
                {genres.map((g) => (
                  <li key={g.id}>
                    <Link
                      href={`/explore?type=${type}&genre=${g.id}`}
                      className="block rounded-full border border-white/15 px-4 py-1.5 text-sm text-foreground/90 transition-[color,background-color,border-color,transform] duration-200 hover:-translate-y-px hover:border-accent hover:bg-accent/10 hover:text-accent motion-reduce:transition-none"
                    >
                      {g.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    );
}
