import { describe, expect, it } from "vitest";
import { describeLlmConfig, llmFromEnv } from "./client";
import { DEFAULT_GEMINI_MODEL, GeminiClient, probeGemini } from "./gemini";
import { AnthropicClient, LlmError } from "./llm";

interface RequestBody {
  systemInstruction?: unknown;
  contents?: unknown;
  generationConfig: { maxOutputTokens: number; thinkingConfig?: unknown };
}
interface Call { url: string; headers: Record<string, string>; body: RequestBody }

function setup(responses: (Response | Error)[], cfg: Partial<ConstructorParameters<typeof GeminiClient>[0]> = {}) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  let i = 0;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const r = responses[Math.min(i++, responses.length - 1)];
    if (r instanceof Error) throw r;
    return r.clone();
  }) as unknown as typeof fetch;
  const client = new GeminiClient({ apiKey: "AIza-test-key", fetch: fetchImpl, sleep: async (ms) => void sleeps.push(ms), ...cfg });
  return { client, calls, sleeps };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const answer = (text: string, finishReason = "STOP") => json({ candidates: [{ content: { parts: [{ text }], role: "model" }, finishReason }] });
const req = { system: "SYS", user: "USER", maxTokens: 500 };
const err = async (p: Promise<unknown>) => (await p.then(() => null, (e: unknown) => e)) as LlmError;

describe("GeminiClient request", () => {
  it("calls generateContent on the default low-cost model, key in a header and never in the URL", async () => {
    const { client, calls } = setup([answer("- ok")]);
    expect(await client.complete(req)).toBe("- ok");
    expect(client.model).toBe(DEFAULT_GEMINI_MODEL);
    expect(DEFAULT_GEMINI_MODEL).toBe("gemini-3.5-flash-lite");
    expect(calls[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect(calls[0].url).not.toContain("AIza");
    expect(calls[0].url).not.toContain("key=");
    expect(calls[0].headers["x-goog-api-key"]).toBe("AIza-test-key");
  });

  it("sends the system prompt as a system instruction and the transcript as the user turn", async () => {
    const { client, calls } = setup([answer("x")]);
    await client.complete(req);
    expect(calls[0].body.systemInstruction).toEqual({ parts: [{ text: "SYS" }] });
    expect(calls[0].body.contents).toEqual([{ role: "user", parts: [{ text: "USER" }] }]);
  });

  it("never sends temperature, top_p or top_k (ignored or rejected by current Gemini models)", async () => {
    const { client, calls } = setup([answer("x")]);
    await client.complete(req);
    const sent = JSON.stringify(calls[0].body);
    expect(sent).not.toMatch(/temperature|topP|top_p|topK|top_k/);
  });

  it("leaves headroom for thinking tokens, and caps at the model limit", async () => {
    const { client, calls } = setup([answer("x")]);
    await client.complete({ ...req, maxTokens: 500 });
    expect(calls[0].body.generationConfig.maxOutputTokens).toBe(4596);
    await client.complete({ ...req, maxTokens: 70_000 });
    expect(calls[1].body.generationConfig.maxOutputTokens).toBe(65_536);
  });

  it("only sets a thinking level when configured", async () => {
    const plain = setup([answer("x")]);
    await plain.client.complete(req);
    expect(plain.calls[0].body.generationConfig.thinkingConfig).toBeUndefined();
    const low = setup([answer("x")], { thinkingLevel: "low" });
    await low.client.complete(req);
    expect(low.calls[0].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
  });

  it("uses the configured model and rejects names that could alter the request path", async () => {
    const { client, calls } = setup([answer("x")], { model: "gemini-3.1-flash-lite" });
    await client.complete(req);
    expect(calls[0].url).toContain("/models/gemini-3.1-flash-lite:generateContent");
    for (const bad of ["../../admin", "a/b", "m?x=1", "m:generateContent#", "x".repeat(80), "has space"]) {
      const bad_ = setup([answer("x")], { model: bad });
      const e = await err(bad_.client.complete(req));
      expect(e).toMatchObject({ code: "not_configured" });
      expect(bad_.calls).toHaveLength(0);
    }
  });

  it("without a key it does not call out", async () => {
    const { client, calls } = setup([answer("x")], { apiKey: undefined });
    expect(await err(client.complete(req))).toMatchObject({ code: "not_configured" });
    expect(calls).toHaveLength(0);
  });
});

describe("GeminiClient response", () => {
  it("joins text parts and ignores thought parts", async () => {
    const { client } = setup([json({ candidates: [{ content: { parts: [{ text: "reasoning...", thought: true }, { text: "- one\n" }, { text: "- two" }] }, finishReason: "STOP" }] })]);
    expect(await client.complete(req)).toBe("- one\n- two");
  });

  it("reports blocked prompts and safety stops as 'blocked', with the reason for the operator", async () => {
    const a = await err(setup([json({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } })]).client.complete(req));
    expect(a).toMatchObject({ code: "blocked" });
    expect(a.detail).toContain("PROHIBITED_CONTENT");
    expect(a.message).not.toContain("PROHIBITED"); // viewer-safe message
    for (const reason of ["SAFETY", "RECITATION", "BLOCKLIST", "SPII"]) {
      const e = await err(setup([answer("partial", reason)]).client.complete(req));
      expect(e).toMatchObject({ code: "blocked" });
      expect(e.detail).toContain(reason);
    }
  });

  it("keeps only complete lines when the output was cut off, and fails when nothing complete remains", async () => {
    expect(await setup([answer("- first\n- second\n- thi", "MAX_TOKENS")]).client.complete(req)).toBe("- first\n- second");
    const e = await err(setup([answer("- just a fragm", "MAX_TOKENS")]).client.complete(req));
    expect(e).toMatchObject({ code: "failed" });
    expect(e.detail).toContain("LLM_GEMINI_THINKING_LEVEL");
    expect(await err(setup([json({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ thought: true, text: "..." }] } }] })]).client.complete(req))).toMatchObject({ code: "failed" });
  });

  it("fails clearly on empty answers", async () => {
    expect(await err(setup([json({ candidates: [] })]).client.complete(req))).toMatchObject({ code: "failed" });
    expect(await err(setup([json({})]).client.complete(req))).toMatchObject({ code: "failed" });
    expect(await err(setup([answer("   ")]).client.complete(req))).toMatchObject({ code: "failed" });
    expect(await err(setup([new Response("not json", { status: 200 })]).client.complete(req))).toMatchObject({ code: "failed" });
  });
});

