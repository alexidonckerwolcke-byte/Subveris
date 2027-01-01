import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { type AutopilotState, parseAutopilotUpdate, planAutopilot, readAutopilotConfig } from "../supabase/functions/api/marketing-autopilot";
import { encryptToken } from "../supabase/functions/api/marketing-crypto";
import {
  buildViralFormatPrompt, cleanReelExamples, formatGuide, isoSeconds, mergeFormats, nextFormat, parseViralFormats, pickInstagramReels, pickViralVideos,
  proofOf, readStoredReels, splitExample, VIRAL_RULES, type ViralFormat, type ViralVideo, youTubeId,
} from "../supabase/functions/api/marketing-viral";
import { parseReelScript } from "../supabase/functions/api/marketing-reels";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const TOKEN_KEY = Buffer.alloc(32, 7).toString("base64");
const DAY = 86_400_000;
const NOW = new Date("2026-12-16T07:41:00Z");

const video = (id: string, views: number, seconds: number | null): ViralVideo => ({ id, url: `https://www.youtube.com/shorts/${id}`, title: `Video ${id}`, channel: "Someone", views, seconds, publishedAt: null, description: "" });
const format = (id: string, extra: Partial<ViralFormat> = {}): ViralFormat => ({
  id, name: `Format ${id}`, hook: "A surprising total", beats: ["Show the total", "List the culprits", "The fix"], onScreenText: "Big numbers", pacing: "Fast",
  whyItWorks: "Viewers check their own", idea: "Your yearly subscription total", lines: [], seconds: null, tone: "", voice: null,
  source: { url: `https://www.youtube.com/watch?v=${id}`, title: "T", views: 100_000, likes: null, platform: "youtube" },
  watched: true, addedAt: NOW.toISOString(), usedAt: null, ...extra,
});

describe("viral formats", () => {
  it("only takes real shorts with many views, best first, and never one studied before", () => {
    expect(isoSeconds("PT45S")).toBe(45);
    expect(isoSeconds("PT1M5S")).toBe(65);
    expect(isoSeconds("PT1H")).toBe(3600);
    expect(isoSeconds("nope")).toBeNull();
    const picked = pickViralVideos([video("a", 90_000, 40), video("b", 2_000_000, 30), video("c", 5_000_000, 300), video("d", 9_000, 20), video("e", 400_000, 50), video("a", 90_000, 40)], new Set(["e"]));
    expect(picked.map((item) => item.id)).toEqual(["b", "a"]);
  });

  it("reads founder examples: a link, then what happens in it", () => {
    expect(youTubeId("https://youtube.com/shorts/abcdefghijk?si=x")).toBe("abcdefghijk");
    expect(youTubeId("https://www.youtube.com/watch?v=abcdefghijk")).toBe("abcdefghijk");
    expect(youTubeId("https://www.instagram.com/reel/DeZRiM5sYNb/")).toBeNull();
    expect(cleanReelExamples(["https://www.instagram.com/reel/X1/ - she lists apps she cancelled", "not a link", "https://www.instagram.com/reel/X1/ - she lists apps she cancelled"])).toEqual(["https://www.instagram.com/reel/X1/ - she lists apps she cancelled"]);
    expect(splitExample("https://www.instagram.com/reel/X1/ - she lists apps she cancelled")).toEqual({ url: "https://www.instagram.com/reel/X1/", note: "she lists apps she cancelled" });
    expect(parseAutopilotUpdate({ reelExamples: ["no link here"] }, readAutopilotConfig({})).ok).toBe(false);
    expect(parseAutopilotUpdate({ reelExamples: ["https://youtu.be/abcdefghijk"] }, readAutopilotConfig({}))).toMatchObject({ ok: true, value: { reelExamples: ["https://youtu.be/abcdefghijk"] } });
  });

  it("asks for the format, never the words, and says which videos come along", () => {
    const prompt = buildViralFormatPrompt([
      { id: "abcdefghijk", url: "https://www.youtube.com/watch?v=abcdefghijk", title: "I cancelled 9 subscriptions", views: 2_000_000, platform: "youtube", about: "", video: true },
      { id: "https://www.instagram.com/reel/X1/", url: "https://www.instagram.com/reel/X1/", title: "Apps she cancelled", views: null, platform: "instagram", about: "What the founder says happens in it: she lists apps", video: false },
    ]);
    expect(prompt).toContain("[video attached]");
    expect(prompt).toContain("[no video: from the note]");
    expect(prompt).toContain("Never copy its exact lines");
    expect(prompt).toContain("2,000,000 views");
  });

  it("keeps a readable answer only, tied to the videos asked about", () => {
    const sources = [{ id: "abcdefghijk", url: "https://www.youtube.com/watch?v=abcdefghijk", title: "T", views: 2_000_000, platform: "youtube" as const, about: "", video: true }];
    const answer = JSON.stringify({ formats: [
      { id: "abcdefghijk", name: "Things I stopped paying for", hook: "Bold claim about money wasted", beats: ["Claim", "List", "Payoff"], onScreenText: "One line per item", pacing: "A cut every 2 s", whyItWorks: "Relatable", idea: "Subscriptions you forgot you pay" },
      { id: "made-up", name: "X", hook: "Y", beats: ["a", "b"] },
    ] });
    const parsed = parseViralFormats(answer, sources, new Set(["abcdefghijk"]), NOW);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({ name: "Things I stopped paying for", watched: true, source: { views: 2_000_000, platform: "youtube" } });
    expect(parseViralFormats("no json", sources, new Set(), NOW)).toEqual([]);
  });

  it("uses each format in turn and keeps a limited, fresh set", () => {
    const fresh = format("a", { source: { url: "https://x.test/a", title: "", views: 50_000, likes: null, platform: "youtube" } });
    const big = format("b", { source: { url: "https://x.test/b", title: "", views: 900_000, likes: null, platform: "youtube" } });
    const used = format("c", { usedAt: NOW.toISOString() });
    expect(nextFormat([used, fresh, big])!.id).toBe("b");
    expect(nextFormat([used])!.id).toBe("c");
    expect(nextFormat([])).toBeNull();
    const many = Array.from({ length: VIRAL_RULES.keepFormats }, (_, i) => format(`old${i}`, { addedAt: new Date(NOW.getTime() - (i + 1) * DAY).toISOString(), usedAt: i === 0 ? NOW.toISOString() : null }));
    const merged = mergeFormats(many, [format("new")]);
    expect(merged).toHaveLength(VIRAL_RULES.keepFormats);
    expect(merged[0].id).toBe("new");
    expect(merged.some((item) => item.id === "old0")).toBe(false);
    const guide = formatGuide(big);
    expect(guide).toContain("Remake this viral reel closely for Subveris");
    expect(guide).toContain("faceless");
    expect(guide).toContain("Show the total → List the culprits → The fix");
    expect(guide).toContain("Never copy lines");
  });
});

