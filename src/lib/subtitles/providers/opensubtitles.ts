import { z } from "zod";
import { describeNetworkError, type ProbeResult } from "@/lib/network";
import { SubtitleError } from "../errors";
import { PARSER_VERSION, decodeSubtitleBytes, parseSrt, stripWatermarks } from "../srt";
import type { SubtitleProvider, SubtitleRequest, SubtitleTrack } from "../types";

/**
 * OpenSubtitles.com REST API v1. Docs: https://opensubtitles.stoplight.io/docs/opensubtitles-api
 *
 * - Search: GET /subtitles. Movies by `tmdb_id`; episodes by `parent_tmdb_id` + `season_number` + `episode_number`.
 * - Download: POST /download {file_id} needs the API key plus (for a real allowance) a logged-in user's bearer
 *   token from POST /login. Each call spends one of the account's daily downloads, so the caller caches tracks.
 * - Every request needs a descriptive User-Agent.
 */

const DEFAULT_BASE_URL = "https://api.opensubtitles.com/api/v1";
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const MIN_CUES = 20;
const MAX_CANDIDATES = 2;
const TOKEN_TTL_MS = 20 * 60 * 60 * 1000; // tokens last 24h; renew early

export interface OpenSubtitlesConfig {
  apiKey: string | undefined;
  username?: string;
  password?: string;
  userAgent?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface OpenSubtitlesProbe extends ProbeResult {
  login: "skipped" | "ok" | { failed: string };
}

const searchSchema = z.looseObject({
  data: z.array(z.unknown()),
});

const candidateSchema = z.looseObject({
  attributes: z.looseObject({
    language: z.string().nullish(),
    download_count: z.number().nullish(),
    ratings: z.number().nullish(),
    from_trusted: z.boolean().nullish(),
    hearing_impaired: z.boolean().nullish(),
    ai_translated: z.boolean().nullish(),
    machine_translated: z.boolean().nullish(),
    foreign_parts_only: z.boolean().nullish(),
    release: z.string().nullish(),
    files: z.array(z.looseObject({ file_id: z.number().int(), file_name: z.string().nullish() })).min(1),
  }),
});

export interface Candidate {
  fileId: number;
  release: string | null;
  score: number;
}

/** Best candidates first: trusted uploaders, popular and well-rated files; never machine or AI translated. */
export function rankCandidates(data: unknown[], language: string): Candidate[] {
  const out: Candidate[] = [];
  for (const raw of data) {
    const parsed = candidateSchema.safeParse(raw);
    if (!parsed.success) continue;
    const a = parsed.data.attributes;
    if (a.ai_translated || a.machine_translated || a.foreign_parts_only) continue;
    if (a.language && a.language.toLowerCase().split("-")[0] !== language.toLowerCase().split("-")[0]) continue;
    const file = a.files[0];
    const score =
      (a.from_trusted ? 5 : 0) +
      Math.log10((a.download_count ?? 0) + 1) * 2 +
      Math.min(10, a.ratings ?? 0) * 0.3 +
      (a.hearing_impaired ? 0.5 : 0); // speaker labels and sound cues help recaps
    out.push({ fileId: file.file_id, release: a.release ?? file.file_name ?? null, score });
  }
  return out.sort((x, y) => y.score - x.score);
}

export function buildSearchParams(req: SubtitleRequest): URLSearchParams {
  const p = new URLSearchParams();
  if (req.mediaType === "movie") {
    p.set("tmdb_id", String(req.tmdbId));
    p.set("type", "movie");
  } else {
    p.set("parent_tmdb_id", String(req.tmdbId));
    p.set("season_number", String(req.season ?? 1));
    p.set("episode_number", String(req.episode ?? 1));
    p.set("type", "episode");
  }
  p.set("languages", req.language.toLowerCase());
  p.set("order_by", "download_count");
  p.set("order_direction", "desc");
  p.set("ai_translated", "exclude");
  p.set("machine_translated", "exclude");
  p.set("foreign_parts_only", "exclude");
  p.set("hearing_impaired", "include");
  return p;
}

export class OpenSubtitlesProvider implements SubtitleProvider {
  readonly id = "opensubtitles";
  private token: { value: string; baseUrl: string; expires: number } | null = null;
  private readonly doFetch: typeof fetch;
  private readonly now: () => number;

