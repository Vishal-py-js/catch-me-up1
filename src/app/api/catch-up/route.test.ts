import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetRateLimits } from "@/lib/rate-limit";
import { CatchUpError } from "@/lib/catchup/schemas";

const state = vi.hoisted(() => ({
  user: null as { id: string; email: string | null } | null,
  configured: true,
  generate: vi.fn(),
}));

vi.mock("@/lib/supabase/auth", () => ({ getCurrentUser: async () => state.user }));
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: () => state.configured }));
vi.mock("@/lib/catchup/deps", () => ({ getCatchUpDeps: () => ({}) }));
vi.mock("@/lib/catchup/service", () => ({ generateCatchUp: state.generate }));

import { GET, POST } from "./route";

const body = { mediaType: "movie", tmdbId: 1, season: null, episode: null, position: 1800, duration: 7200, mode: "quick", language: "en" };
const result = { mode: "quick", summary: "- ok", coverage: { requestedSeconds: 1800, coveredUpToSeconds: 1740, windowStartSeconds: null }, source: { provider: "x", release: null }, cached: false, warnings: [] };

function req(payload: unknown = body, headers: Record<string, string> = {}) {
  return new Request("http://localhost:3000/api/catch-up", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", ...headers },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
}

beforeEach(() => {
  resetRateLimits();
  state.user = { id: "u1", email: "a@b.c" };
  state.configured = true;
  state.generate.mockReset();
  state.generate.mockResolvedValue(result);
  delete process.env.CATCHUP_REQUIRE_SIGN_IN;
});

const getReq = (query = "") => new Request(`http://localhost:3000/api/catch-up${query}`);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/catch-up (development readiness check)", () => {
  it("tells a developer which prerequisites exist, without revealing any secret value", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("OPENSUBTITLES_API_KEY", "os-secret-key");
    vi.stubEnv("OPENSUBTITLES_USERNAME", "someone");
    vi.stubEnv("OPENSUBTITLES_PASSWORD", "hunter2-password");
    vi.stubEnv("GEMINI_API_KEY", "AIza-secret");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-secret");
    const res = await GET(getReq());
    const text = JSON.stringify(await res.json());
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({
      accounts: { configured: true, signedIn: true, catchUpRequiresSignIn: true },
      subtitles: { provider: "opensubtitles", apiKeySet: true, loginSet: true },
      ai: { provider: "gemini", model: "gemini-3.5-flash-lite", keySet: true },
    });
    for (const secret of ["os-secret-key", "hunter2-password", "AIza-secret", "service-role-secret", "someone"]) expect(text).not.toContain(secret);
  });

  it("shows what is missing", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("OPENSUBTITLES_API_KEY", "");
    vi.stubEnv("GEMINI_API_KEY", "");
    vi.stubEnv("LLM_API_KEY", "");
    state.user = null;
    const body = await (await GET(getReq())).json();
    expect(body.subtitles).toMatchObject({ apiKeySet: false, loginSet: false });
    expect(body.ai.keySet).toBe(false);
    expect(body.accounts.signedIn).toBe(false);
  });

  it("with ?probe=1 also tests the live connections, and still reveals no secret", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("OPENSUBTITLES_API_KEY", "os-secret-key");
    vi.stubEnv("OPENSUBTITLES_USERNAME", "someone");
    vi.stubEnv("OPENSUBTITLES_PASSWORD", "hunter2-password");
    vi.stubEnv("GEMINI_API_KEY", "AIza-secret");
    const seen: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      seen.push(`${init?.method ?? "GET"} ${String(url)}`);
      if (String(url).includes("/login")) return new Response(JSON.stringify({ token: "jwt-secret-token-value", base_url: "api.opensubtitles.com" }), { status: 200 });
      if (String(url).includes("generativelanguage")) return new Response(JSON.stringify({ error: { message: "models/gemini-nope is not found" } }), { status: 404 });
      return new Response("[]", { status: 200 });
    });
    const res = await GET(getReq("?probe=1"));
    const text = JSON.stringify(await res.json());
    const body = JSON.parse(text);
    expect(body.probe.subtitles).toMatchObject({ reachable: true, status: 200, login: "ok" });
    expect(body.probe.ai).toMatchObject({ reachable: true, status: 404, message: "models/gemini-nope is not found" });
    expect(seen.some((s) => s.includes("/infos/formats"))).toBe(true);
    expect(seen.some((s) => s.includes("/subtitles?") || s.endsWith("/download"))).toBe(false); // nothing is searched or downloaded
    for (const secret of ["os-secret-key", "hunter2-password", "AIza-secret", "jwt-secret-token-value", "someone"]) expect(text).not.toContain(secret);
  });

  it("makes no outside calls unless asked to", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const spy = vi.spyOn(globalThis, "fetch");
    await GET(getReq());
    expect(spy).not.toHaveBeenCalled();
  });

  it("does not exist in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const res = await GET(getReq());
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not_found" });
  });
});

