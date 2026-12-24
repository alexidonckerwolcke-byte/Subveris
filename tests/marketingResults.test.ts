import { describe, expect, it } from "vitest";
import { describeAiError, handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import {
  adviseLimit,
  buildResults,
  buildWeeklyReport,
  busyDays,
  campaignFor,
  geminiUsage,
  normalizeLlmResult,
  parseAiPrices,
  parseCampaign,
  summarizeAiUsage,
  tagLinks,
  utmFor,
  weekStart,
} from "../supabase/functions/api/marketing-reports";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const USER = "bbbbbbbb-0000-4000-8000-00000000000a";
const OUTREACH_ID = "c0ffee12-0000-4000-8000-000000000001";
const POST_ID = "d00dfeed-0000-4000-8000-000000000002";
const LEAD_ID = "e1e1e1e1-0000-4000-8000-000000000003";

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json", ...(init?.headers as any) } });
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function setup(options: { ctx?: Partial<MarketingContext>; resendStatus?: number; createdAt?: string | null } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const sent: any[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    if (/api\.resend\.com\/emails$/.test(url)) {
      sent.push({ body: JSON.parse(String(init!.body)), headers: init!.headers });
      return (options.resendStatus ?? 200) === 200 ? jsonResponse({ id: `re_${sent.length}` }) : jsonResponse({ message: "domain not verified" }, options.resendStatus);
    }
    return jsonResponse({ error: "no route" }, 404);
  };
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
    appOrigin: "https://subveris.com",
    email: { apiKey: "re_test", from: "Subveris <hello@subveris.example>", replyTo: "founder@subveris.example", senderAddress: "Teststraat, Gent, Belgium" },
    unsubscribeSecret: "unsubscribe-secret-that-is-long-enough-123",
    apiBaseUrl: "https://project.supabase.co/functions/v1/api",
    getUserEmail: async (id) => (id === ADMIN ? "founder@subveris.example" : null),
    getUserCreatedAt: async () => (options.createdAt === undefined ? new Date().toISOString() : options.createdAt),
    ...options.ctx,
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}, headers: Record<string, string> = { "Content-Type": "application/json" }) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  return { ctx, tables, call, sent };
}

const site = { "Content-Type": "application/json", Origin: "https://subveris.com" };

// ---------------------------------------------------------------------------
// Campaign links
// ---------------------------------------------------------------------------

