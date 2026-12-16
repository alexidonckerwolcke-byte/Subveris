// The phone assistant: Subveris calls the admin when something breaks or needs a
// decision, and the admin can call Subveris. Twilio turns speech into text and
// text into speech (ConversationRelay); the website server relays each sentence
// here; Gemini decides what to say and which action to take.
// Kept free of Deno-only APIs so it can be unit tested with vitest.

export const VOICE_LANGUAGES = ["en-US", "en-GB", "nl-NL", "fr-FR"] as const;
export type VoiceLanguage = typeof VOICE_LANGUAGES[number];

export const VOICE_LIMITS = {
  maxCallsPerDay: { min: 0, max: 10, default: 3 },
  hour: { min: 0, max: 23 },
  pinLength: { min: 4, max: 8 },
  turnsPerCall: 80,
  pinAttempts: 3,
  instructions: { max: 10, maxLength: 300 },
  callSeconds: 1200,
  tokenSeconds: 2 * 3600,
} as const;

export interface VoiceConfig {
  enabled: boolean;
  /** The admin's phone in E.164, e.g. +32470123456. */
  phone: string | null;
  language: VoiceLanguage;
  timezone: string;
  /** No calls from quietStart until quietEnd (local hours). Equal hours: no quiet time. */
  quietStart: number;
  quietEnd: number;
  maxCallsPerDay: number;
  callOnFailure: boolean;
  callOnDecision: boolean;
  /** Text message when a call is not answered. */
  smsFallback: boolean;
  /** salt:sha256(salt:pin), never the PIN itself. */
  pinHash: string | null;
}

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  enabled: false,
  phone: null,
  language: "en-US",
  timezone: "Europe/Brussels",
  quietStart: 22,
  quietEnd: 8,
  maxCallsPerDay: VOICE_LIMITS.maxCallsPerDay.default,
  callOnFailure: true,
  callOnDecision: true,
  smsFallback: true,
  pinHash: null,
};

const PHONE_PATTERN = /^\+[1-9]\d{7,14}$/;

export function normalizePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\s().-]/g, "").replace(/^00/, "+");
  return PHONE_PATTERN.test(cleaned) ? cleaned : null;
}

