import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { encryptToken } from "../supabase/functions/api/marketing-crypto";
import { GOOGLE_SCOPES } from "../supabase/functions/api/marketing-connections";
import { extractPageMeta, parseInfluencerConfig, pickSeoSuggestions, seoKey } from "../supabase/functions/api/marketing-agents";
import {
  createMarketingUnsubscribeToken,
  splitSubject,
  suppressionFromResendEvent,
  verifyMarketingUnsubscribeToken,
  verifyResendWebhook,
  sendOne,
} from "../supabase/functions/api/marketing-email";
import { createUnsubscribeToken, verifyUnsubscribeToken } from "../shared/unsubscribe-token.js";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const USER_A = "bbbbbbbb-0000-4000-8000-00000000000a";
const USER_B = "bbbbbbbb-0000-4000-8000-00000000000b";
const USER_C = "bbbbbbbb-0000-4000-8000-00000000000c";
const TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");
const UNSUB_SECRET = "unsubscribe-secret-that-is-long-enough-123";
const WEBHOOK_SECRET = `whsec_${Buffer.alloc(24, 7).toString("base64")}`;
const ALL_GOOGLE_SCOPES = [GOOGLE_SCOPES.searchConsole, GOOGLE_SCOPES.analytics, GOOGLE_SCOPES.youtube];

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json", ...(init?.headers as any) } });
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function setup(options: { routes?: [RegExp, Handler][]; ctx?: Partial<MarketingContext>; google?: boolean; emails?: Record<string, string> } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const route = (options.routes ?? []).find(([pattern]) => pattern.test(url));
    if (!route) return jsonResponse({ error: { message: `no route for ${url}` } }, 404);
    return route[1](url, init);
  };
  const emails: Record<string, string> = { [ADMIN]: "founder@subveris.example", ...options.emails };
  const ctx: MarketingContext = {
    db,
    userId: ADMIN,
    adminUserIds: [ADMIN],
    json,
    llm: null,
    configuredSecrets: [],
    now: () => new Date(),
    sleep: async () => {},
    fetch,
    tokenKey: TOKEN_KEY,
    oauthClients: { google: { clientId: "g", clientSecret: "s" } },
    appOrigin: "https://subveris.com",
    email: { apiKey: "re_test", from: "Alexi from Subveris <hello@subveris.example>", replyTo: "founder@subveris.example", senderAddress: "Teststraat, Gent, Belgium" },
    unsubscribeSecret: UNSUB_SECRET,
    apiBaseUrl: "https://project.supabase.co/functions/v1/api",
    getUserEmail: async (id) => emails[id] ?? null,
    resendWebhookSecret: WEBHOOK_SECRET,
    ...options.ctx,
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}, headers: Record<string, string> = { "Content-Type": "application/json" }, rawBody?: string) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers, body: rawBody ?? (body === undefined ? undefined : JSON.stringify(body)), redirect: "manual" });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null, headers: res!.headers };
  };
  return { ctx, tables, call, calls };
}

async function connectGoogle(tables: Record<string, any[]>, scopes = ALL_GOOGLE_SCOPES) {
  tables.marketing_integrations.push({
    provider: "google",
    status: "connected",
    account_label: "me@subveris.example",
    scopes: ["openid", ...scopes],
    access_token_encrypted: await encryptToken("google-access", TOKEN_KEY),
    refresh_token_encrypted: await encryptToken("google-refresh", TOKEN_KEY),
    token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
    metadata: {},
  });
}

const gscRow = (query: string, page: string, impressions: number, position: number, ctr = 0.01) => ({ keys: [query, page], clicks: Math.round(impressions * ctr), impressions, ctr, position });
const gscRoutes = (rows: any[]): [RegExp, Handler][] => [
  [/webmasters\/v3\/sites$/, () => jsonResponse({ siteEntry: [{ siteUrl: "sc-domain:subveris.com", permissionLevel: "siteOwner" }] })],
  [/searchAnalytics\/query/, () => jsonResponse({ rows })],
];

// ---------------------------------------------------------------------------
// SEO agent
// ---------------------------------------------------------------------------

