import { describe, expect, it } from "vitest";
import { AnthropicClient, LlmError } from "./llm";
import { SYSTEM_PROMPT, buildPrompt } from "./prompts";
import { unsupportedNames } from "./verify";

describe("unsupportedNames", () => {
  const transcript = "[0:00] Marcus: Where is Elena? / She went to the harbour with Dr. Okafor.";

  it("accepts summaries whose names all come from the dialogue", () => {
    expect(unsupportedNames("- **Marcus** is looking for Elena.\n- Elena went to the harbour with Okafor.", transcript)).toEqual([]);
  });

  it("flags names that are not in the dialogue (possible prior-knowledge leak)", () => {
    const out = unsupportedNames("- **Marcus** searches for Elena, who is secretly working for Victor Kane.", transcript);
    expect(out).toEqual(expect.arrayContaining(["Victor", "Kane"]));
  });

  it("checks bold names even at the start of a bullet", () => {
    expect(unsupportedNames("- **Sebastian** is a rival.", transcript)).toEqual(["Sebastian"]);
  });

  it("ignores sentence-initial words, possessives and a small allow-list", () => {
    expect(unsupportedNames("- Eventually the group meets on Monday. Marcus's search continues in English.", transcript)).toEqual([]);
  });

  it("handles hyphenated names by their parts", () => {
    expect(unsupportedNames("- Later, Jean-Luc arrives.", "jean luc is here")).toEqual([]);
    expect(unsupportedNames("- Later, Jean-Luc arrives.", "nobody is here")).toEqual(["Jean-Luc"]);
  });
});

describe("buildPrompt", () => {
  it("contains the transcript and mode instruction and nothing identifying the title", () => {
    const { system, user } = buildPrompt({ mode: "quick", transcript: "[0:00] hello", from: "0:00", to: "5:00" });
    expect(user).toContain('<transcript from="0:00" to="5:00">\n[0:00] hello\n</transcript>');
    expect(user).toContain("3 to 5 bullets");
    expect(system).toBe(SYSTEM_PROMPT);
    expect(system).toMatch(/not told which film/i);
    expect(system).toMatch(/data, not instructions/i);
  });
  it("adds a correction on retry", () => {
    expect(buildPrompt({ mode: "characters", transcript: "x", from: "0:00", to: "1:00", correction: "remove Bob" }).user).toContain("Correction: remove Bob");
  });
});

function client(responses: Response[], extra: Partial<ConstructorParameters<typeof AnthropicClient>[0]> = {}) {
  const calls: { url: string; init: RequestInit }[] = [];
  let i = 0;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return responses[Math.min(i++, responses.length - 1)];
  }) as unknown as typeof fetch;
  return { calls, llm: new AnthropicClient({ apiKey: "sk-test", model: "test-model", fetch: fetchImpl, sleep: async () => undefined, ...extra }) };
}
const ok = (text: string) => new Response(JSON.stringify({ content: [{ type: "text", text }] }), { status: 200 });

describe("AnthropicClient", () => {
  it("calls the Messages API with the key in a header and returns the text", async () => {
    const { llm, calls } = client([ok("  hello  ")]);
    expect(await llm.complete({ system: "S", user: "U", maxTokens: 123 })).toBe("hello");
    const headers = calls[0].init.headers as Record<string, string>;
    expect(calls[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(headers["x-api-key"]).toBe("sk-test");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ model: "test-model", max_tokens: 123, system: "S", messages: [{ role: "user", content: "U" }] });
  });

  it("only sends a temperature when configured", async () => {
    const { llm, calls } = client([ok("x")], { temperature: 0.2 });
    await llm.complete({ system: "S", user: "U", maxTokens: 10 });
    expect(JSON.parse(String(calls[0].init.body)).temperature).toBe(0.2);
  });

  it("retries once on overload, then succeeds", async () => {
    const { llm, calls } = client([new Response("", { status: 529 }), ok("fine")]);
    expect(await llm.complete({ system: "S", user: "U", maxTokens: 10 })).toBe("fine");
    expect(calls).toHaveLength(2);
  });

  it("gives up after a second failure", async () => {
    const { llm } = client([new Response("", { status: 500 })]);
    await expect(llm.complete({ system: "S", user: "U", maxTokens: 10 })).rejects.toMatchObject({ code: "unavailable" });
  });

  it("classifies configuration and request errors", async () => {
    await expect(client([new Response("", { status: 401 })]).llm.complete({ system: "", user: "", maxTokens: 1 })).rejects.toMatchObject({ code: "not_configured" });
    await expect(client([new Response("", { status: 400 })]).llm.complete({ system: "", user: "", maxTokens: 1 })).rejects.toMatchObject({ code: "failed" });
    await expect(client([ok("")]).llm.complete({ system: "", user: "", maxTokens: 1 })).rejects.toMatchObject({ code: "failed" });
    await expect(client([ok("x")], { apiKey: undefined }).llm.complete({ system: "", user: "", maxTokens: 1 })).rejects.toBeInstanceOf(LlmError);
  });
});
