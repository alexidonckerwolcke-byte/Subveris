import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { escalate, handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { encryptToken } from "../supabase/functions/api/marketing-crypto";
import {
  buildVoicePrompt,
  cleanSpoken,
  hashPin,
  isQuietTime,
  normalizePhone,
  parseVoiceReply,
  parseVoiceUpdate,
  pinMatches,
  publicVoiceConfig,
  readVoiceConfig,
  relayTwiml,
  signCallToken,
  spokenDigits,
  twilioSignature,
  verifyCallToken,
} from "../supabase/functions/api/marketing-voice";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
const AUTH_TOKEN = "twilio-auth-token-test";
const API = "https://ref.supabase.co/functions/v1/api";
const PHONE = "+32470123456";
// 10:00 in Brussels (UTC+1 in December): outside the default quiet hours.
const DAYTIME = new Date("2026-12-16T09:00:00Z");
// 23:30 in Brussels: quiet.
const NIGHT = new Date("2026-12-16T22:30:00Z");

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Call = { url: string; method: string; headers: Record<string, string>; body: string };

function setup(options: { now?: Date; replies?: string[] } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const calls: Call[] = [];
  const prompts: string[] = [];
  const replies = [...(options.replies ?? [])];
  let now = options.now ?? DAYTIME;
  const fetch = async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? String(init.body) : "" };
    calls.push(call);
    if (/api\.twilio\.com\/.*\/Calls\.json$/.test(url)) return jsonResponse({ sid: `CA${calls.length}` }, 201);
    if (/api\.twilio\.com\/.*\/Messages\.json$/.test(url)) return jsonResponse({ sid: `SM${calls.length}` }, 201);
    if (/graph\.facebook\.com\/v26\.0\/111\/feed/.test(url)) return jsonResponse({ id: "111_42" });
    return jsonResponse({ error: { message: `no route for ${url}` } }, 404);
  };
  const ctx: MarketingContext = {
    db,
    userId: ADMIN,
    adminUserIds: [ADMIN],
    json,
    llm: {
      name: "test",
      generate: async (prompt: string) => {
        prompts.push(prompt);
        return replies.length ? replies.shift()! : JSON.stringify({ say: "Okay.", tool: null, end: false });
      },
    },
    now: () => now,
    sleep: async () => {},
    fetch,
    tokenKey: TOKEN_KEY,
    oauthClients: { facebook: { clientId: "fb", clientSecret: "fbs" } },
    appOrigin: "https://subveris.com",
    apiBaseUrl: API,
    voice: { accountSid: "AC123", authToken: AUTH_TOKEN, fromNumber: "+15550001111", relayUrl: "wss://subveris.com/voice/relay" },
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  /** A signed Twilio webhook (form POST), as Twilio sends it. */
  const twilio = async (path: string, params: Record<string, string>, signature?: string) => {
    const url = new URL(`https://subveris.test${path}`);
    const publicUrl = `${API}${url.pathname}${url.search}`;
    const header = signature ?? createHmac("sha1", AUTH_TOKEN).update(publicUrl + Object.keys(params).sort().map((key) => key + params[key]).join("")).digest("base64");
    const req = new Request(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": header }, body: new URLSearchParams(params).toString() });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, userId: null });
    return { status: res!.status, text: await res!.text() };
  };
  const setNow = (date: Date) => { now = date; };
  return { ctx, tables, call, calls, prompts, replies, twilio, setNow };
}

async function enableVoice(env: ReturnType<typeof setup>, extra: Record<string, unknown> = {}) {
  const res = await env.call("POST", "/marketing/voice/config", { enabled: true, phone: "+32 470 12 34 56", pin: "4821", ...extra });
  expect(res.status).toBe(200);
  return res;
}

function tokenFromTwiml(text: string): string {
  const match = text.match(/name="callToken" value="([^"]+)"/);
  expect(match).toBeTruthy();
  return match![1];
}

const reply = (say: string, tool: { name: string; args?: Record<string, unknown> } | null = null, end = false) =>
  JSON.stringify({ say, tool: tool ? { name: tool.name, args: tool.args ?? {} } : null, end });

