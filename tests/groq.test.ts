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

import { GROQ_SPEECH_URL, GROQ_VOICES, groqSearch, groqSpeak, groqVoiceFor, splitForSpeech, wavToPcm } from "../supabase/functions/api/groq";
import { askedWaitSeconds } from "../supabase/functions/api/marketing";

function wav(samples: number[], sampleRate = 24000, channels = 1): Uint8Array {
  const data = samples.length * 2;
  const bytes = new Uint8Array(44 + data);
  const view = new DataView(bytes.buffer);
  const write = (at: number, text: string) => [...text].forEach((char, i) => (bytes[at + i] = char.charCodeAt(0)));
  write(0, "RIFF"); view.setUint32(4, 36 + data, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, data, true);
  samples.forEach((sample, i) => view.setInt16(44 + i * 2, sample, true));
  return bytes;
}

describe("Groq web search", () => {
  it("asks for a browser search and reads the pages, queries and clean text", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json({
      model: "openai/gpt-oss-120b",
      choices: [{ message: {
        content: "Cancel in Account settings 【2†L4-L9】. See https://help.netflix.com/en/node/407.",
        executed_tools: [{ type: "search", arguments: '{"query":"cancel netflix"}', search_results: { results: [{ url: "https://help.netflix.com/en/node/407", title: "How to cancel Netflix" }, { url: "https://example.com/guide", title: "Guide" }] } }],
      } }],
      usage: { prompt_tokens: 3000, completion_tokens: 200 },
    }));
    const answer = await groqSearch(fetch, "k", "openai/gpt-oss-120b", "How to cancel Netflix?");
    const body = JSON.parse(String(fetch.mock.calls[0][1]!.body));
    expect(body.tools).toEqual([{ type: "browser_search" }]);
    expect(answer.text).toBe("Cancel in Account settings . See https://help.netflix.com/en/node/407.");
    expect(answer.chunks).toEqual([{ uri: "https://help.netflix.com/en/node/407", title: "How to cancel Netflix" }, { uri: "https://example.com/guide", title: "Guide" }]);
    expect(answer.queries).toEqual(["cancel netflix"]);
    expect(answer.inputTokens).toBe(3000);
  });

  it("asks again without tool_choice when the model does not take it", async () => {
    const bodies: any[] = [];
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init!.body)));
      return bodies.length === 1 ? json({ error: { message: "tool_choice is not supported" } }, 400) : json({ choices: [{ message: { content: "ok", annotations: [{ url_citation: { url: "https://a.example/x", title: "A" } }] } }] });
    });
    const answer = await groqSearch(fetch, "k", "m", "q");
    expect(bodies[1].tool_choice).toBeUndefined();
    expect(answer.chunks).toEqual([{ uri: "https://a.example/x", title: "A" }]);
  });
});

describe("Groq voice", () => {
  it("splits a voice-over into pieces of at most 200 characters without cutting words", () => {
    const text = "Most people pay for three subscriptions they forgot. ".repeat(8).trim();
    const pieces = splitForSpeech(text);
    expect(pieces.length).toBeGreaterThan(1);
    for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(200);
    expect(pieces.join(" ")).toBe(text);
    expect(splitForSpeech("Short line.")).toEqual(["Short line."]);
  });

  it("reads WAV audio as 16-bit mono PCM and mixes stereo down", () => {
    const mono = wavToPcm(wav([1, -2, 300], 24000));
    expect(mono.sampleRate).toBe(24000);
    expect(Array.from(new Int16Array(mono.pcm.buffer, mono.pcm.byteOffset, 3))).toEqual([1, -2, 300]);
    const stereo = wavToPcm(wav([100, 200, -50, -150], 48000, 2));
    expect(Array.from(new Int16Array(stereo.pcm.buffer, 0, 2))).toEqual([150, -100]);
    expect(() => wavToPcm(new TextEncoder().encode("not audio at all"))).toThrow(/not a WAV/);
  });

  it("speaks each piece with the chosen voice and joins the audio", async () => {
    const asked: any[] = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(GROQ_SPEECH_URL);
      asked.push(JSON.parse(String(init!.body)));
      return new Response(wav([asked.length, asked.length]), { status: 200 });
    });
    const text = "This is the first sentence of a reel voice-over, long enough to matter. ".repeat(4).trim();
    const result = await groqSpeak(fetch, "k", "canopylabs/orpheus-v1-english", text, "troy");
    expect(asked.length).toBe(splitForSpeech(text).length);
    expect(asked[0]).toMatchObject({ model: "canopylabs/orpheus-v1-english", voice: "troy", response_format: "wav" });
    expect(result.sampleRate).toBe(24000);
    expect(result.pcm.length).toBe(asked.length * 4);
  });

  it("gives each Gemini voice name one Orpheus voice, always the same", () => {
    expect(GROQ_VOICES).toContain(groqVoiceFor("Puck"));
    expect(groqVoiceFor("Puck")).toBe(groqVoiceFor("Puck"));
    expect(groqVoiceFor("daniel")).toBe("daniel");
    expect(groqVoiceFor(undefined, "hannah")).toBe("hannah");
  });

  it("names Groq's voice terms when the model asks for them", async () => {
    const error = await groqSpeak(async () => json({ error: { message: "The model `canopylabs/orpheus-v1-english` requires terms acceptance." } }, 400), "k", "m", "Hi.", "troy").catch((e) => e);
    expect(describeAiError(error).reason).toContain("accept the terms");
  });
});

describe("Waiting for a per-minute limit", () => {
  it("reads Gemini's retryDelay and Groq's try-again time", () => {
    expect(askedWaitSeconds(new Error('"retryDelay": "27s"'))).toBe(27);
    expect(askedWaitSeconds(new Error("[Groq] 429 Rate limit reached ... Please try again in 7.66s."))).toBe(7.66);
    expect(askedWaitSeconds(new Error("[Groq] 429 ... Please try again in 1m2.5s."))).toBe(62.5);
    expect(Number.isNaN(askedWaitSeconds(new Error("other")))).toBe(true);
  });
});
