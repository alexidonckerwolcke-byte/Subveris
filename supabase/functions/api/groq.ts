// Groq: a free AI API (free plan without a credit card, limits per model per day)
// that writes Subveris' marketing texts and recommendations and
// speaks English reel voice-overs when it is set up (Supabase secret GROQ_API_KEY).
// Gemini stays in use for Google Search answers, Dutch and French voice-overs and
// watching videos: Groq's web search reads far more than the free plan allows.
// OpenAI-compatible chat completions: https://console.groq.com/docs
// Kept free of Deno-only APIs so it can be unit tested with vitest.

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
/** Main model and a second one with its own daily limit (override with GROQ_MODEL / GROQ_FALLBACK_MODEL). */
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
export const DEFAULT_GROQ_FALLBACK_MODEL = "openai/gpt-oss-20b";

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

async function readBody(response: Response): Promise<any> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function groqFailure(response: Response, body: any): GroqError {
  const message = typeof body?.error?.message === "string" ? body.error.message : `HTTP ${response.status}`;
  const code = typeof body?.error?.code === "string" ? ` (${body.error.code})` : "";
  return new GroqError(response.status, `${message}${code}`);
}

const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);

async function chat(fetch: FetchLike, apiKey: string, payload: Record<string, unknown>): Promise<any> {
  const response = await fetch(GROQ_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await readBody(response);
  if (!response.ok) throw groqFailure(response, body);
  return body;
}

export async function groqGenerate(fetch: FetchLike, apiKey: string, model: string, prompt: string, options: { json?: boolean } = {}): Promise<GroqAnswer> {
  const body = await chat(fetch, apiKey, {
    model,
    messages: [{ role: "user", content: prompt }],
    ...(options.json ? { response_format: { type: "json_object" } } : {}),
  });
  const text = body?.choices?.[0]?.message?.content;
  return {
    text: typeof text === "string" && text.trim() ? text : null,
    inputTokens: count(body?.usage?.prompt_tokens),
    outputTokens: count(body?.usage?.completion_tokens),
    model: typeof body?.model === "string" ? body.model : model,
  };
}

export const GROQ_SPEECH_URL = "https://api.groq.com/openai/v1/audio/speech";
export const DEFAULT_GROQ_TTS_MODEL = "canopylabs/orpheus-v1-english";
/** The English Orpheus voices; Groq's voice model speaks English only. */
export const GROQ_VOICES = ["autumn", "diana", "hannah", "austin", "daniel", "troy"] as const;
/** Groq takes at most 200 characters per speech request. */
export const GROQ_SPEECH_MAX_CHARS = 200;

/** The same Orpheus voice every time for a given Gemini voice name, so a format keeps one voice. */
export function groqVoiceFor(voice: string | null | undefined, fallback: string = GROQ_VOICES[0]): string {
  if (!voice) return fallback;
  if ((GROQ_VOICES as readonly string[]).includes(voice)) return voice;
  let hash = 0;
  for (const char of voice) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return GROQ_VOICES[hash % GROQ_VOICES.length];
}

/** Splits a voice-over into pieces of at most `max` characters, at sentence ends where it can. */
export function splitForSpeech(text: string, max = GROQ_SPEECH_MAX_CHARS): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const pieces: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length <= max) {
      current = next;
      // Close a piece at a sentence end once it is long enough to sound natural.
      if (/[.!?]$/.test(word) && current.length >= max * 0.6) {
        pieces.push(current);
        current = "";
      }
      continue;
    }
    if (current) pieces.push(current);
    current = word.length > max ? word.slice(0, max) : word;
  }
  if (current) pieces.push(current);
  return pieces;
}

/** Reads a WAV file into 16-bit mono PCM and its sample rate. */
export function wavToPcm(bytes: Uint8Array): { pcm: Uint8Array; sampleRate: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (at: number) => String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
  if (bytes.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Groq's speech was not a WAV file.");
  let offset = 12;
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let format = 0;
  while (offset + 8 <= bytes.length) {
    const id = tag(offset);
    let size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (id === "fmt ") {
      format = view.getUint16(start, true);
      channels = view.getUint16(start + 2, true);
      sampleRate = view.getUint32(start + 4, true);
      bits = view.getUint16(start + 14, true);
    } else if (id === "data") {
      // A streamed WAV can give an unknown (0 or 0xFFFFFFFF) length: the data runs to the end.
      if (size === 0 || start + size > bytes.length) size = bytes.length - start;
      if ((format !== 1 && format !== 0xfffe) || bits !== 16 || !channels || !sampleRate) throw new Error(`Groq's speech is in a format the reels cannot use (${bits}-bit, ${channels} channels).`);
      const data = bytes.subarray(start, start + size - (size % (2 * channels)));
      if (channels === 1) return { pcm: data.slice(), sampleRate };
      // Mixed down to mono, as the reels expect.
      const frames = data.length / (2 * channels);
      const source = new DataView(data.buffer, data.byteOffset, data.byteLength);
      const mono = new Uint8Array(frames * 2);
      const out = new DataView(mono.buffer);
      for (let frame = 0; frame < frames; frame++) {
        let sum = 0;
        for (let channel = 0; channel < channels; channel++) sum += source.getInt16((frame * channels + channel) * 2, true);
        out.setInt16(frame * 2, Math.round(sum / channels), true);
      }
      return { pcm: mono, sampleRate };
    }
    offset = start + size + (size % 2);
  }
  throw new Error("Groq's speech had no audio.");
}

/** A voice-over with Groq's English voice, spoken in pieces of 200 characters and joined. */
export async function groqSpeak(fetch: FetchLike, apiKey: string, model: string, text: string, voice: string): Promise<{ pcm: Uint8Array; sampleRate: number; model: string }> {
  const parts: Uint8Array[] = [];
  let sampleRate = 0;
  for (const piece of splitForSpeech(text)) {
    const response = await fetch(GROQ_SPEECH_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, input: piece, voice, response_format: "wav" }),
    });
    if (!response.ok) throw groqFailure(response, await readBody(response));
    const audio = wavToPcm(new Uint8Array(await response.arrayBuffer()));
    if (sampleRate && audio.sampleRate !== sampleRate) throw new Error("Groq's speech came back at different sample rates.");
    sampleRate = audio.sampleRate;
    parts.push(audio.pcm);
  }
  if (!parts.length) throw new Error("There was no text to speak.");
  const pcm = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    pcm.set(part, at);
    at += part.length;
  }
  return { pcm, sampleRate, model };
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