describe("voice settings", () => {
  it("normalizes phone numbers and rejects bad ones", () => {
    expect(normalizePhone("+32 470 12 34 56")).toBe("+32470123456");
    expect(normalizePhone("0032 (470) 12-34-56")).toBe("+32470123456");
    expect(normalizePhone("0470123456")).toBeNull();
    expect(normalizePhone("+0123")).toBeNull();
  });

  it("hashes the PIN, never stores it, and checks spoken digits", async () => {
    const parsed = await parseVoiceUpdate({ enabled: true, phone: "+32470123456", pin: "4821" }, readVoiceConfig({}));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(JSON.stringify(parsed.value)).not.toContain("4821");
    expect(await pinMatches("four eight two one", parsed.value.pinHash)).toBe(true);
    expect(await pinMatches("vier acht twee een", parsed.value.pinHash)).toBe(true);
    expect(await pinMatches("4 8 2 1", parsed.value.pinHash)).toBe(true);
    expect(await pinMatches("4822", parsed.value.pinHash)).toBe(false);
    expect(publicVoiceConfig(parsed.value)).not.toHaveProperty("pinHash");
    expect(publicVoiceConfig(parsed.value).pinSet).toBe(true);
    expect(spokenDigits("quatre huit deux un")).toBe("4821");
  });

  it("refuses calls on without a number, a short PIN and unknown time zones", async () => {
    const base = readVoiceConfig({});
    expect((await parseVoiceUpdate({ enabled: true }, base)).ok).toBe(false);
    expect((await parseVoiceUpdate({ pin: "12" }, base)).ok).toBe(false);
    expect((await parseVoiceUpdate({ timezone: "Mars/Base" }, base)).ok).toBe(false);
    expect((await parseVoiceUpdate({ maxCallsPerDay: 11 }, base)).ok).toBe(false);
    expect((await parseVoiceUpdate({ language: "nl-NL", quietStart: 21, quietEnd: 7 }, base)).ok).toBe(true);
  });

  it("knows quiet hours across midnight in the admin's time zone", () => {
    const config = { timezone: "Europe/Brussels", quietStart: 22, quietEnd: 8 };
    expect(isQuietTime(DAYTIME, config)).toBe(false);
    expect(isQuietTime(NIGHT, config)).toBe(true);
    expect(isQuietTime(new Date("2026-12-17T06:30:00Z"), config)).toBe(true); // 07:30 local
    expect(isQuietTime(new Date("2026-12-17T07:00:00Z"), config)).toBe(false); // 08:00 local
    expect(isQuietTime(NIGHT, { ...config, quietStart: 8, quietEnd: 8 })).toBe(false);
  });
});

describe("call tokens and Twilio signatures", () => {
  it("signs call tokens that expire and cannot be changed", async () => {
    const token = await signCallToken(TOKEN_KEY, "call-1", DAYTIME);
    expect(await verifyCallToken(TOKEN_KEY, token, DAYTIME)).toBe("call-1");
    expect(await verifyCallToken(Buffer.alloc(32, 8).toString("base64"), token, DAYTIME)).toBeNull();
    expect(await verifyCallToken(TOKEN_KEY, token, new Date(DAYTIME.getTime() + 3 * 3600_000))).toBeNull();
    const [payload, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ c: "call-2", e: 9_999_999_999 })).toString("base64url");
    expect(await verifyCallToken(TOKEN_KEY, `${forged}.${signature}`, DAYTIME)).toBeNull();
    expect(await verifyCallToken(TOKEN_KEY, `${payload}.${signature}.x`, DAYTIME)).toBeNull();
  });

  it("computes Twilio's signature like Twilio does", async () => {
    const params = { CallSid: "CA1234567890ABCDE", Caller: "+12349013030", Digits: "1234", From: "+12349013030", To: "+18005551212" };
    const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
    const expected = createHmac("sha1", "12345").update(url + Object.keys(params).sort().map((key) => key + (params as any)[key]).join("")).digest("base64");
    expect(await twilioSignature("12345", url, params)).toBe(expected);
  });

  it("escapes the TwiML and hands the token to ConversationRelay", () => {
    const xml = relayTwiml({ relayUrl: "wss://subveris.com/voice/relay", language: "en-US", greeting: `Hi <b>"you"</b> & co`, token: "abc.def" });
    expect(xml).toContain('<ConversationRelay url="wss://subveris.com/voice/relay" language="en-US"');
    expect(xml).toContain("welcomeGreeting=\"Hi &lt;b&gt;&quot;you&quot;&lt;/b&gt; &amp; co\"");
    expect(xml).toContain('<Parameter name="callToken" value="abc.def"/>');
  });
});