function state(overrides: Partial<AutopilotState> = {}): AutopilotState {
  return {
    now: NOW,
    config: readAutopilotConfig({ enabled: true, postsPerWeek: 0, reels: true, reelsPerWeek: 7, reelChannels: ["instagram"] }),
    modes: { content: "approval", social: "approval", seo: "manual", leads: "approval", influencer: "manual", email: "manual" },
    llm: true, connectedChannels: [], searchConsole: false, youtube: true, influencerQueries: 0, newsletterSetupMissing: [], subscribers: 0, postsToday: {}, recentTopics: [],
    waitingPosts: {}, searchQueries: [], lastNewsletterSentAt: null, newsletterEverSent: false, openNewsletter: null, lastSeoRunAt: null, lastInfluencerRunAt: null,
    followUps: [], newLeads: [], pendingSeoTasks: 0, advice: [], research: false, lastVisibilityAt: null, speech: true, recentReels: [], unrenderedReels: 0, connectedReelChannels: [],
    ...overrides,
  };
}

describe("close remakes from Instagram", () => {
  it("keeps only Instagram videos with many likes, best first, none studied", () => {
    const reel = (id: string, likes: number, isVideo = true) => ({ id, url: `https://www.instagram.com/reel/${id}/`, caption: "", likes, comments: 0, isVideo, postedAt: null });
    expect(pickInstagramReels([reel("a", 9_000), reel("b", 120_000), reel("c", 300_000, false), reel("d", 800), reel("e", 40_000)], new Set(["e"])).map((item) => item.id)).toEqual(["b", "a"]);
  });

  it("asks for the original line by line, its length, tone and a matching voice", () => {
    const prompt = buildViralFormatPrompt([{ id: "ig:1", url: "https://www.instagram.com/reel/1/", title: "x", views: null, likes: 120_000, platform: "instagram", about: "Caption: I added up my apps", video: false }]);
    expect(prompt).toContain("120,000 likes");
    expect(prompt).toContain('"lines"');
    expect(prompt).toContain("Fenrir (excitable)");
    expect(prompt).toContain("faceless");
  });

  it("mirrors the original line for line, at its length, and keeps only a real voice", () => {
    const answer = JSON.stringify({ formats: [{ id: "ig:1", name: "Yearly total reveal", hook: "Shocking total first", beats: ["Total", "Culprits", "Fix"], lines: ["states a shocking yearly total", "names the first app nobody uses", "the twist: a forgotten free trial", "the fix in one tap"], seconds: 28, tone: "fast, half-joking", voice: "Puck", onScreenText: "Big numbers" }, { id: "ig:2", name: "X", hook: "Y", beats: ["a", "b"], voice: "Not a voice" }] });
    const sources = [1, 2].map((n) => ({ id: `ig:${n}`, url: `https://www.instagram.com/reel/${n}/`, title: "", views: null, likes: 120_000, platform: "instagram" as const, about: "", video: false }));
    const [first, second] = parseViralFormats(answer, sources, new Set(), NOW);
    expect(first).toMatchObject({ voice: "Puck", seconds: 28, tone: "fast, half-joking", source: { likes: 120_000, platform: "instagram" } });
    expect(second.voice).toBeNull();
    expect(proofOf(first)).toBe("120k likes");
    const guide = formatGuide(first);
    expect(guide).toContain("1. states a shocking yearly total");
    expect(guide).toContain("about 28 seconds");
    expect(guide).toContain("Narrator: fast, half-joking");
    // The voice is kept on the script, a made-up one is dropped.
    const script = { title: "T", scenes: [{ caption: "a", voice: "b", shot: "dashboard" }, { caption: "c", voice: "d", shot: "usage" }, { caption: "e", voice: "f", shot: "end" }] };
    expect(parseReelScript(JSON.stringify({ ...script, voice: "Puck" }))).toMatchObject({ ok: true, script: { voice: "Puck" } });
    expect((parseReelScript(JSON.stringify({ ...script, voice: "Bob" })) as any).script.voice).toBeUndefined();
  });
});

