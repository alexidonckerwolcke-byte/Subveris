// Groq: a free AI API (free plan without a credit card, limits per model per day)
// that writes Subveris' marketing texts and recommendations when it is set up
// (Supabase secret GROQ_API_KEY). Gemini stays in use for what only Gemini does:
// answers with Google Search, reel voice-overs and watching videos.
// OpenAI-compatible chat completions: https://console.groq.com/docs
// Kept free of Deno-only APIs so it can be unit tested with vitest.

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
/** Main model and a second one with its own daily limit (override with GROQ_MODEL / GROQ_FALLBACK_MODEL). */
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_GROQ_FALLBACK_MODEL = "llama-3.3-70b-versatile";

export interface GroqAnswer {
  text: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  model: string;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** An error the shared AI error handling reads: the status code and Groq's own message, never the key. */
export class GroqError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(`[Groq] ${status} ${message}`.slice(0, 600));
    this.name = "GroqError";
    this.status = status;
  }
}

export async function groqGenerate(fetch: FetchLike, apiKey: string, model: string, prompt: string, options: { json?: boolean } = {}): Promise<GroqAnswer> {
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: prompt }],
      ...(options.json ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  let body: any = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const message = typeof body?.error?.message === "string" ? body.error.message : `HTTP ${response.status}`;
    const code = typeof body?.error?.code === "string" ? ` (${body.error.code})` : "";
    throw new GroqError(response.status, `${message}${code}`);
  }
  const text = body?.choices?.[0]?.message?.content;
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  return {
    text: typeof text === "string" && text.trim() ? text : null,
    inputTokens: count(body?.usage?.prompt_tokens),
    outputTokens: count(body?.usage?.completion_tokens),
    model: typeof body?.model === "string" ? body.model : model,
  };
}

/**
 * A stand-in for the Gemini client's interactions.create, so code written for
 * Gemini (the app's AI recommendations) can run on Groq. A response schema is
 * added to the prompt and the answer is asked as JSON.
 */
export function groqInteractions(fetch: FetchLike, apiKey: string, model: string) {
  return {
    interactions: {
      create: async (request: { input: string; response_format?: { schema?: unknown } }) => {
        const schema = request.response_format?.schema;
        const prompt = schema
          ? `${request.input}\n\nReply with one JSON object only, matching this JSON schema:\n${JSON.stringify(schema)}`
          : request.input;
        const answer = await groqGenerate(fetch, apiKey, model, prompt, { json: Boolean(schema) });
        return { output_text: answer.text ?? "", model: answer.model };
      },
    },
  };
}