describe("the assistant's replies", () => {
  it("reads JSON, ignores unknown tools and falls back to speech", () => {
    expect(parseVoiceReply('```json\n{"say":"Done.","tool":{"name":"approve","args":{"item":2,"confirmed":true}},"end":false}\n```'))
      .toEqual({ say: "Done.", tool: { name: "approve", args: { item: 2, confirmed: true } }, end: false });
    expect(parseVoiceReply('{"say":"Hi","tool":{"name":"delete_everything","args":{}}}').tool).toBeNull();
    expect(parseVoiceReply("Plain words only").say).toBe("Plain words only");
    expect(cleanSpoken("**Bold** see https://x.com/a now")).toBe("Bold see now");
  });

  it("shares nothing before the PIN", () => {
    const prompt = buildVoicePrompt({ language: "en-US", direction: "inbound", reason: null, verified: false, briefing: null, transcript: [{ role: "caller", text: "what is waiting?" }] });
    expect(prompt).toContain("verify_pin");
    expect(prompt).not.toContain("- approve");
    expect(prompt).toContain("Share nothing about the business");
  });
});

describe("incoming calls", () => {
  it("rejects requests without Twilio's signature", async () => {
    const env = setup();
    await enableVoice(env);
    const res = await env.twilio("/marketing/voice/incoming", { From: PHONE, CallSid: "CA1" }, "bad-signature");
    expect(res.status).toBe(403);
    expect(env.tables.marketing_voice_calls).toHaveLength(0);
  });

  it("only takes calls from the admin's number", async () => {
    const env = setup();
    await enableVoice(env);
    const res = await env.twilio("/marketing/voice/incoming", { From: "+32499999999", CallSid: "CA1" });
    expect(res.status).toBe(200);
    expect(res.text).toContain("This number does not take calls.");
    expect(res.text).not.toContain("ConversationRelay");
  });

  it("asks for the PIN, then acts on what the founder says", async () => {
    const env = setup();
    await enableVoice(env);
    env.tables.marketing_integrations.push({ provider: "facebook", status: "connected", account_label: "Subveris", account_id: "111", scopes: ["pages_manage_posts"], access_token_encrypted: await encryptToken("page-token", TOKEN_KEY), refresh_token_encrypted: null, token_expires_at: null, metadata: { pageId: "111" } });
    env.tables.marketing_actions.push(
      { id: "aaaaaaaa-0000-4000-8000-0000000000a1", agent: "social", action_type: "post", platform: "facebook", status: "pending", execution: "connected", title: "Renewal week", body: "Check your renewals this week.", metadata: {}, created_at: "2026-12-15T08:00:00Z", updated_at: "2026-12-15T08:00:00Z" },
      { id: "aaaaaaaa-0000-4000-8000-0000000000a2", agent: "social", action_type: "post", platform: "x", status: "pending", execution: "manual", title: "Second idea", body: "x", metadata: {}, created_at: "2026-12-15T09:00:00Z", updated_at: "2026-12-15T09:00:00Z" },
    );
    const incoming = await env.twilio("/marketing/voice/incoming", { From: PHONE, CallSid: "CA77" });
    expect(incoming.text).toContain("Please say your PIN.");
    const token = tokenFromTwiml(incoming.text);

    // The relay's setup message.
    expect((await env.call("POST", "/marketing/voice/turn", { callToken: token, event: "setup", callSid: "CA77" }, { userId: null })).body).toEqual({ ok: true, filler: "One moment." });

    // Wrong PIN: nothing about the business leaks.
    env.replies.push(reply("", { name: "verify_pin", args: { pin: "1111" } }), reply("That's not right, try again."));
    let turn = await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "one one one one" }, { userId: null });
    expect(turn.body).toEqual({ say: "That's not right, try again.", end: false });
    expect(env.prompts.join("\n")).not.toContain("Renewal week");

    // An action before the PIN is refused by the server, whatever the AI says.
    env.replies.push(reply("", { name: "pause_marketing", args: { confirmed: true } }), reply("I need your PIN first."));
    turn = await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "stop everything" }, { userId: null });
    expect(env.tables.marketing_config.find((row: any) => row.key === "autopilot")?.value?.hold).not.toBe(true);

    // Right PIN, then the briefing is available.
    env.replies.push(reply("", { name: "verify_pin", args: { pin: "4821" } }), reply("Thanks. Two posts are waiting."));
    turn = await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "four eight two one" }, { userId: null });
    expect(turn.body.say).toBe("Thanks. Two posts are waiting.");
    expect(env.prompts.at(-1)).toContain("1. facebook post: Renewal week");

    // Approve without confirmation: refused.
    env.replies.push(reply("", { name: "approve", args: { item: 1 } }), reply("Shall I approve and publish item one?"));
    await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "the first one looks fine" }, { userId: null });
    expect(env.tables.marketing_actions[0].status).toBe("pending");
    expect(env.prompts.at(-1)).toContain("ask the founder to confirm first");

    // Confirmed: approved and published to the Facebook Page.
    env.replies.push(reply("", { name: "approve", args: { item: 1, confirmed: true } }), reply("Done, it's on your Facebook Page."));
    turn = await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "yes" }, { userId: null });
    expect(turn.body.say).toBe("Done, it's on your Facebook Page.");
    expect(env.tables.marketing_actions[0].status).toBe("executed");
    expect(env.calls.some((call) => /graph\.facebook\.com\/v26\.0\/111\/feed/.test(call.url))).toBe(true);
    expect(env.tables.marketing_audit_log.some((row: any) => row.action === "action.updated" && row.details.via === "phone" && row.actor_id === ADMIN)).toBe(true);

    // A standing instruction, then goodbye.
    env.replies.push(reply("", { name: "add_instruction", args: { text: "Talk more about the Family plan" } }), reply("Noted."));
    await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "from now on talk more about the family plan" }, { userId: null });
    expect(env.tables.marketing_config.find((row: any) => row.key === "autopilot").value.instructions).toEqual(["Talk more about the Family plan"]);
    env.replies.push(reply("Bye!", { name: "end_call" }, true));
    turn = await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "that's all" }, { userId: null });
    expect(turn.body).toEqual({ say: "Bye!", end: true });
    const callRow = env.tables.marketing_voice_calls[0];
    expect(callRow.status).toBe("completed");
    expect(callRow.verified).toBe(true);
    expect(callRow.ended_at).toBeTruthy();
    expect(callRow.summary).toContain("approve: Item 1 approved and published");

    // Nothing more once it ended.
    turn = await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "hello?" }, { userId: null });
    expect(turn.body).toEqual({ say: "", end: true });
  });

  it("hangs up after three wrong PINs", async () => {
    const env = setup();
    await enableVoice(env);
    const token = tokenFromTwiml((await env.twilio("/marketing/voice/incoming", { From: PHONE, CallSid: "CA9" })).text);
    let last: any;
    for (let i = 0; i < 3; i++) {
      env.replies.push(reply("", { name: "verify_pin", args: { pin: "0000" } }), reply("Try again."));
      last = await env.call("POST", "/marketing/voice/turn", { callToken: token, text: "zero zero zero zero" }, { userId: null });
    }
    expect(last.body).toEqual({ say: "That PIN is not right. Goodbye.", end: true });
    expect(env.tables.marketing_voice_calls[0].verified).toBe(false);
  });

  it("refuses the relay without a valid call token", async () => {
    const env = setup();
    const res = await env.call("POST", "/marketing/voice/turn", { callToken: "nope.nope", text: "hi" }, { userId: null });
    expect(res.status).toBe(401);
  });
});

