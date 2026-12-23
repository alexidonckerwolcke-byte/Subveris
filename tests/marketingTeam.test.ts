import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { buildAutopilotDigest, planAutopilot, readAutopilotConfig, type AutopilotState } from "../supabase/functions/api/marketing-autopilot";
import { createMarketingStopToken, createMarketingUnsubscribeToken, verifyMarketingStopToken, verifyMarketingUnsubscribeToken } from "../supabase/functions/api/marketing-email";
import { bestPostOn, learningNotes, pickLearnedTopic, postPerformance, topicPerformance } from "../supabase/functions/api/marketing-learning";
import { campaignFor } from "../supabase/functions/api/marketing-reports";
import { applyGuardTrips, buildTeamView, checkGuards, fullAutoConfig, fullAutoModes, readiness, TEAM } from "../supabase/functions/api/marketing-team";
import { encryptToken } from "../supabase/functions/api/marketing-crypto";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";
import { teamAi } from "./helpers/marketingTeamAi";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const DAY = 86_400_000;
const NOW = new Date("2026-12-16T07:41:00Z");
const TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");
const SECRET = "unsubscribe-secret-that-is-long-enough-123";
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const DEFAULTS = ["Topic A", "Topic B", "Topic C"];

describe("learning from results", () => {
  const posts = [
    { id: "11111111-aaaa-4000-8000-000000000001", agent: "social", platform: "linkedin", topic: "Free trials", createdAt: ago(30) },
    { id: "22222222-aaaa-4000-8000-000000000002", agent: "social", platform: "linkedin", topic: "Free trials", createdAt: ago(20) },
    { id: "33333333-aaaa-4000-8000-000000000003", agent: "social", platform: "x", topic: "Price increases", createdAt: ago(18) },
    { id: "44444444-aaaa-4000-8000-000000000004", agent: "social", platform: "x", topic: "Price increases", createdAt: ago(10) },
    { id: "55555555-aaaa-4000-8000-000000000005", agent: "social", platform: "x", topic: "Price increases", createdAt: ago(5) },
  ];
  const visits = [
    { campaign: campaignFor("social", posts[0].id), visits: 4 },
    { campaign: campaignFor("social", posts[0].id), visits: 3 },
    { campaign: campaignFor("social", posts[1].id), visits: 2 },
    { campaign: "mkt-social-ffffffff", visits: 50 },
  ];
  const signups = [{ campaign: campaignFor("social", posts[1].id) }];

  it("counts visits and sign-ups per post and per topic, from the tagged links only", () => {
    const stats = postPerformance(posts, visits, signups);
    expect(stats[0]).toMatchObject({ visits: 7, signups: 0 });
    expect(stats[1]).toMatchObject({ visits: 2, signups: 1 });
    expect(stats[2]).toMatchObject({ visits: 0, signups: 0 });
    const topics = topicPerformance(stats);
    expect(topics[0]).toMatchObject({ topic: "Free trials", posts: 2, visits: 9, signups: 1, lastUsedAt: ago(20), channels: ["linkedin"] });
    expect(topics[1]).toMatchObject({ topic: "Price increases", posts: 3, visits: 0, signups: 0 });
    expect(bestPostOn(stats, "linkedin")?.id).toBe(posts[1].id);
    expect(bestPostOn(stats, "x")).toBeNull();
  });

  it("brings back a proven topic now and then, tries new ones, and rests topics that got nothing", () => {
    const stats = topicPerformance(postPerformance(posts, visits, signups));
    const base = { topics: ["Price increases", ...DEFAULTS], searchQueries: [], stats, now: NOW };
    // A winner not used for 14 days comes back when the last posts were not winners.
    expect(pickLearnedTopic({ ...base, recentTopics: ["Price increases"], recentPicks: ["new", "new"] })).toMatchObject({ topic: "Free trials", pick: "winner", why: expect.stringContaining("9 visits and 1 sign-up") });
    // Right after a winner, a new topic is tried; the rested topic is skipped.
    expect(pickLearnedTopic({ ...base, recentTopics: [], recentPicks: ["winner"] })).toMatchObject({ topic: "Topic A", pick: "new" });
    // A winner used less than 14 days ago waits.
    const recent = stats.map((stat) => (stat.topic === "Free trials" ? { ...stat, lastUsedAt: ago(3) } : stat));
    expect(pickLearnedTopic({ ...base, stats: recent, recentTopics: [], recentPicks: [] }).pick).toBe("new");
    // Search terms come before the list.
    expect(pickLearnedTopic({ ...base, searchQueries: ["cancel netflix"], recentTopics: [], recentPicks: ["winner"] })).toMatchObject({ topic: "What people search for: cancel netflix", pick: "search" });
    // Without results it behaves like a plain rotation.
    expect(pickLearnedTopic({ topics: DEFAULTS, searchQueries: [], stats: [], recentTopics: ["Topic A"], recentPicks: [], now: NOW })).toMatchObject({ topic: "Topic B", pick: "new" });
    // Everything used: the oldest comes back.
    expect(pickLearnedTopic({ topics: DEFAULTS, searchQueries: [], stats: [], recentTopics: ["Topic C", "Topic A", "Topic B"], recentPicks: [], now: NOW })).toMatchObject({ topic: "Topic B", pick: "oldest" });
  });

  it("writes notes for the writer only from measured results", () => {
    expect(learningNotes([])).toBeNull();
    const notes = learningNotes(topicPerformance(postPerformance(posts, visits, signups)))!;
    expect(notes).toContain('Worked: "Free trials" (2 posts, 9 visits, 1 sign-ups)');
    expect(notes).toContain('Did not work: "Price increases" (3 posts, no visits)');
    expect(notes).toContain("do not mention these numbers");
  });
});