describe("campaign links", () => {
  it("names a campaign after the agent and the item", () => {
    expect(campaignFor("email", OUTREACH_ID)).toBe("mkt-email-c0ffee12");
    expect(parseCampaign("mkt-email-c0ffee12")).toEqual({ agent: "email", idPrefix: "c0ffee12" });
    expect(parseCampaign("mkt-email-c0ffee1")).toBeNull();
    expect(parseCampaign("summer-sale")).toBeNull();
    expect(parseCampaign(42)).toBeNull();
  });

  it("chooses source and medium per item, and leaves SEO tasks alone", () => {
    expect(utmFor({ agent: "content", actionType: "post", platform: "linkedin" })).toEqual({ source: "linkedin", medium: "social" });
    expect(utmFor({ agent: "email", actionType: "outreach_message", platform: "email" })).toEqual({ source: "email", medium: "outreach" });
    expect(utmFor({ agent: "email", actionType: "post", platform: "newsletter" })).toEqual({ source: "newsletter", medium: "email" });
    expect(utmFor({ agent: "seo", actionType: "seo_task", platform: "blog" })).toBeNull();
    expect(utmFor({ agent: "seo", actionType: "post", platform: "blog" })).toBeNull();
  });

  it("tags only links to Subveris and keeps punctuation, email addresses and existing tags", () => {
    const input = [
      "Try https://subveris.com/pricing. Or visit subveris.com!",
      "Docs: https://www.subveris.com/guides/netflix?x=1",
      "Other: https://example.com/subveris.com and mail hello@subveris.com",
      "Tagged: https://subveris.com/?utm_campaign=keep",
      "(see https://subveris.com/blog)",
    ].join("\n");
    const result = tagLinks(input, { hosts: ["subveris.com"], source: "linkedin", medium: "social", campaign: "mkt-content-d00dfeed" });
    expect(result.tagged).toBe(4);
    const lines = result.text.split("\n");
    expect(lines[0]).toBe("Try https://subveris.com/pricing?utm_source=linkedin&utm_medium=social&utm_campaign=mkt-content-d00dfeed. Or visit https://subveris.com/?utm_source=linkedin&utm_medium=social&utm_campaign=mkt-content-d00dfeed!");
    expect(lines[1]).toBe("Docs: https://www.subveris.com/guides/netflix?x=1&utm_source=linkedin&utm_medium=social&utm_campaign=mkt-content-d00dfeed");
    expect(lines[2]).toBe("Other: https://example.com/subveris.com and mail hello@subveris.com");
    expect(lines[3]).toBe("Tagged: https://subveris.com/?utm_campaign=keep");
    expect(lines[4]).toBe("(see https://subveris.com/blog?utm_source=linkedin&utm_medium=social&utm_campaign=mkt-content-d00dfeed)");
  });

  it("puts tagged links in outreach email and shows the tagged text of by-hand posts", async () => {
    const { call, tables, sent } = setup();
    tables.marketing_leads.push({ id: LEAD_ID, name: "Dana", kind: "publication", email: "dana@blog.example", status: "new", topics: [] });
    tables.marketing_actions.push({ id: OUTREACH_ID, agent: "email", action_type: "outreach_message", platform: "email", title: "Message to Dana", body: "Subject: Hi\n\nHave a look at subveris.com/pricing.", lead_id: LEAD_ID, status: "approved", execution: "by_hand", created_at: new Date().toISOString(), metadata: {} });
    tables.marketing_actions.push({ id: POST_ID, agent: "content", action_type: "post", platform: "x", title: "Post", body: "New guide: https://subveris.com/guides", status: "pending", execution: "by_hand", created_at: new Date().toISOString(), metadata: {} });

    const result = await call("POST", "/marketing/actions/send-email", { id: OUTREACH_ID });
    expect(result.status).toBe(200);
    expect(sent[0].body.text).toContain("https://subveris.com/pricing?utm_source=email&utm_medium=outreach&utm_campaign=mkt-email-c0ffee12.");
    // The unsubscribe link is not a campaign link.
    expect(sent[0].body.html).not.toMatch(/unsubscribe\?token=[^"]*utm_/);

    const list = await call("GET", "/marketing/actions");
    const post = list.body.actions.find((item: any) => item.id === POST_ID);
    expect(post.campaign).toBe("mkt-content-d00dfeed");
    expect(post.trackedBody).toBe("New guide: https://subveris.com/guides?utm_source=x&utm_medium=social&utm_campaign=mkt-content-d00dfeed");
  });
});

// ---------------------------------------------------------------------------
// Visits and sign-ups
// ---------------------------------------------------------------------------

describe("campaign visits and sign-ups", () => {
  it("counts a visit only from the site, for a real campaign, without storing who visited", async () => {
    const { call, tables } = setup({ ctx: { userId: null } });
    tables.marketing_actions.push({ id: POST_ID, agent: "content", action_type: "post", platform: "linkedin", title: "Post", body: "x", status: "executed", created_at: new Date().toISOString() });
    expect((await call("POST", "/marketing/visit", { campaign: "mkt-content-d00dfeed" })).status).toBe(403);
    expect((await call("POST", "/marketing/visit", { campaign: "mkt-content-d00dfeed" }, {}, { ...site, Origin: "https://evil.example" })).status).toBe(403);
    expect((await call("POST", "/marketing/visit", { campaign: "summer" }, {}, site)).status).toBe(400);
    expect((await call("POST", "/marketing/visit", { campaign: "mkt-content-deadbeef" }, {}, site)).status).toBe(404);
    // Right id, wrong agent.
    expect((await call("POST", "/marketing/visit", { campaign: "mkt-email-d00dfeed" }, {}, site)).status).toBe(404);
    expect((await call("POST", "/marketing/visit", { campaign: "mkt-content-d00dfeed" }, {}, site)).body).toEqual({ counted: true });
    expect((await call("POST", "/marketing/visit", { campaign: "MKT-content-D00DFEED" }, {}, site)).body).toEqual({ counted: true });
    expect(tables.marketing_campaign_visits).toEqual([{ campaign: "mkt-content-d00dfeed", day: new Date().toISOString().slice(0, 10), visits: 2 }]);
  });

  it("credits a new account to the campaign once, and never an older account", async () => {
    const landedAt = new Date(Date.now() - 60_000).toISOString();
    const fresh = setup({ ctx: { userId: USER } });
    fresh.tables.marketing_actions.push({ id: POST_ID, agent: "content", action_type: "post", platform: "linkedin", title: "Post", body: "x", status: "executed", created_at: new Date().toISOString() });
    expect((await fresh.call("POST", "/marketing/attribution", { campaign: "mkt-content-d00dfeed", landedAt }, { userId: null })).status).toBe(401);
    expect((await fresh.call("POST", "/marketing/attribution", { campaign: "nope", landedAt })).status).toBe(400);
    expect((await fresh.call("POST", "/marketing/attribution", { campaign: "mkt-content-d00dfeed", landedAt: new Date(Date.now() - 40 * 86_400_000).toISOString() })).body.reason).toBe("expired");
    expect((await fresh.call("POST", "/marketing/attribution", { campaign: "mkt-content-deadbeef", landedAt })).body.reason).toBe("unknown_campaign");
    expect((await fresh.call("POST", "/marketing/attribution", { campaign: "mkt-content-d00dfeed", landedAt })).body).toEqual({ attributed: true });
    expect((await fresh.call("POST", "/marketing/attribution", { campaign: "mkt-content-d00dfeed", landedAt })).body.reason).toBe("already_attributed");
    expect(fresh.tables.marketing_signup_attributions).toHaveLength(1);
    expect(fresh.tables.marketing_signup_attributions[0]).toMatchObject({ user_id: USER, campaign: "mkt-content-d00dfeed" });

    const old = setup({ ctx: { userId: USER }, createdAt: new Date(Date.now() - 90 * 86_400_000).toISOString() });
    old.tables.marketing_actions.push({ id: POST_ID, agent: "content", action_type: "post", platform: "linkedin", title: "Post", body: "x", status: "executed", created_at: new Date().toISOString() });
    expect((await old.call("POST", "/marketing/attribution", { campaign: "mkt-content-d00dfeed", landedAt })).body.reason).toBe("existing_account");
    expect(old.tables.marketing_signup_attributions).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// AI usage and cost
// ---------------------------------------------------------------------------

describe("AI usage", () => {
  it("reads token counts from providers and Gemini responses", () => {
    expect(normalizeLlmResult("hi")).toEqual({ text: "hi", inputTokens: null, outputTokens: null, model: null });
    expect(normalizeLlmResult({ text: "hi", inputTokens: 12, outputTokens: -1, model: "m" })).toEqual({ text: "hi", inputTokens: 12, outputTokens: null, model: "m" });
    expect(normalizeLlmResult(null).text).toBeNull();
    expect(geminiUsage({ usage: { total_input_tokens: 120, total_output_tokens: 300 } })).toEqual({ inputTokens: 120, outputTokens: 300 });
    expect(geminiUsage({ usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 7 } })).toEqual({ inputTokens: 5, outputTokens: 7 });
    expect(geminiUsage({ output_text: "x" })).toEqual({ inputTokens: null, outputTokens: null });
  });

  it("validates prices and only shows a cost once prices are set", () => {
    expect(parseAiPrices({ inputPerMillion: "0.3", outputPerMillion: 2.5 })).toEqual({ ok: true, value: { inputPerMillion: 0.3, outputPerMillion: 2.5, currency: "USD" } });
    expect(parseAiPrices({ inputPerMillion: -1, outputPerMillion: 1 }).ok).toBe(false);
    expect(parseAiPrices({ inputPerMillion: 1, outputPerMillion: "x" }).ok).toBe(false);
    expect(parseAiPrices({ inputPerMillion: 1, outputPerMillion: 1, currency: "GBP" }).ok).toBe(false);
    const rows = [
      { purpose: "linkedin_draft", agent: "content", status: "ok", input_tokens: 1_000_000, output_tokens: 200_000, tokens_estimated: false, created_at: "" },
      { purpose: "seo_suggestion", agent: "seo", status: "failed", input_tokens: 0, output_tokens: 0, tokens_estimated: true, created_at: "" },
    ];
    const none = summarizeAiUsage(rows, null);
    expect(none).toMatchObject({ calls: 2, failed: 1, inputTokens: 1_000_000, outputTokens: 200_000, estimatedCalls: 1, estimatedCost: null, currency: null });
    const priced = summarizeAiUsage(rows, { inputPerMillion: 0.3, outputPerMillion: 2.5, currency: "USD" });
    expect(priced.estimatedCost).toBe(0.8);
    expect(priced.byAgent[0]).toMatchObject({ agent: "content", calls: 1, estimatedCost: 0.8 });
  });

  it("records each AI draft with reported or estimated tokens, and shows the cost in Results", async () => {
    const { call, tables } = setup({
      ctx: { llm: { name: "gemini", generate: async (prompt: string) => (prompt.includes("linkedin") || prompt.includes("LinkedIn") ? { text: "Draft one", inputTokens: 400, outputTokens: 100, model: "gemini-x" } : "A".repeat(400)) } },
    });
    expect((await call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "Renewal reminders" })).status).toBe(201);
    expect((await call("POST", "/marketing/content/generate", { platform: "x", topic: "Free trials" })).status).toBe(201);
    expect(tables.marketing_ai_calls).toHaveLength(2);
    expect(tables.marketing_ai_calls[0]).toMatchObject({ purpose: "linkedin_draft", agent: "content", provider: "gemini", model: "gemini-x", status: "ok", input_tokens: 400, output_tokens: 100, tokens_estimated: false });
    expect(tables.marketing_ai_calls[1]).toMatchObject({ purpose: "x_draft", status: "ok", output_tokens: 100, tokens_estimated: true });
    expect(tables.marketing_ai_calls[1].input_tokens).toBeGreaterThan(0);

    expect((await call("POST", "/marketing/config/ai-prices", { inputPerMillion: 1000000, outputPerMillion: 1 })).status).toBe(400);
    expect((await call("POST", "/marketing/config/ai-prices", { inputPerMillion: 1, outputPerMillion: 10, currency: "EUR" })).status).toBe(200);
    const results = await call("GET", "/marketing/results?days=7");
    expect(results.body.ai.calls).toBe(2);
    expect(results.body.ai.currency).toBe("EUR");
    expect(results.body.ai.estimatedCost).toBeGreaterThan(0);
    expect((await call("POST", "/marketing/config/ai-prices", { clear: true })).body).toEqual({ prices: null });
    expect((await call("GET", "/marketing/results")).body.ai.estimatedCost).toBeNull();
  });

  it("records a failed AI call too", async () => {
    const { call, tables } = setup({ ctx: { llm: { name: "gemini", generate: async () => { throw new Error("quota"); } } } });
    expect((await call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "x" })).status).toBe(502);
    expect(tables.marketing_ai_calls[0]).toMatchObject({ status: "failed", output_tokens: 0 });
  });

  it("tries again when Gemini is busy, and says why when it gives up", async () => {
    let calls = 0;
    const waits: number[] = [];
    const busy = Object.assign(new Error('{"error":{"code":503,"message":"The model is overloaded.","status":"UNAVAILABLE"}}'), { status: 503 });
    const flaky = { name: "gemini", generate: async () => { if (++calls < 3) throw busy; return { text: "A post." }; } };
    const ok = setup({ ctx: { llm: flaky, sleep: async (ms: number) => { waits.push(ms); } } });
    const done = await ok.call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "x" });
    expect(done.status).toBe(201);
    expect(calls).toBe(3);
    expect(waits).toEqual([4000, 12000]);
    // One call against the daily AI limit, not three.
    expect(ok.tables.marketing_ai_calls).toHaveLength(1);

    const down = setup({ ctx: { llm: { name: "gemini", generate: async () => { throw busy; } }, sleep: async () => {} } });
    const failed = await down.call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "x" });
    expect(failed.body.error).toBe("The AI request failed: Gemini was busy or briefly down. It was tried 3 times; it is tried again on the next run.");

    let keyCalls = 0;
    const badKey = setup({ ctx: { llm: { name: "gemini", generate: async () => { keyCalls++; throw Object.assign(new Error("API key not valid. Please pass a valid API key."), { status: 400 }); } }, sleep: async () => {} } });
    const refused = await badKey.call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "x" });
    expect(keyCalls).toBe(1);
    expect(refused.body.error).toBe("The AI request failed: Gemini refused the API key. Check the GEMINI_API_KEY secret in Supabase.");
  });

  it("waits as long as Gemini asks after its per-minute limit, at most 30 seconds", async () => {
    const waits: number[] = [];
    let calls = 0;
    const limited = (delay: string) => Object.assign(new Error(`{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","details":[{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"${delay}"}]}}`), { status: 429 });
    const llm = { name: "gemini", generate: async () => { calls++; if (calls === 1) throw limited("21s"); if (calls === 2) throw limited("90s"); return { text: "A post." }; } };
    const { call } = setup({ ctx: { llm, sleep: async (ms: number) => { waits.push(ms); } } });
    expect((await call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "x" })).status).toBe(201);
    expect(waits).toEqual([21500, 30000]);
  });

  it("names the cause of an AI error without passing on its text", () => {
    expect(describeAiError(Object.assign(new Error("Resource has been exhausted (e.g. check quota)."), { status: 429 }))).toEqual({ retry: true, reason: "Gemini's free quota for this API key is used up for now (Google did not say whether per minute or per day)." });
    expect(describeAiError(new Error("429 Quota exceeded for metric: generate_content_free_tier_requests, limit: 250, GenerateRequestsPerDayPerProjectPerModel"))).toMatchObject({ retry: false, reason: expect.stringContaining("daily free limit") });
    expect(describeAiError(new Error("The AI took longer than 40 s."))).toMatchObject({ retry: true, reason: "Gemini took too long to answer." });
    expect(describeAiError(Object.assign(new Error("models/gemini-x is not found"), { status: 404 }))).toMatchObject({ retry: false });
    expect(describeAiError(new TypeError("fetch failed"))).toMatchObject({ retry: true, reason: "Subveris could not reach Gemini." });
  });
});