describe("Autopilot plans the viral formats", () => {
  it("studies viral shorts weekly, before the day's reel", () => {
    const plan = planAutopilot(state({ viral: { checkedAt: null, formats: 0, examplesPending: 0, sourceReady: true, blocker: null } }));
    const kinds = plan.tasks.map((task) => task.kind);
    expect(kinds.indexOf("viral_formats")).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf("viral_formats")).toBeLessThan(kinds.indexOf("reel"));
    expect(plan.tasks.find((task) => task.kind === "viral_formats")).toMatchObject({ aiCalls: 1 });
    const recent = planAutopilot(state({ viral: { checkedAt: new Date(NOW.getTime() - 2 * DAY).toISOString(), formats: 4, examplesPending: 0, sourceReady: true, blocker: null } }));
    expect(recent.tasks.map((task) => task.kind)).not.toContain("viral_formats");
    const example = planAutopilot(state({ viral: { checkedAt: new Date(NOW.getTime() - 2 * DAY).toISOString(), formats: 4, examplesPending: 1, sourceReady: true, blocker: null } }));
    expect(example.tasks.find((task) => task.kind === "viral_formats")!.reason).toContain("1 example video you added");
    const noSource = planAutopilot(state({ viral: { checkedAt: null, formats: 0, examplesPending: 0, sourceReady: false, blocker: "Connect Instagram (Integrations) so the reels can learn from viral Instagram reels." } }));
    expect(noSource.skipped.find((item) => item.kind === "viral_formats")).toMatchObject({ blocker: true, reason: expect.stringContaining("Connect Instagram") });
    expect(planAutopilot(state({ config: readAutopilotConfig({ enabled: true, reels: false }) })).tasks.map((task) => task.kind)).not.toContain("viral_formats");
  });
});

type Call = { url: string };

