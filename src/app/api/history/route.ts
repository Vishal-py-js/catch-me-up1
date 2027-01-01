import { NextResponse } from "next/server";
import { importProgress, saveProgress } from "@/lib/library/history";
import { historyRequestSchema } from "@/lib/library/schemas";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/supabase/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient } from "@/lib/supabase/server";

const MAX_BODY_BYTES = 200_000;

function fail(status: number, error: string, headers?: Record<string, string>) {
  return NextResponse.json({ error }, { status, headers });
}

/**
 * Saves playback progress for the signed-in user.
 *   { entry }                      → upsert one position (called by the player every ~15s)
 *   { entries: [...], import: true } → one-time import of this device's local history
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured()) return fail(503, "accounts_unavailable");

  // Cookies are SameSite=Lax; this additionally rejects cross-origin posts.
  const origin = request.headers.get("origin");
  if (origin) {
    let sameOrigin = false;
    try {
      sameOrigin = new URL(origin).host === request.headers.get("host");
    } catch {
      /* malformed origin */
    }
    if (!sameOrigin) return fail(403, "forbidden");
  }
  if (!request.headers.get("content-type")?.includes("application/json")) return fail(415, "unsupported_media_type");

  const user = await getCurrentUser();
  if (!user) return fail(401, "unauthorized");

  const limit = rateLimit(`history:${user.id}`, 60, 60_000);
  if (!limit.ok) return fail(429, "rate_limited", { "Retry-After": String(limit.retryAfterSeconds) });

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return fail(413, "too_large");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail(400, "invalid_json");
  }
  const parsed = historyRequestSchema.safeParse(json);
  if (!parsed.success) return fail(400, "invalid_body");

  try {
    const supabase = await createClient();
    if ("entry" in parsed.data) await saveProgress(supabase, user.id, parsed.data.entry);
    else await importProgress(supabase, user.id, parsed.data.entries);
  } catch {
    return fail(500, "save_failed");
  }
  return new NextResponse(null, { status: 204 });
}