describe("the one switch", () => {
  it("turns everything on, posts where accounts are connected, and keeps the limits", () => {
    const current = readAutopilotConfig({ postsPerWeek: 5, channels: ["linkedin", "tiktok"], aiCallsPerRun: 12 });
    const next = fullAutoConfig(current, { social: ["facebook", "linkedin"], reels: [] });
    expect(next).toMatchObject({ enabled: true, hold: false, fullAuto: true, autoNewsletter: true, autoOutreach: true, creatorReplies: true, seoPages: true, aiVisibility: true, reels: true, digest: true, postsPerWeek: 5, aiCallsPerRun: 12 });
    expect(next.channels).toEqual(["linkedin", "facebook"]);
    expect(next.reelChannels).toEqual(current.reelChannels);
    expect(fullAutoConfig(readAutopilotConfig({ postsPerWeek: 1 }), { social: [], reels: [] }).postsPerWeek).toBe(3);
  });

  it("makes Social automatic only when an account can publish, and takes the others off Manual", () => {
    const modes = { content: "manual", social: "manual", seo: "manual", leads: "manual", influencer: "approval", email: "manual" } as const;
    expect(fullAutoModes({ ...modes }, true)).toMatchObject({ social: "automatic", seo: "approval", email: "approval", influencer: "approval", content: "manual", leads: "manual" });
    expect(fullAutoModes({ ...modes }, false).social).toBe("approval");
  });

  it("sends the first newsletter by itself only when everything runs by itself", () => {
    const base = {
      now: NOW, modes: { content: "approval", social: "approval", seo: "approval", leads: "approval", influencer: "approval", email: "approval" }, llm: true,
      connectedChannels: [], searchConsole: false, youtube: false, influencerQueries: 0, newsletterSetupMissing: [], subscribers: 12, postsToday: {}, recentTopics: [],
      waitingPosts: {}, searchQueries: [], lastNewsletterSentAt: null, newsletterEverSent: false, openNewsletter: null, lastSeoRunAt: null, lastInfluencerRunAt: null,
      followUps: [], newLeads: [], pendingSeoTasks: 0, advice: [], research: false, lastVisibilityAt: null, speech: false, recentReels: [], unrenderedReels: 0, connectedReelChannels: [],
    } as unknown as AutopilotState;
    const plain = planAutopilot({ ...base, config: readAutopilotConfig({ enabled: true, postsPerWeek: 0 }) });
    expect(plain.tasks.find((task) => task.kind === "newsletter")?.send).toBe(false);
    const auto = planAutopilot({ ...base, config: readAutopilotConfig({ enabled: true, postsPerWeek: 0, fullAuto: true }) });
    expect(auto.tasks.find((task) => task.kind === "newsletter")).toMatchObject({ send: true, reason: expect.stringContaining("Everything runs by itself") });
  });
});

