"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { clearHistory, deleteHistoryItem } from "@/lib/library/history";
import { updateDisplayName } from "@/lib/library/profile";
import { mediaRefSchema } from "@/lib/library/schemas";
import { addToWatchlist, removeFromWatchlist } from "@/lib/library/watchlist";
import { getCurrentUser } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { getDetails } from "@/lib/tmdb";

export type ActionResult = { ok: true } | { ok: false; error: "signed_out" | "invalid" | "failed" };

async function session() {
  const user = await getCurrentUser();
  if (!user) return null;
  return { user, supabase: await createClient() };
}

/** Adds or removes a title. Title and artwork come from TMDB on the server, never from the client. */
export async function setWatchlist(mediaType: string, tmdbId: number, inList: boolean): Promise<ActionResult> {
  const ref = mediaRefSchema.safeParse({ mediaType, tmdbId });
  if (!ref.success) return { ok: false, error: "invalid" };
  const s = await session();
  if (!s) return { ok: false, error: "signed_out" };

  try {
    if (inList) {
      const details = await getDetails(ref.data.mediaType, ref.data.tmdbId);
      await addToWatchlist(s.supabase, s.user.id, {
        mediaType: details.mediaType,
        tmdbId: details.id,
        title: details.title,
        posterPath: details.posterPath,
        backdropPath: details.backdropPath,
      });
    } else {
      await removeFromWatchlist(s.supabase, s.user.id, ref.data.mediaType, ref.data.tmdbId);
    }
  } catch {
    return { ok: false, error: "failed" };
  }
  revalidatePath("/watchlist");
  return { ok: true };
}

export async function removeWatchlistItem(formData: FormData): Promise<void> {
  const ref = mediaRefSchema.safeParse({
    mediaType: formData.get("mediaType"),
    tmdbId: Number(formData.get("tmdbId")),
  });
  const s = await session();
  if (!ref.success || !s) return;
  await removeFromWatchlist(s.supabase, s.user.id, ref.data.mediaType, ref.data.tmdbId).catch(() => undefined);
  revalidatePath("/watchlist");
}

const keySchema = z.string().max(40);

export async function removeHistoryItem(key: string): Promise<ActionResult> {
  const parsed = keySchema.safeParse(key);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const s = await session();
  if (!s) return { ok: false, error: "signed_out" };
  try {
    await deleteHistoryItem(s.supabase, s.user.id, parsed.data);
  } catch {
    return { ok: false, error: "failed" };
  }
  revalidatePath("/history");
  return { ok: true };
}

export async function clearWatchHistory(): Promise<ActionResult> {
  const s = await session();
  if (!s) return { ok: false, error: "signed_out" };
  try {
    await clearHistory(s.supabase, s.user.id);
  } catch {
    return { ok: false, error: "failed" };
  }
  revalidatePath("/history");
  return { ok: true };
}

export type ProfileState = { error?: string; saved?: boolean } | undefined;

export async function saveProfile(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const parsed = z.string().trim().min(1).max(60).safeParse(formData.get("displayName"));
  if (!parsed.success) return { error: "Enter a name between 1 and 60 characters." };
  const s = await session();
  if (!s) return { error: "Your session has expired. Sign in again." };
  try {
    await updateDisplayName(s.supabase, s.user.id, parsed.data);
  } catch {
    return { error: "We couldn't save that. Try again." };
  }
  revalidatePath("/profile");
  return { saved: true };
}

/** Form-friendly variant used by the history page (works without client JavaScript). */
export async function removeHistoryEntry(formData: FormData): Promise<void> {
  await removeHistoryItem(String(formData.get("key") ?? ""));
}
