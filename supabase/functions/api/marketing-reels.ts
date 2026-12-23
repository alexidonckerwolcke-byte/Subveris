// Reels: Autopilot writes a short script, Gemini speaks it, the reels workflow
// (GitHub Actions, scripts/render-reel.mjs) renders a 1080x1920 video with real
// app screenshots and captions, and the API publishes it to the connected accounts.
// Kept free of Deno-only APIs so it can be unit tested with vitest.

/** App screenshots in client/public/images/app that a scene can show. "end" is the closing brand card. */
export const REEL_SHOTS = ["dashboard-mobile", "dashboard", "usage", "scores", "savings-engine", "family-insights", "assistant", "end"] as const;
export type ReelShot = typeof REEL_SHOTS[number];

export const REEL_CHANNELS = ["tiktok", "instagram", "facebook", "youtube"] as const;
export type ReelChannel = typeof REEL_CHANNELS[number];

export const REEL_CHANNEL_LABELS: Record<ReelChannel, string> = { tiktok: "TikTok", instagram: "Instagram Reels", facebook: "Facebook Reels", youtube: "YouTube Shorts" };

export const REEL_LIMITS = {
  scenes: { min: 3, max: 6 },
  caption: 70,
  voice: 240,
  totalVoice: 900,
  title: 90,
  description: 600,
  renderAttempts: 3,
  /** A render that has not reported back after this long is tried again. */
  renderTimeoutMs: 90 * 60_000,
} as const;

export const TTS_SAMPLE_RATE = 24_000;

/** Gemini's prebuilt speech voices and how each sounds (Google's own descriptions). */
export const REEL_VOICES: Record<string, string> = {
  Zephyr: "bright", Puck: "upbeat", Charon: "informative", Kore: "firm", Fenrir: "excitable", Leda: "youthful", Orus: "firm", Aoede: "breezy",
  Callirrhoe: "easy-going", Autonoe: "bright", Enceladus: "breathy", Iapetus: "clear", Umbriel: "easy-going", Algieba: "smooth", Despina: "smooth",
  Erinome: "clear", Algenib: "gravelly", Rasalgethi: "informative", Laomedeia: "upbeat", Achernar: "soft", Alnilam: "firm", Schedar: "even",
  Gacrux: "mature", Pulcherrima: "forward", Achird: "friendly", Zubenelgenubi: "casual", Vindemiatrix: "gentle", Sadachbia: "lively",
  Sadaltager: "knowledgeable", Sulafat: "warm",
};

export function isReelVoice(value: unknown): value is string {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(REEL_VOICES, value);
}

export interface ReelScene {
  caption: string;
  voice: string;
  shot: ReelShot;
}

export interface ReelScript {
  title: string;
  description: string;
  scenes: ReelScene[];
  /** The speech voice, chosen to match the viral reel it remakes; the default voice when absent. */
  voice?: string;
}

export function isReelChannel(value: unknown): value is ReelChannel {
  return typeof value === "string" && (REEL_CHANNELS as readonly string[]).includes(value);
}

export function cleanReelChannels(value: unknown): ReelChannel[] {
  if (!Array.isArray(value)) return ["tiktok", "youtube"];
  return REEL_CHANNELS.filter((channel) => value.includes(channel));
}

const SHOT_GUIDE: Record<Exclude<ReelShot, "end">, string> = {
  "dashboard-mobile": "the phone dashboard: total monthly cost and the subscription list",
  dashboard: "the desktop dashboard with all subscriptions and monthly/yearly totals",
  usage: "cost per use: what each day of real use costs",
  scores: "value scores per subscription, from cost and how often it is used",
  "savings-engine": "savings suggestions with the reason and the amount",
  "family-insights": "family view: shared subscriptions and who uses what",
  assistant: "the AI assistant answering questions about your subscriptions",
};