describe("safety stops", () => {
  const config = { autoOutreach: true, creatorReplies: true, autoNewsletter: true };
  const sends = [
    { recipient_email: "creator1@example.org", kind: "outreach", created_at: ago(5) },
    { recipient_email: "creator2@example.org", kind: "outreach", created_at: ago(5) },
    { recipient_email: "creator3@example.org", kind: "outreach", created_at: ago(5) },
    ...Array.from({ length: 40 }, (_, i) => ({ recipient_email: `reader${i}@example.org`, kind: "newsletter", created_at: ago(2) })),
  ];

  it("stops creator emails on one spam complaint or three bounces", () => {
    expect(checkGuards({ now: NOW, config, sends, lastNewsletter: null, suppressions: [{ email: "creator1@example.org", reason: "complained", created_at: ago(1) }] })).toEqual([{ key: "outreach", reason: expect.stringContaining("marked our email as spam") }]);
    const bounces = ["creator1", "creator2", "creator3"].map((name) => ({ email: `${name}@example.org`, reason: "bounced", created_at: ago(2) }));
    expect(checkGuards({ now: NOW, config, sends, lastNewsletter: null, suppressions: bounces.slice(0, 2) })).toEqual([]);
    expect(checkGuards({ now: NOW, config, sends, lastNewsletter: null, suppressions: bounces })[0]).toMatchObject({ key: "outreach", reason: expect.stringContaining("3 emails to creators bounced") });
    // Old bounces do not count, and nothing is checked when it does not run by itself.
    expect(checkGuards({ now: NOW, config, sends, lastNewsletter: null, suppressions: bounces.map((row) => ({ ...row, created_at: ago(9) })) })).toEqual([]);
    expect(checkGuards({ now: NOW, config: { autoOutreach: false, creatorReplies: false, autoNewsletter: false }, sends, lastNewsletter: null, suppressions: bounces })).toEqual([]);
  });

  it("stops the newsletter when unsubscribes after it are well above normal", () => {
    const unsub = (n: number) => Array.from({ length: n }, (_, i) => ({ email: `reader${i}@Example.org`, reason: "unsubscribed", created_at: ago(1) }));
    const lastNewsletter = { sentAt: ago(2), recipients: 40 };
    expect(checkGuards({ now: NOW, config, sends, lastNewsletter, suppressions: unsub(2) })).toEqual([]);
    expect(checkGuards({ now: NOW, config, sends, lastNewsletter, suppressions: unsub(3) })[0]).toMatchObject({ key: "newsletter", reason: expect.stringContaining("3 people unsubscribed") });
  });

  it("turns off only what tripped and remembers why", () => {
    const current = readAutopilotConfig({ enabled: true, autoOutreach: true, creatorReplies: true, autoNewsletter: true });
    const next = applyGuardTrips(current, [{ key: "outreach", reason: "Spam complaint." }], NOW);
    expect(next).toMatchObject({ autoOutreach: false, creatorReplies: false, autoNewsletter: true, enabled: true });
    expect(next.guardNotes).toEqual([{ key: "outreach", reason: "Spam complaint.", at: NOW.toISOString() }]);
    expect(readAutopilotConfig(next as any).guardNotes).toHaveLength(1);
  });

  it("signs stop links that cannot be used as unsubscribe links, and the reverse", async () => {
    const now = Math.floor(NOW.getTime() / 1000);
    const stop = await createMarketingStopToken(SECRET, now);
    expect(await verifyMarketingStopToken(stop, SECRET, now)).toBe(true);
    expect(await verifyMarketingStopToken(stop, `${SECRET}x`, now)).toBe(false);
    expect(await verifyMarketingStopToken(stop, SECRET, now + 46 * 86400)).toBe(false);
    expect(await verifyMarketingUnsubscribeToken(stop, SECRET, now)).toBeNull();
    const unsubscribe = await createMarketingUnsubscribeToken("a@example.org", SECRET, now);
    expect(await verifyMarketingStopToken(unsubscribe, SECRET, now)).toBe(false);
  });

  it("puts safety stops and the stop link in the daily email", () => {
    const email = buildAutopilotDigest({ day: "2026-12-16", outcomes: [], blockers: [], needs: { approvals: 0, outreach: 0, newsletters: 0, seo: 0, posts: 0, ready: 0, followUpsDue: 0 }, stops: ["Emails to creators stopped."], pauseUrl: "https://subveris.com/marketing/stop?token=abc" }, "https://subveris.com");
    expect(email.text).toContain("Safety stops today:\n- Emails to creators stopped.");
    expect(email.text).toContain("Stop all marketing with one click: https://subveris.com/marketing/stop?token=abc");
    expect(email.html).toContain('<a href="https://subveris.com/marketing/stop?token=abc"');
  });
});