function setup(options: { watch?: boolean; watchFails?: boolean; hashtagDenied?: boolean; noOembed?: boolean } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const calls: Call[] = [];
  const prompts: string[] = [];
  const watched: string[][] = [];
  const voices: (string | undefined)[] = [];
  const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
  const details: Record<string, any> = {
    v1: { id: "v1", snippet: { title: "I cancelled 9 subscriptions in one day", channelTitle: "Creator A", description: "", publishedAt: "2026-11-01T00:00:00Z" }, statistics: { viewCount: "2400000" }, contentDetails: { duration: "PT38S" } },
    v2: { id: "v2", snippet: { title: "My subscription tracker setup", channelTitle: "Creator B", description: "", publishedAt: "2026-10-01T00:00:00Z" }, statistics: { viewCount: "610000" }, contentDetails: { duration: "PT52S" } },
    v3: { id: "v3", snippet: { title: "Long budgeting video", channelTitle: "C", description: "" }, statistics: { viewCount: "9000000" }, contentDetails: { duration: "PT12M" } },
    v4: { id: "v4", snippet: { title: "Small short", channelTitle: "D", description: "" }, statistics: { viewCount: "3000" }, contentDetails: { duration: "PT20S" } },
  };
  const fetch = async (url: string) => {
    calls.push({ url });
    const plain = decodeURIComponent(url);
    if (plain.includes("/instagram_oembed?")) return !options.noOembed && plain.includes("PIN123") ? json({ author_name: "moneycoach" }) : json({ error: { message: "oEmbed Read not enabled" } }, { status: 400 });
    if (plain.includes("business_discovery.username(moneycoach)") && plain.includes("media.after(")) return json({ business_discovery: { username: "moneycoach", media: { data: [
      { id: "old1", caption: "An older reel you linked", media_type: "VIDEO", like_count: 300, comments_count: 2, permalink: "https://www.instagram.com/reel/OLD77/" },
      { id: "old2", caption: "Older viral reel", media_type: "VIDEO", like_count: 900000, comments_count: 2, permalink: "https://www.instagram.com/reel/OLD88/" },
    ] } } });
    if (plain.includes("business_discovery.username(moneycoach)")) return json({ business_discovery: { username: "moneycoach", followers_count: 350000, media: { paging: { cursors: { after: "CUR1" }, next: "https://graph.facebook.com/next" }, data: [
      { id: "m1", caption: "The one subscription I cancelled first", media_type: "VIDEO", media_product_type: "REELS", like_count: 800, comments_count: 20, permalink: "https://www.instagram.com/reel/PIN123/" },
      { id: "m2", caption: "I spent 2,400 a year on apps without knowing", media_type: "VIDEO", media_product_type: "REELS", like_count: 250000, comments_count: 3100, permalink: "https://www.instagram.com/reel/MC250/" },
      { id: "m3", caption: "Photo dump", media_type: "IMAGE", like_count: 900000, comments_count: 5, permalink: "https://www.instagram.com/p/MC900/" },
      { id: "m4", caption: "tiny", media_type: "VIDEO", like_count: 100, comments_count: 0, permalink: "https://www.instagram.com/reel/MC100/" },
    ] } } });
    if (plain.includes("business_discovery.username(")) return json({ error: { code: 110, message: "Invalid user id" } }, { status: 400 });
    if (url.includes("/ig_hashtag_search")) return options.hashtagDenied ? json({ error: { code: 10, message: "Application does not have permission for this action" } }, { status: 400 }) : json({ data: [{ id: "17841562" }] });
    if (url.includes("/17841562/top_media")) return json({ data: [
      { id: "901", caption: "I added up every app I pay for... #subscriptions", media_type: "VIDEO", media_product_type: "REELS", like_count: 184000, comments_count: 2300, permalink: "https://www.instagram.com/reel/AAA901/", timestamp: "2026-11-30T10:00:00+0000" },
      { id: "902", caption: "Budget with me", media_type: "CAROUSEL_ALBUM", like_count: 400000, comments_count: 10, permalink: "https://www.instagram.com/p/AAA902/" },
      { id: "903", caption: "Small one", media_type: "VIDEO", like_count: 900, comments_count: 1, permalink: "https://www.instagram.com/reel/AAA903/" },
      { id: "904", caption: "POV: the free trial ended", media_type: "VIDEO", like_count: 52000, comments_count: 400, permalink: "https://www.instagram.com/reel/AAA904/" },
    ] });
    if (url.startsWith("https://www.googleapis.com/youtube/v3/search")) return json({ items: ["v1", "v2", "v3", "v4"].map((id) => ({ id: { videoId: id } })) });
    if (url.startsWith("https://www.googleapis.com/youtube/v3/videos")) {
      const ids = decodeURIComponent(new URL(url).searchParams.get("id") ?? "").split(",");
      return json({ items: ids.map((id) => details[id]).filter(Boolean) });
    }
    return json({ error: { message: `no route ${url}` } }, { status: 404 });
  };
  const answer = (prompt: string) => {
    const ids = [...prompt.matchAll(/id (\S+) ·/g)].map((match) => match[1]);
    return JSON.stringify({ formats: ids.map((id, index) => ({ id, name: `Format ${index + 1}`, hook: "Opens on a shocking yearly total", beats: ["Total on screen", "Three culprits", "One fix"], lines: ["states a shocking yearly total", "names the culprits", "the fix"], seconds: 30, tone: "fast and amused", voice: "Puck", onScreenText: "Short lines, big numbers", pacing: "Cut every two seconds", whyItWorks: "People check their own", idea: "What your subscriptions cost per year" })) });
  };
  const llm: any = {
    name: "test",
    generate: async (prompt: string) => { prompts.push(prompt); return prompt.startsWith("You study short vertical videos") ? answer(prompt) : JSON.stringify({ title: "T", description: "D", scenes: [{ caption: "a", voice: "b", shot: "dashboard" }, { caption: "c", voice: "d", shot: "usage" }, { caption: "e", voice: "Try Subveris free at subveris.com.", shot: "end" }] }); },
    speak: async (_text: string, _language: string, voice?: string) => { voices.push(voice); return { pcm: new Uint8Array(48_000), sampleRate: 24_000, model: "tts", inputTokens: 1, outputTokens: 1 }; },
  };
  if (options.watch) llm.watch = async (prompt: string, urls: string[]) => { watched.push(urls); if (options.watchFails) throw new Error("Cannot open that video"); prompts.push(prompt); return answer(prompt); };
  const ctx = {
    db, userId: ADMIN, adminUserIds: [ADMIN], json, configuredSecrets: [], now: () => NOW, sleep: async () => {}, fetch, tokenKey: TOKEN_KEY, llm,
    oauthClients: { google: { clientId: "g", clientSecret: "s" }, instagram: { clientId: "fb", clientSecret: "fs" } }, appOrigin: "https://subveris.com",
    storage: { uploadUrl: async (path: string) => `https://store.test/up/${path}`, publicUrl: (path: string) => `https://store.test/${path}` },
  } as unknown as MarketingContext;
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const res = await handleMarketingRequest(new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  const connectGoogle = async () => tables.marketing_integrations.push({ provider: "google", status: "connected", account_id: "g-1", scopes: ["https://www.googleapis.com/auth/youtube.readonly"], metadata: {}, access_token_encrypted: await encryptToken("g", TOKEN_KEY), refresh_token_encrypted: await encryptToken("r", TOKEN_KEY), token_expires_at: new Date(NOW.getTime() + 3_600_000).toISOString() });
  const connectInstagram = async () => tables.marketing_integrations.push({ provider: "instagram", status: "connected", account_id: "1784", scopes: ["instagram_basic", "instagram_content_publish", "instagram_manage_insights"], metadata: { pageId: "111" }, access_token_encrypted: await encryptToken("i", TOKEN_KEY), refresh_token_encrypted: null, token_expires_at: null });
  return { tables, calls, prompts, watched, voices, call, connectGoogle, connectInstagram };
}

describe("studying viral videos", () => {
  it("finds the most-viewed shorts on YouTube, watches them and saves their formats", async () => {
    const env = setup({ watch: true });
    await env.connectGoogle();
    await env.call("POST", "/marketing/autopilot/config", { viralSource: "youtube" });
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("done");
    expect(res.body.note).toContain('"Format 1" (2.4M views)');
    // Only real shorts with enough views; the AI watched both.
    expect(env.watched[0]).toEqual(["https://www.youtube.com/watch?v=v1", "https://www.youtube.com/watch?v=v2"]);
    const search = env.calls.find((item) => item.url.includes("/search?"))!.url;
    expect(search).toContain("order=viewCount");
    expect(search).toContain("videoDuration=short");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    expect(stored.formats.map((item) => item.id)).toEqual(["v1", "v2"]);
    expect(stored.formats[0]).toMatchObject({ watched: true, source: { views: 2_400_000 } });
    expect(env.tables.marketing_ai_calls.filter((row: any) => row.purpose === "viral_formats")).toHaveLength(1);
    // The page shows them.
    const list = await env.call("GET", "/marketing/reels/formats");
    expect(list.body).toMatchObject({ youtube: true, canWatch: true, next: "v1", viralSource: "youtube", sourceReady: true });
    // A format can be removed.
    expect((await env.call("POST", "/marketing/reels/formats/remove", { id: "v2" })).status).toBe(200);
    expect((await env.call("GET", "/marketing/reels/formats")).body.formats).toHaveLength(1);
  });

  it("works from titles when the AI cannot watch, and uses the founder's note for an Instagram reel", async () => {
    const env = setup({ watch: true, watchFails: true });
    await env.connectGoogle();
    await env.call("POST", "/marketing/autopilot/config", { viralSource: "youtube", reelExamples: ["https://www.instagram.com/reel/DeZRiM5sYNb/ - she shows her yearly subscription total, then cancels three apps on screen", "https://www.instagram.com/reel/NoNote123/"] });
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body.status).toBe("done");
    expect(res.body.note).toContain("from their captions, titles and notes (the AI could not watch them)");
    // A bare Instagram reel link is read through its account, which needs the Instagram connection.
    expect(res.body.note).toContain("Connect Instagram (Integrations) so the reels can learn from the Instagram reels you linked.");
    const prompt = env.prompts.find((item) => item.startsWith("You study short vertical videos"))!;
    expect(prompt).toContain("she shows her yearly subscription total");
    expect(prompt).not.toContain("[video attached]");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    expect(stored.formats.some((item) => item.source.platform === "instagram" && !item.watched)).toBe(true);
    // The examples are not studied twice; the bare reel link stays until its reel is really studied.
    expect(stored.studiedExamples).toHaveLength(1);
  });

  it("writes the next reel in a saved format and moves on to another one after", async () => {
    const env = setup({ watch: true });
    await env.connectGoogle();
    await env.call("POST", "/marketing/autopilot/config", { viralSource: "youtube" });
    await env.call("POST", "/marketing/reels/formats/run");
    await env.call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 0, reels: true, reelsPerWeek: 7, reelChannels: ["instagram"] });
    const run = await env.call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    expect(run.status).toBe(200);
    const reelPrompt = env.prompts.find((item) => item.includes("vertical video (a reel"))!;
    expect(reelPrompt).toContain('Remake this viral reel closely for Subveris ("Format 1", 2.4M views)');
    expect(reelPrompt).toContain("1. states a shocking yearly total");
    const task = env.tables.marketing_autopilot_runs[0].tasks.find((item: any) => item.kind === "reel");
    expect(task.note).toContain('It remakes the viral reel format "Format 1" (2.4M views) in its own words, with the Puck voice (upbeat)');
    expect(env.tables.marketing_reels[0].script.voice).toBe("Puck");
    // The voice-over is spoken in that voice.
    await env.call("POST", "/marketing/jobs/reels/next", {}, { isJob: true, userId: null });
    expect(env.voices.length).toBeGreaterThan(0);
    expect(env.voices.every((voice) => voice === "Puck")).toBe(true);
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    expect(stored.formats.find((item) => item.id === "v1")!.usedAt).toBe(NOW.toISOString());
    expect(nextFormat(stored.formats)!.id).toBe("v2");
  });
});

