import { LlmError, type LlmClient } from "@/lib/ai/llm";
import { MODE_CONFIG } from "@/lib/ai/modes";
import { PROMPT_VERSION, buildPrompt } from "@/lib/ai/prompts";
import { UNSUPPORTED_NAME_THRESHOLD, unsupportedNames } from "@/lib/ai/verify";
import { summaryKeyString, type SubtitleStore, type SummaryKey, type SummaryStore } from "@/lib/cache/types";
import {
  DEFAULT_SPOILER_POLICY,
  SubtitleError,
  assessTrackFit,
  formatTranscript,
  getSubtitleTrack,
  segmentsInWindow,
  segmentsUpTo,
  spoilerSafeCutoff,
  type SpoilerPolicy,
  type SubtitleProvider,
  type SubtitleSegment,
} from "@/lib/subtitles";
import { formatTimestamp } from "@/lib/utils";
import { CatchUpError, type CatchUpRequest, type CatchUpResult } from "./schemas";

export interface CatchUpDeps {
  subtitleProviders: SubtitleProvider[];
  subtitleStore: SubtitleStore;
  summaryStore: SummaryStore;
  llm: LlmClient;
  /** Video length in seconds when the player did not report one (for example from TMDB). */
  resolveDuration?: (req: CatchUpRequest) => Promise<number | null>;
  /** Called once, only when a new recap must be generated (a cache miss). May throw CatchUpError("rate_limited"). */
  beforeGenerate?: () => void | Promise<void>;
  policy?: SpoilerPolicy;
  /** Receives operator-facing diagnostics (never user data or secrets). Defaults to console.error. */
  log?: (message: string) => void;
}

const MIN_WORDS = 25;
const MAX_SUMMARY_CHARS = 6000;
const inFlight = new Map<string, Promise<CatchUpResult>>();

function subtitleHint(error: SubtitleError): string {
  switch (error.code) {
    case "not_configured":
      return "OPENSUBTITLES_API_KEY is not set. Add it (and OPENSUBTITLES_USERNAME / OPENSUBTITLES_PASSWORD) to .env.local and restart the server.";
    case "unauthorized":
      return "OpenSubtitles rejected the credentials. Check OPENSUBTITLES_API_KEY, OPENSUBTITLES_USERNAME and OPENSUBTITLES_PASSWORD.";
    case "quota_exhausted":
      return "The OpenSubtitles download allowance is used up for now.";
    case "rate_limited":
      return "OpenSubtitles is rate limiting requests. Wait a moment and try again.";
    default:
      return error.networkCause ? `${error.message} ${networkAdvice(error.networkCause)}` : error.message;
  }
}

function networkAdvice(cause: string): string {
  if (cause === "ENOTFOUND" || cause === "EAI_AGAIN") {
    return "The DNS lookup for api.opensubtitles.com failed. Check your internet connection and DNS settings, or whether your network blocks opensubtitles.com.";
  }
  if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_VERIFY/.test(cause)) {
    return "A TLS certificate problem: antivirus, a proxy or a corporate network may be intercepting HTTPS.";
  }
  if (cause === "the request could not be sent") {
    return "The request could not be built. Check OPENSUBTITLES_API_KEY and OPENSUBTITLES_USER_AGENT for stray quotes, spaces or non-ASCII characters.";
  }
  if (cause === "timed out" || /^(ETIMEDOUT|ECONNRESET|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|EPIPE)$/.test(cause) || cause.startsWith("UND_ERR_")) {
    return "Connections to api.opensubtitles.com are failing or timing out. Your network or ISP may be blocking it; try another network or a VPN. To test from this machine: curl -sS -m 15 -w '%{http_code}' https://api.opensubtitles.com/api/v1/infos/formats -H 'Api-Key: YOUR_KEY'";
  }
  return `Network error: ${cause}.`;
}

/** Invariant check: nothing after the cutoff may ever reach the model. */
function assertNoFuture(segments: SubtitleSegment[], cutoff: number) {
  for (const s of segments) {
    if (s.start > cutoff) throw new Error("Spoiler guard: a future subtitle reached the prompt.");
  }
}

function cleanSummary(text: string): string {
  return text
    .replace(/^```[a-z]*\n?|```$/gm, "")
    .trim()
    .slice(0, MAX_SUMMARY_CHARS);
}

