/**
 * A short, safe description of why a `fetch` failed. It uses only the error's class and its network error code
 * (for example ENOTFOUND), never the message text: for a malformed header, that text can contain the header's value, which
 * may be an API key.
 */
export function describeNetworkError(error: unknown): string {
  const e = error as { name?: string; cause?: { code?: unknown } } | null;
  if (e?.name === "TimeoutError" || e?.name === "AbortError") return "timed out";
  const code = e?.cause?.code;
  if (typeof code === "string" && /^[A-Z0-9_]{3,40}$/.test(code)) return code;
  if (error instanceof TypeError) return "the request could not be sent";
  return "unknown error";
}

export interface ProbeResult {
  reachable: boolean;
  /** HTTP status of the answer, when there was one. */
  status?: number;
  ms: number;
  cause?: string;
  /** What the service said, or why it was unreachable. */
  message?: string;
}