describe("viral reels from Instagram", () => {
  it("finds the top reels of the week's hashtags and saves their formats from caption and likes", async () => {
    const env = setup({ watch: true });
    await env.connectInstagram();
    const page = await env.call("GET", "/marketing/reels/formats");
    expect(page.body).toMatchObject({ viralSource: "instagram", sourceReady: true, instagram: true });
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body.status).toBe("done");
    expect(res.body.note).toContain("from their captions and notes");
    expect(res.body.note).toContain("(184k likes)");
    // Fewer than 3 viral reels in the sample, so it tries up to 4 hashtags (Instagram allows 30 a week).
    expect(env.calls.filter((item) => item.url.includes("/ig_hashtag_search"))).toHaveLength(4);
    expect(env.calls.some((item) => item.url.includes("youtube"))).toBe(false);
    // No video goes to the AI for Instagram; the caption does.
    expect(env.watched).toHaveLength(0);
    const prompt = env.prompts.find((item) => item.startsWith("You study short vertical videos"))!;
    expect(prompt).toContain("I added up every app I pay for");
    expect(prompt).toContain("184,000 likes");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    // Video reels with enough likes only, best first; the same reel from both hashtags once.
    expect(stored.formats.map((item) => item.source.url)).toEqual(["https://www.instagram.com/reel/AAA901/", "https://www.instagram.com/reel/AAA904/"]);
    expect(stored.formats[0]).toMatchObject({ voice: "Puck", lines: ["states a shocking yearly total", "names the culprits", "the fix"], source: { likes: 184_000, platform: "instagram" } });
  });

  it("says plainly that Meta's approval is needed when the hashtag search is not allowed", async () => {
    const env = setup({ hashtagDenied: true });
    await env.connectInstagram();
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body.status).toBe("skipped");
    expect(res.body.note).toContain("Instagram Public Content Access");
    expect(readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value).problem).toContain("Instagram Public Content Access");
    expect(env.tables.marketing_ai_calls).toHaveLength(0);
  });

  it("asks to connect Instagram when nothing can be searched", async () => {
    const env = setup();
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body).toMatchObject({ status: "skipped", note: expect.stringContaining("Connect Instagram") });
  });
});

