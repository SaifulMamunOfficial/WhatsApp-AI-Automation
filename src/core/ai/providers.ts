// Minimal AI provider clients over plain fetch (no SDK dependency). The provider only turns
// a system prompt + chat turns into text; all policy lives in answer.ts.

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export type AiProviderName = "anthropic" | "openai" | "gemini";

export interface AiProvider {
  readonly name: AiProviderName;
  complete(input: { system: string; turns: ChatTurn[]; maxTokens: number }): Promise<string>;
}

export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "AiProviderError";
  }
}

interface Opts {
  apiKey: string;
  model: string;
  fetchImpl?: typeof fetch;
  /** Abort slow calls: a customer is waiting and the webhook already returned. */
  timeoutMs?: number;
}

async function post(url: string, headers: Record<string, string>, body: unknown, o: Opts): Promise<unknown> {
  const res = await (o.fetchImpl ?? fetch)(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(o.timeoutMs ?? 30_000),
  });
  let json: unknown;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const e = (json as { error?: { message?: string } } | undefined)?.error?.message;
    // Never include the API key or request body in the error.
    throw new AiProviderError(e ?? `AI request failed with HTTP ${res.status}`, res.status);
  }
  return json;
}

const CLAUDE_THINKING_ROOM = 2048;

/** Claude 5 and later (claude-haiku-5-5, claude-sonnet-5-5, ...): thinking on by default, `effort` accepted. */
export function claudeThinksLittle(model: string): boolean {
  const m = /^claude-[a-z]+-(\d+)/.exec(model);
  return !!m && Number(m[1]) >= 5;
}

export function anthropicProvider(o: Opts): AiProvider {
  return {
    name: "anthropic",
    async complete({ system, turns, maxTokens }) {
      const r = (await post(
        "https://api.anthropic.com/v1/messages",
        { "x-api-key": o.apiKey, "anthropic-version": "2023-06-01" },
        {
          model: o.model,
          // Claude 5 models think by default and the thinking counts toward max_tokens: leave room for
          // it and ask for little (short knowledge-base answers). Older models reject `effort`.
          max_tokens: claudeThinksLittle(o.model) ? maxTokens + CLAUDE_THINKING_ROOM : maxTokens,
          ...(claudeThinksLittle(o.model) ? { output_config: { effort: "low" } } : {}),
          system,
          messages: turns,
        },
        o,
      )) as { content?: { type: string; text?: string }[]; stop_reason?: string };
      // Thinking blocks come first; only text blocks are the answer.
      const text = r.content?.filter((c) => c.type === "text").map((c) => c.text ?? "").join("") ?? "";
      if (!text) throw new AiProviderError(`AI returned an empty response${r.stop_reason ? ` (${r.stop_reason})` : ""}`);
      return text;
    },
  };
}

export function openaiProvider(o: Opts): AiProvider {
  return {
    name: "openai",
    async complete({ system, turns, maxTokens }) {
      const r = (await post(
        "https://api.openai.com/v1/chat/completions",
        { authorization: `Bearer ${o.apiKey}` },
        {
          model: o.model,
          max_tokens: maxTokens,
          messages: [{ role: "system", content: system }, ...turns],
          response_format: { type: "json_object" },
        },
        o,
      )) as { choices?: { message?: { content?: string } }[] };
      const text = r.choices?.[0]?.message?.content ?? "";
      if (!text) throw new AiProviderError("AI returned an empty response");
      return text;
    },
  };
}

// Google Gemini (generateContent). Request/response shape written from the public API as I know it;
// NOT yet verified against a live key.
// Gemini 2.5+ models "think" before answering, and those thinking tokens count against
// maxOutputTokens: a small limit can end with an empty answer. So the limit gets extra room, and
// Gemini 3+ models are asked to think little (short knowledge-base answers, a customer waiting).
const GEMINI_THINKING_ROOM = 2048;

