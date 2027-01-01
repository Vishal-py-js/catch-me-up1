import { describeNetworkError, type ProbeResult } from "@/lib/network";
import { LlmError, type LlmClient, type LlmRequest } from "./llm";

/**
 * Google Gemini API client (generateContent). Docs: https://ai.google.dev/gemini-api/docs/text-generation
 * Server-side only; the key is sent in a header (never in the URL, which tends to end up in logs).
 *
 * Notes that shape this client:
 * - Gemini 3.5 Flash-Lite and later ignore (and may one day reject) temperature, top_p and top_k, so none are sent.
 * - Thinking is often on by default and its tokens count towards maxOutputTokens, so the output limit leaves headroom
 *   beyond the short recap we ask for. `thinkingLevel` can be set explicitly to control cost and latency.
 * - Responses can be withheld by safety filters (promptFeedback.blockReason or a SAFETY finishReason).
 */

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";
const MODEL_NAME = /^[a-z0-9][a-z0-9._-]{0,60}$/i;
/** Room for reasoning tokens on top of the visible recap. Billing is for tokens actually used, not for this cap. */
const OUTPUT_HEADROOM = 4096;
const MAX_OUTPUT = 65_536;

export interface GeminiConfig {
  apiKey: string | undefined;
  model?: string;
  /** For example "minimal", "low", "medium" or "high" (model-dependent). Omitted when unset. */
  thinkingLevel?: string;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
}

interface Part {
  text?: string;
  thought?: boolean;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: Part[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; status?: string; message?: string; details?: { reason?: string }[] };
}

const BLOCKING_FINISH = new Set(["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY"]);
const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const clip = (s: string | undefined, n = 240) => (s ? s.slice(0, n) : undefined);

export class GeminiClient implements LlmClient {
  readonly model: string;

  constructor(private readonly config: GeminiConfig) {
    this.model = config.model || DEFAULT_GEMINI_MODEL;
  }

  async complete({ system, user, maxTokens }: LlmRequest): Promise<string> {
    if (!this.config.apiKey) throw new LlmError("not_configured", "No Gemini API key is set.", "Set GEMINI_API_KEY (or LLM_API_KEY).");
    if (!MODEL_NAME.test(this.model)) throw new LlmError("not_configured", "Invalid model name.", `LLM_MODEL "${clip(this.model, 60)}" is not a valid model id.`);

    const doFetch = this.config.fetch ?? fetch;
    const sleep = this.config.sleep ?? sleepReal;
    const url = `${ENDPOINT}/${encodeURIComponent(this.model)}:generateContent`;
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: {
        maxOutputTokens: Math.min(MAX_OUTPUT, maxTokens + OUTPUT_HEADROOM),
        ...(this.config.thinkingLevel ? { thinkingConfig: { thinkingLevel: this.config.thinkingLevel } } : {}),
      },
    });

    for (let attempt = 0; attempt < 2; attempt++) {
      let res: Response;
      try {
        res = await doFetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": this.config.apiKey },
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

      const json = (await res.json().catch(() => null)) as GeminiResponse | null;

      if (!res.ok) {
        const reason = json?.error?.details?.find((d) => d.reason)?.reason;
        const message = clip(json?.error?.message);
        if (res.status === 403 || reason === "API_KEY_INVALID" || /api key not valid/i.test(json?.error?.message ?? "")) {
          throw new LlmError("not_configured", "The AI service rejected the API key.", `HTTP ${res.status} ${reason ?? ""} ${message ?? ""}`.trim());
        }
        if (res.status === 429 || res.status === 500 || res.status === 503 || res.status === 504) {
          if (attempt === 0) {
            await sleep(1500);
            continue;
          }
          throw new LlmError("unavailable", "The AI service is busy.", `HTTP ${res.status} ${json?.error?.status ?? ""}`.trim());
        }
        // 400 (bad request or unsupported setting), 404 (unknown model) and the like are configuration problems.
        throw new LlmError("failed", `The AI service rejected the request (${res.status}).`, `HTTP ${res.status} ${message ?? ""}`.trim());
      }

      if (json?.promptFeedback?.blockReason) {
        throw new LlmError("blocked", "The AI service declined this content.", `promptFeedback.blockReason=${json.promptFeedback.blockReason}`);
      }
      const candidate = json?.candidates?.[0];
      const finish = candidate?.finishReason;
      if (finish && BLOCKING_FINISH.has(finish)) {
        throw new LlmError("blocked", "The AI service declined this content.", `finishReason=${finish}`);
      }

      const text = (candidate?.content?.parts ?? [])
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text)
        .join("")
        .trim();

      if (finish === "MAX_TOKENS") {
        // Cut off. Keep only complete lines; with nothing complete there is nothing usable.
        const lines = text.split("\n");
        lines.pop();
        const complete = lines.join("\n").trim();
        if (complete) return complete;
        throw new LlmError("failed", "The AI service returned no usable text.", "finishReason=MAX_TOKENS with no complete output; thinking may be using the whole budget. Try LLM_GEMINI_THINKING_LEVEL=low.");
      }
      if (!text) throw new LlmError("failed", "The AI service returned no text.", `finishReason=${finish ?? "none"}`);
      return text;
    }
    throw new LlmError("unavailable", "The AI service is unavailable.");
  }
}

/**
 * Development aid: asks Gemini for this model's metadata. That checks the network path, the key and the model name in
 * one cheap call that generates nothing and costs no tokens.
 */
export async function probeGemini(config: { apiKey: string | undefined; model: string; fetch?: typeof fetch; timeoutMs?: number }): Promise<ProbeResult> {
  const started = Date.now();
  if (!config.apiKey) return { reachable: false, ms: 0, message: "No Gemini API key is set." };
  if (!MODEL_NAME.test(config.model)) return { reachable: false, ms: 0, message: "LLM_MODEL is not a valid model id." };
  try {
    const res = await (config.fetch ?? fetch)(`${ENDPOINT}/${encodeURIComponent(config.model)}`, {
      headers: { "x-goog-api-key": config.apiKey },
      signal: AbortSignal.timeout(config.timeoutMs ?? 15_000),
    });
    const body = (await res.json().catch(() => null)) as GeminiResponse | null;
    return { reachable: true, status: res.status, ms: Date.now() - started, ...(res.ok ? {} : { message: clip(body?.error?.message) }) };
  } catch (error) {
    const cause = describeNetworkError(error);
    return { reachable: false, ms: Date.now() - started, cause, message: `Gemini could not be reached (${cause}).` };
  }
}
