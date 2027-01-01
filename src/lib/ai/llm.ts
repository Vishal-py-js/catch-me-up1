export type LlmErrorCode =
  | "not_configured" // key missing or rejected
  | "unavailable" // network error, timeout, overload
  | "blocked" // the provider refused this content (safety filters)
  | "failed"; // anything else, including bad requests

export class LlmError extends Error {
  constructor(
    readonly code: LlmErrorCode,
    message: string,
    /** For the operator's logs only (for example the provider's own error text). Never shown to viewers. */
    readonly detail?: string,
  ) {
    super(message);
    this.name = "LlmError";
  }
}

export interface LlmRequest {
  system: string;
  user: string;
  maxTokens: number;
}

export interface LlmClient {
  /** Identifies the model; part of the summary cache key. */
  readonly model: string;
  complete(request: LlmRequest): Promise<string>;
}

export interface AnthropicConfig {
  apiKey: string | undefined;
  model?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  temperature?: number;
}

export const DEFAULT_MODEL = "claude-sonnet-5-6";

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Minimal Anthropic Messages API client (server-side only; the key never reaches the browser). */
export class AnthropicClient implements LlmClient {
  readonly model: string;
  constructor(private readonly config: AnthropicConfig) {
    this.model = config.model || DEFAULT_MODEL;
  }

  async complete({ system, user, maxTokens }: LlmRequest): Promise<string> {
    if (!this.config.apiKey) throw new LlmError("not_configured", "LLM_API_KEY is not set.");
    const doFetch = this.config.fetch ?? fetch;
    const sleep = this.config.sleep ?? sleepReal;

    const body = JSON.stringify({
      model: this.model,
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
      ...(this.config.temperature !== undefined ? { temperature: this.config.temperature } : {}),
    });

    let lastStatus = 0;
    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await doFetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": this.config.apiKey, "anthropic-version": "2023-06-01" },
          body,
          signal: AbortSignal.timeout(this.config.timeoutMs ?? 60_000),
        });
      } catch {
        if (attempt === 0) {
          await sleep(1000);
          continue;
        }
        throw new LlmError("unavailable", "The AI service could not be reached.");
      }

      lastStatus = res.status;
      if (res.status === 401 || res.status === 403) throw new LlmError("not_configured", "The AI service rejected the API key.");
      if (res.status === 429 || res.status === 529 || res.status >= 500) {
        if (attempt === 0) {
          await sleep(1500);
          continue;
        }
        throw new LlmError("unavailable", "The AI service is busy.");
      }
      if (!res.ok) throw new LlmError("failed", `The AI service rejected the request (${res.status}).`);

      const json = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[] } | null;
      const text = json?.content?.filter((b) => b.type === "text").map((b) => b.text ?? "").join("").trim();
      if (!text) throw new LlmError("failed", "The AI service returned no text.");
      return text;
    }
    throw new LlmError("unavailable", `The AI service is unavailable (${lastStatus}).`);
  }
}
