import { describe, expect, it } from "vitest";
import { SubtitleError } from "../errors";
import { OpenSubtitlesProvider, buildSearchParams, rankCandidates } from "./opensubtitles";

/** A 30-cue SRT, enough to pass the "real subtitle file" check. */
function srt(prefix = "Line", cues = 30, charset: "utf8" | "latin1" = "utf8"): ArrayBuffer {
  const body = Array.from({ length: cues }, (_, i) => {
    const t = (n: number) => `00:${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")},000`;
    return `${i + 1}\n${t(10 + i * 4)} --> ${t(12 + i * 4)}\n${prefix} ${i} caf\u00e9\n`;
  }).join("\n");
  if (charset === "latin1") return new Uint8Array([...body].map((c) => c.charCodeAt(0) & 0xff)).buffer;
  return new TextEncoder().encode(body).buffer as ArrayBuffer;
}

const cand = (id: number, extra: Record<string, unknown> = {}) => ({
  attributes: { language: "en", download_count: 100, ratings: 5, files: [{ file_id: id, file_name: `f${id}.srt` }], release: `rel${id}`, ...extra },
});

interface Call { url: string; method: string; headers: Record<string, string>; body?: string }

function harness(opts: {
  search?: () => Response;
  login?: () => Response;
  download?: (fileId: number, n: number) => Response;
  file?: (url: string) => Response;
  infos?: () => Response;
}) {
  const calls: Call[] = [];
  let downloads = 0;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    calls.push({ url, method: init?.method ?? "GET", headers, body: init?.body as string | undefined });
    if (url.includes("/infos/")) return opts.infos?.() ?? json({ formats: ["srt"] });
    if (url.includes("/login")) return opts.login?.() ?? json({ token: "tok-123456789", base_url: "api.opensubtitles.com" });
    if (url.includes("/subtitles?")) return opts.search?.() ?? json({ data: [cand(1)] });
    if (url.endsWith("/download")) {
      downloads++;
      const fileId = JSON.parse(String(init?.body)).file_id as number;
      return opts.download?.(fileId, downloads) ?? json({ link: `https://dl.opensubtitles.com/f/${fileId}.srt`, remaining: 10 });
    }
    return opts.file?.(url) ?? new Response(srt(), { status: 200 });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const movie = { mediaType: "movie", tmdbId: 27205, season: null, episode: null, language: "en" } as const;
const episode = { mediaType: "tv", tmdbId: 1396, season: 2, episode: 5, language: "en" } as const;
const make = (h: ReturnType<typeof harness>, cfg: Partial<ConstructorParameters<typeof OpenSubtitlesProvider>[0]> = {}) =>
  new OpenSubtitlesProvider({ apiKey: "key", username: "u", password: "p", userAgent: "Lumen v9", fetch: h.fetchImpl, ...cfg });

describe("search parameters", () => {
  it("looks movies up by tmdb_id and excludes machine/AI translations", () => {
    const p = buildSearchParams(movie);
    expect(Object.fromEntries(p)).toMatchObject({ tmdb_id: "27205", type: "movie", languages: "en", ai_translated: "exclude", machine_translated: "exclude" });
    expect(p.has("parent_tmdb_id")).toBe(false);
  });
  it("looks episodes up by parent_tmdb_id + season + episode", () => {
    expect(Object.fromEntries(buildSearchParams(episode))).toMatchObject({
      parent_tmdb_id: "1396", season_number: "2", episode_number: "5", type: "episode",
    });
    expect(buildSearchParams(episode).has("tmdb_id")).toBe(false);
  });
});

describe("rankCandidates", () => {
  it("ranks by popularity and trust, and drops machine/AI/foreign-parts/wrong-language files", () => {
    const ranked = rankCandidates(
      [
        cand(1, { download_count: 10 }),
        cand(2, { from_trusted: true, download_count: 5 }),
        cand(3, { download_count: 100_000 }),
        cand(4, { machine_translated: true, download_count: 9e9 }),
        cand(5, { ai_translated: true }),
        cand(6, { foreign_parts_only: true }),
        cand(7, { language: "fr", download_count: 9e9 }),
        { nonsense: true },
        cand(8, { language: "en-US", download_count: 50 }),
      ],
      "en",
    );
    expect(ranked.map((c) => c.fileId)).toEqual([3, 2, 8, 1]); // 100k downloads outweighs a trusted file with 5
    // at equal popularity, the trusted uploader wins
    expect(rankCandidates([cand(10, { download_count: 500 }), cand(11, { download_count: 500, from_trusted: true })], "en")[0].fileId).toBe(11);
  });
});

describe("OpenSubtitlesProvider.find", () => {
  it("sends the API key and a descriptive User-Agent, logs in, downloads with the bearer token, and returns a standard track", async () => {
    const h = harness({});
    const track = await make(h).find(movie);
    // Search first; the login happens lazily at download time (no login when nothing is found).
    const [search, login, download, file] = h.calls;

    expect(login.url).toContain("/login");
    expect(JSON.parse(login.body!)).toEqual({ username: "u", password: "p" });
    expect(search.url).toContain("/subtitles?");
    expect(search.headers["Api-Key"]).toBe("key");
    expect(search.headers["User-Agent"]).toBe("Lumen v9");
    expect(download.headers.Authorization).toBe("Bearer tok-123456789");
    expect(JSON.parse(download.body!)).toEqual({ file_id: 1, sub_format: "srt" });
    expect(file.headers.Authorization).toBeUndefined(); // the temporary link never receives our credentials

    expect(track).toMatchObject({ provider: "opensubtitles", providerTrackId: "1", language: "en", releaseName: "rel1" });
    expect(track!.segments).toHaveLength(30);
    expect(track!.lastCueEnd).toBe(12 + 29 * 4);
    expect(track!.sourceKey).toBe("opensubtitles:1:srt-1");
  });

  it("reuses the login token across lookups", async () => {
    const h = harness({});
    const p = make(h);
    await p.find(movie);
    await p.find(episode);
    expect(h.calls.filter((c) => c.url.includes("/login"))).toHaveLength(1);
  });

  it("logs in again once when a download is rejected as unauthorized", async () => {
    let first = true;
    const h = harness({ download: (id) => (first ? ((first = false), new Response("{}", { status: 401 })) : new Response(JSON.stringify({ link: `https://dl.opensubtitles.com/${id}` }), { status: 200 })) });
    const track = await make(h).find(movie);
    expect(track).not.toBeNull();
    expect(h.calls.filter((c) => c.url.includes("/login"))).toHaveLength(2);
  });

  it("decodes non-UTF-8 files", async () => {
    const h = harness({ file: () => new Response(srt("Linea", 30, "latin1"), { status: 200 }) });
    const track = await make(h).find(movie);
    expect(track!.segments[0].text).toBe("Linea 0 café");
  });

  it("removes uploader ads", async () => {
    const withAd = new TextEncoder().encode("1\n00:00:01,000 --> 00:00:03,000\nSupport us and become VIP member\n\n" + new TextDecoder().decode(srt().slice(0))).buffer as ArrayBuffer;
    const h = harness({ file: () => new Response(withAd, { status: 200 }) });
    const track = await make(h).find(movie);
    expect(track!.segments.some((s) => /VIP/.test(s.text))).toBe(false);
  });

  it("moves to the next candidate when a file is not a usable subtitle", async () => {
    const h = harness({
      search: () => new Response(JSON.stringify({ data: [cand(1, { from_trusted: true }), cand(2)] }), { status: 200 }),
      file: (url) => (url.endsWith("/1.srt") ? new Response("garbage", { status: 200 }) : new Response(srt(), { status: 200 })),
    });
    expect((await make(h).find(movie))!.providerTrackId).toBe("2");
  });

  it("fails clearly when every candidate is unreadable", async () => {
    const h = harness({ file: () => new Response("garbage", { status: 200 }) });
    await expect(make(h).find(movie)).rejects.toMatchObject({ code: "invalid_data" });
  });

  it("returns null (not an error) when nothing matches", async () => {
    expect(await make(harness({ search: () => new Response(JSON.stringify({ data: [] }), { status: 200 }) })).find(movie)).toBeNull();
    expect(await make(harness({ search: () => new Response("{}", { status: 404 }) })).find(movie)).toBeNull();
    // only machine-translated results exist
    const h = harness({ search: () => new Response(JSON.stringify({ data: [cand(1, { machine_translated: true })] }), { status: 200 }) });
    expect(await make(h).find(movie)).toBeNull();
  });

  it("refuses download links that are not https OpenSubtitles hosts", async () => {
    for (const link of ["https://evil.example/x.srt", "http://dl.opensubtitles.com/x.srt", "https://opensubtitles.com.evil.example/x"]) {
      const h = harness({ download: () => new Response(JSON.stringify({ link }), { status: 200 }) });
      await expect(make(h).find(movie)).rejects.toMatchObject({ code: "invalid_data" });
      expect(h.calls.some((c) => c.url === link)).toBe(false);
    }
  });

  it("only follows a login base_url on opensubtitles.com", async () => {
    const vip = harness({ login: () => new Response(JSON.stringify({ token: "tok-123456789", base_url: "vip-api.opensubtitles.com" }), { status: 200 }) });
    await make(vip).find(movie);
    expect(vip.calls.find((c) => c.url.endsWith("/download"))!.url).toBe("https://vip-api.opensubtitles.com/api/v1/download");

    const evil = harness({ login: () => new Response(JSON.stringify({ token: "tok-123456789", base_url: "evil.example" }), { status: 200 }) });
    await make(evil).find(movie);
    expect(evil.calls.find((c) => c.url.endsWith("/download"))!.url).toBe("https://api.opensubtitles.com/api/v1/download");
  });

  it("maps failures to specific error codes", async () => {
    const code = async (h: ReturnType<typeof harness>, cfg = {}) => (await make(h, cfg).find(movie).catch((e: unknown) => e)) as SubtitleError;
    expect((await code(harness({}), { apiKey: undefined })).code).toBe("not_configured");
    expect((await code(harness({ search: () => new Response("", { status: 401 }) }))).code).toBe("unauthorized");
    expect((await code(harness({ search: () => new Response("", { status: 429 }) }))).code).toBe("rate_limited");
    expect((await code(harness({ search: () => new Response("", { status: 503 }) }))).code).toBe("unavailable");
    expect((await code(harness({ download: () => new Response("", { status: 406 }) }))).code).toBe("quota_exhausted");
    expect((await code(harness({ login: () => new Response("", { status: 401 }) }))).code).toBe("unauthorized");
    expect((await code(harness({ search: () => new Response("not json", { status: 200 }) }))).code).toBe("invalid_data");
    const throwing = (async () => { throw new Error("network"); }) as typeof fetch;
    expect(((await make(harness({}), { fetch: throwing }).find(movie).catch((e: unknown) => e)) as SubtitleError).code).toBe("unavailable");
  });

  it("rejects oversized subtitle files", async () => {
    const h = harness({ file: () => new Response(new Uint8Array(4 * 1024 * 1024), { status: 200 }) });
    await expect(make(h).find(movie)).rejects.toMatchObject({ code: "invalid_data" });
  });

  it("works with an API key alone when no account is configured (no login, no bearer token)", async () => {
    const h = harness({});
    await make(h, { username: undefined, password: undefined }).find(movie);
    expect(h.calls.some((c) => c.url.includes("/login"))).toBe(false);
    expect(h.calls.find((c) => c.url.endsWith("/download"))!.headers.Authorization).toBeUndefined();
  });

  it("includes the API's own explanation in failures, so a rejected request can be diagnosed", async () => {
    const msg = async (res: Response) => ((await make(harness({ search: () => res })).find(movie).catch((e: unknown) => e)) as SubtitleError).message;
    expect(await msg(new Response(JSON.stringify({ message: "Invalid value for parameter hearing_impaired" }), { status: 400 }))).toBe(
      "OpenSubtitles responded with 400: Invalid value for parameter hearing_impaired",
    );
    expect(await msg(new Response(JSON.stringify({ errors: ["bad a", "bad b"] }), { status: 422 }))).toBe("OpenSubtitles responded with 422: bad a; bad b");
    expect(await msg(new Response(JSON.stringify({ message: "Invalid API key" }), { status: 401 }))).toContain("rejected our credentials (401): Invalid API key");
    expect(await msg(new Response("<html><body>Bad gateway</body></html>", { status: 502 }))).toBe("OpenSubtitles responded with 502"); // HTML pages are not echoed
    expect(await msg(new Response("x".repeat(500), { status: 500 }))).toHaveLength("OpenSubtitles responded with 500: ".length + 160);
    expect(await msg(new Response("", { status: 503 }))).toBe("OpenSubtitles responded with 503");
  });

  describe("connection failures", () => {
    const fail = (error: unknown) => (async () => { throw error; }) as unknown as typeof fetch;
    const withCause = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: { code } });
    const noSleep = async () => undefined;
    const run = async (fetchImpl: typeof fetch, cfg = {}) =>
      (await make(harness({}), { fetch: fetchImpl, sleep: noSleep, ...cfg }).find(movie).catch((e: unknown) => e)) as SubtitleError;

    it.each([
      ["ENOTFOUND", "ENOTFOUND"],
      ["ECONNRESET", "ECONNRESET"],
      ["UND_ERR_CONNECT_TIMEOUT", "UND_ERR_CONNECT_TIMEOUT"],
      ["CERT_HAS_EXPIRED", "CERT_HAS_EXPIRED"],
    ])("reports the real cause (%s) and the step that failed", async (code, expected) => {
      const e = await run(fail(withCause(code)));
      expect(e).toMatchObject({ code: "unavailable", networkCause: expected });
      expect(e.message).toBe(`OpenSubtitles could not be reached while searching (${expected}).`);
    });

    it("distinguishes a timeout, and an unbuildable request", async () => {
      const t = await run(fail(Object.assign(new Error("x"), { name: "TimeoutError" })));
      expect(t.networkCause).toBe("timed out");
      expect(t.message).toContain("(timed out)");
      const bad = await run(fail(new TypeError("Headers.append: 'os-secret-key' is an invalid header value")));
      expect(bad.networkCause).toBe("the request could not be sent");
    });

    it("never copies the underlying error text, which can contain the API key", async () => {
      const e = await run(fail(new TypeError('Headers.append: "super-secret-api-key" is an invalid header value.')), { apiKey: "super-secret-api-key" });
      expect(JSON.stringify({ m: e.message, c: e.networkCause })).not.toContain("super-secret");
    });

    it("retries a brief connection error once (searching is safe to repeat)", async () => {
      let calls = 0;
      const flaky = (async (url: string, init: RequestInit) => {
        if (String(url).includes("/subtitles?") && calls++ === 0) throw withCause("ECONNRESET");
        return harness({}).fetchImpl(url, init);
      }) as unknown as typeof fetch;
      const track = await make(harness({}), { fetch: flaky, sleep: noSleep }).find(movie);
      expect(track).not.toBeNull();
      expect(calls).toBe(2);
    });

    it("does not retry a timeout (it would only double the wait) or the download request (it could spend the allowance twice)", async () => {
      let searches = 0;
      const slow = (async () => { searches++; throw Object.assign(new Error("x"), { name: "TimeoutError" }); }) as unknown as typeof fetch;
      await run(slow);
      expect(searches).toBe(1);

      let downloads = 0;
      const h = harness({});
      const dropsDownload = (async (url: string, init: RequestInit) => {
        if (String(url).endsWith("/download")) { downloads++; throw withCause("ECONNRESET"); }
        return h.fetchImpl(url, init);
      }) as unknown as typeof fetch;
      const e = await run(dropsDownload);
      expect(downloads).toBe(1);
      expect(e.message).toContain("while downloading");
    });
  });

  describe("probe", () => {
    it("checks reachability, the key and the login without searching or downloading", async () => {
      const h = harness({ search: () => new Response("never", { status: 500 }) });
      const result = await make(h).probe(); // a broken search endpoint is irrelevant: the probe never calls it
      expect(result).toMatchObject({ reachable: true, status: 200, login: "ok" });
      expect(h.calls.map((c) => c.url.replace("https://api.opensubtitles.com/api/v1", ""))).toEqual(["/infos/formats", "/login"]);
      expect(h.calls[0].headers["Api-Key"]).toBe("key");
    });

    it("says what is wrong: bad key, bad login, no network, no key", async () => {
      const key = await make(harness({ infos: () => new Response(JSON.stringify({ message: "Invalid API key" }), { status: 403 }) })).probe();
      expect(key).toMatchObject({ reachable: true, status: 403 });
      expect(key.message).toContain("Invalid API key");

      const login = await make(harness({ login: () => new Response(JSON.stringify({ message: "Invalid username/password" }), { status: 401 }) })).probe();
      expect(login.login).toEqual({ failed: expect.stringContaining("Invalid username/password") });

      const down = await make(harness({}), { fetch: (async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } }); }) as unknown as typeof fetch, sleep: async () => undefined }).probe();
      expect(down).toMatchObject({ reachable: false, cause: "ENOTFOUND" });
      expect(down.login).toBe("skipped"); // no point logging in when the network is down

      expect(await make(harness({}), { apiKey: undefined }).probe()).toMatchObject({ reachable: false, message: "OPENSUBTITLES_API_KEY is not set." });
    });

    it("skips the login check when no account is configured", async () => {
      expect((await make(harness({}), { username: undefined, password: undefined }).probe()).login).toBe("skipped");
    });
  });
});
