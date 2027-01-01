import { DEFAULT_GEMINI_MODEL, GeminiClient } from "./gemini";
import { AnthropicClient, DEFAULT_MODEL as DEFAULT_ANTHROPIC_MODEL, type LlmClient } from "./llm";

export type LlmProvider = "gemini" | "anthropic";

const clean = (v: string | undefined) => (v && v.trim() ? v.trim() : undefined);

type Env = Record<string, string | undefined>;

function resolve(env: Env) {
  const provider: LlmProvider = clean(env.LLM_PROVIDER)?.toLowerCase() === "anthropic" ? "anthropic" : "gemini";
  const model = clean(env.LLM_MODEL) ?? (provider === "anthropic" ? DEFAULT_ANTHROPIC_MODEL : DEFAULT_GEMINI_MODEL);
  const apiKey = provider === "anthropic" ? clean(env.LLM_API_KEY) : (clean(env.GEMINI_API_KEY) ?? clean(env.LLM_API_KEY));
  return { provider, model, apiKey };
}

/** Which model is configured and whether a key exists. Never returns the key. */
export function describeLlmConfig(env: Env = process.env): { provider: LlmProvider; model: string; keySet: boolean } {
  const { provider, model, apiKey } = resolve(env);
  return { provider, model, keySet: Boolean(apiKey) };
}

/**
 * Chooses the recap model from the environment.
 *   LLM_PROVIDER   gemini (default) | anthropic
 *   LLM_MODEL      defaults to a low-cost model: gemini-3.5-flash-lite, or claude-sonnet-5-6 for anthropic
 *   Gemini key     GEMINI_API_KEY (or LLM_API_KEY)
 *   Anthropic key  LLM_API_KEY
 */
export function llmFromEnv(env: Env = process.env): LlmClient & { provider: LlmProvider } {
  const { provider, model, apiKey } = resolve(env);

  if (provider === "anthropic") {
    const t = Number(env.LLM_TEMPERATURE);
    const client = new AnthropicClient({
      apiKey,
      model,
      temperature: clean(env.LLM_TEMPERATURE) && Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : undefined,
    });
    return Object.assign(client, { provider });
  }

  const client = new GeminiClient({ apiKey, model, thinkingLevel: clean(env.LLM_GEMINI_THINKING_LEVEL) });
  return Object.assign(client, { provider });
}