import { describeInstagramSearch } from "../supabase/functions/api/marketing-viral";

describe("An empty Instagram week says why", () => {
  const reel = (id: string, likes: number, isVideo = true) => ({ id, url: `https://www.instagram.com/reel/${id}/`, caption: "c", likes, comments: 1, isVideo, timestamp: null } as any);
  it("counts posts, reels, hidden likes and the best like count", () => {
    expect(describeInstagramSearch(["personalfinance", "budgettips"], [reel("a", 1200), reel("b", 0), reel("c", 90000, false)]))
      .toBe("Instagram returned 3 top posts for #personalfinance, #budgettips: 2 reels, 1 with hidden likes, the most-liked reel had 1,200 likes (a viral reel needs 5,000).");
    expect(describeInstagramSearch(["x"], [])).toBe("Instagram returned no posts for #x.");
  });
});

import { buildInstagramDiscoveryPrompt } from "../supabase/functions/api/marketing-creators";
import { cleanViralAccounts, parseAccountLine } from "../supabase/functions/api/marketing-viral";

describe("Instagram accounts to learn from", () => {
  it("reads @names, profile links and reel links, and refuses anything else", async () => {
    expect(parseAccountLine("@Money.Coach")).toEqual({ username: "money.coach" });
    expect(parseAccountLine("https://www.instagram.com/money_coach/?hl=en")).toEqual({ username: "money_coach" });
    expect(parseAccountLine("https://www.instagram.com/reel/DeZRiM5sYNb/?avpt=MW1uN2IwajM0dTJ6OA%3D%3D")).toEqual({ reelUrl: "https://www.instagram.com/reel/DeZRiM5sYNb/" });
    expect(parseAccountLine("https://www.instagram.com/p/ABCDE12/")).toEqual({ reelUrl: "https://www.instagram.com/reel/ABCDE12/" });
    expect(parseAccountLine("not a name!")).toBeNull();
    expect(cleanViralAccounts(["@a", "A", "https://www.instagram.com/reel/XYZ12/"])).toEqual(["@a", "https://www.instagram.com/reel/XYZ12/"]);
    const env = setup();
    const bad = await env.call("POST", "/marketing/autopilot/config", { viralAccounts: ["@ok", "https://example.com/x"] });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain("Not an Instagram account or reel link");
  });

  it("studies the linked reel whatever its likes and the accounts' most-liked reels, before hashtags", async () => {
    const env = setup();
    await env.connectInstagram();
    const saved = await env.call("POST", "/marketing/autopilot/config", { viralAccounts: ["https://www.instagram.com/reel/PIN123/?avpt=x", "@PersonalAcct"] });
    expect(saved.status).toBe(200);
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body.status).toBe("done");
    expect(res.body.note).toContain("Read @moneycoach: 3 reels, the most-liked with 250,000 likes.");
    expect(res.body.note).toContain("Not readable (not a business or creator account, or the name is wrong): @personalacct.");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    // The linked reel first (800 likes), then the viral one; the photo and the tiny reel are left out; one hashtag reel fills the third place.
    expect(stored.formats.map((item) => item.source.url)).toEqual(["https://www.instagram.com/reel/PIN123/", "https://www.instagram.com/reel/MC250/", "https://www.instagram.com/reel/AAA901/"]);
    expect(stored.linkOwners).toEqual({ "https://www.instagram.com/reel/PIN123/": "moneycoach" });
    const prompt = env.prompts.find((item) => item.startsWith("You study short vertical videos"))!;
    expect(prompt).toContain("By @moneycoach.");
    // Hashtags only until enough reels are found: one search filled the last place.
    expect(env.calls.filter((item) => item.url.includes("/ig_hashtag_search"))).toHaveLength(1);
  });

  it("reads an Instagram reel link in the example box through its account, not as a video it cannot watch", async () => {
    const env = setup();
    await env.connectInstagram();
    await env.call("POST", "/marketing/autopilot/config", { reelExamples: ["https://www.instagram.com/reel/PIN123/"] });
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body.status).toBe("done");
    expect(res.body.note).not.toContain("cannot be watched");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    expect(stored.formats[0].source.url).toBe("https://www.instagram.com/reel/PIN123/");
  });

  it("finds who posted a reel link with a web search when Meta does not say, and uses it only once Meta confirms the reel", async () => {
    const env = setup({ noOembed: true });
    await env.connectInstagram();
    await env.call("POST", "/marketing/autopilot/config", { viralAccounts: ["https://www.instagram.com/reel/PIN123/"] });
    const searchWeb = async (query: string) => {
      expect(query).toBe("instagram.com/reel/PIN123");
      return [{ url: "https://www.instagram.com/reel/PIN123/", title: "Money Coach (@moneycoach) • Instagram reel", content: "The one subscription I cancelled first" }];
    };
    const res = await env.call("POST", "/marketing/reels/formats/run", undefined, { searchWeb } as any);
    expect(res.body.status).toBe("done");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    expect(stored.formats[0].source.url).toBe("https://www.instagram.com/reel/PIN123/");
    expect(stored.linkOwners).toEqual({ "https://www.instagram.com/reel/PIN123/": "moneycoach" });
  });

  it("finds a reel link among the posts of an account in the list when Meta does not say who posted it", async () => {
    const env = setup({ noOembed: true });
    await env.connectInstagram();
    await env.call("POST", "/marketing/autopilot/config", { viralAccounts: ["@moneycoach"], reelExamples: ["https://www.instagram.com/reel/PIN123/"] });
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body.note).not.toContain("Meta did not say");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    expect(stored.formats[0].source.url).toBe("https://www.instagram.com/reel/PIN123/");
    expect(stored.linkOwners).toEqual({ "https://www.instagram.com/reel/PIN123/": "moneycoach" });
    // Not among the account's posts: said plainly, with the account it looked at.
    await env.call("POST", "/marketing/autopilot/config", { reelExamples: ["https://www.instagram.com/reel/GONE42/"] });
    const other = await env.call("POST", "/marketing/reels/formats/run");
    expect(other.body.note).toContain("it is not among the latest 50 posts of @moneycoach");
  });

  it("looks further back in the account for a linked reel older than its latest posts", async () => {
    const env = setup({ noOembed: true });
    await env.connectInstagram();
    await env.call("POST", "/marketing/autopilot/config", { viralAccounts: ["@moneycoach", "https://www.instagram.com/reel/OLD77/"] });
    // The founder said who posted it.
    env.tables.marketing_config.push({ key: "reels", value: { formats: [], linkOwners: { "https://www.instagram.com/reel/OLD77/": "moneycoach" } } });
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body.status).toBe("done");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    expect(stored.formats[0].source.url).toBe("https://www.instagram.com/reel/OLD77/");
    // Only the linked reel is kept from the older page, not its other reels.
    expect(stored.formats.map((item) => item.source.url)).not.toContain("https://www.instagram.com/reel/OLD88/");
    expect(env.calls.filter((item) => decodeURIComponent(item.url).includes("media.after(CUR1)"))).toHaveLength(1);
  });

  it("refuses a guessed account whose posts do not include the reel", async () => {
    const env = setup({ noOembed: true });
    await env.connectInstagram();
    await env.call("POST", "/marketing/autopilot/config", { viralAccounts: ["https://www.instagram.com/reel/GHOST77/"] });
    const searchWeb = async () => [{ url: "https://www.instagram.com/reel/GHOST77/", title: "moneycoach on Instagram: hi", content: "" }];
    const res = await env.call("POST", "/marketing/reels/formats/run", undefined, { searchWeb } as any);
    expect(res.body.note).toContain("it is not among the latest posts of @moneycoach: add the right account's @username");
    const stored = readStoredReels(env.tables.marketing_config.find((row: any) => row.key === "reels").value);
    expect(stored.linkOwners).toEqual({});
  });

  it("asks for the @username when Meta does not say who posted a reel link", async () => {
    const env = setup({ noOembed: true });
    await env.connectInstagram();
    await env.call("POST", "/marketing/autopilot/config", { viralAccounts: ["https://www.instagram.com/reel/OTHER99/"] });
    const res = await env.call("POST", "/marketing/reels/formats/run");
    expect(res.body.note).toContain("Meta did not say which account posted https://www.instagram.com/reel/OTHER99/: add that account's @username");
    // A second run tries the link again: it is not crossed off while its reel was never studied.
    await env.call("POST", "/marketing/autopilot/config", { viralAccounts: [], reelExamples: ["https://www.instagram.com/reel/OTHER99/"] });
    await env.call("POST", "/marketing/reels/formats/run");
    const again = await env.call("POST", "/marketing/reels/formats/run");
    expect(again.body.note).toContain("Meta did not say which account posted https://www.instagram.com/reel/OTHER99/");
  });

  it("gives the creator search the accounts as examples, never as answers", () => {
    const prompt = buildInstagramDiscoveryPrompt("save money", "BE", "nl", { min: 10_000, max: 500_000 }, ["moneycoach", "bad name!"]);
    expect(prompt).toContain("Creators like these are a good fit (examples of the style and audience; do not list them themselves): @moneycoach.");
    expect(buildInstagramDiscoveryPrompt("save money", null)).not.toContain("Creators like these");
  });
});
