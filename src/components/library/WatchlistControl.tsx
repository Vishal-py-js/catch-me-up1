import { isInWatchlist } from "@/lib/library/watchlist";
import { getCurrentUser } from "@/lib/supabase/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";
import type { MediaType } from "@/types/media";
import { WatchlistButton } from "./WatchlistButton";

/** Reads the session, so render it inside <Suspense>. Renders nothing when accounts are not configured. */
export async function WatchlistControl({
  mediaType,
  tmdbId,
  nextPath,
}: {
  mediaType: MediaType;
  tmdbId: number;
  nextPath: string;
}) {
  if (!isSupabaseConfigured()) return null;
  const user = await getCurrentUser();
  const inList = user ? await isInWatchlist(await createClient(), user.id, mediaType, tmdbId) : false;
  return (
    <WatchlistButton mediaType={mediaType} tmdbId={tmdbId} initialInList={inList} signedIn={Boolean(user)} nextPath={nextPath} />
  );
}
