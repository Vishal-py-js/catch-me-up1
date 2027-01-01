import { getContinueWatching } from "@/lib/library/history";
import { getCurrentUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import type { ProgressEntry } from "@/types/library";
import { ContinueWatching } from "./ContinueWatching";
import { ServerContinueWatching } from "./ServerContinueWatching";

/** Account history when signed in, otherwise this device's local progress. */
export async function ContinueWatchingSection() {
  const user = await getCurrentUser();
  if (!user) return <ContinueWatching />;
  let items: ProgressEntry[] = [];
  try {
    items = await getContinueWatching(await createClient(), user.id);
  } catch {
    /* the rest of the page still renders */
  }
  return <ServerContinueWatching items={items} />;
}