// ---------------------------------------------------------------------------
// Results and limit advice
// ---------------------------------------------------------------------------

describe("results per agent", () => {
  it("adds up items, decisions, emails, visits and sign-ups per agent within the period", () => {
    const now = new Date("2026-12-16T12:00:00Z");
    const since = new Date(now.getTime() - 7 * 86_400_000);
    const recent = "2026-12-15T10:00:00Z";
    const old = "2026-11-01T10:00:00Z";
    const result = buildResults({
      agents: ["content", "email", "influencer"],
      since,
      actions: [
        { id: "d00dfeed-0000-4000-8000-000000000002", agent: "content", action_type: "post", platform: "linkedin", status: "executed", execution: "connected", title: "Post A", created_at: recent, executed_at: recent, decided_at: recent },
        { id: "11111111-0000-4000-8000-000000000002", agent: "content", action_type: "post", platform: "x", status: "rejected", execution: "by_hand", title: "Post B", created_at: recent, executed_at: null, decided_at: recent },
        { id: "22222222-0000-4000-8000-000000000002", agent: "content", action_type: "post", platform: "x", status: "pending", execution: "by_hand", title: "Post C", created_at: recent, executed_at: null, decided_at: null },
        { id: "33333333-0000-4000-8000-000000000002", agent: "content", action_type: "post", platform: "x", status: "rejected", execution: "by_hand", title: "Old", created_at: old, executed_at: null, decided_at: old },
        { id: "c0ffee12-0000-4000-8000-000000000001", agent: "email", action_type: "outreach_message", platform: "email", status: "executed", execution: "connected", title: "Mail", created_at: recent, executed_at: recent, decided_at: recent },
      ],
      sends: [
        { action_id: "c0ffee12-0000-4000-8000-000000000001", kind: "outreach", status: "sent", created_at: recent },
        { action_id: "c0ffee12-0000-4000-8000-000000000001", kind: "outreach", status: "failed", created_at: recent },
      ],
      visits: [
        { campaign: "mkt-content-d00dfeed", day: "2026-12-15", visits: 5 },
        { campaign: "mkt-content-d00dfeed", day: "2026-11-01", visits: 50 },
        { campaign: "mkt-email-c0ffee12", day: "2026-12-14", visits: 2 },
      ],
      signups: [{ campaign: "mkt-content-d00dfeed", created_at: recent }],
      leads: [{ source: "youtube_api", created_at: recent }, { source: "manual", created_at: recent }],
      runs: [{ agent: "influencer", status: "ok", created_at: recent }],
    });
    const content = result.agents.find((item) => item.agent === "content")!;
    expect(content).toMatchObject({ created: 3, pending: 1, kept: 1, rejected: 1, approvalRate: 0.5, published: 1, visits: 5, signups: 1 });
    expect(result.agents.find((item) => item.agent === "email")).toMatchObject({ emailsSent: 1, visits: 2, kept: 1 });
    expect(result.agents.find((item) => item.agent === "influencer")).toMatchObject({ leadsAdded: 1, runs: { ok: 1, skipped: 0, failed: 0 } });
    expect(result.agents.find((item) => item.agent === "leads")).toMatchObject({ leadsAdded: 1 });
    expect(result.campaigns[0]).toMatchObject({ campaign: "mkt-content-d00dfeed", title: "Post A", platform: "linkedin", visits: 5, signups: 1 });
    expect(result.totals).toEqual({ visits: 7, signups: 1, published: 1, emailsSent: 1 });
  });

  it("suggests a lower limit for mostly rejected work and a higher one for busy, well-liked work", () => {
    expect(adviseLimit({ agent: "content", limit: 6, decided: 12, kept: 2, busyDays: 0, limitedRuns: 0 })).toMatchObject({ direction: "lower", suggested: 3 });
    expect(adviseLimit({ agent: "content", limit: 6, decided: 8, kept: 1, busyDays: 0, limitedRuns: 0 })).toBeNull();
    expect(adviseLimit({ agent: "content", limit: 1, decided: 12, kept: 0, busyDays: 0, limitedRuns: 0 })).toBeNull();
    expect(adviseLimit({ agent: "email", limit: 4, decided: 10, kept: 9, busyDays: 5, limitedRuns: 0 })).toMatchObject({ direction: "raise", suggested: 6 });
    expect(adviseLimit({ agent: "seo", limit: 5, decided: 6, kept: 5, busyDays: 0, limitedRuns: 2 })).toMatchObject({ direction: "raise", suggested: 8 });
    expect(adviseLimit({ agent: "email", limit: 4, decided: 10, kept: 9, busyDays: 3, limitedRuns: 0 })).toBeNull();
    expect(adviseLimit({ agent: "email", limit: 100, decided: 10, kept: 10, busyDays: 7, limitedRuns: 0 })).toBeNull();
    expect(adviseLimit({ agent: "email", limit: 0, decided: 10, kept: 0, busyDays: 0, limitedRuns: 0 })).toBeNull();
  });

  it("counts the days that reached the limit within the last week", () => {
    const now = new Date("2026-12-16T12:00:00Z");
    const stamps = ["2026-12-16T01:00:00Z", "2026-12-16T02:00:00Z", "2026-12-15T01:00:00Z", "2026-12-14T01:00:00Z", "2026-12-14T03:00:00Z", "2026-12-01T01:00:00Z", "2026-12-01T02:00:00Z"];
    expect(busyDays(stamps, 2, now)).toBe(2);
    expect(busyDays(stamps, 1, now)).toBe(3);
    expect(busyDays(stamps, 0, now)).toBe(0);
  });

  it("returns results, advice and the report state from the API", async () => {
    const { call, tables } = setup();
    const at = new Date(Date.now() - 86_400_000).toISOString();
    for (let i = 0; i < 12; i++) {
      tables.marketing_actions.push({ id: `${(0x10000000 + i).toString(16)}-0000-4000-8000-000000000000`, agent: "social", action_type: "post", platform: "x", title: `S${i}`, body: "", status: i < 10 ? "rejected" : "approved", execution: "by_hand", created_at: at, decided_at: at });
    }
    tables.marketing_actions.push({ id: POST_ID, agent: "content", action_type: "post", platform: "linkedin", title: "Post", body: "", status: "executed", execution: "connected", created_at: at, executed_at: at, decided_at: at });
    tables.marketing_campaign_visits.push({ campaign: "mkt-content-d00dfeed", day: new Date().toISOString().slice(0, 10), visits: 3 });
    const result = await call("GET", "/marketing/results?days=30");
    expect(result.status).toBe(200);
    expect(result.body.days).toBe(30);
    const social = result.body.results.agents.find((item: any) => item.agent === "social");
    expect(social).toMatchObject({ created: 12, rejected: 10, kept: 2 });
    expect(result.body.results.agents.find((item: any) => item.agent === "content").visits).toBe(3);
    expect(result.body.advice).toEqual([expect.objectContaining({ agent: "social", direction: "lower", current: 5, suggested: 2 })]);
    expect(result.body.weeklyReport).toEqual({ enabled: true, emailReady: true, recent: [] });
    // Nothing changes until the admin applies it.
    expect(tables.marketing_settings.find((row) => row.agent === "social").daily_limit).toBe(5);
    // After applying it, the same old decisions do not suggest another cut.
    expect((await call("POST", "/marketing/settings", { agent: "social", dailyLimit: 2 })).status).toBe(200);
    expect((await call("GET", "/marketing/results?days=30")).body.advice).toEqual([]);
    expect((await call("GET", "/marketing/results", undefined, { userId: USER })).status).toBe(403);
  });
});