describe("GeminiClient errors and retries", () => {
  it.each([429, 500, 503, 504])("retries once on %i, then succeeds", async (status) => {
    const { client, calls, sleeps } = setup([json({ error: { code: status, status: "UNAVAILABLE" } }, status), answer("- recovered")]);
    expect(await client.complete(req)).toBe("- recovered");
    expect(calls).toHaveLength(2);
    expect(sleeps).toHaveLength(1);
  });

  it("gives up after a second overload", async () => {
    const { client, calls } = setup([json({ error: { status: "RESOURCE_EXHAUSTED" } }, 429)]);
    const e = await err(client.complete(req));
    expect(e).toMatchObject({ code: "unavailable" });
    expect(calls).toHaveLength(2);
  });

  it("retries once on a network failure", async () => {
    const { client, calls } = setup([new TypeError("offline"), answer("- ok")]);
    expect(await client.complete(req)).toBe("- ok");
    expect(calls).toHaveLength(2);
    expect(await err(setup([new TypeError("offline")]).client.complete(req))).toMatchObject({ code: "unavailable" });
  });

  it("treats bad keys as a configuration problem (Google reports them as 400 or 403)", async () => {
    const invalid = json({ error: { code: 400, status: "INVALID_ARGUMENT", message: "API key not valid. Please pass a valid API key.", details: [{ reason: "API_KEY_INVALID" }] } }, 400);
    const a = await err(setup([invalid]).client.complete(req));
    expect(a).toMatchObject({ code: "not_configured" });
    const b = await err(setup([json({ error: { code: 403, status: "PERMISSION_DENIED", message: "denied" } }, 403)]).client.complete(req));
    expect(b).toMatchObject({ code: "not_configured" });
    // and these are not retried
    const c = setup([invalid]);
    await err(c.client.complete(req));
    expect(c.calls).toHaveLength(1);
  });

  it("surfaces unsupported settings and unknown models to the operator, not the viewer", async () => {
    const e = await err(setup([json({ error: { code: 404, status: "NOT_FOUND", message: "models/gemini-9 is not found for API version v1beta" } }, 404)], { model: "gemini-9" }).client.complete(req));
    expect(e).toMatchObject({ code: "failed" });
    expect(e.detail).toContain("gemini-9 is not found");
    expect(e.message).not.toContain("gemini-9");
    const t = await err(setup([json({ error: { code: 400, message: "Thinking level 'extreme' is not supported" } }, 400)], { thinkingLevel: "extreme" }).client.complete(req));
    expect(t.detail).toContain("not supported");
  });

  it("never puts the API key in an error", async () => {
    const e = await err(setup([json({ error: { message: "bad" } }, 400)]).client.complete(req));
    expect(JSON.stringify({ m: e.message, d: e.detail })).not.toContain("AIza-test-key");
  });
});