export function validTimezone(value: unknown): value is string {
  if (typeof value !== "string" || !value || value.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function hourIn(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 23 ? value : fallback;
}

export function readVoiceConfig(value: Record<string, unknown> | null | undefined): VoiceConfig {
  const raw = value ?? {};
  const max = raw.maxCallsPerDay;
  return {
    enabled: raw.enabled === true,
    phone: normalizePhone(raw.phone),
    language: (VOICE_LANGUAGES as readonly unknown[]).includes(raw.language) ? raw.language as VoiceLanguage : DEFAULT_VOICE_CONFIG.language,
    timezone: validTimezone(raw.timezone) ? raw.timezone : DEFAULT_VOICE_CONFIG.timezone,
    quietStart: hourIn(raw.quietStart, DEFAULT_VOICE_CONFIG.quietStart),
    quietEnd: hourIn(raw.quietEnd, DEFAULT_VOICE_CONFIG.quietEnd),
    maxCallsPerDay: typeof max === "number" && Number.isInteger(max) && max >= VOICE_LIMITS.maxCallsPerDay.min && max <= VOICE_LIMITS.maxCallsPerDay.max ? max : DEFAULT_VOICE_CONFIG.maxCallsPerDay,
    callOnFailure: raw.callOnFailure !== false,
    callOnDecision: raw.callOnDecision !== false,
    smsFallback: raw.smsFallback !== false,
    pinHash: typeof raw.pinHash === "string" && /^[0-9a-f]{32}:[0-9a-f]{64}$/.test(raw.pinHash) ? raw.pinHash : null,
  };
}

/** What the admin page may see: everything except the PIN hash. */
export function publicVoiceConfig(config: VoiceConfig) {
  const { pinHash, ...rest } = config;
  return { ...rest, pinSet: Boolean(pinHash) };
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

export async function hashPin(pin: string, salt = toHex(crypto.getRandomValues(new Uint8Array(16)))): Promise<string> {
  return `${salt}:${await sha256Hex(`${salt}:${pin}`)}`;
}

/** Spoken PINs arrive as "one two three four" or "1 2 3 4": keep the digits. */
export function spokenDigits(value: unknown): string {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const words: Record<string, string> = {
    zero: "0", oh: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
    nul: "0", een: "1", één: "1", twee: "2", drie: "3", vier: "4", vijf: "5", zes: "6", zeven: "7", acht: "8", negen: "9",
    zéro: "0", un: "1", une: "1", deux: "2", trois: "3", quatre: "4", cinq: "5", sept: "7", huit: "8", neuf: "9",
  };
  return String(value).toLowerCase().split(/[\s,.-]+/).map((part) => words[part] ?? part.replace(/\D/g, "")).join("");
}

export async function pinMatches(pin: unknown, pinHash: string | null): Promise<boolean> {
  if (!pinHash) return false;
  const digits = spokenDigits(pin);
  if (digits.length < VOICE_LIMITS.pinLength.min || digits.length > VOICE_LIMITS.pinLength.max) return false;
  const [salt, expected] = pinHash.split(":");
  const actual = await sha256Hex(`${salt}:${digits}`);
  // Constant-time compare of equal-length hex strings.
  let diff = actual.length ^ expected.length;
  for (let i = 0; i < Math.min(actual.length, expected.length); i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

export async function parseVoiceUpdate(body: unknown, current: VoiceConfig): Promise<{ ok: true; value: VoiceConfig } | { ok: false; error: string }> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Send the settings to change" };
  const input = body as Record<string, unknown>;
  const next: VoiceConfig = { ...current };
  for (const key of ["enabled", "callOnFailure", "callOnDecision", "smsFallback"] as const) {
    if (key in input) {
      if (typeof input[key] !== "boolean") return { ok: false, error: `${key} must be true or false` };
      next[key] = input[key] as boolean;
    }
  }
  if ("phone" in input) {
    if (input.phone === null || input.phone === "") next.phone = null;
    else {
      const phone = normalizePhone(input.phone);
      if (!phone) return { ok: false, error: "Enter the phone number with its country code, for example +32 470 12 34 56" };
      next.phone = phone;
    }
  }
  if ("language" in input) {
    if (!(VOICE_LANGUAGES as readonly unknown[]).includes(input.language)) return { ok: false, error: `language must be one of: ${VOICE_LANGUAGES.join(", ")}` };
    next.language = input.language as VoiceLanguage;
  }
  if ("timezone" in input) {
    if (!validTimezone(input.timezone)) return { ok: false, error: "Unknown time zone" };
    next.timezone = input.timezone as string;
  }
  for (const key of ["quietStart", "quietEnd"] as const) {
    if (key in input) {
      const value = input[key];
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 23) return { ok: false, error: `${key} must be an hour from 0 to 23` };
      next[key] = value;
    }
  }
  if ("maxCallsPerDay" in input) {
    const value = input.maxCallsPerDay;
    const range = VOICE_LIMITS.maxCallsPerDay;
    if (typeof value !== "number" || !Number.isInteger(value) || value < range.min || value > range.max) return { ok: false, error: `maxCallsPerDay must be a whole number from ${range.min} to ${range.max}` };
    next.maxCallsPerDay = value;
  }
  if ("pin" in input) {
    if (input.pin === null || input.pin === "") next.pinHash = null;
    else {
      const pin = typeof input.pin === "string" ? input.pin.trim() : "";
      if (!/^\d+$/.test(pin) || pin.length < VOICE_LIMITS.pinLength.min || pin.length > VOICE_LIMITS.pinLength.max) {
        return { ok: false, error: `The PIN must be ${VOICE_LIMITS.pinLength.min} to ${VOICE_LIMITS.pinLength.max} digits` };
      }
      next.pinHash = await hashPin(pin);
    }
  }
  if (next.enabled && !next.phone) return { ok: false, error: "Add your phone number before turning calls on" };
  return { ok: true, value: next };
}

/** The local hour in the admin's time zone. */
export function localHour(now: Date, timezone: string): number {
  const text = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" }).format(now);
  return Number.parseInt(text, 10) % 24;
}

export function isQuietTime(now: Date, config: Pick<VoiceConfig, "timezone" | "quietStart" | "quietEnd">): boolean {
  if (config.quietStart === config.quietEnd) return false;
  const hour = localHour(now, config.timezone);
  return config.quietStart < config.quietEnd
    ? hour >= config.quietStart && hour < config.quietEnd
    : hour >= config.quietStart || hour < config.quietEnd;
}

// ---------------------------------------------------------------------------
// Call tokens: the website relay passes one with every sentence. Without a valid
// token nothing is read or changed, so the relay itself needs no secret.
// ---------------------------------------------------------------------------

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmacKey(secret: string, purpose: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  // A key of its own for call tokens, derived from the marketing token key.
  const derived = new Uint8Array(await crypto.subtle.sign("HMAC", base, new TextEncoder().encode(purpose)));
  return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signCallToken(secret: string, callId: string, now: Date, seconds: number = VOICE_LIMITS.tokenSeconds): Promise<string> {
  const payload = base64Url(new TextEncoder().encode(JSON.stringify({ c: callId, e: Math.floor(now.getTime() / 1000) + seconds })));
  const key = await hmacKey(secret, "subveris-voice-call-v1");
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
  return `${payload}.${base64Url(signature)}`;
}

export async function verifyCallToken(secret: string, token: unknown, now: Date): Promise<string | null> {
  if (typeof token !== "string" || token.length > 400) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  try {
    const key = await hmacKey(secret, "subveris-voice-call-v1");
    const valid = await crypto.subtle.verify("HMAC", key, fromBase64Url(signature), new TextEncoder().encode(payload));
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder().decode(fromBase64Url(payload)));
    if (typeof claims?.c !== "string" || typeof claims?.e !== "number") return null;
    if (claims.e * 1000 < now.getTime()) return null;
    return claims.c;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Twilio request signatures: HMAC-SHA1 over the full URL plus the sorted POST
// parameters, base64, keyed with the auth token.
// ---------------------------------------------------------------------------

export async function twilioSignature(authToken: string, url: string, params: Record<string, string>): Promise<string> {
  const data = url + Object.keys(params).sort().map((key) => key + params[key]).join("");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(authToken), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  let binary = "";
  signature.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

export async function twilioSignatureValid(authToken: string, url: string, params: Record<string, string>, header: string | null): Promise<boolean> {
  if (!header) return false;
  const expected = await twilioSignature(authToken, url, params);
  if (expected.length !== header.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ header.charCodeAt(i);
  return diff === 0;
}

export function escapeXml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** Hands the call to ConversationRelay, which talks to the website relay. */
export function relayTwiml(input: { relayUrl: string; language: VoiceLanguage; greeting: string; token: string }): string {
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response><Connect><ConversationRelay url="${escapeXml(input.relayUrl)}" language="${input.language}" welcomeGreeting="${escapeXml(input.greeting.slice(0, 500))}" dtmfDetection="true">`,
    `<Parameter name="callToken" value="${escapeXml(input.token)}"/>`,
    `</ConversationRelay></Connect></Response>`,
  ].join("");
}

export function sayTwiml(text: string, language: VoiceLanguage = "en-US"): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="${language}">${escapeXml(text)}</Say><Hangup/></Response>`;
}

const GREETINGS: Record<VoiceLanguage, { outbound: (reason: string) => string; inbound: string; inboundNoPin: string }> = {
  "en-US": {
    outbound: (reason) => `Hi, it's Subveris. ${reason} What would you like me to do?`,
    inbound: "Hi, it's Subveris. Please say your PIN.",
    inboundNoPin: "Hi, it's Subveris. Set a phone PIN under Marketing, Settings, before you call me. Goodbye.",
  },
  "en-GB": {
    outbound: (reason) => `Hi, it's Subveris. ${reason} What would you like me to do?`,
    inbound: "Hi, it's Subveris. Please say your PIN.",
    inboundNoPin: "Hi, it's Subveris. Set a phone PIN under Marketing, Settings, before you call me. Goodbye.",
  },
  "nl-NL": {
    outbound: (reason) => `Hallo, met Subveris. ${reason} Wat wil je dat ik doe?`,
    inbound: "Hallo, met Subveris. Zeg je pincode.",
    inboundNoPin: "Hallo, met Subveris. Stel eerst een telefoonpincode in onder Marketing, Instellingen. Tot ziens.",
  },
  "fr-FR": {
    outbound: (reason) => `Bonjour, ici Subveris. ${reason} Que voulez-vous que je fasse ?`,
    inbound: "Bonjour, ici Subveris. Dites votre code PIN.",
    inboundNoPin: "Bonjour, ici Subveris. Définissez d'abord un code PIN sous Marketing, Paramètres. Au revoir.",
  },
};

export function greeting(language: VoiceLanguage, kind: "outbound" | "inbound" | "inboundNoPin", reason = ""): string {
  const set = GREETINGS[language] ?? GREETINGS["en-US"];
  if (kind === "outbound") return set.outbound(cleanSpoken(reason, 300));
  return set[kind];
}

/** Text for a phone line: no markdown, no links, short. */
export function cleanSpoken(value: unknown, max = 600): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[*_#`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

// ---------------------------------------------------------------------------
// What the assistant may do. The server checks every rule again; the prompt
// only explains them.
// ---------------------------------------------------------------------------

export const VOICE_TOOLS = {
  verify_pin: { args: "{ \"pin\": \"the digits the caller said\" }", needsVerified: false, needsConfirm: false, about: "Check the PIN the caller said. Only for incoming calls." },
  approve: { args: "{ \"item\": number, \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "Approve waiting item N from the list. A post for a connected account is published right away." },
  reject: { args: "{ \"item\": number, \"reason\": \"optional\", \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "Reject waiting item N." },
  decide: { args: "{ \"decision\": number, \"answer\": \"what the founder decided, in their words\", \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "Record the founder's answer to open decision N. Subveris acts on it (for a creator: replies by email)." },
  pause_marketing: { args: "{ \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "Stop everything: nothing is published or sent until resumed." },
  resume_marketing: { args: "{ \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "Resume after a stop." },
  set_autopilot: { args: "{ \"on\": true or false, \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "Turn the daily Autopilot on or off." },
  set_auto_publish: { args: "{ \"on\": true or false, \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "On: posts go out without approval. Off: they wait for approval." },
  run_autopilot_now: { args: "{ \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "Run today's Autopilot now (once a day)." },
  add_instruction: { args: "{ \"text\": \"the instruction, short\" }", needsVerified: true, needsConfirm: false, about: "Remember a standing instruction for the content Autopilot writes, e.g. 'talk more about the Family plan'." },
  clear_instructions: { args: "{ \"confirmed\": true }", needsVerified: true, needsConfirm: true, about: "Forget all standing instructions." },
  end_call: { args: "{}", needsVerified: false, needsConfirm: false, about: "Hang up after your goodbye." },
} as const;

export type VoiceToolName = keyof typeof VOICE_TOOLS;

export function isVoiceTool(value: unknown): value is VoiceToolName {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(VOICE_TOOLS, value);
}

export interface VoiceTurn {
  role: "caller" | "assistant" | "tool";
  text: string;
}

export interface VoiceBriefing {
  now: string;
  autopilot: { enabled: boolean; stopped: boolean; autoPublish: boolean; instructions: string[] };
  lastRun: string | null;
  waiting: { number: number; label: string }[];
  waitingTotal: number;
  decisions: { number: number; label: string }[];
  problems: string[];
}

const LANGUAGE_NAMES: Record<VoiceLanguage, string> = { "en-US": "English", "en-GB": "English", "nl-NL": "Dutch", "fr-FR": "French" };

export function buildVoicePrompt(input: { language: VoiceLanguage; direction: "outbound" | "inbound"; reason: string | null; verified: boolean; briefing: VoiceBriefing | null; transcript: VoiceTurn[] }): string {
  const tools = (Object.keys(VOICE_TOOLS) as VoiceToolName[])
    .filter((name) => input.verified ? name !== "verify_pin" : !VOICE_TOOLS[name].needsVerified)
    .map((name) => `- ${name} ${VOICE_TOOLS[name].args}: ${VOICE_TOOLS[name].about}`);
  const briefing = input.briefing;
  const lines = [
    "You are the marketing assistant of Subveris (a subscription tracker) on a phone call with its founder, the only admin.",
    `Speak ${LANGUAGE_NAMES[input.language]}. Talk like a calm, capable assistant: one to three short spoken sentences, no lists, no markdown, no web addresses, no emoji.`,
    "Only say that something happened or changed when a tool result in the transcript says so. If you do not know, say so. Never invent numbers.",
    "Before an action marked as needing confirmation, make sure the founder asked for exactly that action, or ask 'Shall I ...?' and wait for a yes. Then send it with \"confirmed\": true.",
    "If the founder asks for something you cannot do with the tools, say it is not possible by phone and that it can be done on the Marketing page.",
    "Reply with JSON only, no other text: {\"say\": \"what you say now\", \"tool\": null or {\"name\": \"tool name\", \"args\": {...}}, \"end\": false}.",
    "When you use a tool you get its result and can then speak again; keep \"say\" empty or a few words while a tool runs. Set \"end\": true only together with your goodbye.",
    "",
    "Tools:",
    ...tools,
    "",
    input.direction === "outbound" ? `You called the founder. Reason: ${input.reason ?? "a check-in"}` : "The founder called you.",
  ];
  if (!input.verified) {
    lines.push("The caller has not said the right PIN yet. Ask for the PIN and use verify_pin. Share nothing about the business before that.");
  } else if (briefing) {
    lines.push(
      "",
      `Now: ${briefing.now}.`,
      `Autopilot: ${briefing.autopilot.enabled ? "on" : "off"}${briefing.autopilot.stopped ? ", everything is STOPPED" : ""}. Posts ${briefing.autopilot.autoPublish ? "go out without approval" : "wait for approval"}.`,
      `Standing instructions: ${briefing.autopilot.instructions.length ? briefing.autopilot.instructions.join(" | ") : "none"}.`,
      `Last Autopilot run: ${briefing.lastRun ?? "none yet"}.`,
      `Waiting for approval (${briefing.waitingTotal}): ${briefing.waiting.length ? briefing.waiting.map((item) => `${item.number}. ${item.label}`).join("; ") : "nothing"}.`,
      `Open decisions: ${briefing.decisions.length ? briefing.decisions.map((item) => `${item.number}. ${item.label}`).join("; ") : "none"}.`,
      `Problems: ${briefing.problems.length ? briefing.problems.join("; ") : "none"}.`,
    );
  }
  lines.push("", "Conversation so far:");
  for (const turn of input.transcript.slice(-30)) {
    lines.push(`${turn.role === "caller" ? "Founder" : turn.role === "assistant" ? "You" : "Tool result"}: ${turn.text}`);
  }
  lines.push("", "Your JSON reply:");
  return lines.join("\n");
}

export interface VoiceReply {
  say: string;
  tool: { name: VoiceToolName; args: Record<string, unknown> } | null;
  end: boolean;
}

/** Reads the model's JSON; anything unreadable becomes plain speech. */
export function parseVoiceReply(text: string | null | undefined): VoiceReply {
  const raw = String(text ?? "").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(raw.slice(start, end + 1));
      const toolName = parsed?.tool?.name;
      const args = parsed?.tool?.args;
      return {
        say: cleanSpoken(parsed?.say),
        tool: isVoiceTool(toolName) ? { name: toolName, args: args && typeof args === "object" && !Array.isArray(args) ? args : {} } : null,
        end: parsed?.end === true,
      };
    } catch {
      // Fall through to plain speech.
    }
  }
  return { say: cleanSpoken(raw.replace(/[{}"]/g, "")), tool: null, end: false };
}

export function itemNumber(value: unknown, count: number): number | null {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number.parseInt(spokenDigits(value) || value, 10) : Number.NaN;
  return Number.isInteger(number) && number >= 1 && number <= count ? number : null;
}

/** Standing instructions from the founder, used in the prompts Autopilot writes with. */
export function cleanInstructions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const text = item.replace(/\s+/g, " ").trim().slice(0, VOICE_LIMITS.instructions.maxLength);
    if (!text || seen.has(text.toLowerCase())) continue;
    seen.add(text.toLowerCase());
    result.push(text);
  }
  return result.slice(-VOICE_LIMITS.instructions.max);
}

/** The short line Subveris says first, and texts when nobody answers. */
export function alertLine(input: { kind: "failure" | "decision" | "test"; title: string }): string {
  const title = cleanSpoken(input.title, 240).replace(/[.!?]*$/, ".");
  if (input.kind === "test") return "This is a test call from the Marketing page.";
  return input.kind === "decision" ? `I need a decision: ${title}` : `Something needs your attention: ${title}`;
}
