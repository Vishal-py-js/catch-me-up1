import "server-only";
import type { z } from "zod";

/** Overridable for local testing against a stub server. Defaults to the real TMDB API. */
const BASE_URL = process.env.TMDB_API_BASE_URL ?? "https://api.themoviedb.org/3";

export class TmdbConfigError extends Error {
  constructor() {
    super(
      "TMDB is not configured. Set TMDB_READ_ACCESS_TOKEN (preferred) or TMDB_API_KEY in .env.local.",
    );
    this.name = "TmdbConfigError";
  }
}

export class TmdbError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "TmdbError";
  }
}

type Params = Record<string, string | number | boolean | undefined>;

function getAuth(): { headers: Record<string, string>; apiKey?: string } {
  const token = process.env.TMDB_READ_ACCESS_TOKEN;
  if (token) return { headers: { Authorization: `Bearer ${token}` } };
  const apiKey = process.env.TMDB_API_KEY;
  if (apiKey) return { headers: {}, apiKey };
  throw new TmdbConfigError();
}

/**
 * Low-level TMDB request. Server-only; credentials never reach the browser.
 * Responses are validated with the supplied Zod schema. Callers in service.ts
 * wrap this in `use cache` so results are shared across requests.
 */
export async function tmdbFetch<S extends z.ZodType>(
  path: string,
  schema: S,
  params: Params = {},
): Promise<z.output<S>> {
  const auth = getAuth();
  const url = new URL(`${BASE_URL}${path}`);
  url.searchParams.set("language", "en-US");
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  if (auth.apiKey) url.searchParams.set("api_key", auth.apiKey);

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json", ...auth.headers },
        signal: AbortSignal.timeout(8000),
      });
      if (res.status === 404) throw new TmdbError("Not found", 404);
      if (res.status === 429 || res.status >= 500) {
        lastError = new TmdbError(`TMDB responded with ${res.status}`, res.status);
        continue;
      }
      if (!res.ok) throw new TmdbError(`TMDB responded with ${res.status}`, res.status);
      const json: unknown = await res.json();
      const parsed = schema.safeParse(json);
      if (!parsed.success) {
        throw new TmdbError(`Unexpected TMDB response shape for ${path}`);
      }
      return parsed.data;
    } catch (error) {
      if (error instanceof TmdbError && error.status !== undefined && error.status < 500 && error.status !== 429) {
        throw error;
      }
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new TmdbError("TMDB request failed");
}
