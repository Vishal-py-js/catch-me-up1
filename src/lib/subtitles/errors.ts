export type SubtitleErrorCode =
  | "not_configured" // credentials missing
  | "unauthorized" // credentials rejected
  | "quota_exhausted" // daily download allowance used up
  | "rate_limited"
  | "unavailable" // network error, timeout, 5xx
  | "invalid_data"; // the file could not be understood

/** Operational failure of a subtitle source. Distinct from "no subtitles exist" (which is a null result). */
export class SubtitleError extends Error {
  constructor(
    readonly code: SubtitleErrorCode,
    message: string,
    /** For connection failures: the network error code (for example ENOTFOUND) or "timed out". */
    readonly networkCause?: string,
  ) {
    super(message);
    this.name = "SubtitleError";
  }
}