describe("setup hints", () => {
  const hinted = new CatchUpError("subtitles_unavailable", "Subtitles can't be fetched right now.", undefined, "OPENSUBTITLES_API_KEY is not set.");

  it("are included while developing, so a missing key is obvious", async () => {
    vi.stubEnv("NODE_ENV", "development");
    state.generate.mockRejectedValueOnce(hinted);
    const body = await (await POST(req())).json();
    expect(body).toEqual({ error: "subtitles_unavailable", message: "Subtitles can't be fetched right now.", hint: "OPENSUBTITLES_API_KEY is not set." });
  });

  it("never reach the public in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    state.generate.mockRejectedValueOnce(hinted);
    const res = await POST(req());
    const body = await res.json();
    expect(res.status).toBe(503);
    expect(body).toEqual({ error: "subtitles_unavailable", message: "Subtitles can't be fetched right now." });
    expect(JSON.stringify(body)).not.toContain("OPENSUBTITLES");
  });
});

describe("POST /api/catch-up", () => {
  it("returns the recap, uncacheable by shared caches", async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual(result);
    expect(state.generate.mock.calls[0][0]).toMatchObject({ mediaType: "movie", tmdbId: 1, position: 1800, mode: "quick" });
  });

  it("requires sign-in when accounts exist, and never touches the pipeline", async () => {
    state.user = null;
    const res = await POST(req());
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("sign_in_required");
    expect(state.generate).not.toHaveBeenCalled();
  });

  it("allows anonymous use when accounts are not configured, or when sign-in is switched off", async () => {
    state.user = null;
    state.configured = false;
    expect((await POST(req())).status).toBe(200);
    state.configured = true;
    process.env.CATCHUP_REQUIRE_SIGN_IN = "false";
    expect((await POST(req())).status).toBe(200);
  });

  it("rejects cross-origin posts, non-JSON, oversized, malformed and invalid bodies", async () => {
    expect((await POST(req(body, { origin: "https://evil.example" }))).status).toBe(400);
    expect((await POST(new Request("http://localhost:3000/api/catch-up", { method: "POST", headers: { "content-type": "text/plain", host: "localhost:3000" }, body: "x" }))).status).toBe(400);
    expect((await POST(req("x".repeat(5000)))).status).toBe(400);
    expect((await POST(req("{nope"))).status).toBe(400);
    for (const bad of [
      { ...body, mode: "spoilers" },
      { ...body, position: -1 },
      { ...body, position: "10" },
      { ...body, tmdbId: 0 },
      { ...body, mediaType: "tv" }, // tv needs season and episode
      { ...body, season: 1, episode: 1 }, // movie must not have them
      { ...body, language: "english; drop table" },
    ]) {
      expect((await POST(req(bad))).status).toBe(400);
    }
    expect(state.generate).not.toHaveBeenCalled();
    expect((await POST(req(body, { origin: "http://localhost:3000" }))).status).toBe(200); // same origin is fine
  });

  it("maps pipeline errors to clear statuses", async () => {
    const cases: [CatchUpError["code"], number][] = [
      ["no_subtitles", 404],
      ["too_early", 422],
      ["track_mismatch", 422],
      ["subtitles_unavailable", 503],
      ["ai_not_configured", 503],
      ["ai_blocked", 422],
      ["ai_unavailable", 503],
    ];
    for (const [code, status] of cases) {
      state.generate.mockRejectedValueOnce(new CatchUpError(code, `msg ${code}`));
      const res = await POST(req());
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: code, message: `msg ${code}` });
    }
  });

  it("does not leak internals on unexpected failures", async () => {
    state.generate.mockRejectedValueOnce(new Error("secret db password in message"));
    const res = await POST(req());
    expect(res.status).toBe(503);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });

  it("limits requests per person, with Retry-After", async () => {
    for (let i = 0; i < 30; i++) expect((await POST(req())).status).toBe(200);
    const res = await POST(req());
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    // a different person is unaffected
    state.user = { id: "u2", email: null };
    expect((await POST(req())).status).toBe(200);
  });

  it("charges the generation limit only when a new recap is made (via beforeGenerate)", async () => {
    let charged = 0;
    state.generate.mockImplementation(async (_r: unknown, deps: { beforeGenerate?: () => void }) => {
      deps.beforeGenerate?.();
      charged++;
      return result;
    });
    for (let i = 0; i < 8; i++) expect((await POST(req())).status).toBe(200);
    const blocked = await POST(req());
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error).toBe("rate_limited");
    expect(charged).toBe(8);
  });

  it("applies stricter generation limits to anonymous visitors, keyed by IP", async () => {
    state.user = null;
    state.configured = false;
    state.generate.mockImplementation(async (_r: unknown, deps: { beforeGenerate?: () => void }) => {
      deps.beforeGenerate?.();
      return result;
    });
    const ip = (n: string) => ({ "x-forwarded-for": `${n}, 10.0.0.1` });
    for (let i = 0; i < 3; i++) expect((await POST(req(body, ip("1.1.1.1")))).status).toBe(200);
    expect((await POST(req(body, ip("1.1.1.1")))).status).toBe(429);
    expect((await POST(req(body, ip("2.2.2.2")))).status).toBe(200);
  });
});
