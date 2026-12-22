import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { type AutopilotState, parseAutopilotUpdate, planAutopilot, readAutopilotConfig } from "../supabase/functions/api/marketing-autopilot";
import { decryptToken, encryptToken } from "../supabase/functions/api/marketing-crypto";
import { buildReelPrompt, cleanReelChannels, parseReelScript, pcmToWav, reelPostText } from "../supabase/functions/api/marketing-reels";
// @ts-expect-error plain JavaScript module
import { buildTimeline, readWav, subtitleChunks } from "../scripts/render-reel.mjs";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
const DAY = 86_400_000;
const NOW = new Date("2026-12-16T07:41:00Z");
const VIDEO_BYTES = 12_345;
const STORE = "https://store.test/storage/v1/object/public/marketing-media/";

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const SCRIPT = {
  title: "What do your subscriptions really cost?",
  description: "Most people pay for more than they think. #subscriptions",
  scenes: [
    { caption: "What do your subscriptions cost?", voice: "Do you know what you pay for subscriptions each month?", shot: "dashboard-mobile" },
    { caption: "Every subscription in one list", voice: "Subveris puts every subscription in one list, with the monthly and yearly cost.", shot: "dashboard" },
    { caption: "See what each use costs", voice: "Cost per use shows which ones you hardly use.", shot: "usage" },
    { caption: "Free plan", voice: "Try Subveris for free at subveris.com.", shot: "end" },
  ],
};

type Call = { url: string; method: string; headers: Record<string, string>; body: string; raw: unknown };
type Handler = (call: Call) => Response | Promise<Response>;

function setup(routes: [RegExp, Handler][] = [], overrides: Partial<MarketingContext> = {}, aiCallsLeft?: number) {
  const { db, tables } = makeMarketingFakeDb({ aiCallsLeft });
  const calls: Call[] = [];
  const prompts: string[] = [];
  const spoken: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const call: Call = { url, method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string>, body: typeof init?.body === "string" ? init.body : "", raw: init?.body };
    calls.push(call);
    const route = routes.find(([pattern]) => pattern.test(`${call.method} ${url}`));
    return route ? route[1](call) : jsonResponse({ error: { message: `no route for ${call.method} ${url}` } }, 404);
  };
  const ctx: MarketingContext = {
    db,
    userId: ADMIN,
    adminUserIds: [ADMIN],
    json,
    llm: {
      name: "test",
      generate: async (prompt: string) => { prompts.push(prompt); return `Here it is: ${JSON.stringify(SCRIPT)}`; },
      speak: async (text: string) => { spoken.push(text); return { pcm: new Uint8Array(48_000), sampleRate: 24_000, model: "tts-test", inputTokens: 10, outputTokens: 100 }; },
    },
    configuredSecrets: ["MARKETING_TOKEN_KEY", "FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GEMINI_API_KEY"],
    now: () => NOW,
    sleep: async () => {},
    fetch,
    tokenKey: TOKEN_KEY,
    oauthClients: {
      facebook: { clientId: "fb-app", clientSecret: "fb-secret" },
      instagram: { clientId: "fb-app", clientSecret: "fb-secret" },
      tiktok: { clientId: "tt-key", clientSecret: "tt-secret" },
      google: { clientId: "g-id", clientSecret: "g-secret" },
    },
    appOrigin: "https://subveris.com",
    storage: {
      uploadUrl: async (path: string) => `https://store.test/storage/v1/object/upload/sign/marketing-media/${path}?token=signed-secret`,
      publicUrl: (path: string) => `${STORE}${path}`,
    },
    pollDelayMs: 0,
    ...overrides,
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  const job = (path: string, body?: unknown) => call("POST", path, body ?? {}, { isJob: true, userId: null });
  return { ctx, tables, call, job, calls, prompts, spoken };
}