describe("the team view", () => {
  it("gives every member a plain status, with what blocks it", () => {
    const config = readAutopilotConfig({ enabled: true, seoPages: true });
    const view = buildTeamView({
      config,
      modes: { social: "automatic", email: "approval", influencer: "approval", seo: "approval" },
      plan: {
        tasks: [{ kind: "linkedin_post", agent: "social", reason: "Posting day.", aiCalls: 1 }],
        skipped: [{ kind: "creator_scan", reason: "Connect Google with YouTube access.", blocker: true }, { kind: "reel", reason: "Reels are off (Autopilot settings).", blocker: false }],
      },
      runs: [{ createdAt: ago(1), status: "done", tasks: [{ kind: "linkedin_post", agent: "social", status: "done", note: "Published a post on LinkedIn." }, { kind: "ai_visibility", agent: "seo", status: "failed", note: "Search failed." }] }],
      schedule: { autopilot: "every day at 07:41 UTC", seoPages: "every day at 06:17 UTC", agents: "Mondays" },
      seoPages: { notDue: "Two guides this week already.", lastPublishedAt: ago(2), lastFailed: null },
      weeklyReport: { enabled: true, emailReady: false, lastSentAt: null },
      results: { social: { created: 4, published: 3, visits: 20, signups: 2, emailsSent: 0 } },
      now: NOW,
    });
    const by = Object.fromEntries(view.map((member) => [member.id, member]));
    expect(view.map((member) => member.id)).toEqual(TEAM.map((member) => member.id));
    expect(by.social).toMatchObject({ state: "due", status: "Has work in today's run (every day at 07:41 UTC): Posting day.", last: { note: "Published a post on LinkedIn." }, results: { published: 3, visits: 20, signups: 2 } });
    expect(by.creators).toMatchObject({ state: "blocked", fix: ["Connect Google with YouTube access."] });
    expect(by.reels).toMatchObject({ state: "off" });
    expect(by.ai_visibility).toMatchObject({ state: "problem", status: expect.stringContaining("or right away when you press \"Run today's work now\"") });
    expect(by.seo_writer).toMatchObject({ state: "waiting", status: "Two guides this week already.", last: { note: "Published a new guide." } });
    expect(by.analyst).toMatchObject({ state: "blocked", fix: ["Set the RESEND_API_KEY secret in Supabase."] });

    const stopped = buildTeamView({ ...(null as any), config: { ...config, hold: true }, modes: {}, plan: { tasks: [], skipped: [] }, runs: [], schedule: { autopilot: "", seoPages: "", agents: "" }, seoPages: { notDue: null, lastPublishedAt: null, lastFailed: null }, weeklyReport: { enabled: true, emailReady: true, lastSentAt: null }, results: {} });
    expect(stopped.find((member) => member.id === "social")).toMatchObject({ state: "off", status: expect.stringContaining("stopped") });
  });

  it("says what was done today and when the next work comes, instead of always 'working'", () => {
    const config = readAutopilotConfig({ enabled: true, seoPages: true });
    const today = NOW.toISOString();
    const base = {
      config,
      modes: { social: "automatic", email: "approval", influencer: "approval", seo: "approval" } as any,
      plan: { tasks: [{ kind: "reel" as const, agent: "social", reason: "2 reels a week.", aiCalls: 1 }], skipped: [] },
      runs: [{ createdAt: today, status: "done", tasks: [{ kind: "linkedin_post" as const, agent: "social", status: "done" as const, note: "Published a post on LinkedIn." }] }],
      schedule: { autopilot: "every day at 07:41 UTC", seoPages: "every day at 06:17 UTC", agents: "Mondays" },
      seoPages: { notDue: null, lastPublishedAt: null, lastFailed: null },
      weeklyReport: { enabled: true, emailReady: true, lastSentAt: null },
      results: {},
      now: NOW,
    };
    const by = Object.fromEntries(buildTeamView(base).map((member) => [member.id, member]));
    expect(by.social).toMatchObject({ state: "done", status: "Published a post on LinkedIn." });
    // Today's run already happened, so planned work is for tomorrow.
    expect(by.reels).toMatchObject({ state: "due", status: expect.stringContaining("Has work in tomorrow's run") });
    // NOW is Wednesday 16 Dec: the next report is Monday 21 Dec.
    expect(by.analyst).toMatchObject({ state: "waiting", status: expect.stringContaining("Next weekly report by email: Monday 21 Dec.") });
    expect(by.seo_writer).toMatchObject({ state: "due", status: expect.stringContaining("nothing comes to Approvals") });
    const monday = new Date("2026-12-21T09:00:00Z");
    const sent = Object.fromEntries(buildTeamView({ ...base, now: monday, weeklyReport: { enabled: true, emailReady: true, lastSentAt: "2026-12-21T06:30:00Z" } }).map((member) => [member.id, member]));
    expect(sent.analyst).toMatchObject({ state: "done", status: "Emailed the weekly report today." });
    // A failed report shows as a problem with the fix, not as "next report today".
    const failed = Object.fromEntries(buildTeamView({ ...base, now: monday, weeklyReport: { enabled: true, emailReady: true, lastSentAt: null, lastFailed: { at: "2026-12-21T06:30:00Z", error: "Resend refused the email (HTTP 403): The reply.subveris.com domain is not verified." } } }).map((member) => [member.id, member]));
    expect(failed.analyst).toMatchObject({ state: "problem", status: expect.stringContaining("The last weekly report could not be sent") });
    expect(failed.analyst.status).toContain("Monday 28 Dec");
    expect(failed.analyst.fix[0]).toContain("MARKETING_EMAIL_FROM");

    // One failed guide is not a problem: nothing went live and the next service is tried.
    const once = Object.fromEntries(buildTeamView({ ...base, seoPages: { notDue: null, lastPublishedAt: null, lastFailed: "The official cancel page could not be opened.", lastFailedTopic: "Paramount+", failedInARow: 1 } }).map((member) => [member.id, member]));
    expect(once.seo_writer).toMatchObject({ state: "due", status: "The guide for Paramount+ did not pass its checks, so it was not published: The official cancel page could not be opened. The next run tries another service; this one is tried again in 14 days." });
    const ranToday = Object.fromEntries(buildTeamView({ ...base, seoPages: { notDue: "A page failed less than 20 hours ago.", lastPublishedAt: null, lastFailed: "No sources.", lastFailedTopic: "Paramount+", lastFailedAt: NOW.toISOString(), failedInARow: 1 } }).map((member) => [member.id, member]));
    expect(ranToday.seo_writer).toMatchObject({ state: "tried", status: expect.stringMatching(/^Ran today\. The guide for Paramount\+ did not pass its checks.*Next try: tomorrow/) });
    const thrice = Object.fromEntries(buildTeamView({ ...base, seoPages: { notDue: null, lastPublishedAt: null, lastFailed: "No sources.", lastFailedTopic: "Hulu", failedInARow: 3 } }).map((member) => [member.id, member]));
    expect(thrice.seo_writer).toMatchObject({ state: "problem", status: expect.stringContaining("The last 3 guides did not pass their checks") });
  });

  it("lists what must be in place, and marks what is optional", () => {
    const items = readiness({ ai: true, email: true, unsubscribe: true, sender: false, social: [], reels: [], speech: false, searchConsole: true, youtube: true, creatorTopics: 0, replyTo: false });
    expect(items.find((item) => item.label.startsWith("AI"))).toMatchObject({ ok: true, required: true });
    expect(items.find((item) => item.label.startsWith("Email"))).toMatchObject({ ok: false, required: true });
    expect(items.find((item) => item.label.startsWith("At least one social"))).toMatchObject({ ok: false, required: true });
    // Search topics are optional: without them the creator search uses topics that fit Subveris.
    expect(items.find((item) => item.label.startsWith("YouTube"))).toMatchObject({ ok: true, required: false });
    expect(readiness({ ai: true, email: true, unsubscribe: true, sender: false, social: [], reels: [], speech: false, searchConsole: true, youtube: false, creatorTopics: 0, replyTo: false }).find((item) => item.label.startsWith("YouTube"))).toMatchObject({ ok: false, fix: expect.stringContaining("YouTube access") });
  });
});

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });

async function linkedInRow() {
  return {
    provider: "linkedin", status: "connected", account_label: "Alexi", account_id: "urn:li:person:abc123",
    scopes: ["openid", "profile", "w_member_social"],
    access_token_encrypted: await encryptToken("linkedin-access", TOKEN_KEY),
    refresh_token_encrypted: await encryptToken("linkedin-refresh", TOKEN_KEY),
    token_expires_at: new Date(Date.now() + 3600_000).toISOString(), metadata: {},
  };
}

function setup() {
  const { db, tables } = makeMarketingFakeDb();
  const prompts: string[] = [];
  const ctx: MarketingContext = {
    db, userId: ADMIN, adminUserIds: [ADMIN], json,
    llm: { name: "test", generate: teamAi(() => "A short post. More at subveris.com", { prompts }) },
    configuredSecrets: [], now: () => new Date(), sleep: async () => {}, tokenKey: TOKEN_KEY,
    fetch: async (url: string) => (/ugcPosts/.test(url) ? new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:7000" } }) : /resend/.test(url) ? json({ id: "re_1" }) : json({}, { status: 404 })),
    appOrigin: "https://subveris.com",
    email: { apiKey: "re_test", from: "Subveris <hello@subveris.example>", replyTo: "founder@subveris.example", senderAddress: "Teststraat, Gent, Belgium" },
    unsubscribeSecret: SECRET, apiBaseUrl: "https://project.supabase.co/functions/v1/api",
    getUserEmail: async (id) => (id === ADMIN ? "founder@subveris.example" : null),
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null, headers: res!.headers };
  };
  return { tables, call, prompts };
}