describe("Subveris calls the founder", () => {
  it("calls when Autopilot tasks fail, once per day", async () => {
    const env = setup();
    await enableVoice(env);
    expect((await escalate(env.ctx, { kind: "failure", key: "autopilot-failed-2026-12-16", title: "2 Autopilot tasks failed today." })).status).toBe("calling");
    const twilioCalls = env.calls.filter((call) => call.url.endsWith("/Calls.json"));
    expect(twilioCalls).toHaveLength(1);
    const form = new URLSearchParams(twilioCalls[0].body);
    expect(form.get("To")).toBe(PHONE);
    expect(form.get("From")).toBe("+15550001111");
    expect(form.get("Twiml")).toContain("Something needs your attention: 2 Autopilot tasks failed today.");
    expect(form.get("StatusCallback")).toMatch(/^https:\/\/ref\.supabase\.co\/functions\/v1\/api\/marketing\/voice\/status\?call=/);
    expect(twilioCalls[0].headers.Authorization).toBe(`Basic ${Buffer.from(`AC123:${AUTH_TOKEN}`).toString("base64")}`);
    expect((await escalate(env.ctx, { kind: "failure", key: "autopilot-failed-2026-12-16", title: "again" })).status).toBe("duplicate");
  });

  it("calls from the daily Autopilot run when a task fails", async () => {
    const env = setup();
    await enableVoice(env);
    env.tables.marketing_config.push({ key: "autopilot", value: { enabled: true, postsPerWeek: 7, channels: ["linkedin"], digest: false } });
    const failing = { name: "test", generate: async () => { throw new Error("AI down"); } };
    const run = await env.call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null, llm: failing });
    expect(run.status).toBe(200);
    expect(run.body.tasks.some((task: any) => task.status === "failed")).toBe(true);
    const twilioCalls = env.calls.filter((call) => call.url.endsWith("/Calls.json"));
    expect(twilioCalls).toHaveLength(1);
    expect(new URLSearchParams(twilioCalls[0].body).get("Twiml")).toMatch(/Autopilot task(s)? failed today/);
  });

  it("waits during quiet hours and calls about everything in one call later", async () => {
    const env = setup({ now: NIGHT });
    await enableVoice(env);
    expect((await escalate(env.ctx, { kind: "failure", key: "a", title: "The LinkedIn post failed." })).status).toBe("quiet");
    expect((await escalate(env.ctx, { kind: "decision", key: "b", title: "A creator asks 200 euros." })).status).toBe("quiet");
    expect(env.calls.filter((call) => call.url.endsWith("/Calls.json"))).toHaveLength(0);
    env.setNow(new Date("2026-12-17T08:17:00Z"));
    const job = await env.call("POST", "/marketing/jobs/publish-due", {}, { isJob: true, userId: null });
    expect(job.body.alerts).toBe("calling");
    const twilioCalls = env.calls.filter((call) => call.url.endsWith("/Calls.json"));
    expect(twilioCalls).toHaveLength(1);
    expect(new URLSearchParams(twilioCalls[0].body).get("Twiml")).toContain("I need a decision: The LinkedIn post failed. And 1 more: A creator asks 200 euros.");
    expect(env.tables.marketing_voice_calls.map((row: any) => row.status).sort()).toEqual(["calling", "merged"]);
  });

  it("stops at the daily call limit", async () => {
    const env = setup();
    await enableVoice(env, { maxCallsPerDay: 1 });
    await escalate(env.ctx, { kind: "failure", key: "a", title: "One." });
    // The first call ended.
    env.tables.marketing_voice_calls[0].status = "completed";
    expect((await escalate(env.ctx, { kind: "failure", key: "b", title: "Two." })).status).toBe("limit");
    expect(env.calls.filter((call) => call.url.endsWith("/Calls.json"))).toHaveLength(1);
  });

  it("stays silent when calls are off or the alert type is off", async () => {
    const env = setup();
    expect((await escalate(env.ctx, { kind: "failure", key: "a", title: "x" })).status).toBe("off");
    await enableVoice(env, { callOnDecision: false });
    expect((await escalate(env.ctx, { kind: "decision", key: "b", title: "x" })).status).toBe("off");
    expect((await escalate(env.ctx, { kind: "failure", key: "c", title: "x" }, )).status).toBe("calling");
  });

  it("texts the founder when the call is not answered", async () => {
    const env = setup();
    await enableVoice(env);
    await escalate(env.ctx, { kind: "failure", key: "a", title: "The X post failed." });
    const id = env.tables.marketing_voice_calls[0].id;
    expect((await env.twilio(`/marketing/voice/status?call=${id}`, { CallStatus: "no-answer", CallSid: "CA1" }, "forged")).status).toBe(403);
    await env.twilio(`/marketing/voice/status?call=${id}`, { CallStatus: "no-answer", CallSid: "CA1" });
    const sms = env.calls.filter((call) => call.url.endsWith("/Messages.json"));
    expect(sms).toHaveLength(1);
    expect(new URLSearchParams(sms[0].body).get("Body")).toBe("Subveris: The X post failed. https://subveris.com/marketing");
    expect(env.tables.marketing_voice_calls[0].status).toBe("sms_sent");
    // A second report of the same end changes nothing.
    await env.twilio(`/marketing/voice/status?call=${id}`, { CallStatus: "completed", CallSid: "CA1" });
    expect(env.calls.filter((call) => call.url.endsWith("/Messages.json"))).toHaveLength(1);
  });

  it("texts too when voicemail picked up and nobody spoke", async () => {
    const env = setup();
    await enableVoice(env);
    await escalate(env.ctx, { kind: "failure", key: "a", title: "The run failed." });
    const row = env.tables.marketing_voice_calls[0];
    const token = await signCallToken(TOKEN_KEY, row.id, DAYTIME);
    await env.call("POST", "/marketing/voice/turn", { callToken: token, event: "setup", callSid: "CA5" }, { userId: null });
    await env.call("POST", "/marketing/voice/turn", { callToken: token, event: "end" }, { userId: null });
    expect(env.tables.marketing_voice_calls[0].status).toBe("sms_sent");
  });

  it("places a test call from the Marketing page", async () => {
    const env = setup();
    expect((await env.call("POST", "/marketing/voice/test-call", {})).status).toBe(409);
    await enableVoice(env);
    const res = await env.call("POST", "/marketing/voice/test-call", {});
    expect(res.status).toBe(200);
    expect(new URLSearchParams(env.calls.at(-1)!.body).get("Twiml")).toContain("This is a test call from the Marketing page.");
    const page = await env.call("GET", "/marketing/voice");
    expect(page.body.config.pinSet).toBe(true);
    expect(JSON.stringify(page.body)).not.toContain("pinHash");
    expect(page.body.setup.incomingUrl).toBe(`${API}/marketing/voice/incoming`);
    expect(page.body.calls[0].kind).toBe("test");
  });

  it("explains which secrets are missing", async () => {
    const env = setup();
    const page = await env.call("GET", "/marketing/voice", undefined, { voice: null });
    expect(page.body.setup.missing).toEqual(["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER"]);
  });

  it("only lets admins change the phone settings", async () => {
    const env = setup();
    const res = await env.call("POST", "/marketing/voice/config", { enabled: true, phone: PHONE }, { userId: "bbbbbbbb-0000-4000-8000-000000000002" });
    expect(res.status).toBe(403);
  });
});

describe("decisions", () => {
  it("records the founder's answer from the page once", async () => {
    const env = setup();
    env.tables.marketing_decisions.push({ id: "dddddddd-0000-4000-8000-000000000001", kind: "general", title: "Sponsor a podcast?", status: "open", metadata: {}, created_at: DAYTIME.toISOString(), updated_at: DAYTIME.toISOString() });
    const first = await env.call("POST", "/marketing/decisions/resolve", { id: "dddddddd-0000-4000-8000-000000000001", answer: "No, not this month." });
    expect(first.status).toBe(200);
    expect(env.tables.marketing_decisions[0]).toMatchObject({ status: "decided", decision: "No, not this month.", decided_via: "page" });
    const again = await env.call("POST", "/marketing/decisions/resolve", { id: "dddddddd-0000-4000-8000-000000000001", answer: "Yes" });
    expect(again.status).toBe(409);
  });
});

describe("hashPin", () => {
  it("salts each hash", async () => {
    expect(await hashPin("1234")).not.toBe(await hashPin("1234"));
  });
});
