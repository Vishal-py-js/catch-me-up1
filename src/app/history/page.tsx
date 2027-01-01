import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { X } from "lucide-react";
import { removeHistoryEntry } from "@/app/actions/library";
import { ClearHistoryButton } from "@/components/library/ClearHistoryButton";
import { SectionError } from "@/components/movie/SectionError";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { getHistory } from "@/lib/library/history";
import { isResumable } from "@/lib/library/resume";
import { watchHref } from "@/lib/links";
import { requireUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { tmdbImage } from "@/lib/tmdb/images";
import { formatTimestamp } from "@/lib/utils";
import type { ProgressEntry } from "@/types/library";

export const metadata: Metadata = { title: "Watch history", robots: { index: false } };

function status(e: ProgressEntry) {
  if (isResumable(e)) return `Resume at ${formatTimestamp(e.position)}`;
  return e.completed ? "Finished" : `Stopped at ${formatTimestamp(e.position)}`;
}

async function HistoryContent() {
  const user = await requireUser("/history");
  let items: ProgressEntry[];
  try {
    items = await getHistory(await createClient(), user.id);
  } catch (error) {
    return <SectionError title="Watch history" error={error} />;
  }
  if (items.length === 0) {
    return <p className="max-w-md text-muted">Titles you watch will appear here.</p>;
  }
  return (
    <>
      <div className="mb-6">
        <ClearHistoryButton />
      </div>
      <ol className="divide-y divide-white/10 border-y border-white/10">
        {items.map((e) => {
          const img = tmdbImage(e.backdropPath ?? e.posterPath, "w300");
          const pct = e.completed ? 100 : e.duration > 0 ? Math.min(100, (e.position / e.duration) * 100) : 0;
          return (
            <li key={e.key} className="group/h -mx-3 flex items-center gap-4 rounded-lg px-3 py-4 transition-colors duration-200 hover:bg-white/[0.06] md:gap-6">
              <Link href={watchHref(e.mediaType, e.tmdbId, e.season ?? undefined, e.episode ?? undefined)} className="flex min-w-0 flex-1 items-center gap-4 md:gap-6">
                <div className="relative aspect-video w-32 shrink-0 overflow-hidden rounded-md bg-surface ring-1 ring-white/10 md:w-52">
                  {img && <Image src={img} alt="" fill sizes="208px" className="object-cover transition-transform duration-500 ease-out group-hover/h:scale-105 motion-reduce:transition-none" />}
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-black/70">
                    <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="truncate font-medium transition-colors duration-200 group-hover/h:text-accent">{e.title}</p>
                  {e.mediaType === "tv" && (
                    <p className="text-sm text-muted">
                      Season {e.season}, episode {e.episode}
                    </p>
                  )}
                  <p className="text-sm text-muted">
                    {status(e)}, {new Date(e.updatedAt).toLocaleDateString("en-GB", { timeZone: "UTC", dateStyle: "medium" })}
                  </p>
                </div>
              </Link>
              <form action={removeHistoryEntry}>
                <input type="hidden" name="key" value={e.key} />
                <button
                  type="submit"
                  aria-label={`Remove ${e.title} from history`}
                  className="flex size-9 items-center justify-center rounded-full text-muted hover:bg-raised hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </form>
            </li>
          );
        })}
      </ol>
    </>
  );
}

export default function HistoryPage() {
  return (
    <div className="mx-auto w-full max-w-[1500px] px-5 pb-8 pt-28 md:px-10">
      <PageHeader eyebrow="Your library" title="Watch history" description="Pick up where you left off, or clear what you no longer want listed." />
      <Suspense fallback={<Skeleton className="h-64 w-full" aria-busy="true" />}>
        <HistoryContent />
      </Suspense>
    </div>
  );
}