describe("team API", () => {
  it("shows the team, and the switch turns everything on and back to the earlier settings", async () => {
    const { call, tables } = setup();
    tables.marketing_integrations.push(await linkedInRow());
    await call("POST", "/marketing/autopilot/config", { enabled: false, postsPerWeek: 2, topics: ["My topic"] });

    const before = await call("GET", "/marketing/team");
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({ fullAuto: false, enabled: false, canGoBack: false });
    expect(before.body.team).toHaveLength(TEAM.length);
    expect(before.body.readiness.find((item: any) => item.label.startsWith("AI"))).toMatchObject({ ok: true });

    const on = await call("POST", "/marketing/team/full-auto", { on: true });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ fullAuto: true, enabled: true, canGoBack: true });
    const config = readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value);
    expect(config).toMatchObject({ autoOutreach: true, creatorReplies: true, postsPerWeek: 3, topics: ["My topic"], channels: ["linkedin"] });
    expect(tables.marketing_settings.find((row) => row.agent === "social")?.mode).toBe("automatic");
    // Turning it on twice keeps the first backup.
    await call("POST", "/marketing/team/full-auto", { on: true });

    const off = await call("POST", "/marketing/team/full-auto", { on: false });
    expect(off.body).toMatchObject({ fullAuto: false, enabled: false, canGoBack: false });
    const restored = readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value);
    expect(restored).toMatchObject({ autoOutreach: false, postsPerWeek: 2, topics: ["My topic"], backup: null });
    expect(tables.marketing_settings.find((row) => row.agent === "social")?.mode).toBe("approval");
    expect((await call("POST", "/marketing/team/full-auto", { on: "yes" })).status).toBe(400);
  });

  it("learns from earlier posts when it writes", async () => {
    const { call, tables, prompts } = setup();
    tables.marketing_integrations.push(await linkedInRow());
    const id = "abcdef12-0000-4000-8000-000000000001";
    tables.marketing_actions.push({ id, agent: "social", action_type: "post", platform: "linkedin", status: "executed", execution: "connected", title: "Free trials", body: "EARLIER POST THAT WORKED", metadata: { autopilot: true, topic: "Free trials", pick: "new" }, created_at: ago(20), updated_at: ago(20) });
    tables.marketing_campaign_visits.push({ campaign: campaignFor("social", id), day: ago(19).slice(0, 10), visits: 12 });
    await call("POST", "/marketing/team/full-auto", { on: true });
    await call("POST", "/marketing/autopilot/config", { postsPerWeek: 7, seoPages: false, aiVisibility: false, reels: false });
    const result = await call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    expect(result.body.status).toBe("done");
    const prompt = prompts.find((item) => item.includes("Topic:"))!;
    expect(prompt).toContain("Topic: Free trials");
    expect(prompt).toContain('Worked: "Free trials"');
    expect(prompt).toContain("EARLIER POST THAT WORKED");
    const post = tables.marketing_actions.find((row) => row.id !== id && row.platform === "linkedin")!;
    expect(post.metadata).toMatchObject({ topic: "Free trials", pick: "winner" });
  });

  it("applies a safety stop before sending, and tells the admin", async () => {
    const { call, tables } = setup();
    await call("POST", "/marketing/team/full-auto", { on: true });
    const actionId = "abcdef12-0000-4000-8000-0000000000aa";
    tables.marketing_actions.push({ id: actionId, agent: "influencer", action_type: "outreach_message", platform: "email", status: "executed", title: "Message", body: "Hi", metadata: {}, created_at: ago(3), updated_at: ago(3) });
    tables.marketing_email_sends.push({ id: "e1", action_id: actionId, recipient_email: "creator@example.org", kind: "outreach", status: "sent", created_at: ago(3), updated_at: ago(3) });
    tables.marketing_suppressions.push({ email: "creator@example.org", reason: "complained", source: "resend_webhook", created_at: ago(1) });
    const result = await call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    expect(result.body.status).toBe("done");
    const config = readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value);
    expect(config).toMatchObject({ autoOutreach: false, creatorReplies: false, autoNewsletter: true });
    expect(config.guardNotes[0]).toMatchObject({ key: "outreach" });
    const team = await call("GET", "/marketing/team");
    expect(team.body.safety.stops[0].reason).toContain("spam");
    expect(team.body.activity.some((item: any) => item.member === "Safety stop")).toBe(true);
  });

  it("stops all marketing from the signed link in the daily email, without a login", async () => {
    const { call, tables } = setup();
    await call("POST", "/marketing/team/full-auto", { on: true });
    const anonymous = { userId: null } as Partial<MarketingContext>;
    const redirect = await call("GET", "/marketing/stop?token=abc", undefined, anonymous);
    expect(redirect.status).toBe(303);
    expect(redirect.headers.get("Location")).toBe("https://subveris.com/marketing/stop?token=abc");
    expect((await call("POST", "/marketing/stop", { token: "abc" }, anonymous)).status).toBe(400);
    expect(readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value).hold).toBe(false);
    const token = await createMarketingStopToken(SECRET);
    const stopped = await call("POST", "/marketing/stop", { token }, anonymous);
    expect(stopped).toMatchObject({ status: 200, body: { stopped: true } });
    expect(readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value).hold).toBe(true);
  });
});

