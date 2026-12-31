import { describe, expect, it, vi } from "vitest";
import { GROQ_URL, groqGenerate, groqInteractions } from "../supabase/functions/api/groq";
import { withGeminiFallback } from "../supabase/functions/api/gemini-fallback";
import { describeAiError } from "../supabase/functions/api/marketing";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("Groq", () => {
  it("sends the prompt as a chat message with the key, and reads text and token counts", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json({ model: "openai/gpt-oss-120b", choices: [{ message: { content: "A post about subscriptions." } }], usage: { prompt_tokens: 120, completion_tokens: 40 } }));
    const answer = await groqGenerate(fetch, "gsk_test", "openai/gpt-oss-120b", "Write a post");
    expect(answer).toEqual({ text: "A post about subscriptions.", inputTokens: 120, outputTokens: 40, model: "openai/gpt-oss-120b" });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(GROQ_URL);
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer gsk_test");
    expect(JSON.parse(String(init!.body))).toEqual({ model: "openai/gpt-oss-120b", messages: [{ role: "user", content: "Write a post" }] });
  });

  it("runs Gemini-style recommendation calls as JSON, with the schema in the prompt", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json({ choices: [{ message: { content: '{"recommendations":[]}' } }] }));
    const client = groqInteractions(fetch, "gsk_test", "openai/gpt-oss-120b");
    const result = await client.interactions.create({ input: "Advise", response_format: { schema: { type: "object", required: ["recommendations"] } } });
    expect(result.output_text).toBe('{"recommendations":[]}');
    const body = JSON.parse(String(fetch.mock.calls[0][1]!.body));
    expect(body.response_format).toEqual({ type: "json_object" });
    expect(body.messages[0].content).toContain('matching this JSON schema:\n{"type":"object","required":["recommendations"]}');
  });

  it("moves to the second model when the first one's daily limit is reached", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const asked: string[] = [];
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const model = JSON.parse(String(init!.body)).model;
      asked.push(model);
      return model === "a"
        ? json({ error: { message: "Rate limit reached for model `a` on requests per day (RPD): Limit 1000, Used 1000.", code: "rate_limit_exceeded" } }, 429)
        : json({ choices: [{ message: { content: "ok" } }] });
    });
    const { result, model } = await withGeminiFallback("a", "b", (name) => groqGenerate(fetch, "k", name, "p"));
    expect(result.text).toBe("ok");
    expect(model).toBe("b");
    expect(asked).toEqual(["a", "b"]);
  });

  it("names Groq and its secret in the error, never Gemini", async () => {
    const fail = (status: number, message: string) => groqGenerate(async () => json({ error: { message } }, status), "k", "m", "p").catch((error) => error);
    expect(describeAiError(await fail(401, "Invalid API Key")).reason).toBe("Groq refused the API key. Check the GROQ_API_KEY secret in Supabase.");
    expect(describeAiError(await fail(429, "Rate limit reached for model on requests per day (RPD)")).reason).toContain("Groq's daily free limit");
    expect(describeAiError(await fail(404, "The model `x` does not exist")).reason).toContain("GROQ_MODEL");
    expect(describeAiError(await fail(413, "Request too large for model on tokens per minute (TPM)")).reason).toContain("too large for Groq's free per-minute limit");
    expect(describeAiError(await fail(503, "Service Unavailable")).reason).toContain("Groq was busy");
  });
});