  constructor(private readonly config: OpenSubtitlesConfig) {
    this.doFetch = config.fetch ?? fetch;
    this.now = config.now ?? Date.now;
  }

  private get baseUrl() {
    return this.token?.baseUrl ?? this.config.baseUrl ?? DEFAULT_BASE_URL;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      "Api-Key": this.config.apiKey ?? "",
      "User-Agent": this.config.userAgent ?? "Lumen v0.1",
      Accept: "application/json",
      ...extra,
    };
  }

  /**
   * One HTTP call. A failure to connect is reported with its real cause (DNS, reset, timeout, TLS...) so a blocked
   * network is distinguishable from a wrong key. Calls that are safe to repeat get one retry after a brief network error
   * (not after a timeout, which would only double the wait).
   */
  private async request(url: string, init: RequestInit, step: string, retry = false): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.doFetch(url, { ...init, signal: AbortSignal.timeout(this.config.timeoutMs ?? 12_000) });
      } catch (error) {
        const cause = describeNetworkError(error);
        if (retry && attempt === 0 && cause !== "timed out") {
          await (this.config.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(400);
          continue;
        }
        throw new SubtitleError("unavailable", `OpenSubtitles could not be reached while ${step} (${cause}).`, cause);
      }
    }
  }

  /** Builds the error for a failed response, including the API's own explanation (it is short and holds no secrets). */
  private async errorFor(res: Response): Promise<SubtitleError> {
    let note = "";
    try {
      const text = (await res.text()).trim();
      try {
        const body = JSON.parse(text) as { message?: unknown; errors?: unknown };
        note = typeof body.message === "string" ? body.message : Array.isArray(body.errors) ? body.errors.map(String).join("; ") : "";
      } catch {
        note = text.startsWith("<") ? "" : text; // ignore HTML error pages
      }
    } catch {
      /* no body */
    }
    note = note.replace(/\s+/g, " ").slice(0, 160);
    const suffix = note ? `: ${note}` : "";
    if (res.status === 401 || res.status === 403) return new SubtitleError("unauthorized", `OpenSubtitles rejected our credentials (${res.status})${suffix}`);
    if (res.status === 406) return new SubtitleError("quota_exhausted", `The OpenSubtitles download allowance is used up${suffix}`);
    if (res.status === 429) return new SubtitleError("rate_limited", `OpenSubtitles is rate limiting requests${suffix}`);
    return new SubtitleError("unavailable", `OpenSubtitles responded with ${res.status}${suffix}`);
  }

  private async login(): Promise<void> {
    const { username, password } = this.config;
    if (!username || !password) return; // API-key-only mode (works only if the consumer allows it)
    const res = await this.request(`${this.config.baseUrl ?? DEFAULT_BASE_URL}/login`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ username, password }),
    }, "logging in", true);
    if (!res.ok) throw await this.errorFor(res);
    const body = z.looseObject({ token: z.string().min(10), base_url: z.string().nullish() }).safeParse(await res.json().catch(() => null));
    if (!body.success) throw new SubtitleError("invalid_data", "Unexpected login response from OpenSubtitles.");
    // VIP accounts are served from another host; only ever follow *.opensubtitles.com.
    const host = body.data.base_url?.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const baseUrl = host && /(^|\.)opensubtitles\.com$/i.test(host) ? `https://${host}/api/v1` : (this.config.baseUrl ?? DEFAULT_BASE_URL);
    this.token = { value: body.data.token, baseUrl, expires: this.now() + TOKEN_TTL_MS };
  }

  private async ensureToken() {
    if (!this.token || this.token.expires <= this.now()) await this.login();
  }

  /**
   * Development aid: checks that OpenSubtitles is reachable, that the API key is accepted, and that the login works,
   * without searching or downloading anything (so it costs no download allowance).
   */
  async probe(): Promise<OpenSubtitlesProbe> {
    const started = this.now();
    const out: OpenSubtitlesProbe = { reachable: false, ms: 0, login: "skipped" };
    if (!this.config.apiKey) return { ...out, message: "OPENSUBTITLES_API_KEY is not set." };
    try {
      const res = await this.request(`${this.config.baseUrl ?? DEFAULT_BASE_URL}/infos/formats`, { headers: this.headers() }, "checking the connection", true);
      out.reachable = true;
      out.status = res.status;
      out.ms = this.now() - started;
      if (!res.ok) out.message = (await this.errorFor(res)).message;
    } catch (error) {
      out.ms = this.now() - started;
      out.message = error instanceof Error ? error.message : "Unreachable.";
      if (error instanceof SubtitleError) out.cause = error.networkCause;
      return out;
    }
    if (this.config.username && this.config.password) {
      try {
        this.token = null;
        await this.login();
        out.login = "ok";
      } catch (error) {
        out.login = { failed: error instanceof Error ? error.message : "Login failed." };
      }
    }
    return out;
  }

  async find(req: SubtitleRequest): Promise<SubtitleTrack | null> {
    if (!this.config.apiKey) throw new SubtitleError("not_configured", "OPENSUBTITLES_API_KEY is not set.");

    const res = await this.request(`${this.config.baseUrl ?? DEFAULT_BASE_URL}/subtitles?${buildSearchParams(req)}`, {
      headers: this.headers(),
    }, "searching", true);
    if (res.status === 404) return null;
    if (!res.ok) throw await this.errorFor(res);
    const body = searchSchema.safeParse(await res.json().catch(() => null));
    if (!body.success) throw new SubtitleError("invalid_data", "Unexpected search response from OpenSubtitles.");

    const candidates = rankCandidates(body.data.data, req.language).slice(0, MAX_CANDIDATES);
    for (const c of candidates) {
      const text = await this.download(c.fileId);
      const segments = stripWatermarks(parseSrt(text));
      if (segments.length < MIN_CUES) continue; // truncated or not a subtitle file; try the next candidate
      const lastCueEnd = segments[segments.length - 1].end;
      return {
        provider: this.id,
        providerTrackId: String(c.fileId),
        language: req.language.toLowerCase(),
        releaseName: c.release,
        lastCueEnd,
        segments,
        parserVersion: PARSER_VERSION,
        sourceKey: `${this.id}:${c.fileId}:${PARSER_VERSION}`,
      };
    }
    if (candidates.length > 0) throw new SubtitleError("invalid_data", "The subtitle files found could not be read.");
    return null;
  }

  private async download(fileId: number, retried = false): Promise<string> {
    await this.ensureToken();
    const auth: Record<string, string> = this.token ? { Authorization: `Bearer ${this.token.value}` } : {};
    const res = await this.request(`${this.baseUrl}/download`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json", ...auth }),
      body: JSON.stringify({ file_id: fileId, sub_format: "srt" }),
    }, "downloading"); // not retried: a repeated download request could spend the allowance twice
    if (res.status === 401 && this.token && !retried) {
      this.token = null; // expired token: log in again once
      return this.download(fileId, true);
    }
    if (!res.ok) throw await this.errorFor(res);

    const body = z.looseObject({ link: z.url() }).safeParse(await res.json().catch(() => null));
    if (!body.success) throw new SubtitleError("invalid_data", "Unexpected download response from OpenSubtitles.");

    // The link is temporary and comes from a third party's response: only fetch OpenSubtitles hosts over https.
    const link = new URL(body.data.link);
    if (link.protocol !== "https:" || !/(^|\.)opensubtitles\.(com|org)$/i.test(link.hostname)) {
      throw new SubtitleError("invalid_data", "Unexpected download host.");
    }
    const file = await this.request(link.toString(), { headers: { "User-Agent": this.config.userAgent ?? "Lumen v0.1" } }, "downloading", true);
    if (!file.ok) throw await this.errorFor(file);
    const declared = Number(file.headers.get("content-length") ?? 0);
    if (declared > MAX_FILE_BYTES) throw new SubtitleError("invalid_data", "Subtitle file is too large.");
    const bytes = await file.arrayBuffer();
    if (bytes.byteLength > MAX_FILE_BYTES) throw new SubtitleError("invalid_data", "Subtitle file is too large.");
    return decodeSubtitleBytes(bytes);
  }
}

export function openSubtitlesFromEnv(): OpenSubtitlesProvider {
  return new OpenSubtitlesProvider({
    apiKey: process.env.OPENSUBTITLES_API_KEY,
    username: process.env.OPENSUBTITLES_USERNAME,
    password: process.env.OPENSUBTITLES_PASSWORD,
    userAgent: process.env.OPENSUBTITLES_USER_AGENT,
  });
}