describe("SEO agent", () => {
  it("is skipped, and says why, while Google is not connected", async () => {
    const { call, tables } = setup();
    const result = await call("POST", "/marketing/agents/run", { agent: "seo" });
    expect(result.status).toBe(200);
    expect(result.body.run.status).toBe("skipped");
    expect(result.body.run.summary.reason).toMatch(/Connect Google/);
    expect(tables.marketing_agent_runs).toHaveLength(1);
    expect(tables.marketing_actions).toHaveLength(0);
  });

  it("queues one suggestion per page with the page's current title and an AI rewrite, and never repeats it", async () => {
    const prompts: string[] = [];
    const { call, tables, calls } = setup({
      routes: [
        ...gscRoutes([
          gscRow("cancel netflix belgium", "https://subveris.com/cancel/netflix", 400, 7.2),
          gscRow("netflix opzeggen", "https://subveris.com/cancel/netflix", 300, 9.0),
          gscRow("subscription tracker", "https://subveris.com/", 200, 2.1, 0.005),
          gscRow("too small", "https://subveris.com/x", 10, 5),
          gscRow("far away", "https://subveris.com/y", 500, 45),
        ]),
        [/^https:\/\/subveris\.com\/cancel\/netflix$/, () => new Response('<html><head><title>Cancel Netflix &amp; more | Subveris</title><meta name="description" content="Steps to cancel."></head><body><h1>Cancel Netflix</h1></body></html>', { headers: { "Content-Type": "text/html" } })],
        [/^https:\/\/subveris\.com\/$/, () => new Response("<title>Subveris</title>", { headers: { "Content-Type": "text/html" } })],
      ],
      ctx: { llm: { name: "test", generate: async (prompt) => { prompts.push(prompt); return "Title: New title\nDescription: New description\nAdd to the page:\n- A\n- B"; } } },
    });
    await connectGoogle(tables);
    const first = await call("POST", "/marketing/agents/run", { agent: "seo" });
    expect(first.body.run.status).toBe("ok");
    expect(first.body.run.summary).toMatchObject({ opportunities: 3, created: 2, aiDrafts: 2, alreadyQueued: 0 });
    expect(tables.marketing_actions).toHaveLength(2);
    const netflix = tables.marketing_actions.find((row) => row.metadata.page.endsWith("/cancel/netflix"))!;
    expect(netflix).toMatchObject({ agent: "seo", action_type: "seo_task", status: "pending", execution: "by_hand", ai_generated: true, dedupe_key: seoKey("https://subveris.com/cancel/netflix", "cancel netflix belgium") });
    expect(netflix.body).toContain("Title: Cancel Netflix & more | Subveris");
    expect(netflix.body).toContain("Suggested (AI draft, check before using)");
    expect(prompts[0]).toContain('Current title: Cancel Netflix & more | Subveris');
    expect(calls.filter((item) => item.url.startsWith("https://subveris.com/"))).toHaveLength(2);

    // The next run skips what is queued; the second Netflix query is new and gets its own item.
    const second = await call("POST", "/marketing/agents/run", { agent: "seo" });
    expect(second.body.run.summary).toMatchObject({ alreadyQueued: 2, created: 1 });
    const third = await call("POST", "/marketing/agents/run", { agent: "seo" });
    expect(third.body.run.summary).toMatchObject({ alreadyQueued: 3, created: 0 });
  });

  it("never fetches pages on other hosts", async () => {
    const { call, tables, calls } = setup({ routes: gscRoutes([gscRow("x y", "https://evil.example/page", 100, 6)]) });
    await connectGoogle(tables);
    const result = await call("POST", "/marketing/agents/run", { agent: "seo" });
    expect(result.body.run.summary.created).toBe(1);
    expect(calls.some((item) => item.url.includes("evil.example"))).toBe(false);
  });

  it("keeps to the daily limit and skips scheduled runs in manual mode", async () => {
    const rows = Array.from({ length: 8 }, (_, index) => gscRow(`query ${index}`, `https://subveris.com/p${index}`, 100 + index, 6));
    const { call, tables } = setup({ routes: gscRoutes(rows) });
    await connectGoogle(tables);
    tables.marketing_settings.find((row) => row.agent === "seo")!.daily_limit = 3;
    expect((await call("POST", "/marketing/agents/run", { agent: "seo" })).body.run.summary.created).toBe(3);
    const again = await call("POST", "/marketing/agents/run", { agent: "seo" });
    expect(again.body.run.status).toBe("skipped");
    expect(again.body.run.summary.reason).toMatch(/daily limit/);

    tables.marketing_settings.find((row) => row.agent === "seo")!.mode = "manual";
    const job = await call("POST", "/marketing/jobs/agents", {}, { isJob: true, userId: null });
    expect(job.status).toBe(200);
    expect(job.body.results.find((item: any) => item.agent === "seo").summary.reason).toMatch(/Manual mode/);
  });

  it("records a failed run with Google's reason", async () => {
    const { call, tables } = setup({ routes: [[/webmasters\/v3\/sites$/, () => jsonResponse({ error: { message: "quota" } }, 403)]] });
    await connectGoogle(tables);
    const result = await call("POST", "/marketing/agents/run", { agent: "seo" });
    expect(result.body.run.status).toBe("failed");
    expect(tables.marketing_agent_runs[0].status).toBe("failed");
  });

  it("picks suggestions by rule, one per page", () => {
    const rows = [
      { query: "a", page: "https://subveris.com/p", clicks: 1, impressions: 200, ctr: 0.005, position: 8 },
      { query: "b", page: "https://subveris.com/p/", clicks: 1, impressions: 100, ctr: 0.01, position: 8 },
    ];
    const { picked, found } = pickSeoSuggestions(rows, new Set(), 5);
    expect(found).toBe(2);
    expect(picked.map((item) => item.query)).toEqual(["a"]);
    expect(extractPageMeta('<meta content="Desc &quot;x&quot;" name="description"><title> T </title>')).toEqual({ title: "T", description: 'Desc "x"', h1: null });
  });
});

// ---------------------------------------------------------------------------
// Influencer agent and the creator program
// ---------------------------------------------------------------------------

const channel = (id: string, subscribers: number | null, country = "BE", description = `Budgeting and saving money, every week. About ${id}`) => ({
  id,
  snippet: { title: `Channel ${id}`, customUrl: `@${id}`, country, description },
  statistics: subscribers === null ? { hiddenSubscriberCount: true } : { subscriberCount: String(subscribers), videoCount: "40" },
});
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
const video = (channelId: string, title: string, days = 5) => ({ id: { videoId: `${channelId}-${title.length}` }, snippet: { channelId, title, publishedAt: daysAgo(days) } });
// Views, language and description per video, as videos.list returns them.
const videoStats = (overrides: Record<string, { views?: number; language?: string; description?: string }> = {}) => (url: string) => {
  const ids = decodeURIComponent(new URL(url).searchParams.get("id") ?? "").split(",").filter(Boolean);
  return jsonResponse({ items: ids.map((id) => {
    const channelId = id.split("-")[0];
    const extra = overrides[channelId] ?? {};
    return { id, snippet: { channelId, defaultAudioLanguage: extra.language ?? "en", description: extra.description ?? "" }, statistics: { viewCount: String(extra.views ?? 8000) } };
  }) });
};