describe("llmFromEnv", () => {
  it("defaults to Gemini on a low-cost model", () => {
    const llm = llmFromEnv({ GEMINI_API_KEY: "k" });
    expect(llm).toBeInstanceOf(GeminiClient);
    expect(llm.provider).toBe("gemini");
    expect(llm.model).toBe("gemini-3.5-flash-lite");
  });
  it("honours model and key overrides, preferring GEMINI_API_KEY over LLM_API_KEY", async () => {
    const calls: Call[] = [];
    const llm = llmFromEnv({ GEMINI_API_KEY: "gem", LLM_API_KEY: "generic", LLM_MODEL: "gemini-3.1-flash-lite", LLM_GEMINI_THINKING_LEVEL: "low" });
    expect(llm.model).toBe("gemini-3.1-flash-lite");
    // observe what it sends
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return answer("x");
    }) as unknown as typeof fetch;
    try {
      await llm.complete(req);
    } finally {
      globalThis.fetch = real;
    }
    expect(calls[0].headers["x-goog-api-key"]).toBe("gem");
    expect(calls[0].body.generationConfig.thinkingConfig).toEqual({ thinkingLevel: "low" });
    // falls back to the generic key name
    expect(llmFromEnv({ LLM_API_KEY: "generic" })).toBeInstanceOf(GeminiClient);
  });
  it("can still use Anthropic when asked", () => {
    const llm = llmFromEnv({ LLM_PROVIDER: "Anthropic", LLM_API_KEY: "sk" });
    expect(llm).toBeInstanceOf(AnthropicClient);
    expect(llm.provider).toBe("anthropic");
    expect(llm.model).toBe("claude-sonnet-5-6");
    expect(llmFromEnv({ LLM_PROVIDER: "anthropic", LLM_MODEL: "claude-haiku-5-5" }).model).toBe("claude-haiku-5-5");
  });
  it("treats blank or unknown provider values as the default", () => {
    for (const v of ["", "  ", "openai", undefined]) expect(llmFromEnv({ LLM_PROVIDER: v }).provider).toBe("gemini");
  });
});

describe("describeLlmConfig", () => {
  it("reports provider, model and whether a key exists, never the key", () => {
    const d = describeLlmConfig({ GEMINI_API_KEY: "AIza-super-secret" });
    expect(d).toEqual({ provider: "gemini", model: "gemini-3.5-flash-lite", keySet: true });
    expect(JSON.stringify(d)).not.toContain("secret");
    expect(describeLlmConfig({})).toEqual({ provider: "gemini", model: "gemini-3.5-flash-lite", keySet: false });
    expect(describeLlmConfig({ LLM_PROVIDER: "anthropic", GEMINI_API_KEY: "g" })).toMatchObject({ provider: "anthropic", keySet: false }); // a Gemini key does not count for Claude
    expect(describeLlmConfig({ LLM_API_KEY: "generic" })).toMatchObject({ provider: "gemini", keySet: true });
  });
});

describe("probeGemini", () => {
  const f = (impl: (url: string, init: RequestInit) => Response | Promise<Response>) => impl as unknown as typeof fetch;

  it("checks the key, the model name and the network with one metadata request that generates nothing", async () => {
    const seen: { url: string; key: string }[] = [];
    const r = await probeGemini({ apiKey: "AIza-test-key", model: "gemini-3.5-flash-lite", fetch: f((url, init) => (seen.push({ url, key: (init.headers as Record<string, string>)["x-goog-api-key"] }), new Response("{}", { status: 200 }))) });
    expect(r).toMatchObject({ reachable: true, status: 200 });
    expect(seen).toEqual([{ url: "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite", key: "AIza-test-key" }]);
    expect(seen[0].url).not.toContain(":generateContent");
  });

  it("reports an unknown model, a bad key and an unreachable network", async () => {
    expect(await probeGemini({ apiKey: "k", model: "gemini-nope", fetch: f(() => new Response(JSON.stringify({ error: { message: "models/gemini-nope is not found" } }), { status: 404 })) })).toMatchObject({ reachable: true, status: 404, message: "models/gemini-nope is not found" });
    expect(await probeGemini({ apiKey: "bad", model: "m", fetch: f(() => new Response(JSON.stringify({ error: { message: "API key not valid." } }), { status: 400 })) })).toMatchObject({ status: 400, message: "API key not valid." });
    const net = await probeGemini({ apiKey: "k", model: "m", fetch: f(() => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }); }) });
    expect(net).toMatchObject({ reachable: false, cause: "ECONNRESET", message: "Gemini could not be reached (ECONNRESET)." });
    expect(await probeGemini({ apiKey: undefined, model: "m" })).toMatchObject({ reachable: false });
    expect(await probeGemini({ apiKey: "k", model: "../x" })).toMatchObject({ reachable: false, message: "LLM_MODEL is not a valid model id." });
  });
});