export async function generateCatchUp(req: CatchUpRequest, deps: CatchUpDeps): Promise<CatchUpResult> {
  const policy = deps.policy ?? DEFAULT_SPOILER_POLICY;
  const modeCfg = MODE_CONFIG[req.mode];

  // 1. Subtitles, from the store or a provider. Never assumed to exist.
  let track;
  try {
    track = await getSubtitleTrack(
      { mediaType: req.mediaType, tmdbId: req.tmdbId, season: req.season, episode: req.episode, language: req.language },
      { providers: deps.subtitleProviders, store: deps.subtitleStore },
    );
  } catch (error) {
    if (error instanceof SubtitleError) {
      // Viewers just see "unavailable"; operators need to know when it is a setup problem rather than an outage.
      const setupProblem = error.code === "not_configured" || error.code === "unauthorized" || error.code === "quota_exhausted";
      (deps.log ?? console.error)(`[catch-up] subtitle provider problem: ${error.code}${setupProblem ? "" : ` (${error.message})`}`);
      throw new CatchUpError(
        "subtitles_unavailable",
        "Subtitles can't be fetched right now, so a recap can't be made. Try again later.",
        undefined,
        subtitleHint(error),
      );
    }
    throw error;
  }
  if (!track) {
    throw new CatchUpError("no_subtitles", "No subtitles are available for this title, so we can't make a recap without guessing.");
  }

  // 2. Make sure these subtitles belong to this cut of the video before trusting their timestamps.
  const duration = req.duration && req.duration > 0 ? req.duration : ((await deps.resolveDuration?.(req).catch(() => null)) ?? null);
  const fit = assessTrackFit(track.lastCueEnd, duration);
  if (!fit.ok) {
    throw new CatchUpError("track_mismatch", "The subtitles we found don't match this version of the video, so a spoiler-safe recap isn't possible.");
  }

  // 3. The spoiler boundary: the viewer's position, pulled back by a safety margin and rounded down.
  const position = duration ? Math.min(req.position, duration) : req.position;
  const cutoff = spoilerSafeCutoff(position, policy);
  const windowStart = modeCfg.windowSeconds === null ? null : Math.max(0, cutoff - modeCfg.windowSeconds);

  const key: SummaryKey = {
    mediaType: req.mediaType,
    tmdbId: req.tmdbId,
    season: req.mediaType === "tv" ? (req.season ?? 0) : 0,
    episode: req.mediaType === "tv" ? (req.episode ?? 0) : 0,
    mode: req.mode,
    rangeStartSeconds: windowStart ?? 0,
    rangeEndSeconds: cutoff,
    subtitleSource: track.sourceKey,
    language: req.language,
    promptVersion: PROMPT_VERSION,
    model: deps.llm.model,
  };

  const flightKey = summaryKeyString(key);
  const pending = inFlight.get(flightKey);
  if (pending) return pending;

  const work = (async (): Promise<CatchUpResult> => {
    const base = {
      mode: req.mode,
      coverage: { requestedSeconds: req.position, coveredUpToSeconds: cutoff, windowStartSeconds: windowStart },
      source: { provider: track.provider, release: track.releaseName },
    };

    // 4. Cache.
    const cached = await deps.summaryStore.get(key).catch(() => null);
    if (cached) return { ...base, summary: cached.summary, cached: true, warnings: cached.warnings };

    // 5. Extract only dialogue at or before the cutoff.
    const scoped = windowStart === null ? segmentsUpTo(track.segments, cutoff) : segmentsInWindow(track.segments, cutoff, modeCfg.windowSeconds!);
    assertNoFuture(scoped, cutoff);
    const transcript = formatTranscript(scoped);
    if (cutoff <= 0 || transcript.wordCount < MIN_WORDS) {
      throw new CatchUpError("too_early", "Not enough has happened yet to recap. Try again a little later.");
    }

    await deps.beforeGenerate?.();

    // 6. Generate, check names against the dialogue, retry once if the model strayed.
    const from = formatTimestamp(windowStart ?? scoped[0]?.start ?? 0);
    const to = formatTimestamp(cutoff);
    let summary = "";
    let warnings: string[] = [];
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const { system, user } = buildPrompt({
          mode: req.mode,
          transcript: transcript.text,
          from,
          to,
          correction:
            attempt === 0
              ? undefined
              : `Your previous answer used names that never appear in the transcript (${warnings.join(", ")}). Rewrite it using only names and facts that appear in the transcript.`,
        });
        summary = cleanSummary(await deps.llm.complete({ system, user, maxTokens: modeCfg.maxTokens }));
        const unsupported = unsupportedNames(summary, transcript.text);
        warnings = unsupported.length >= UNSUPPORTED_NAME_THRESHOLD ? unsupported : [];
        if (warnings.length === 0) break;
      }
    } catch (error) {
      if (error instanceof LlmError) {
        // Operators need the provider's reason; viewers get a plain message.
        if (error.code !== "unavailable") (deps.log ?? console.error)(`[catch-up] AI problem: ${error.code}${error.detail ? ` (${error.detail})` : ""}`);
        const hint = error.detail ?? error.message;
        if (error.code === "blocked") {
          throw new CatchUpError("ai_blocked", "A recap can't be written for this part of the title.", undefined, hint);
        }
        throw new CatchUpError(
          error.code === "not_configured" ? "ai_not_configured" : "ai_unavailable",
          error.code === "not_configured" ? "AI recaps are not set up on this server." : "The recap service is busy. Try again in a moment.",
          undefined,
          hint,
        );
      }
      throw error;
    }

    const result: CatchUpResult = { ...base, summary, cached: false, warnings: warnings.length ? ["unverified_names"] : [] };
    // Do not cache a recap we could not verify.
    if (warnings.length === 0) {
      await deps.summaryStore.put(key, { summary, warnings: [], release: track.releaseName, provider: track.provider }).catch(() => undefined);
    }
    return result;
  })().finally(() => inFlight.delete(flightKey));

  inFlight.set(flightKey, work);
  return work;
}
