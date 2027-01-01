import { NextResponse } from "next/server";
import { CatchUpError, catchUpRequestSchema, type CatchUpErrorCode } from "@/lib/catchup/schemas";
import { generateCatchUp } from "@/lib/catchup/service";
import { getCatchUpDeps } from "@/lib/catchup/deps";
import { getReadiness } from "@/lib/catchup/readiness";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/supabase/auth";
import { isSupabaseConfigured } from "@/lib/supabase/config";

const MAX_BODY_BYTES = 4_000;

const STATUS: Record<CatchUpErrorCode, number> = {
  invalid_request: 400,
  sign_in_required: 401,
  rate_limited: 429,
  no_subtitles: 404,
  too_early: 422,
  track_mismatch: 422,
  subtitles_unavailable: 503,
  ai_not_configured: 503,
  ai_blocked: 422,
  ai_unavailable: 503,
};

/** Setup hints name environment variables and provider messages: useful to a developer, not for public viewers. */
const showHints = () => process.env.NODE_ENV !== "production";

function fail(code: CatchUpErrorCode, message: string, retryAfterSeconds?: number, hint?: string) {
  return NextResponse.json(
    { error: code, message, ...(hint && showHints() ? { hint } : {}) },
    { status: STATUS[code], headers: { "Cache-Control": "no-store", ...(retryAfterSeconds ? { "Retry-After": String(retryAfterSeconds) } : {}) } },
  );
}

function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

/** Development only: which prerequisites exist (booleans, never secret values). Hidden in production. */
export async function GET(request: Request) {
  if (!showHints()) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const probe = new URL(request.url).searchParams.get("probe") === "1";
  return NextResponse.json(await getReadiness({ probe }), { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/catch-up: a spoiler-safe recap of everything up to the viewer's position.
 * Each recap costs an AI call, so it needs a signed-in user (when accounts exist) and is rate limited.
 * Cache hits are cheap and do not count against the generation limits.
 */
export async function POST(request: Request) {
  // Cookies are SameSite=Lax; this also rejects cross-origin posts.
  const origin = request.headers.get("origin");
  if (origin) {
    let same = false;
    try {
      same = new URL(origin).host === request.headers.get("host");
    } catch {
      /* malformed */
    }
    if (!same) return fail("invalid_request", "Cross-origin requests are not allowed.");
  }
  if (!request.headers.get("content-type")?.includes("application/json")) return fail("invalid_request", "Expected JSON.");

  const user = await getCurrentUser();
  const requireSignIn = isSupabaseConfigured() && process.env.CATCHUP_REQUIRE_SIGN_IN !== "false";
  if (!user && requireSignIn) return fail("sign_in_required", "Sign in to use Catch Me Up.");
  const identity = user ? `user:${user.id}` : `ip:${clientIp(request)}`;

  const overall = rateLimit(`catchup:req:${identity}`, 30, 60_000);
  if (!overall.ok) return fail("rate_limited", "Too many requests. Try again shortly.", overall.retryAfterSeconds);

  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return fail("invalid_request", "Request too large.");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail("invalid_request", "Invalid JSON.");
  }
  const parsed = catchUpRequestSchema.safeParse(json);
  if (!parsed.success) return fail("invalid_request", "Invalid request.");

  try {
    const result = await generateCatchUp(parsed.data, {
      ...getCatchUpDeps(),
      beforeGenerate: () => {
        // Only new recaps reach here, so repeat views are free.
        const perMinute = rateLimit(`catchup:gen:min:${identity}`, user ? 8 : 3, 60_000);
        const perHour = rateLimit(`catchup:gen:hour:${identity}`, user ? 60 : 10, 3_600_000);
        const blocked = !perMinute.ok ? perMinute : !perHour.ok ? perHour : null;
        if (blocked) throw new CatchUpError("rate_limited", "You've asked for a lot of recaps. Try again in a little while.", blocked.retryAfterSeconds);
      },
    });
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof CatchUpError) return fail(error.code, error.message, error.retryAfterSeconds, error.hint);
    console.error("catch-up failed", error instanceof Error ? error.name : "unknown");
    return fail("ai_unavailable", "Something went wrong. Try again.");
  }
}