// ---------------------------------------------------------------------------
// Weekly report
// ---------------------------------------------------------------------------

describe("weekly report", () => {
  it("starts weeks on Monday", () => {
    expect(weekStart(new Date("2026-12-16T12:00:00Z"))).toBe("2026-12-14");
    expect(weekStart(new Date("2026-12-14T00:00:00Z"))).toBe("2026-12-14");
    expect(weekStart(new Date("2026-12-20T23:59:00Z"))).toBe("2026-12-14");
  });

  it("writes a readable report and escapes titles in the HTML", () => {
    const results = buildResults({ agents: ["content"], since: new Date(0), actions: [{ id: "d00dfeed-0000-4000-8000-000000000002", agent: "content", action_type: "post", platform: "linkedin", status: "executed", execution: "connected", title: "<b>Hi</b>", created_at: "2026-12-15T00:00:00Z", executed_at: "2026-12-15T00:00:00Z", decided_at: "2026-12-15T00:00:00Z" }], sends: [], visits: [{ campaign: "mkt-content-d00dfeed", day: "2026-12-15", visits: 4 }], signups: [], leads: [], runs: [] });
    const report = buildWeeklyReport({ periodStart: "2026-12-09", periodEnd: "2026-12-16", results, ai: summarizeAiUsage([], null), pendingApprovals: 3, followUpsDue: 1, newsletterSubscribers: 20, suppressionsAdded: 0, advice: [] }, "https://subveris.com/");
    expect(report.subject).toBe("Subveris marketing week 2026-12-09 to 2026-12-16: 0 sign-ups, 4 visits");
    expect(report.text).toContain("- 3 items to approve");
    expect(report.text).toContain("<b>Hi</b> (mkt-content-d00dfeed): 4 visits, 0 sign-ups");
    expect(report.text).toContain("not set (enter your AI prices in Results)");
    expect(report.html).not.toContain("<b>Hi</b>");
    expect(report.html).toContain("&lt;b&gt;Hi&lt;/b&gt;");
    expect(report.html).toContain('<a href="https://subveris.com/marketing"');
  });

  it("sends once a week to the admins, only from the job, and can be turned off", async () => {
    const { call, tables, sent } = setup({ ctx: { userId: null } });
    expect((await call("POST", "/marketing/jobs/weekly-report", {})).status).toBe(403);
    const first = await call("POST", "/marketing/jobs/weekly-report", {}, { isJob: true });
    expect(first.body).toMatchObject({ status: "sent", recipients: 1, failed: 0, week: weekStart(new Date()) });
    expect(sent).toHaveLength(1);
    expect(sent[0].body.to).toEqual(["founder@subveris.example"]);
    expect(sent[0].body.subject).toMatch(/^Subveris marketing week /);
    expect(tables.marketing_reports[0]).toMatchObject({ status: "sent", recipients: 1 });

    const again = await call("POST", "/marketing/jobs/weekly-report", {}, { isJob: true });
    expect(again.body.status).toBe("skipped");
    expect(sent).toHaveLength(1);

    tables.marketing_reports.length = 0;
    tables.marketing_config.push({ key: "weekly_report", value: { enabled: false } });
    expect((await call("POST", "/marketing/jobs/weekly-report", {}, { isJob: true })).body).toMatchObject({ status: "skipped", reason: expect.stringMatching(/turned off/) });
    expect(sent).toHaveLength(1);
  });

  it("marks a failed week so the next run tries again, and says when email is not set up", async () => {
    const failing = setup({ ctx: { userId: null }, resendStatus: 403 });
    const result = await failing.call("POST", "/marketing/jobs/weekly-report", {}, { isJob: true });
    expect(result.body).toMatchObject({ status: "failed", reason: expect.stringMatching(/domain not verified/) });
    expect(failing.tables.marketing_reports[0].status).toBe("failed");
    const retry = await failing.call("POST", "/marketing/jobs/weekly-report", {}, { isJob: true });
    expect(retry.body.status).toBe("failed");
    expect(failing.sent).toHaveLength(2);

    const noEmail = setup({ ctx: { userId: null, email: null } });
    expect((await noEmail.call("POST", "/marketing/jobs/weekly-report", {}, { isJob: true })).body).toMatchObject({ status: "skipped", reason: expect.stringMatching(/RESEND_API_KEY/) });
  });

  it("after a failed week, the test button sends the real report again with a new key", async () => {
    const options = { resendStatus: 403 };
    const failing = setup(options);
    await failing.call("POST", "/marketing/jobs/weekly-report", {}, { isJob: true });
    expect(failing.tables.marketing_reports[0].status).toBe("failed");
    options.resendStatus = 200; // the sender address was fixed
    const test = await failing.call("POST", "/marketing/reports/send-test", {});
    expect(test.body).toMatchObject({ resentWeekly: true, recipients: 1 });
    expect(failing.tables.marketing_reports[0].status).toBe("sent");
    const keys = failing.sent.map((item) => (item.headers as Record<string, string>)["Idempotency-Key"]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("lets the admin turn the report off and send a test to themselves", async () => {
    const { call, tables, sent } = setup();
    expect((await call("POST", "/marketing/config/weekly-report", { enabled: "no" })).status).toBe(400);
    expect((await call("POST", "/marketing/config/weekly-report", { enabled: false })).body).toEqual({ enabled: false });
    expect((await call("GET", "/marketing/results")).body.weeklyReport.enabled).toBe(false);
    const test = await call("POST", "/marketing/reports/send-test", {});
    expect(test.body).toEqual({ sentTo: "founder@subveris.example" });
    expect(sent).toHaveLength(1);
    // A test does not use up the week.
    expect(tables.marketing_reports).toHaveLength(0);
  });
});
