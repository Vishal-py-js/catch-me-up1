import "server-only";
import { describeLlmConfig } from "@/lib/ai/client";
import { probeGemini } from "@/lib/ai/gemini";
import { getCurrentUser } from "@/lib/supabase/auth";
import { isAdminConfigured } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { openSubtitlesFromEnv } from "@/lib/subtitles/providers/opensubtitles";

/**
 * What the server has set up for Catch Me Up: booleans and names, never secret values.
 * Shown only in development (GET /api/catch-up) and included in the diagnostics a developer can copy.
 * With `probe`, it also makes two cheap live calls (OpenSubtitles and Gemini) to test the connections and credentials.
 */
export async function getReadiness(options: { probe?: boolean } = {}) {
  const accounts = isSupabaseConfigured();
  const user = await getCurrentUser().catch(() => null);
  const e = process.env;
  const ai = describeLlmConfig();

  const probe = options.probe
    ? {
        subtitles: await openSubtitlesFromEnv().probe(),
        ai: ai.provider === "gemini" ? await probeGemini({ apiKey: e.GEMINI_API_KEY?.trim() || e.LLM_API_KEY?.trim(), model: ai.model }) : "not checked for this provider",
      }
    : undefined;

  return {
    accounts: {
      configured: accounts,
      signedIn: Boolean(user),
      catchUpRequiresSignIn: accounts && e.CATCHUP_REQUIRE_SIGN_IN !== "false",
    },
    subtitles: {
      provider: "opensubtitles",
      apiKeySet: Boolean(e.OPENSUBTITLES_API_KEY),
      loginSet: Boolean(e.OPENSUBTITLES_USERNAME && e.OPENSUBTITLES_PASSWORD),
    },
    ai,
    cache: isAdminConfigured() ? "supabase" : "memory",
    nodeEnv: e.NODE_ENV,
    ...(probe ? { probe } : {}),
  };
}