describe("influencer agent", () => {
  it("validates its options", () => {
    expect(parseInfluencerConfig({ queries: ["a", "b", "c", "d", "e", "f"] }).ok).toBe(false);
    expect(parseInfluencerConfig({ queries: ["a"], region: "Belgium" }).ok).toBe(false);
    expect(parseInfluencerConfig({ queries: ["a"], minSubscribers: 5000, maxSubscribers: 1000 }).ok).toBe(false);
    expect(parseInfluencerConfig({ queries: "budget tips\nbudget tips\n geld besparen ", region: "be" })).toEqual({ ok: true, value: { queries: ["budget tips", "geld besparen"], region: "BE", minSubscribers: 10000, maxSubscribers: 1000000, minAvgViews: 5000, language: "en", platforms: "both", minAvgLikes: 100 } });
    expect(parseInfluencerConfig({ queries: ["a"], platforms: "Instagram" })).toMatchObject({ ok: true, value: { platforms: "instagram" } });
    expect(parseInfluencerConfig({ queries: ["a"], platforms: "tiktok" }).ok).toBe(false);
    expect(parseInfluencerConfig({ queries: ["a"], language: "NL", minAvgViews: "20000" })).toMatchObject({ ok: true, value: { language: "nl", minAvgViews: 20000 } });
    expect(parseInfluencerConfig({ queries: ["a"], language: "klingon" }).ok).toBe(false);
    expect(parseInfluencerConfig({ queries: ["a"], minAvgViews: -1 }).ok).toBe(false);
  });

  it("only adds active creators whose own videos fit Subveris, in range, once", async () => {
    const { call, tables, calls } = setup({
      routes: [
        [/youtube\/v3\/search/, () => jsonResponse({ items: [
          video("c1", "I cancelled 6 subscriptions and saved 40 euros"),
          video("c2", "Budget tips"),
          video("c3", "Budget tips"),
          video("c4", "Best AI tools for students: ChatGPT vs Claude"),
          video("c5", "Budgeting app review"),
          video("c6", "Minecraft gameplay part 12"),
          video("c7", "Saving money on streaming", 200),
          video("c8", "How I save money on subscriptions"),
          video("c9", "Cómo ahorrar dinero en suscripciones"),
        ] })],
        [/youtube\/v3\/videos/, videoStats({ c8: { views: 300 }, c9: { language: "es" } })],
        [/youtube\/v3\/channels/, () => jsonResponse({ items: [
          channel("c1", 12000), channel("c2", 500), channel("c3", null), channel("c4", 80000, "NL", "AI apps and productivity tools reviewed"), channel("c5", 30000),
          channel("c6", 40000, "BE", "Gaming every day: Minecraft, Fortnite and Roblox"), channel("c7", 20000),
          channel("c8", 30000), channel("c9", 30000, "ES", "Finanzas personales y suscripciones"),
        ] })],
      ],
    });
    await connectGoogle(tables);
    tables.marketing_leads.push({ id: "00000000-0000-4000-8000-0000000000ff", name: "Known", website: "https://www.youtube.com/channel/c5", status: "new" });

    // Without topics of its own, it searches the default topics that fit Subveris.
    const first = await call("POST", "/marketing/agents/run", { agent: "influencer" });
    expect(first.body.run.status).toBe("ok");
    const searches = calls.filter((item) => item.url.includes("/search?"));
    expect(searches.length).toBeGreaterThan(0);
    const url = new URL(searches[0].url);
    expect(url.searchParams.get("type")).toBe("video");
    expect(new Date(url.searchParams.get("publishedAfter")!).getTime()).toBeLessThan(Date.now() - 59 * 86_400_000);
    expect(url.searchParams.get("relevanceLanguage")).toBe("en");
    expect(first.body.run.summary.youtube).toMatchObject({ created: 2, outOfRange: 2, alreadyLeads: 1, inactive: 1, offTopic: 1, lowViews: 1, otherLanguage: 1 });
    const leads = tables.marketing_leads.filter((row) => row.source === "youtube_api");
    expect(leads.map((row) => row.youtube_channel_id).sort()).toEqual(["c1", "c4"]);
    const c4 = leads.find((row) => row.youtube_channel_id === "c4")!;
    expect(c4).toMatchObject({ kind: "creator", platform: "youtube", email: null, lawful_basis: "legitimate_interest", status: "new" });
    expect(c4.topics).toEqual(expect.arrayContaining(["ai tools", "chatgpt"]));
    expect(c4.notes).toMatch(/Fits because their own videos and description mention/);
    expect(c4.notes).toMatch(/Best AI tools for students/);
    expect(c4.notes).toMatch(/About 8,000 views per recent video/);
    expect(c4.score_reasons.join(" ")).toMatch(/views per recent video: \+10/);
    expect(c4.notes).toMatch(/No business email in their channel or video descriptions/);

    const saved = await call("POST", "/marketing/agents/config", { agent: "influencer", queries: ["budget tips"], region: "BE" });
    expect(saved.status).toBe(200);
    const rerun = await call("POST", "/marketing/agents/run", { agent: "influencer" });
    expect(rerun.body.run.summary.created).toBe(0);
    expect(calls.filter((item) => item.url.includes("/search?")).pop()!.url).toContain("regionCode=BE");
  });

  it("drops creators the AI judges unfit, and keeps the rules' pick when the AI is off", async () => {
    const routes: any = [
      [/youtube\/v3\/search/, () => jsonResponse({ items: [video("a1", "Save money on subscriptions"), video("a2", "Budget tips for 2027")] })],
      [/youtube\/v3\/videos/, videoStats({ a1: { description: "Business inquiries: sam@savvy.example" } })],
      [/youtube\/v3\/channels/, () => jsonResponse({ items: [channel("a1", 15000), channel("a2", 25000)] })],
    ];
    const prompts: string[] = [];
    const llm = { name: "test", generate: async (prompt: string) => {
      prompts.push(prompt);
      return prompt.startsWith("You choose creators")
        ? JSON.stringify({ verdicts: [{ id: "a1", fit: "yes", why: "Videos about cutting subscriptions." }, { id: "a2", fit: "no", why: "Sells a trading course." }] })
        : "Hi Sam, I liked your video about cutting subscriptions. Would you like to try Subveris?";
    } };
    const { call, tables } = setup({ routes, ctx: { llm } as any });
    await connectGoogle(tables);
    await call("POST", "/marketing/agents/config", { agent: "influencer", queries: ["budget tips"] });
    const run = await call("POST", "/marketing/agents/run", { agent: "influencer" });
    expect(run.body.run.summary.youtube).toMatchObject({ created: 1, aiRejected: 1, aiChecked: true });
    const lead = tables.marketing_leads.find((row) => row.source === "youtube_api")!;
    expect(lead.youtube_channel_id).toBe("a1");
    expect(lead.notes).toMatch(/AI check: yes, Videos about cutting subscriptions/);
    // The email under their videos is used, and the first email waits in Approvals right away, in English.
    expect(lead.email).toBe("sam@savvy.example");
    expect(prompts[0]).toContain("do not make their videos or posts in English");
    expect(run.body.run.summary.drafts).toMatchObject({ written: 1, waiting: 1, sent: 0 });
    const draft = tables.marketing_actions.find((row) => row.lead_id === lead.id)!;
    expect(draft).toMatchObject({ action_type: "outreach_message", status: "pending", platform: "email" });
    expect(prompts.find((prompt) => !prompt.startsWith("You choose creators"))).toMatch(/English/);
  });

  it("looks again at saved creators: sets aside those who stopped or post about something else", async () => {
    const { call, tables, calls } = setup({
      routes: [
        [/youtube\/v3\/videos/, (url: string) => jsonResponse({ items: decodeURIComponent(new URL(url).searchParams.get("id") ?? "").split(",").map((id) => ({ id, snippet: { defaultAudioLanguage: "en" }, statistics: { viewCount: id === "vr4" ? "150" : "12000" } })) })],
        [/youtube\/v3\/channels/, () => jsonResponse({ items: ["r1", "r2", "r3", "r4"].map((id) => ({ id, snippet: { description: id === "r3" ? "Daily gaming streams" : "Money and budgeting" }, statistics: { subscriberCount: "9000", videoCount: "50" }, contentDetails: { relatedPlaylists: { uploads: `UU${id}` } } })) })],
        [/playlistId=UUr1/, () => jsonResponse({ items: [{ snippet: { title: "Cancel these 5 subscriptions" }, contentDetails: { videoId: "vr1", videoPublishedAt: daysAgo(3) } }] })],
        [/playlistId=UUr2/, () => jsonResponse({ items: [{ snippet: { title: "Budget tips" }, contentDetails: { videoId: "vr2", videoPublishedAt: daysAgo(400) } }] })],
        [/playlistId=UUr3/, () => jsonResponse({ items: [{ snippet: { title: "Fortnite ranked gameplay" }, contentDetails: { videoId: "vr3", videoPublishedAt: daysAgo(1) } }] })],
        [/playlistId=UUr4/, () => jsonResponse({ items: [{ snippet: { title: "My budgeting app setup" }, contentDetails: { videoId: "vr4", videoPublishedAt: daysAgo(2) } }] })],
      ],
    });
    await connectGoogle(tables);
    const lead = (id: string, extra: Record<string, unknown> = {}) => ({ id: `00000000-0000-4000-8000-00000000${id}`, name: id, kind: "creator", source: "youtube_api", status: "new", youtube_channel_id: id.startsWith("c") ? `r${id.slice(1)}` : id, notes: "Found by the influencer agent.", ...extra });
    tables.marketing_leads.push(lead("c001"), lead("c002"), lead("c003"), lead("c004", { status: "contacted", youtube_channel_id: "r9" }), lead("c005", { youtube_channel_id: "r8", notes: "Fits because ... About 9,000 views per recent video." }), lead("c006", { youtube_channel_id: "r4" }));
    tables.marketing_leads[0].youtube_channel_id = "r1";
    tables.marketing_leads[1].youtube_channel_id = "r2";
    tables.marketing_leads[2].youtube_channel_id = "r3";

    const result = await call("POST", "/marketing/creators/recheck");
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ checked: 4, kept: 1, setAside: 3, failed: null });
    const byName = (name: string) => tables.marketing_leads.find((row) => row.name === name)!;
    expect(byName("c001")).toMatchObject({ status: "new" });
    expect(byName("c001").notes).toMatch(/^Checked again \(views and language\): .*still fits/);
    expect(byName("c002")).toMatchObject({ status: "lost" });
    expect(byName("c002").notes).toMatch(/set aside: no new video since/);
    expect(byName("c003")).toMatchObject({ status: "lost" });
    expect(byName("c003").notes).toMatch(/about something else \(Fortnite ranked gameplay\)/);
    expect(byName("c006")).toMatchObject({ status: "lost" });
    expect(byName("c006").notes).toMatch(/too few views \(about 150 per recent video, the minimum is 5,000\)/);
    expect(byName("c001").notes).toMatch(/about 12,000 views per recent video/);
    // Contacted and already-checked creators are left alone, and nobody is checked twice.
    expect(byName("c004").status).toBe("contacted");
    expect(calls.filter((item) => item.url.includes("/channels?"))[0].url).not.toContain("r9");
    expect((await call("POST", "/marketing/creators/recheck")).body.checked).toBe(0);
  });

  it("only invites creators who answered, and links their application", async () => {
    const { call, tables } = setup();
    tables.marketing_leads.push({ id: "00000000-0000-4000-8000-0000000000a1", name: "Sam Creator", kind: "creator", email: "sam@creator.example", status: "contacted", platform: "youtube" });
    tables.affiliates.push({ id: "00000000-0000-4000-8000-0000000000b1", creator_name: "Sam", platform: "YouTube", status: "pending", applied_at: new Date().toISOString() });
    expect((await call("POST", "/marketing/leads/invite-affiliate", { leadId: "00000000-0000-4000-8000-0000000000a1" })).status).toBe(409);
    tables.marketing_leads[0].status = "replied";
    const invite = await call("POST", "/marketing/leads/invite-affiliate", { leadId: "00000000-0000-4000-8000-0000000000a1" });
    expect(invite.status).toBe(201);
    expect(invite.body.action).toMatchObject({ agent: "influencer", actionType: "outreach_message", platform: "email", status: "pending" });
    expect(invite.body.draft).toContain("https://subveris.com/affiliate");
    expect(invite.body.draft).toMatch(/^Subject: /);

    const linked = await call("POST", "/marketing/leads/link-affiliate", { leadId: "00000000-0000-4000-8000-0000000000a1", affiliateId: "00000000-0000-4000-8000-0000000000b1" });
    expect(linked.body.lead.affiliateId).toBe("00000000-0000-4000-8000-0000000000b1");
    tables.marketing_leads.push({ id: "00000000-0000-4000-8000-0000000000a2", name: "Other", status: "new" });
    expect((await call("POST", "/marketing/leads/link-affiliate", { leadId: "00000000-0000-4000-8000-0000000000a2", affiliateId: "00000000-0000-4000-8000-0000000000b1" })).status).toBe(409);
    const list = await call("GET", "/marketing/leads");
    expect(list.body.leads.find((lead: any) => lead.id === "00000000-0000-4000-8000-0000000000a1").affiliateStatus).toBe("pending");
    const affiliates = await call("GET", "/marketing/affiliates");
    expect(affiliates.body.affiliates[0].leadId).toBe("00000000-0000-4000-8000-0000000000a1");
  });

  it("runs only for the job key", async () => {
    const { call } = setup();
    expect((await call("POST", "/marketing/jobs/agents", {}, { userId: null })).status).toBe(403);
    expect((await call("POST", "/marketing/jobs/agents", {}, { userId: null, isJob: true })).body.results).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Email: tokens and webhooks
// ---------------------------------------------------------------------------

describe("unsubscribe tokens and webhook signatures", () => {
  it("round-trips, rejects tampering, expiry and account tokens", async () => {
    const token = await createMarketingUnsubscribeToken("Person@Example.com", UNSUB_SECRET);
    expect(await verifyMarketingUnsubscribeToken(token, UNSUB_SECRET)).toBe("person@example.com");
    expect(await verifyMarketingUnsubscribeToken(token, `${UNSUB_SECRET}x`)).toBeNull();
    const [payload, signature] = token.split(".");
    expect(await verifyMarketingUnsubscribeToken(`${payload}x.${signature}`, UNSUB_SECRET)).toBeNull();
    expect(await verifyMarketingUnsubscribeToken(token, UNSUB_SECRET, Math.floor(Date.now() / 1000) + 400 * 86400)).toBeNull();
    // Account tokens and marketing tokens do not open each other's doors.
    const accountToken = await createUnsubscribeToken(USER_A, "email_notifications", UNSUB_SECRET);
    expect(await verifyMarketingUnsubscribeToken(accountToken, UNSUB_SECRET)).toBeNull();
    expect(await verifyUnsubscribeToken(token, UNSUB_SECRET)).toBeNull();
    await expect(createMarketingUnsubscribeToken("a@b.co", "short")).rejects.toThrow(/32 bytes/);
  });

  it("checks Svix signatures and their age", async () => {
    const body = JSON.stringify({ type: "email.bounced" });
    const now = Math.floor(Date.now() / 1000);
    const signature = `v1,${createHmac("sha256", Buffer.from(WEBHOOK_SECRET.slice(6), "base64")).update(`msg_1.${now}.${body}`).digest("base64")}`;
    expect(await verifyResendWebhook({ body, id: "msg_1", timestamp: String(now), signature: `v1,bad ${signature}`, secret: WEBHOOK_SECRET })).toBe(true);
    expect(await verifyResendWebhook({ body: `${body} `, id: "msg_1", timestamp: String(now), signature, secret: WEBHOOK_SECRET })).toBe(false);
    expect(await verifyResendWebhook({ body, id: "msg_1", timestamp: String(now - 600), signature, secret: WEBHOOK_SECRET })).toBe(false);
    expect(suppressionFromResendEvent({ type: "email.bounced", data: { to: ["X <x@y.com>"], bounce: { type: "Permanent" } } })).toEqual({ emails: ["x@y.com"], reason: "bounced" });
    expect(suppressionFromResendEvent({ type: "email.bounced", data: { to: ["x@y.com"], bounce: { type: "Transient" } } })).toBeNull();
    expect(suppressionFromResendEvent({ type: "email.delivered", data: { to: ["x@y.com"] } })).toBeNull();
    expect(splitSubject("Subject: Hi there\n\nBody text", "Fallback")).toEqual({ subject: "Hi there", text: "Body text" });
    expect(splitSubject("Just text", "Fallback")).toEqual({ subject: "Fallback", text: "Just text" });
    for (const body of ["Subject line: Hi\n\nBody", "**Subject:** Hi\n\nBody", "Onderwerp: Hi\nBody", "**Subject line:** Hi\n\nBody"]) {
      expect(splitSubject(body, "F")).toEqual({ subject: "Hi", text: "Body" });
    }
    expect(splitSubject("Subjective view\n\nBody", "F").subject).toBe("F");
  });
});

// ---------------------------------------------------------------------------
// Email: outreach
// ---------------------------------------------------------------------------

const LEAD_ID = "00000000-0000-4000-8000-0000000000c1";
const resendRoutes = (sent: any[], status = 200): [RegExp, Handler][] => [
  [/api\.resend\.com\/emails$/, (_url, init) => {
    sent.push({ body: JSON.parse(String(init!.body)), headers: init!.headers });
    return status === 200 ? jsonResponse({ id: `re_${sent.length}` }) : jsonResponse({ message: "domain not verified" }, status);
  }],
  [/api\.resend\.com\/emails\/batch$/, (_url, init) => {
    const list = JSON.parse(String(init!.body));
    sent.push(...list.map((body: any) => ({ body, batch: true })));
    return status === 200 ? jsonResponse({ data: list.map((_: any, index: number) => ({ id: `re_b${index}` })) }) : jsonResponse({ message: "rate limited" }, status);
  }],
];

function outreachSetup(sent: any[], status = 200, ctx: Partial<MarketingContext> = {}) {
  const env = setup({ routes: resendRoutes(sent, status), ctx });
  env.tables.marketing_leads.push({ id: LEAD_ID, name: "Dana Writer", kind: "publication", email: "dana@budgetblog.example", status: "new", topics: [], lawful_basis: "legitimate_interest" });
  const addAction = (overrides: Record<string, unknown> = {}) => {
    const row = { id: `00000000-0000-4000-8000-0000000001${String(env.tables.marketing_actions.length).padStart(2, "0")}`, agent: "email", action_type: "outreach_message", platform: "email", title: "Message to Dana", body: "Subject: Your budget post\n\nHi Dana,\n\nI liked your post.", lead_id: LEAD_ID, status: "approved", execution: "by_hand", created_at: new Date().toISOString(), ...overrides };
    env.tables.marketing_actions.push(row);
    return row.id as string;
  };
  return { ...env, addAction };
}

describe("outreach email", () => {
  it("names the missing secrets instead of pretending to send", async () => {
    const sent: any[] = [];
    const { call, addAction } = outreachSetup(sent, 200, { email: null, unsubscribeSecret: null });
    const result = await call("POST", "/marketing/actions/send-email", { id: addAction() });
    expect(result.status).toBe(503);
    expect(result.body.missing).toEqual(["RESEND_API_KEY", "UNSUBSCRIBE_TOKEN_SECRET (at least 32 characters)", "MARKETING_SENDER_ADDRESS", "MARKETING_REPLY_TO"]);
    expect(sent).toHaveLength(0);
  });

  it("sends one approved message with reply-to, unsubscribe headers and the sender's address", async () => {
    const sent: any[] = [];
    const { call, tables, addAction } = outreachSetup(sent);
    const pendingId = addAction({ status: "pending" });
    expect((await call("POST", "/marketing/actions/send-email", { id: pendingId })).status).toBe(409);
    const id = addAction();
    const result = await call("POST", "/marketing/actions/send-email", { id });
    expect(result.status).toBe(200);
    expect(result.body.action).toMatchObject({ status: "executed", execution: "connected" });
    expect(sent).toHaveLength(1);
    const { body, headers } = sent[0];
    expect(body).toMatchObject({ from: "Alexi from Subveris <hello@subveris.example>", to: ["dana@budgetblog.example"], subject: "Your budget post", reply_to: "founder@subveris.example" });
    expect(body.headers["List-Unsubscribe"]).toMatch(/^<https:\/\/project\.supabase\.co\/functions\/v1\/api\/marketing\/unsubscribe\?token=/);
    expect(body.headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(body.html).toContain("https://subveris.com/email/unsubscribe?token=");
    expect(body.html).toContain("Teststraat, Gent, Belgium");
    expect(body.text).toContain("I liked your post.");
    expect(body.html).not.toContain("Subject:");
    expect((headers as any)["Idempotency-Key"]).toMatch(/^outreach-/);
    expect(tables.marketing_leads[0]).toMatchObject({ status: "contacted" });
    expect(tables.marketing_leads[0].next_follow_up_at).toBeTruthy();
    expect(tables.marketing_email_sends).toHaveLength(1);
    expect(tables.marketing_email_sends[0]).toMatchObject({ status: "sent", kind: "outreach", recipient_email: "dana@budgetblog.example" });

    // The same item cannot go out twice.
    tables.marketing_actions.find((row) => row.id === id)!.status = "approved";
    expect((await call("POST", "/marketing/actions/send-email", { id })).status).toBe(409);
    expect(sent).toHaveLength(1);
  });

  it("refuses suppressed addresses, do-not-contact leads, quick follow-ups and a third unanswered email", async () => {
    const sent: any[] = [];
    const { call, tables, addAction } = outreachSetup(sent);
    tables.marketing_suppressions.push({ email: "dana@budgetblog.example", reason: "unsubscribed" });
    expect((await call("POST", "/marketing/actions/send-email", { id: addAction() })).body.error).toMatch(/suppression list/);
    tables.marketing_suppressions.length = 0;
    tables.marketing_leads[0].status = "do_not_contact";
    expect((await call("POST", "/marketing/actions/send-email", { id: addAction() })).status).toBe(409);
    tables.marketing_leads[0].status = "contacted";
    const days = (n: number) => new Date(Date.now() - n * 86400_000).toISOString();
    tables.marketing_email_sends.push({ id: "s1", action_id: "x1", recipient_email: "dana@budgetblog.example", lead_id: LEAD_ID, kind: "outreach", status: "sent", created_at: days(2) });
    expect((await call("POST", "/marketing/actions/send-email", { id: addAction() })).body.error).toMatch(/less than 4 days/);
    tables.marketing_email_sends[0].created_at = days(10);
    tables.marketing_email_sends.push({ id: "s2", action_id: "x2", recipient_email: "dana@budgetblog.example", lead_id: LEAD_ID, kind: "outreach", status: "sent", created_at: days(5) });
    expect((await call("POST", "/marketing/actions/send-email", { id: addAction() })).body.error).toMatch(/without answering/);
    // Once they reply, the conversation can go on.
    tables.marketing_leads[0].status = "replied";
    expect((await call("POST", "/marketing/actions/send-email", { id: addAction() })).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("keeps to the email agent's daily limit", async () => {
    const sent: any[] = [];
    const { call, tables, addAction } = outreachSetup(sent);
    tables.marketing_settings.find((row) => row.agent === "email")!.daily_limit = 1;
    tables.marketing_email_sends.push({ id: "s1", action_id: "x1", recipient_email: "other@x.example", kind: "outreach", status: "sent", created_at: new Date().toISOString() });
    const result = await call("POST", "/marketing/actions/send-email", { id: addAction() });
    expect(result.status).toBe(429);
    expect(sent).toHaveLength(0);
  });

  it("marks the item failed with Resend's reason and allows a retry after approving again", async () => {
    const sent: any[] = [];
    const env = outreachSetup(sent, 403);
    const id = env.addAction();
    const failed = await env.call("POST", "/marketing/actions/send-email", { id });
    expect(failed.status).toBe(502);
    expect(failed.body.error).toMatch(/domain not verified/);
    expect(env.tables.marketing_actions.find((row) => row.id === id)).toMatchObject({ status: "failed" });
    expect(env.tables.marketing_leads[0].status).toBe("new");
    env.tables.marketing_actions.find((row) => row.id === id)!.status = "approved";
    const retry = await env.call("POST", "/marketing/actions/send-email", { id });
    expect(retry.status).toBe(502); // still failing at Resend, but it was allowed to try again
    expect(env.tables.marketing_email_sends).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Email: newsletter, unsubscribe, webhook, suppression list
// ---------------------------------------------------------------------------

describe("newsletter", () => {
  function newsletterSetup(sent: any[], status = 200) {
    const env = setup({ routes: resendRoutes(sent, status), emails: { [USER_A]: "a@users.example", [USER_B]: "B@Users.example", [USER_C]: "c@users.example" } });
    env.tables.notification_preferences.push(
      { id: "1", user_id: USER_A, product_news: true },
      { id: "2", user_id: USER_B, product_news: true },
      { id: "3", user_id: USER_C, product_news: false },
    );
    const id = "00000000-0000-4000-8000-000000000201";
    env.tables.marketing_actions.push({ id, agent: "email", action_type: "post", platform: "newsletter", title: "December news", body: "Subject: What is new in December\n\nTwo new things.", status: "approved", execution: "by_hand", created_at: new Date().toISOString() });
    return { ...env, id };
  }

  it("sends a test only to the admin", async () => {
    const sent: any[] = [];
    const { call, id } = newsletterSetup(sent);
    const result = await call("POST", "/marketing/actions/send-newsletter", { id, test: true });
    expect(result.body).toEqual({ test: true, sentTo: "founder@subveris.example" });
    expect(sent.map((item) => item.body.to)).toEqual([["founder@subveris.example"]]);
    expect(sent[0].body.subject).toBe("[Test] What is new in December");
  });

  it("goes only to people who opted in, minus the suppression list, each with their own unsubscribe link", async () => {
    const sent: any[] = [];
    const { call, tables, id } = newsletterSetup(sent);
    tables.marketing_suppressions.push({ email: "a@users.example", reason: "bounced" });
    const result = await call("POST", "/marketing/actions/send-newsletter", { id });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ sent: 1, failed: 0, remaining: 0, suppressed: 1, finished: true });
    expect(sent).toHaveLength(1);
    expect(sent[0].batch).toBe(true);
    expect(sent[0].body.to).toEqual(["b@users.example"]);
    expect(sent[0].body.html).toContain("you turned on product news");
    const token = decodeURIComponent(sent[0].body.html.match(/token=([^"&]+)/)[1]);
    expect(await verifyMarketingUnsubscribeToken(token, UNSUB_SECRET)).toBe("b@users.example");
    expect(tables.marketing_actions.find((row) => row.id === id)).toMatchObject({ status: "executed" });
    expect(tables.marketing_email_sends[0]).toMatchObject({ user_id: USER_B, status: "sent", kind: "newsletter" });

    // Another newsletter within the week is refused.
    tables.marketing_actions.push({ id: "00000000-0000-4000-8000-000000000202", agent: "email", action_type: "post", platform: "newsletter", title: "More news", body: "Text", status: "approved", execution: "by_hand", created_at: new Date().toISOString() });
    const second = await call("POST", "/marketing/actions/send-newsletter", { id: "00000000-0000-4000-8000-000000000202" });
    expect(second.status).toBe(409);
    expect(second.body.error).toMatch(/at most one email a week/);
  });

  it("refuses when nobody opted in, and keeps failures for a retry", async () => {
    const sent: any[] = [];
    const empty = newsletterSetup(sent);
    empty.tables.notification_preferences.forEach((row) => { row.product_news = false; });
    expect((await empty.call("POST", "/marketing/actions/send-newsletter", { id: empty.id })).body.error).toMatch(/Nobody has turned on product news/);

    const failing = newsletterSetup(sent, 429);
    const result = await failing.call("POST", "/marketing/actions/send-newsletter", { id: failing.id });
    expect(result.status).toBe(502);
    expect(result.body).toMatchObject({ sent: 0, failed: 2, finished: false });
    expect(failing.tables.marketing_actions.find((row) => row.id === failing.id)).toMatchObject({ status: "approved" });
    expect(failing.tables.marketing_email_sends.every((row) => row.status === "failed")).toBe(true);
  });
});

describe("unsubscribe, webhook and suppression list", () => {
  it("unsubscribes from the page: blocks the address, stops the lead and turns off product news", async () => {
    const { call, tables } = setup();
    tables.marketing_leads.push({ id: LEAD_ID, name: "Dana", email: "dana@x.example", status: "contacted", next_follow_up_at: new Date().toISOString() });
    tables.marketing_email_sends.push({ id: "s1", action_id: "a1", recipient_email: "dana@x.example", user_id: USER_A, kind: "newsletter", status: "sent" });
    tables.notification_preferences.push({ id: "1", user_id: USER_A, product_news: true });
    const token = await createMarketingUnsubscribeToken("dana@x.example", UNSUB_SECRET);
    const result = await call("POST", "/marketing/unsubscribe", { token }, { userId: null });
    expect(result.body).toEqual({ unsubscribed: true });
    expect(tables.marketing_suppressions).toMatchObject([{ email: "dana@x.example", reason: "unsubscribed", source: "unsubscribe_page" }]);
    expect(tables.marketing_leads[0]).toMatchObject({ status: "do_not_contact", next_follow_up_at: null });
    expect(tables.notification_preferences[0].product_news).toBe(false);
    expect(JSON.stringify(tables.marketing_audit_log)).not.toContain("dana@x.example");
    // Twice is fine.
    expect((await call("POST", "/marketing/unsubscribe", { token }, { userId: null })).status).toBe(200);
  });

  it("supports one-click POST from mail apps, redirects GET to the page, and rejects bad tokens", async () => {
    const { call, tables } = setup();
    const token = await createMarketingUnsubscribeToken("z@x.example", UNSUB_SECRET);
    const oneClick = await call("POST", `/marketing/unsubscribe?token=${encodeURIComponent(token)}`, undefined, { userId: null }, { "Content-Type": "application/x-www-form-urlencoded" }, "List-Unsubscribe=One-Click");
    expect(oneClick.status).toBe(200);
    expect(tables.marketing_suppressions[0]).toMatchObject({ email: "z@x.example", source: "one_click" });
    const get = await call("GET", `/marketing/unsubscribe?token=${encodeURIComponent(token)}`, undefined, { userId: null });
    expect(get.status).toBe(303);
    expect(get.headers.get("Location")).toBe(`https://subveris.com/email/unsubscribe?token=${encodeURIComponent(token)}`);
    expect((await call("POST", "/marketing/unsubscribe", { token: "abc.def" }, { userId: null })).status).toBe(400);
  });

  it("stores bounces and complaints from signed Resend webhooks only", async () => {
    const { call, tables } = setup();
    tables.marketing_leads.push({ id: LEAD_ID, name: "Dana", email: "angry@x.example", status: "contacted" });
    const send = async (event: object, secret = WEBHOOK_SECRET) => {
      const body = JSON.stringify(event);
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = `v1,${createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`msg_x.${ts}.${body}`).digest("base64")}`;
      return call("POST", "/marketing/webhooks/resend", undefined, { userId: null }, { "Content-Type": "application/json", "svix-id": "msg_x", "svix-timestamp": ts, "svix-signature": sig }, body);
    };
    expect((await send({ type: "email.bounced", data: { to: ["x@y.example"] } }, `whsec_${Buffer.alloc(24, 9).toString("base64")}`)).status).toBe(401);
    expect(tables.marketing_suppressions).toHaveLength(0);
    expect((await send({ type: "email.bounced", data: { to: ["bounce@y.example"], bounce: { type: "Permanent" } } })).body).toEqual({ received: true, suppressed: 1 });
    await send({ type: "email.complained", data: { to: ["angry@x.example"] } });
    await send({ type: "email.bounced", data: { to: ["soft@y.example"], bounce: { type: "Transient" } } });
    expect(tables.marketing_suppressions.map((row) => [row.email, row.reason])).toEqual([["bounce@y.example", "bounced"], ["angry@x.example", "complained"]]);
    expect(tables.marketing_leads[0].status).toBe("do_not_contact");
  });

  it("lets the admin add and remove manual blocks, but not undo someone's unsubscribe", async () => {
    const { call, tables } = setup();
    expect((await call("POST", "/marketing/email/suppressions", { email: "not-an-email" })).status).toBe(400);
    expect((await call("POST", "/marketing/email/suppressions", { email: "Me@X.example" })).status).toBe(201);
    expect(tables.marketing_suppressions[0]).toMatchObject({ email: "me@x.example", reason: "manual" });
    tables.marketing_suppressions.push({ email: "gone@x.example", reason: "unsubscribed" });
    expect((await call("POST", "/marketing/email/suppressions/remove", { email: "gone@x.example" })).status).toBe(409);
    expect((await call("POST", "/marketing/email/suppressions/remove", { email: "me@x.example" })).status).toBe(200);
    const overview = await call("GET", "/marketing/email");
    expect(overview.body.suppressions.map((row: any) => row.email)).toEqual(["gone@x.example"]);
    expect(overview.body.setup.outreachMissing).toEqual([]);
    expect(overview.body.setup.webhookUrl).toBe("https://project.supabase.co/functions/v1/api/marketing/webhooks/resend");
  });

  it("keeps the admin routes closed to everyone else", async () => {
    const { call } = setup();
    expect((await call("GET", "/marketing/email", undefined, { userId: USER_A })).status).toBe(403);
    expect((await call("POST", "/marketing/agents/run", { agent: "seo" }, { userId: null })).status).toBe(401);
  });
});

describe("Resend errors", () => {
  it("says which secret to change when the sender's domain is not verified", async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ statusCode: 403, message: "The reply.subveris.com domain is not verified. Please, add and verify your domain on https://resend.com/domains" }), { status: 403, headers: { "Content-Type": "application/json" } });
    const result = await sendOne(fetchImpl as any, { apiKey: "re_test", from: "Subveris <hello@reply.subveris.com>", replyTo: null, senderAddress: "Gent" } as any, { to: "a@example.org", subject: "Hi", text: "Hi", headers: {}, replyTo: null } as any);
    expect(result.ok).toBe(false);
    expect((result as any).error).toContain("Fix: the sender address (Supabase secret MARKETING_EMAIL_FROM, or EMAIL_FROM) uses reply.subveris.com");
  });
});
