import { z } from "zod";
import { SUMMARY_MODES, type SummaryMode } from "@/lib/ai/modes";

export const catchUpRequestSchema = z
  .object({
    mediaType: z.enum(["movie", "tv"]),
    tmdbId: z.number().int().positive().max(2_147_483_647),
    season: z.number().int().min(0).max(999).nullable(),
    episode: z.number().int().min(0).max(9999).nullable(),
    /** Playback position in seconds when the viewer asked. */
    position: z.number().finite().min(0).max(86_400),
    /** Video length in seconds, when the player reported one. */
    duration: z.number().finite().min(0).max(86_400).nullish(),
    mode: z.enum(SUMMARY_MODES),
    language: z
      .string()
      .regex(/^[a-z]{2}(-[A-Za-z]{2})?$/)
      .default("en"),
  })
  .refine((v) => (v.mediaType === "movie" ? v.season === null && v.episode === null : v.season !== null && v.episode !== null), {
    message: "season and episode are required for tv and must be null for movies",
  });

export type CatchUpRequest = z.infer<typeof catchUpRequestSchema>;

export interface CatchUpResult {
  mode: SummaryMode;
  summary: string;
  coverage: {
    /** Where the viewer was when they asked. */
    requestedSeconds: number;
    /** The latest dialogue the recap may draw on. Always at or before the requested position. */
    coveredUpToSeconds: number;
    /** Start of the window for "recent" modes, otherwise null (from the beginning). */
    windowStartSeconds: number | null;
  };
  source: { provider: string; release: string | null };
  cached: boolean;
  /** "unverified_names": the recap may mention names that are not in the dialogue. */
  warnings: string[];
}

export type CatchUpErrorCode =
  | "invalid_request"
  | "sign_in_required"
  | "rate_limited"
  | "no_subtitles"
  | "too_early"
  | "track_mismatch"
  | "subtitles_unavailable"
  | "ai_not_configured"
  | "ai_blocked"
  | "ai_unavailable";

export class CatchUpError extends Error {
  constructor(
    readonly code: CatchUpErrorCode,
    message: string,
    readonly retryAfterSeconds?: number,
    /** Setup guidance for whoever runs the server. Only ever sent to the browser in development. */
    readonly hint?: string,
  ) {
    super(message);
    this.name = "CatchUpError";
  }
}
