import Image from "next/image";
import { tmdbImage } from "@/lib/tmdb/images";
import type { CastMember } from "@/types/media";
import { Rail } from "./Rail";
import { RailHeading } from "./MediaRail";

export function CastList({ cast }: { cast: CastMember[] }) {
  if (cast.length === 0) return null;
  return (
    <section className="mx-auto w-full max-w-[1500px] px-5 md:px-10">
      <RailHeading title="Cast" />
      <Rail label="Cast">
        {cast.map((c) => {
          const photo = tmdbImage(c.profilePath, "w185");
          return (
            <li key={c.id} className="group/cast w-28 shrink-0 snap-start text-center sm:w-32">
              <div className="relative mx-auto aspect-square w-24 overflow-hidden rounded-full bg-surface ring-1 ring-white/10 transition-[transform,box-shadow] duration-300 ease-out group-hover/cast:-translate-y-1 group-hover/cast:shadow-[0_16px_30px_-12px_rgba(0,0,0,0.9),0_0_0_2px_rgba(227,164,58,0.85)] sm:w-28 motion-reduce:transition-none">
                {photo ? (
                  <Image src={photo} alt="" fill sizes="112px" className="object-cover object-top transition-transform duration-500 ease-out group-hover/cast:scale-110 motion-reduce:transition-none" />
                ) : (
                  <div className="flex size-full items-center justify-center font-display text-3xl text-muted" aria-hidden>
                    {c.name.charAt(0)}
                  </div>
                )}
              </div>
              <p className="mt-3 text-sm font-medium leading-tight transition-colors duration-200 group-hover/cast:text-accent">{c.name}</p>
              {c.character && <p className="mt-0.5 text-xs leading-tight text-muted">{c.character}</p>}
            </li>
          );
        })}
      </Rail>
    </section>
  );
}