async function connection(provider: "facebook" | "instagram" | "tiktok" | "google", overrides: Record<string, unknown> = {}) {
  const base = {
    facebook: { account_id: "111", account_label: "Subveris", scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"], metadata: { pageId: "111" }, token_expires_at: null },
    instagram: { account_id: "1784", account_label: "@subveris", scopes: ["instagram_basic", "instagram_content_publish", "pages_show_list"], metadata: { pageId: "111", username: "subveris" }, token_expires_at: null },
    tiktok: { account_id: "open-1", account_label: "Subveris", scopes: ["user.info.basic", "video.upload"], metadata: {}, token_expires_at: new Date(NOW.getTime() + 3600_000).toISOString() },
    google: { account_id: "g-1", account_label: "me@example.test", scopes: ["openid", "https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/youtube.upload"], metadata: {}, token_expires_at: new Date(NOW.getTime() + 3600_000).toISOString() },
  }[provider];
  return {
    provider,
    status: "connected",
    access_token_encrypted: await encryptToken(`${provider}-access`, TOKEN_KEY),
    refresh_token_encrypted: await encryptToken(`${provider}-refresh`, TOKEN_KEY),
    ...base,
    ...overrides,
  };
}

/** Storage: the rendered video is there (HEAD) and can be downloaded (GET). */
const storageRoutes: [RegExp, Handler][] = [
  [/^HEAD https:\/\/store\.test\/storage\/v1\/object\/public\//, () => new Response(null, { status: 200, headers: { "content-length": String(VIDEO_BYTES) } })],
  [/^GET https:\/\/store\.test\/storage\/v1\/object\/public\//, () => new Response(new Uint8Array(VIDEO_BYTES), { status: 200, headers: { "content-length": String(VIDEO_BYTES) } })],
];

const platformRoutes: [RegExp, Handler][] = [
  // TikTok inbox video
  [/^POST https:\/\/open\.tiktokapis\.com\/v2\/post\/publish\/inbox\/video\/init\//, () => jsonResponse({ data: { publish_id: "v_inbox.9", upload_url: "https://open-upload.tiktokapis.com/video/?upload_id=1" }, error: { code: "ok" } })],
  [/^PUT https:\/\/open-upload\.tiktokapis\.com\//, () => new Response(null, { status: 201 })],
  // Facebook Reel
  [/^POST https:\/\/graph\.facebook\.com\/v26\.0\/111\/video_reels/, (call) => new URLSearchParams(call.body).get("upload_phase") === "start"
    ? jsonResponse({ video_id: "fbv1", upload_url: "https://rupload.facebook.com/video-upload/v26.0/fbv1" })
    : jsonResponse({ success: true })],
  [/^POST https:\/\/rupload\.facebook\.com\//, () => jsonResponse({ success: true })],
  // Instagram Reel
  [/^POST https:\/\/graph\.facebook\.com\/v26\.0\/1784\/media_publish/, () => jsonResponse({ id: "ig-media-5" })],
  [/^POST https:\/\/graph\.facebook\.com\/v26\.0\/1784\/media/, () => jsonResponse({ id: "1790" })],
  [/^GET https:\/\/graph\.facebook\.com\/v26\.0\/1790\?/, () => jsonResponse({ status_code: "FINISHED", id: "1790" })],
  [/^GET https:\/\/graph\.facebook\.com\/v26\.0\/ig-media-5\?/, () => jsonResponse({ permalink: "https://www.instagram.com/reel/abc/" })],
  // YouTube Short
  [/^POST https:\/\/www\.googleapis\.com\/upload\/youtube\/v3\/videos/, () => jsonResponse({}, 200, { location: "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=u1" })],
  [/^PUT https:\/\/www\.googleapis\.com\/upload\/youtube\/v3\/videos/, () => jsonResponse({ id: "yt123", status: { privacyStatus: "private", uploadStatus: "uploaded" } })],
];

function addReel(tables: Record<string, any[]>, overrides: Record<string, unknown> = {}) {
  const reel = {
    id: `b0000000-0000-4000-8000-${String(tables.marketing_reels.length + 1).padStart(12, "0")}`,
    topic: "Subscriptions you forgot",
    language: "en",
    status: "ready_to_render",
    source: "autopilot",
    script: SCRIPT,
    channels: ["tiktok", "instagram", "facebook", "youtube"],
    video_path: null,
    video_url: null,
    duration_sec: null,
    bytes: null,
    render_attempts: 0,
    render_started_at: null,
    error: null,
    created_at: new Date(NOW.getTime() - 3600_000).toISOString(),
    updated_at: new Date(NOW.getTime() - 3600_000).toISOString(),
    rendered_at: null,
    ...overrides,
  };
  tables.marketing_reels.push(reel);
  return reel;
}

// ---------------------------------------------------------------------------
// Script and audio helpers
// ---------------------------------------------------------------------------

describe("reel script", () => {
  it("reads the AI's JSON, keeps known shots and always ends on the brand card", () => {
    const parsed = parseReelScript(`Sure!\n${JSON.stringify({ ...SCRIPT, scenes: [...SCRIPT.scenes.slice(0, 3).map((scene, index) => (index === 1 ? { ...scene, shot: "made-up" } : scene)), { ...SCRIPT.scenes[3], shot: "usage" }] })}`);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.script.scenes.map((scene) => scene.shot)).toEqual(["dashboard-mobile", "dashboard-mobile", "usage", "end"]);
    expect(parsed.script.title).toBe(SCRIPT.title);
  });

  it("refuses scripts that are not usable", () => {
    expect(parseReelScript("no json here")).toMatchObject({ ok: false });
    expect(parseReelScript("{ broken")).toMatchObject({ ok: false });
    expect(parseReelScript(JSON.stringify({ ...SCRIPT, title: "" }))).toMatchObject({ ok: false, error: expect.stringContaining("title") });
    expect(parseReelScript(JSON.stringify({ ...SCRIPT, scenes: SCRIPT.scenes.slice(0, 2) }))).toMatchObject({ ok: false, error: expect.stringContaining("at least 3") });
    const long = { ...SCRIPT, scenes: Array.from({ length: 6 }, () => ({ caption: "A caption", voice: "x".repeat(200), shot: "usage" })) };
    expect(parseReelScript(JSON.stringify(long))).toMatchObject({ ok: false, error: expect.stringContaining("too long") });
  });

  it("asks for grounded facts in the chosen language", () => {
    const prompt = buildReelPrompt({ topic: "Free trials", language: "nl", instructions: ["Mention the family plan"] });
    expect(prompt).toContain("Dutch");
    expect(prompt).toContain("Do not invent numbers");
    expect(prompt).toContain("Mention the family plan");
    expect(prompt).toContain('"end"');
  });

  it("writes the post text for each platform", () => {
    expect(reelPostText(SCRIPT, "youtube").text).toContain("subveris.com");
    expect(reelPostText(SCRIPT, "tiktok").text).toBe(SCRIPT.description);
    expect(cleanReelChannels(undefined)).toEqual(["tiktok", "youtube"]);
    expect(cleanReelChannels(["youtube", "myspace", "instagram"])).toEqual(["instagram", "youtube"]);
  });

  it("wraps speech in a WAV the renderer reads back, and times the scenes", () => {
    const wav = pcmToWav(new Uint8Array(48_000));
    const read = readWav(Buffer.from(wav));
    expect(read).toMatchObject({ sampleRate: 24_000, channels: 1, bits: 16 });
    expect(read.seconds).toBeCloseTo(1, 5);
    const b64 = Buffer.from(wav).toString("base64");
    const { timeline, duration, wav: joined } = buildTimeline([{ audio: b64 }, { audio: b64 }, { audio: b64 }]);
    expect(timeline).toHaveLength(3);
    expect(timeline[0]).toMatchObject({ start: 0, voiceStart: 0.25 });
    expect(timeline[1].start).toBeCloseTo(timeline[0].end, 6);
    // The last scene stays a little longer; the audio matches the video length.
    expect(duration).toBeCloseTo(0.25 + 3 + 0.45 * 2 + 1.2, 2);
    expect(readWav(joined).seconds).toBeCloseTo(duration, 2);
  });

  it("splits subtitles into short lines that cover the whole voice-over", () => {
    const chunks = subtitleChunks("Subveris puts every subscription in one list, with the monthly and yearly cost.");
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0].from).toBe(0);
    expect(chunks.at(-1).to).toBe(1);
    for (const chunk of chunks) expect(chunk.words.join(" ").length).toBeLessThanOrEqual(34);
    expect(chunks.flatMap((chunk: any) => chunk.words).join(" ")).toBe("Subveris puts every subscription in one list, with the monthly and yearly cost.");
  });
});

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

function state(overrides: Partial<AutopilotState> = {}): AutopilotState {
  return {
    now: NOW,
    config: readAutopilotConfig({ enabled: true, postsPerWeek: 0, reels: true, reelsPerWeek: 2, reelChannels: ["tiktok", "instagram", "youtube"] }),
    modes: { content: "approval", social: "automatic", seo: "manual", leads: "approval", influencer: "manual", email: "manual" },
    llm: true,
    connectedChannels: [],
    searchConsole: false,
    youtube: false,
    influencerQueries: 0,
    newsletterSetupMissing: [],
    subscribers: 0,
    postsToday: {},
    recentTopics: [],
    waitingPosts: {},
    searchQueries: [],
    lastNewsletterSentAt: null,
    newsletterEverSent: false,
    openNewsletter: null,
    lastSeoRunAt: null,
    lastInfluencerRunAt: null,
    followUps: [],
    newLeads: [],
    pendingSeoTasks: 0,
    advice: [],
    research: false,
    lastVisibilityAt: null,
    speech: true,
    recentReels: [],
    unrenderedReels: 0,
    connectedReelChannels: ["tiktok", "instagram"],
    ...overrides,
  };
}

describe("Autopilot plans reels", () => {
  it("writes a reel script and says where the video goes", () => {
    const reel = planAutopilot(state()).tasks.find((task) => task.kind === "reel")!;
    expect(reel).toMatchObject({ agent: "social", publish: true, aiCalls: 1 });
    expect(reel.reason).toContain("TikTok, Instagram Reels by itself");
    expect(reel.reason).toContain("not connected");
  });

  it("skips reels when off, on Manual, without AI, while videos pile up, or when the week is done", () => {
    const reason = (overrides: Partial<AutopilotState>) => planAutopilot(state(overrides)).skipped.find((item) => item.kind === "reel");
    expect(reason({ config: readAutopilotConfig({ enabled: true }) })!.reason).toContain("Reels are off");
    expect(reason({ modes: { social: "manual" } })!.reason).toContain("Manual");
    expect(reason({ speech: false })).toMatchObject({ blocker: true });
    expect(reason({ unrenderedReels: 2 })).toMatchObject({ blocker: true, reason: expect.stringContaining("Marketing reels") });
    const recent = [new Date(NOW.getTime() - 1 * DAY).toISOString(), new Date(NOW.getTime() - 4 * DAY).toISOString()];
    expect(reason({ recentReels: recent })!.reason).toContain("done");
    expect(reason({ recentReels: [new Date(NOW.getTime() - 1 * DAY).toISOString()] })!.reason).toContain("spread over the week");
    expect(planAutopilot(state({ recentReels: [new Date(NOW.getTime() - 4 * DAY).toISOString()] })).tasks.some((task) => task.kind === "reel")).toBe(true);
  });

  it("waits for approval when the Social agent is on Approval", () => {
    const reel = planAutopilot(state({ modes: { social: "approval" } })).tasks.find((task) => task.kind === "reel")!;
    expect(reel.publish).toBe(false);
    expect(reel.reason).toContain("waits for you");
  });

  it("validates the reel settings", () => {
    const current = readAutopilotConfig({});
    expect(current).toMatchObject({ reels: false, reelsPerWeek: 2, reelChannels: ["tiktok", "youtube"] });
    expect(parseAutopilotUpdate({ reelChannels: ["vine"] }, current)).toMatchObject({ ok: false });
    expect(parseAutopilotUpdate({ reelsPerWeek: 0 }, current)).toMatchObject({ ok: false });
    expect(parseAutopilotUpdate({ reels: true, reelsPerWeek: 3, reelChannels: ["youtube", "facebook"] }, current)).toMatchObject({ ok: true, value: { reels: true, reelsPerWeek: 3, reelChannels: ["facebook", "youtube"] } });
  });
});

// ---------------------------------------------------------------------------
// Autopilot, render job, report and publishing
// ---------------------------------------------------------------------------

describe("reels end to end", () => {
  it("Autopilot writes the script; the job hands it out with the voice-over and an upload link", async () => {
    const { call, job, tables, prompts, spoken } = setup();
    expect((await call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 0, reels: true, reelChannels: ["tiktok", "youtube"], topics: ["Free trials that turn into paid plans"] })).status).toBe(200);
    const run = await job("/marketing/jobs/autopilot");
    expect(run.status).toBe(200);
    expect(run.body.tasks).toContainEqual({ kind: "reel", status: "waiting" });
    expect(prompts.some((prompt) => prompt.includes("Free trials that turn into paid plans") && prompt.includes("vertical video"))).toBe(true);
    expect(tables.marketing_reels).toHaveLength(1);
    expect(tables.marketing_reels[0]).toMatchObject({ status: "ready_to_render", source: "autopilot", channels: ["tiktok", "youtube"], language: "en" });

    expect((await call("POST", "/marketing/jobs/reels/next", {})).status).toBe(403);
    const next = await job("/marketing/jobs/reels/next");
    expect(next.body.status).toBe("render");
    expect(next.body.uploadUrl).toContain(`reels/${tables.marketing_reels[0].id}.mp4`);
    expect(next.body.reel.scenes).toHaveLength(4);
    expect(next.body.reel.scenes[0]).toMatchObject({ caption: SCRIPT.scenes[0].caption, voice: SCRIPT.scenes[0].voice, shot: "dashboard-mobile" });
    const wav = readWav(Buffer.from(next.body.reel.scenes[0].audio, "base64"));
    expect(wav.seconds).toBeCloseTo(1, 5);
    expect(spoken).toEqual(SCRIPT.scenes.map((scene) => scene.voice));
    expect(tables.marketing_reels[0]).toMatchObject({ status: "rendering", render_attempts: 1, render_started_at: NOW.toISOString() });
    expect(tables.marketing_ai_calls.filter((item) => item.purpose === "reel_voice")).toHaveLength(1);

    // Nothing else waits.
    expect((await job("/marketing/jobs/reels/next")).body.status).toBe("idle");
  });

  it("publishes a rendered reel to every connected channel when the Social agent is on Automatic", async () => {
    const { call, job, tables, calls } = setup([...storageRoutes, ...platformRoutes]);
    tables.marketing_integrations.push(await connection("tiktok"), await connection("instagram"), await connection("facebook"), await connection("google"));
    expect((await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" })).status).toBe(200);
    const reel = addReel(tables);
    await job("/marketing/jobs/reels/next");

    const report = await job("/marketing/jobs/reels/report", { id: reel.id, ok: true, durationSec: 21.4, bytes: VIDEO_BYTES });
    expect(report.body).toEqual({ status: "rendered", channels: 4, published: 4, waiting: 0, failed: 0 });
    expect(tables.marketing_reels[0]).toMatchObject({ status: "rendered", video_url: `${STORE}reels/${reel.id}.mp4`, bytes: VIDEO_BYTES, duration_sec: 21.4 });

    const actions = tables.marketing_actions;
    expect(actions.map((item) => item.platform)).toEqual(["tiktok", "instagram", "facebook", "youtube"]);
    for (const action of actions) expect(action).toMatchObject({ action_type: "reel", status: "executed", execution: "connected", metadata: expect.objectContaining({ reelId: reel.id, autopilot: true }) });
    expect(actions.find((item) => item.platform === "instagram")!.result_url).toBe("https://www.instagram.com/reel/abc/");
    expect(actions.find((item) => item.platform === "facebook")!.result_url).toBe("https://www.facebook.com/reel/fbv1");
    const youtube = actions.find((item) => item.platform === "youtube")!;
    expect(youtube.result_url).toBe("https://www.youtube.com/shorts/yt123");
    expect(youtube.metadata.publishNote).toContain("private");
    expect(actions.find((item) => item.platform === "tiktok")!.metadata).toMatchObject({ tiktokInbox: true, tiktokPublishId: "v_inbox.9" });

    // TikTok: one chunk with the exact size, uploaded with a byte range.
    const init = JSON.parse(calls.find((item) => /inbox\/video\/init/.test(item.url))!.body);
    expect(init).toEqual({ source_info: { source: "FILE_UPLOAD", video_size: VIDEO_BYTES, chunk_size: VIDEO_BYTES, total_chunk_count: 1 } });
    const put = calls.find((item) => item.method === "PUT" && /tiktokapis/.test(item.url))!;
    expect(put.headers["Content-Range"]).toBe(`bytes 0-${VIDEO_BYTES - 1}/${VIDEO_BYTES}`);
    expect((put.raw as Uint8Array).length).toBe(VIDEO_BYTES);
    // Facebook fetches the file from its public link, with the Page token.
    const rupload = calls.find((item) => /rupload/.test(item.url))!;
    expect(rupload.headers).toMatchObject({ Authorization: "OAuth facebook-access", file_url: `${STORE}reels/${reel.id}.mp4` });
    const finish = calls.filter((item) => /video_reels/.test(item.url)).map((item) => new URLSearchParams(item.body));
    expect(finish[1].get("video_state")).toBe("PUBLISHED");
    expect(finish[1].get("description")).toBe(SCRIPT.description);
    // Instagram: a REELS container from the public link, then publish.
    const container = new URLSearchParams(calls.find((item) => /1784\/media$/.test(item.url.split("?")[0]))!.body);
    expect(container.get("media_type")).toBe("REELS");
    expect(container.get("video_url")).toBe(`${STORE}reels/${reel.id}.mp4`);
    expect(new URLSearchParams(calls.find((item) => /media_publish/.test(item.url))!.body).get("creation_id")).toBe("1790");
    // YouTube: resumable upload with the size announced first.
    const start = calls.find((item) => item.method === "POST" && /youtube\/v3\/videos/.test(item.url))!;
    expect(start.headers["X-Upload-Content-Length"]).toBe(String(VIDEO_BYTES));
    expect(JSON.parse(start.body)).toMatchObject({ snippet: { title: SCRIPT.title }, status: { privacyStatus: "public", selfDeclaredMadeForKids: false } });
  });

  it("keeps reels for approval on Approval, and publishes them when the admin clicks Publish", async () => {
    const { call, job, tables } = setup([...storageRoutes, ...platformRoutes]);
    tables.marketing_integrations.push(await connection("facebook"));
    const reel = addReel(tables, { channels: ["facebook", "youtube"] });
    await job("/marketing/jobs/reels/next");
    const report = await job("/marketing/jobs/reels/report", { id: reel.id, ok: true, durationSec: 20, bytes: VIDEO_BYTES });
    expect(report.body).toMatchObject({ published: 0, waiting: 2 });
    const facebook = tables.marketing_actions.find((item) => item.platform === "facebook")!;
    expect(facebook).toMatchObject({ status: "pending", execution: "connected" });
    await call("POST", "/marketing/actions/update", { id: facebook.id, status: "approved" });
    const published = await call("POST", "/marketing/actions/publish", { id: facebook.id });
    expect(published.body.action).toMatchObject({ status: "executed", resultUrl: "https://www.facebook.com/reel/fbv1" });

    // YouTube without the upload permission explains what to do.
    tables.marketing_integrations.push(await connection("google", { scopes: ["openid", "https://www.googleapis.com/auth/youtube.readonly"] }));
    const youtube = tables.marketing_actions.find((item) => item.platform === "youtube")!;
    await call("POST", "/marketing/actions/update", { id: youtube.id, status: "approved" });
    const refused = await call("POST", "/marketing/actions/publish", { id: youtube.id });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("youtube.upload");
  });

  it("finishes an Instagram reel on a later run while Instagram is still processing", async () => {
    let status = "IN_PROGRESS";
    const routes: [RegExp, Handler][] = [
      ...storageRoutes,
      [/^GET https:\/\/graph\.facebook\.com\/v26\.0\/1790\?/, () => jsonResponse({ status_code: status })],
      ...platformRoutes,
    ];
    const { call, job, tables, calls } = setup(routes);
    tables.marketing_integrations.push(await connection("instagram"));
    expect((await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" })).status).toBe(200);
    const reel = addReel(tables, { channels: ["instagram"] });
    await job("/marketing/jobs/reels/next");
    const report = await job("/marketing/jobs/reels/report", { id: reel.id, ok: true, durationSec: 20, bytes: VIDEO_BYTES });
    expect(report.body).toMatchObject({ published: 0, waiting: 1, failed: 0 });
    const action = tables.marketing_actions[0];
    expect(action).toMatchObject({ status: "approved", publish_at: new Date(NOW.getTime() + 15 * 60_000).toISOString(), metadata: expect.objectContaining({ igContainerId: "1790" }) });

    status = "FINISHED";
    const later = new Date(NOW.getTime() + 20 * 60_000);
    const due = await call("POST", "/marketing/jobs/publish-due", {}, { isJob: true, userId: null, now: () => later });
    expect(due.body).toMatchObject({ published: 1 });
    expect(tables.marketing_actions[0]).toMatchObject({ status: "executed", result_url: "https://www.instagram.com/reel/abc/" });
    // The container was made once.
    expect(calls.filter((item) => /1784\/media$/.test(item.url.split("?")[0]))).toHaveLength(1);
  });

  it("tries the script and the voice-over again when Gemini is busy", async () => {
    let scriptTries = 0;
    let voiceTries = 0;
    const busy = () => Object.assign(new Error("503 UNAVAILABLE: The model is overloaded."), { status: 503 });
    const { call, job, tables } = setup([], { llm: {
      name: "test",
      generate: async (prompt: string) => { if (prompt.includes("vertical video") && ++scriptTries === 1) throw busy(); return JSON.stringify(SCRIPT); },
      speak: async () => { if (++voiceTries === 2) throw busy(); return { pcm: new Uint8Array(48_000), sampleRate: 24_000, model: "tts-test", inputTokens: 10, outputTokens: 100 }; },
    } });
    await call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 0, reels: true, reelChannels: ["youtube"], topics: ["Free trials"] });
    expect((await job("/marketing/jobs/autopilot")).body.tasks).toContainEqual({ kind: "reel", status: "waiting" });
    expect(scriptTries).toBe(2);
    const next = await job("/marketing/jobs/reels/next");
    expect(next.body.status).toBe("render");
    expect(next.body.reel.scenes).toHaveLength(4);
    expect(voiceTries).toBe(5);
    expect(tables.marketing_ai_calls.filter((item) => item.purpose === "reel_voice")).toEqual([expect.objectContaining({ status: "ok" })]);
  });

  it("retries a failed render and gives up after three tries", async () => {
    const { job, tables } = setup(storageRoutes);
    const reel = addReel(tables);
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect((await job("/marketing/jobs/reels/next")).body.status).toBe("render");
      const report = await job("/marketing/jobs/reels/report", { id: reel.id, ok: false, error: "ffmpeg exited with 1" });
      expect(report.body).toEqual({ status: "recorded", retry: attempt < 3 });
    }
    expect(tables.marketing_reels[0]).toMatchObject({ status: "failed", render_attempts: 3, error: "ffmpeg exited with 1" });
    expect(tables.marketing_audit_log.some((item) => item.action === "reel.failed")).toBe(true);
    expect((await job("/marketing/jobs/reels/next")).body.status).toBe("idle");
  });

  it("only accepts a video that is really in storage, and retries a render that never reported", async () => {
    const { job, tables } = setup([[/^HEAD /, () => new Response(null, { status: 404 })]]);
    const reel = addReel(tables);
    await job("/marketing/jobs/reels/next");
    expect((await job("/marketing/jobs/reels/report", { id: reel.id, ok: true, durationSec: 20, bytes: VIDEO_BYTES })).body).toEqual({ status: "recorded", retry: true });
    expect(tables.marketing_reels[0]).toMatchObject({ status: "ready_to_render", error: expect.stringContaining("not found in storage") });
    expect(tables.marketing_actions).toHaveLength(0);
    expect((await job("/marketing/jobs/reels/report", { id: reel.id, ok: true, durationSec: 20, bytes: VIDEO_BYTES })).status).toBe(409);

    // A render that was handed out long ago is tried again.
    Object.assign(tables.marketing_reels[0], { status: "rendering", render_attempts: 1, render_started_at: new Date(NOW.getTime() - 2 * 3600_000).toISOString() });
    const next = await job("/marketing/jobs/reels/next");
    expect(next.body.status).toBe("render");
    expect(tables.marketing_reels[0].render_attempts).toBe(2);
  });

  it("does not use a try when the AI limit is reached, needs speech, and stops while marketing is stopped", async () => {
    const { job, tables, ctx } = setup([], {}, 0);
    addReel(tables);
    const limited = await job("/marketing/jobs/reels/next");
    expect(limited.body).toMatchObject({ status: "skipped", reason: expect.stringContaining("daily limit") });
    expect(tables.marketing_reels[0]).toMatchObject({ status: "ready_to_render", render_attempts: 0 });

    const url = new URL("https://subveris.test/marketing/jobs/reels/next");
    const noSpeech = await handleMarketingRequest(new Request(url, { method: "POST", body: "{}" }), url.pathname, url, { ...ctx, isJob: true, userId: null, llm: { name: "t", generate: async () => "" } });
    expect((await noSpeech!.json()).reason).toContain("GEMINI_API_KEY");

    tables.marketing_config.push({ key: "autopilot", value: { hold: true } });
    expect((await job("/marketing/jobs/reels/next")).body.reason).toContain("stopped");
    expect(tables.marketing_reels[0]).toMatchObject({ status: "ready_to_render", render_attempts: 0 });
  });

  it("lets the admin list reels, make one now and try a failed one again", async () => {
    const { call, tables } = setup();
    expect((await call("POST", "/marketing/reels/create", { topic: "" })).status).toBe(400);
    const made = await call("POST", "/marketing/reels/create", { topic: "Price increases" });
    expect(made.status).toBe(201);
    expect(made.body.reel).toMatchObject({ status: "ready_to_render", source: "admin", title: SCRIPT.title, channels: ["tiktok", "youtube"] });
    tables.marketing_reels[0].status = "failed";
    tables.marketing_reels[0].render_attempts = 3;
    expect((await call("POST", "/marketing/reels/retry", { id: made.body.reel.id })).body.reel).toMatchObject({ status: "ready_to_render", renderAttempts: 0 });
    expect((await call("POST", "/marketing/reels/retry", { id: made.body.reel.id })).status).toBe(409);
    const list = await call("GET", "/marketing/reels");
    expect(list.body.reels).toHaveLength(1);
    expect(list.body.setup).toEqual({ speech: true, storage: true });
    expect((await call("GET", "/marketing/reels", undefined, { userId: "bbbbbbbb-0000-4000-8000-000000000002" })).status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Instagram connection
// ---------------------------------------------------------------------------

describe("connecting Instagram", () => {
  async function startAndComplete(routes: [RegExp, Handler][], overrides: Partial<MarketingContext> = {}) {
    const env = setup(routes, overrides);
    const consent = new URL((await env.call("POST", "/marketing/oauth/start", { provider: "instagram" })).body.url);
    const result = await env.call("POST", "/marketing/oauth/complete", { state: consent.searchParams.get("state"), code: "the-code" });
    return { ...env, result, consent };
  }
  const tokenRoutes: [RegExp, Handler][] = [
    [/fb_exchange_token/, () => jsonResponse({ access_token: "fb-long-user" })],
    [/oauth\/access_token/, () => jsonResponse({ access_token: "fb-short-user" })],
  ];

  it("uses the Meta sign-in with the Instagram permissions and stores the linked account", async () => {
    const { result, consent, tables } = await startAndComplete([
      ...tokenRoutes,
      [/me\/permissions/, () => jsonResponse({ data: [{ permission: "instagram_basic", status: "granted" }, { permission: "instagram_content_publish", status: "granted" }, { permission: "pages_show_list", status: "granted" }] })],
      [/me\/accounts/, (call) => {
        expect(new URL(call.url.replace(/^\w+ /, "")).searchParams.get("fields")).toContain("instagram_business_account");
        return jsonResponse({ data: [
          { id: "999", name: "No Instagram", access_token: "p-999" },
          { id: "111", name: "Subveris", access_token: "p-111", instagram_business_account: { id: "1784", username: "subveris" } },
        ] });
      }],
    ]);
    expect(consent.origin + consent.pathname).toBe("https://www.facebook.com/v26.0/dialog/oauth");
    expect(consent.searchParams.get("scope")).toBe("instagram_basic,instagram_content_publish,instagram_manage_insights,pages_show_list,pages_read_engagement,business_management");
    expect(result.body).toMatchObject({ connected: true, provider: "instagram", accountLabel: "@subveris" });
    const stored = tables.marketing_integrations.find((item) => item.provider === "instagram")!;
    expect(stored).toMatchObject({ account_id: "1784", token_expires_at: null, metadata: { pageId: "111", username: "subveris" } });
    expect(await decryptToken(stored.access_token_encrypted, TOKEN_KEY)).toBe("p-111");
    expect(tables.marketing_oauth_states).toHaveLength(0);
  });

  it("uses its own Login for Business configuration when set", async () => {
    const env = setup([], { facebook: { instagramConfigId: "ig-cfg", configId: "fb-cfg" } });
    const consent = new URL((await env.call("POST", "/marketing/oauth/start", { provider: "instagram" })).body.url);
    expect(consent.searchParams.get("config_id")).toBe("ig-cfg");
    expect(consent.searchParams.get("scope")).toBeNull();
  });

  it("explains a missing permission or a Page without an Instagram professional account", async () => {
    const denied = await startAndComplete([...tokenRoutes, [/me\/permissions/, () => jsonResponse({ data: [{ permission: "instagram_basic", status: "granted" }] })]]);
    expect(denied.result.status).toBe(400);
    expect(denied.result.body.error).toContain("instagram_content_publish");
    const none = await startAndComplete([
      ...tokenRoutes,
      [/me\/permissions/, () => jsonResponse({ data: [{ permission: "instagram_content_publish", status: "granted" }] })],
      [/me\/accounts/, () => jsonResponse({ data: [{ id: "999", name: "Page", access_token: "p-999" }] })],
    ]);
    expect(none.result.status).toBe(400);
    expect(none.result.body.error).toContain("professional");
    expect(none.tables.marketing_integrations).toHaveLength(0);
  });

  it("keeps Instagram working when Facebook is disconnected, and the other way round", async () => {
    const { call, tables, calls } = setup([[/permissions/, () => jsonResponse({ success: true })]]);
    tables.marketing_integrations.push(await connection("facebook"), await connection("instagram"));
    expect((await call("POST", "/marketing/integrations/disconnect", { provider: "facebook" })).body).toEqual({ disconnected: true, revoked: true });
    expect(calls.map((item) => `${item.method} ${new URL(item.url).pathname}`)).toEqual(["DELETE /v26.0/me/permissions/pages_manage_posts"]);
    expect((await call("POST", "/marketing/integrations/disconnect", { provider: "instagram" })).body).toEqual({ disconnected: true, revoked: true });
    // The last Meta connection removes the app entirely.
    expect(`${calls[1].method} ${new URL(calls[1].url).pathname}`).toBe("DELETE /v26.0/me/permissions");
    expect(tables.marketing_integrations).toHaveLength(0);
  });

  it("shows Instagram and YouTube Shorts as built integrations", async () => {
    const { call, tables } = setup();
    tables.marketing_integrations.push(await connection("instagram"), await connection("google", { scopes: ["openid"] }));
    const list = (await call("GET", "/marketing/integrations")).body.integrations;
    expect(list.find((item: any) => item.provider === "instagram")).toMatchObject({ availability: "built", status: "connected", connection: "instagram" });
    expect(list.find((item: any) => item.provider === "youtube_shorts")).toMatchObject({ status: "missing_permission" });
  });
});
