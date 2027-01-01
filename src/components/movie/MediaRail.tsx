import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { MediaSummary } from "@/types/media";
import { PosterCard } from "./PosterCard";
import { Rail } from "./Rail";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionError } from "./SectionError";

export function RailHeading({ title, href }: { title: string; href?: string }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4">
      <h2 className="flex items-center gap-3 font-display text-[1.7rem] leading-none tracking-tight md:text-[2.1rem]">
        <span aria-hidden className="h-6 w-[3px] rounded-full bg-accent md:h-7" />
        {title}
      </h2>
      {href && (
        <Link href={href} className="group/see flex items-center gap-0.5 pb-0.5 text-sm font-medium text-muted transition-colors duration-200 hover:text-accent">
          See all
          <ChevronRight className="size-4 transition-transform duration-200 group-hover/see:translate-x-1 motion-reduce:transition-none" />
        </Link>
      )}
    </div>
  );
}

export function MediaRail({ title, href, items }: { title: string; href?: string; items: MediaSummary[] }) {
  if (items.length === 0) return null;
  return (
    <section className="mx-auto w-full max-w-[1500px] px-5 md:px-10">
      <RailHeading title={title} href={href} />
      <Rail label={title}>
        {items.map((item) => (
          <li key={`${item.mediaType}-${item.id}`} className="w-[140px] shrink-0 snap-start sm:w-[170px] lg:w-[190px]">
            <PosterCard item={item} />
          </li>
        ))}
      </Rail>
    </section>
  );
}

export function MediaRailSkeleton({ title }: { title: string }) {
  return (
    <section className="mx-auto w-full max-w-[1500px] px-5 md:px-10" aria-busy="true" aria-label={`Loading ${title}`}>
      <RailHeading title={title} />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="w-[140px] shrink-0 sm:w-[170px] lg:w-[190px]">
            <Skeleton className="aspect-[2/3] rounded-md" />
            <Skeleton className="mt-3 h-3 w-3/4" />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Server component: loads items, renders a rail, and degrades to an error state instead of crashing the page. */
export async function MediaRailSection({
  title,
  href,
  load,
}: {
  title: string;
  href?: string;
  load: () => Promise<MediaSummary[]>;
}) {
  let items: MediaSummary[];
  try {
    items = await load();
  } catch (error) {
    return <SectionError title={title} error={error} />;
  }
  return <MediaRail title={title} href={href} items={items} />;
}