describe("creator outreach fit", () => {
  it("tells the AI to tie the mention to money only for creators", async () => {
    const { buildOutreachPrompt, CREATOR_FIT_RULE } = await import("../supabase/functions/api/marketing");
    const creator = buildOutreachPrompt({ name: "A channel", kind: "creator", topics: ["is chatgpt plus worth it"] }, { goal: "Ask" });
    expect(creator).toContain(CREATOR_FIT_RULE);
    expect(CREATOR_FIT_RULE).toMatch(/Do not suggest it for a video that compares which tool is better/);
    const person = buildOutreachPrompt({ name: "Someone", kind: "person" }, { goal: "Ask" });
    expect(person).not.toContain(CREATOR_FIT_RULE);
  });
});

describe("checking creator emails before they go out", () => {
  const LEAD_ID = "cccccccc-0000-4000-8000-0000000000c1";
  function recorder() {
    const sent: Array<{ url: string; body: any }> = [];
    const fetch = async (url: string, init?: RequestInit) => {
      const body = typeof init?.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : null;
      sent.push({ url, body });
      return /resend/.test(url) ? json({ id: `re_${sent.length}` }) : json({}, { status: 404 });
    };
    return { sent, fetch, emails: () => sent.filter((item) => item.url === "https://api.resend.com/emails").map((item) => item.body) };
  }
  async function withDraft() {
    const env = setup();
    const mail = recorder();
    env.tables.marketing_leads.push({ id: LEAD_ID, name: "Lisa Budget", kind: "creator", email: "lisa.collabs@example.org", platform: "instagram", handle: "@budgetwithlisa", audience_size: 48200, status: "new", score: 80, topics: ["budget tips"], source: "instagram_api", lawful_basis: "legitimate_interest", created_at: ago(1), updated_at: ago(1) });
    await env.call("POST", "/marketing/team/full-auto", { on: true });
    await env.call("POST", "/marketing/autopilot/config", { seoPages: false, aiVisibility: false, reels: false, postsPerWeek: 1 });
    const run = await env.call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null, fetch: mail.fetch as any });
    expect(run.body.status).toBe("done");
    const draft = env.tables.marketing_actions.find((row: any) => row.action_type === "outreach_message")!;
    return { ...env, mail, draft, run };
  }
  const linkFrom = (text: string, label: string) => new URL(text.match(new RegExp(`${label}: (\\S+)`))![1]);

  it("is on by default: with everything running by itself, the creator email waits and the founder gets it to check", async () => {
    const { draft, mail, tables, run } = await withDraft();
    expect(readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value)).toMatchObject({ autoOutreach: true, checkCreatorEmails: true });
    expect(draft.status).toBe("pending");
    const toCreator = mail.emails().filter((item) => JSON.stringify(item.to).includes("lisa.collabs"));
    expect(toCreator).toHaveLength(0);
    const check = mail.emails().find((item) => String(item.subject).startsWith("Check 1 email to Lisa Budget"))!;
    expect(check.to).toEqual(["founder@subveris.example"]);
    expect(check.text).toContain("To: lisa.collabs@example.org");
    expect(check.text).toContain("Instagram @budgetwithlisa, 48,200 followers");
    expect(check.text).toContain("Nothing is sent until you press Send.");
    expect(check.html).toContain("Send this email");
    expect(run.body.status).toBe("done");
    const send = linkFrom(check.text, "Send this email");
    expect(send.origin + send.pathname).toBe("https://subveris.com/marketing/approve");
    expect(send.searchParams.get("do")).toBe("send");
  });

  it("sends the exact email only after the tap on the page, once", async () => {
    const { draft, mail, call, tables } = await withDraft();
    const check = mail.emails().find((item) => String(item.subject).startsWith("Check"))!;
    const token = linkFrom(check.text, "Send this email").searchParams.get("token")!;
    const anonymous = { userId: null, fetch: mail.fetch as any } as Partial<MarketingContext>;
    // Opening the link (a mail scanner, or the page loading) sends nothing.
    const preview = await call("POST", "/marketing/approve/preview", { token }, anonymous);
    expect(preview.status).toBe(200);
    expect(preview.body.draft).toMatchObject({ creator: "Lisa Budget", to: "lisa.collabs@example.org", status: "pending", changed: false });
    expect(mail.emails().filter((item) => JSON.stringify(item.to).includes("lisa.collabs"))).toHaveLength(0);
    expect((await call("POST", "/marketing/approve", { token: "forged.token" }, anonymous)).status).toBe(400);

    const sent = await call("POST", "/marketing/approve", { token, decision: "send" }, anonymous);
    expect(sent.status).toBe(200);
    expect(sent.body.done).toBe("sent");
    expect(tables.marketing_actions.find((row: any) => row.id === draft.id)!.status).toBe("executed");
    expect(mail.emails().filter((item) => JSON.stringify(item.to).includes("lisa.collabs"))).toHaveLength(1);
    const again = await call("POST", "/marketing/approve", { token, decision: "send" }, anonymous);
    expect(again.status).toBe(409);
    expect(again.body.error).toContain("already sent");
    expect(mail.emails().filter((item) => JSON.stringify(item.to).includes("lisa.collabs"))).toHaveLength(1);
  });

  it("drops it with Don't send, and refuses a link for a draft that was edited since", async () => {
    const { draft, mail, call, tables } = await withDraft();
    const check = mail.emails().find((item) => String(item.subject).startsWith("Check"))!;
    const token = linkFrom(check.text, "Don't send").searchParams.get("token")!;
    const anonymous = { userId: null, fetch: mail.fetch as any } as Partial<MarketingContext>;
    const row = tables.marketing_actions.find((item: any) => item.id === draft.id)!;
    const original = row.body;
    row.body = `${original}\nEdited.`;
    const edited = await call("POST", "/marketing/approve", { token, decision: "send" }, anonymous);
    expect(edited.status).toBe(409);
    expect(edited.body.error).toContain("edited");
    row.body = original;
    const skipped = await call("POST", "/marketing/approve", { token, decision: "skip" }, anonymous);
    expect(skipped.body.done).toBe("skipped");
    expect(row.status).toBe("rejected");
    expect(mail.emails().filter((item) => JSON.stringify(item.to).includes("lisa.collabs"))).toHaveLength(0);
  });

  it("sends nothing while marketing is stopped, and goes back to sending by itself when turned off", async () => {
    const { mail, call, tables } = await withDraft();
    const check = mail.emails().find((item) => String(item.subject).startsWith("Check"))!;
    const token = linkFrom(check.text, "Send this email").searchParams.get("token")!;
    await call("POST", "/marketing/autopilot/hold", { hold: true });
    const held = await call("POST", "/marketing/approve", { token, decision: "send" }, { userId: null, fetch: mail.fetch as any });
    expect(held.status).toBe(423);
    await call("POST", "/marketing/autopilot/hold", { hold: false });
    const noReplyTo = await call("POST", "/marketing/approve", { token, decision: "send" }, { userId: null, fetch: mail.fetch as any, email: { apiKey: "re_test", from: "Subveris <hello@subveris.example>", replyTo: null, senderAddress: "Teststraat, Gent, Belgium" } });
    expect(noReplyTo.status).toBe(503);
    expect(noReplyTo.body.error).toContain("MARKETING_REPLY_TO");
    await call("POST", "/marketing/autopilot/hold", { hold: true });
    expect(tables.marketing_actions.find((row: any) => row.action_type === "outreach_message")!.status).toBe("pending");
    expect(mail.emails().filter((item) => JSON.stringify(item.to).includes("lisa.collabs"))).toHaveLength(0);

    const off = await call("POST", "/marketing/team/check-creator-emails", { on: false });
    expect(off.body.checkCreatorEmails).toBe(false);
    // Turning "run everything by itself" off and on keeps this choice.
    await call("POST", "/marketing/team/full-auto", { on: false });
    expect(readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value).checkCreatorEmails).toBe(false);
    expect((await call("POST", "/marketing/team/check-creator-emails", { on: "yes" })).status).toBe(400);
  });
});