export function buildReelPrompt(input: { topic: string; language: string; instructions?: string[]; context?: string[] }): string {
  const language = input.language === "nl" ? "Dutch (Flemish, natural spoken language)" : input.language === "fr" ? "French" : "English";
  return [
    "You write a short vertical video (a reel of 20 to 40 seconds) for Subveris, a subscription tracker for individuals and families (subveris.com).",
    "Facts you may use: it tracks subscriptions without connecting a bank account; a browser extension can find subscriptions and measure how often you use them; it shows cost per use, value scores, renewal reminders, savings suggestions and cancel guides; there is a family view; free plan available; made in Belgium.",
    "Do not invent numbers, prices, reviews, users or features. Do not claim Subveris cancels subscriptions for people. No hype words.",
    `Language: ${language}, for both captions and the voice-over.`,
    `Topic: ${input.topic}`,
    input.instructions?.length ? `Instructions from the founder: ${input.instructions.join(" ")}` : "",
    ...(input.context ?? []),
    `Write ${REEL_LIMITS.scenes.min} to ${REEL_LIMITS.scenes.max} scenes. The first scene is a hook (a question or a surprising, true point). The last scene uses the shot "end" and says to try Subveris for free at subveris.com.`,
    `Each scene: "caption" (on-screen text, at most ${REEL_LIMITS.caption} characters), "voice" (what the narrator says, one or two short sentences, at most ${REEL_LIMITS.voice} characters, natural speech, no emoji, no hashtags) and "shot" (which screen to show).`,
    `Shots: ${Object.entries(SHOT_GUIDE).map(([key, about]) => `"${key}" = ${about}`).join("; ")}; "end" = the closing card with the logo and subveris.com.`,
    `Also a "title" (at most ${REEL_LIMITS.title} characters) and a "description" for the post (at most 300 characters, may end with 2 or 3 relevant hashtags).`,
    'Reply with JSON only: {"title": "...", "description": "...", "scenes": [{"caption": "...", "voice": "...", "shot": "..."}]}',
  ].filter(Boolean).join("\n");
}

function oneLine(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Reads and checks the AI's script. Anything off is an error, never a guess. */
export function parseReelScript(text: string | null | undefined): { ok: true; script: ReelScript } | { ok: false; error: string } {
  const raw = String(text ?? "");
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, error: "The AI did not return a script." };
  let parsed: any;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    return { ok: false, error: "The AI returned a script that is not valid JSON." };
  }
  const title = oneLine(parsed?.title, REEL_LIMITS.title);
  const description = oneLine(parsed?.description, REEL_LIMITS.description);
  if (!title) return { ok: false, error: "The script has no title." };
  if (!Array.isArray(parsed?.scenes)) return { ok: false, error: "The script has no scenes." };
  const scenes: ReelScene[] = [];
  for (const item of parsed.scenes.slice(0, REEL_LIMITS.scenes.max)) {
    const caption = oneLine(item?.caption, REEL_LIMITS.caption);
    const voice = oneLine(item?.voice, REEL_LIMITS.voice).replace(/#\w+/g, "").trim();
    const shot = (REEL_SHOTS as readonly string[]).includes(item?.shot) ? item.shot as ReelShot : "dashboard-mobile";
    if (!caption || !voice) continue;
    scenes.push({ caption, voice, shot });
  }
  if (scenes.length < REEL_LIMITS.scenes.min) return { ok: false, error: `The script needs at least ${REEL_LIMITS.scenes.min} complete scenes.` };
  // Always end on the brand card.
  if (scenes[scenes.length - 1].shot !== "end") scenes[scenes.length - 1] = { ...scenes[scenes.length - 1], shot: "end" };
  let total = 0;
  for (let i = 0; i < scenes.length; i++) {
    total += scenes[i].voice.length;
    if (total > REEL_LIMITS.totalVoice) return { ok: false, error: "The voice-over is too long for a reel." };
  }
  return { ok: true, script: { title, description: description || title, scenes, ...(isReelVoice(parsed?.voice) ? { voice: parsed.voice } : {}) } };
}

/** 16-bit mono PCM (what Gemini speech returns) in a WAV file. */
export function pcmToWav(pcm: Uint8Array, sampleRate = TTS_SAMPLE_RATE): Uint8Array {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const write = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

/** The text each platform shows with the video. */
export function reelPostText(script: Pick<ReelScript, "title" | "description">, channel: ReelChannel): { title: string; text: string } {
  const title = script.title.slice(0, channel === "youtube" ? 100 : REEL_LIMITS.title);
  const text = channel === "youtube" ? `${script.description}\n\nsubveris.com` : script.description;
  return { title, text: text.slice(0, channel === "tiktok" ? 2200 : 2000) };
}

export function reelVideoPath(id: string): string {
  return `reels/${id}.mp4`;
}