export function geminiThinksLittle(model: string): boolean {
  const m = /^gemini-(\d+)/.exec(model);
  return !!m && Number(m[1]) >= 3;
}

export function geminiProvider(o: Opts): AiProvider {
  return {
    name: "gemini",
    async complete({ system, turns, maxTokens }) {
      const r = (await post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(o.model)}:generateContent`,
        { "x-goog-api-key": o.apiKey },
        {
          systemInstruction: { parts: [{ text: system }] },
          contents: turns.map((t) => ({ role: t.role === "assistant" ? "model" : "user", parts: [{ text: t.content }] })),
          generationConfig: {
            maxOutputTokens: maxTokens + GEMINI_THINKING_ROOM,
            responseMimeType: "application/json",
            ...(geminiThinksLittle(o.model) ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
          },
        },
        o,
      )) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[] };
      const c = r.candidates?.[0];
      const text = c?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("") ?? "";
      if (!text) throw new AiProviderError(`AI returned an empty response${c?.finishReason ? ` (${c.finishReason})` : ""}`);
      return text;
    },
  };
}

export const DEFAULT_MODEL: Record<AiProviderName, string> = { anthropic: "claude-haiku-5-5", openai: "gpt-4o-mini", gemini: "gemini-3.8-flash" };

export function buildProvider(name: AiProviderName, o: Opts): AiProvider {
  return (name === "openai" ? openaiProvider : name === "gemini" ? geminiProvider : anthropicProvider)(o);
}

/** A sturdier, widely available model tried when the chosen one is busy. */
export const FALLBACK_MODEL: Record<AiProviderName, string> = { anthropic: "claude-haiku-5-5", openai: "gpt-4o-mini", gemini: "gemini-2.5-flash" };

/** Overloaded, rate limited, a server hiccup or no answer in time: worth trying again. A bad key or request is not. */
export function isTransientAiError(err: unknown): boolean {
  if (err instanceof AiProviderError) return err.status === undefined ? false : err.status === 408 || err.status === 429 || err.status >= 500;
  return err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError" || err.name === "TypeError"); // TypeError: network failure in fetch
}

/**
 * The provider the bot uses for customers: when the model is busy (e.g. Gemini's "high demand"),
 * it waits a moment and tries again, then tries FALLBACK_MODEL once. Any other error is thrown at once.
 * At most three calls, so a customer is not kept waiting long.
 */
export function resilientProvider(name: AiProviderName, o: Opts, retry: { delayMs?: number; sleep?: (ms: number) => Promise<void> } = {}): AiProvider {
  const sleep = retry.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const delayMs = retry.delayMs ?? 2000;
  const primary = buildProvider(name, o);
  const fallbackModel = FALLBACK_MODEL[name];
  const fallback = fallbackModel !== o.model ? buildProvider(name, { ...o, model: fallbackModel }) : null;
  return {
    name,
    async complete(input) {
      try {
        return await primary.complete(input);
      } catch (err) {
        if (!isTransientAiError(err)) throw err;
      }
      await sleep(delayMs);
      try {
        return await primary.complete(input);
      } catch (err) {
        if (!isTransientAiError(err) || !fallback) throw err;
      }
      return fallback.complete(input);
    },
  };
}

/** The configured provider, or null when no API key is set (the bot then skips AI). */
export function aiProviderFromEnv(
  env: Record<string, string | undefined> = process.env,
  fetchImpl?: typeof fetch,
): AiProvider | null {
  const which: AiProviderName = env.AI_PROVIDER === "openai" ? "openai" : env.AI_PROVIDER === "gemini" ? "gemini" : "anthropic";
  const apiKey = which === "openai" ? env.OPENAI_API_KEY : which === "gemini" ? env.GEMINI_API_KEY : env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const model = env.AI_MODEL || DEFAULT_MODEL[which];
  return resilientProvider(which, { apiKey, model, fetchImpl, timeoutMs: 25_000 });
}
