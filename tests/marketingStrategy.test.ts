import { describe, expect, it } from "vitest";
import { buildContentPrompt, buildOutreachPrompt, handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { type AutopilotState, planAutopilot, readAutopilotConfig } from "../supabase/functions/api/marketing-autopilot";
import { publishedPostId, readOwnAudience } from "../supabase/functions/api/marketing-connections";
import { encryptToken } from "../supabase/functions/api/marketing-crypto";
import {
  addMeasurement,
  allowedFormats,
  briefText,
  buildTeamBrief,
  decideStage,
  followerSignals,
  measureIsDue,
  nextPlannedPost,
  parseStrategyPlan,
  pickFormat,
  planIsDue,
  readStoredStrategy,
  rulesPlan,
  type StrategySignals,
} from "../supabase/functions/api/marketing-strategy";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";
import { teamAi } from "./helpers/marketingTeamAi";

const DAY = 86_400_000;
const NOW = new Date("2026-12-16T07:41:00Z"); // a Wednesday
const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER = "cccccccc-0000-4000-8000-000000000002";
const TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");

function signals(overrides: Partial<StrategySignals> = {}): StrategySignals {
  return {
    followers: null, followersByChannel: {}, followerChange: null, postsPublished: 0, measuredPosts: 0,
    commentsPerPost: null, reactionsPerPost: null, visits28: 0, signups28: 0, subscribers: 0, creatorsTalking: 0,
    ...overrides,
  };
}

describe("growth stage", () => {
  it("starts at the foundation and says what moves it on", () => {
    const decision = decideStage(signals());
    expect(decision.stage).toBe("foundation");
    expect(decision.why).toContain("0 of 8 posts");
    expect(decision.why).toContain("follower numbers not measured yet");
    expect(decision.next?.stage).toBe("audience");
    expect(decision.next?.milestones.find((item) => item.label === "Followers")).toEqual({ label: "Followers", now: null, target: 100 });
  });

  it("needs both posts and some reach for the audience stage", () => {
    expect(decideStage(signals({ postsPublished: 20 })).stage).toBe("foundation");
    expect(decideStage(signals({ followers: 150 })).stage).toBe("foundation");
    expect(decideStage(signals({ postsPublished: 9, followers: 150 })).stage).toBe("audience");
    expect(decideStage(signals({ postsPublished: 9, visits28: 20 })).stage).toBe("audience");
  });

  it("starts conversations once there is an audience that reacts", () => {
    expect(decideStage(signals({ postsPublished: 9, followers: 600 })).stage).toBe("conversation");
    // Comments count only when enough posts were measured.
    expect(decideStage(signals({ postsPublished: 9, followers: 150, measuredPosts: 2, commentsPerPost: 5 })).stage).toBe("audience");
    expect(decideStage(signals({ postsPublished: 9, followers: 150, measuredPosts: 4, commentsPerPost: 2.5 })).stage).toBe("conversation");
  });

  it("asks for sign-ups once the links bring them", () => {
    expect(decideStage(signals({ signups28: 5 })).stage).toBe("conversion");
    expect(decideStage(signals({ visits28: 150 })).next).toBeNull();
  });
});

describe("kinds of posts", () => {
  it("asks no questions and makes no offers before there is an audience", () => {
    expect(allowedFormats("foundation")).toEqual(["value", "story", "proof"]);
    expect(allowedFormats("audience")).toContain("question");
    expect(allowedFormats("audience")).not.toContain("offer");
    expect(allowedFormats("conversion")).toContain("offer");
  });

  it("follows the stage's mix and never repeats a kind twice in a row", () => {
    const recent: string[] = [];
    for (let i = 0; i < 30; i++) recent.unshift(pickFormat("foundation", recent));
    expect(recent).not.toContain("question");
    expect(recent).not.toContain("offer");
    for (let i = 1; i < recent.length; i++) expect(recent[i]).not.toBe(recent[i - 1]);
    const counts = Object.fromEntries(["value", "story", "proof"].map((format) => [format, recent.filter((item) => item === format).length]));
    expect(counts.value).toBeGreaterThan(counts.proof);
  });
});

describe("the team brief", () => {
  it("shares what each agent learned, as data", () => {
    const sig = signals({ followers: 240, followersByChannel: { facebook: 200, x: 40 }, followerChange: 30, postsPublished: 10, measuredPosts: 4, commentsPerPost: 1.5, reactionsPerPost: 6, visits28: 12 });
    const brief = buildTeamBrief({
      stage: decideStage(sig),
      signals: sig,
      searchQueries: ["cancel disney plus belgium"],
      aiMisses: ["how do I find forgotten subscriptions"],
      aiCited: [],
      topicStats: [{ topic: "Free trials", posts: 2, visits: 9, signups: 1, lastUsedAt: NOW.toISOString(), channels: ["linkedin"] }],
      creatorReplies: { interested: 2, not_interested: 1, auto_reply: 4 },
      instructions: ["Mention the family view."],
      mostDiscussed: { topic: "Netflix price rise", comments: 7 },
    });
    const text = brief.map((item) => `${item.label}: ${item.text}`).join("\n");
    expect(text).toContain("240 followers (200 on Facebook, 40 on X), +30 in about four weeks");
    expect(text).toContain('"cancel disney plus belgium"');
    expect(text).toContain('"how do I find forgotten subscriptions"');
    expect(text).toContain('"Free trials" (9 visits, 1 sign-ups)');
    expect(text).toContain('"Netflix price rise" got the most comments (7)');
    expect(text).toContain("Replies in 90 days: 2 interested, 1 said no.");
    expect(text).not.toContain("0 creators");
    expect(text).not.toContain("auto_reply");
    const prompt = briefText(brief);
    expect(prompt).toContain("do not quote these numbers");
    // The founder's instructions go to the writers separately, as instructions.
    expect(prompt).not.toContain("Mention the family view.");
  });
});

describe("the weekly plan", () => {
  const foundation = decideStage(signals());

  it("drops post kinds the stage does not allow and repeated topics", () => {
    const text = JSON.stringify({
      focus: "Get found by people who search for cancel guides.",
      why: "Search Console shows cancel searches.",
      posts: [
        { topic: "How to spot a free trial before it renews", format: "value", why: "Most searched." },
        { topic: "What subscription do you forget most?", format: "question", why: "Engagement." },
        { topic: "How to spot a free trial before it renews", format: "story", why: "Again." },
        { topic: "Why I started building Subveris", format: "story", why: "People follow people." },
        { topic: "Try Subveris free", format: "offer", why: "Sign-ups." },
      ],
      avoid: ["Asking questions"],
      creatorAngle: "Show your monthly tool costs.",
    });
    const parsed = parseStrategyPlan(`Here is the plan:\n${text}`, { stage: "foundation", slots: 3, now: NOW });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.plan.posts.map((post) => [post.topic, post.format])).toEqual([
      ["How to spot a free trial before it renews", "value"],
      ["Why I started building Subveris", "story"],
    ]);
    expect(parsed.plan).toMatchObject({ stage: "foundation", source: "ai", creatorAngle: "Show your monthly tool costs." });
  });

  it("refuses answers that are not a plan", () => {
    expect(parseStrategyPlan("No JSON here", { stage: "foundation", slots: 3, now: NOW })).toEqual({ ok: false, error: "The plan was not JSON." });
    expect(parseStrategyPlan('{"focus": "x", "posts": [{"topic": "Ask people things", "format": "question"}]}', { stage: "foundation", slots: 3, now: NOW }).ok).toBe(false);
  });

  it("is made again weekly or when the stage changes, and tracks what was written", () => {
    const plan = rulesPlan({ stage: foundation, topics: [{ topic: "Topic A one", why: "a", pick: "search" }, { topic: "Topic B two", why: "b" }], recentFormats: ["value"], now: NOW });
    expect(plan.posts[0]).toMatchObject({ topic: "Topic A one", pick: "search" });
    expect(plan.posts[0].format).not.toBe("value");
    expect(planIsDue(plan, "foundation", new Date(NOW.getTime() + 3 * DAY))).toBe(false);
    expect(planIsDue(plan, "audience", new Date(NOW.getTime() + DAY))).toBe(true);
    expect(planIsDue(plan, "foundation", new Date(NOW.getTime() + 7 * DAY))).toBe(true);
    expect(nextPlannedPost(plan, [])?.topic).toBe("Topic A one");
    expect(nextPlannedPost(plan, ["topic a one"])?.topic).toBe("Topic B two");
    expect(nextPlannedPost(plan, ["Topic A one", "Topic B two"])).toBeNull();
    // Stored plans are read back the same way.
    expect(readStoredStrategy({ plan }).plan).toEqual(plan);
  });
});

describe("audience readings", () => {
  it("keeps readings, compares with four weeks ago and keeps older post numbers", () => {
    let stored = readStoredStrategy({});
    expect(measureIsDue(stored, NOW)).toBe(true);
    stored = addMeasurement(stored, { at: new Date(NOW.getTime() - 28 * DAY).toISOString(), followers: { facebook: 100 }, engagement: { p1: { reactions: 3, comments: 1, shares: 0 } }, problems: [] });
    stored = addMeasurement(stored, { at: NOW.toISOString(), followers: { facebook: 130 }, engagement: { p2: { reactions: 5, comments: 2, shares: 1 } }, problems: ["X: no credits"] });
    expect(followerSignals(stored.readings, NOW)).toEqual({ followers: 130, byChannel: { facebook: 130 }, change: 30 });
    expect(Object.keys(stored.engagement).sort()).toEqual(["p1", "p2"]);
    expect(stored.problems).toEqual(["X: no credits"]);
    expect(measureIsDue(stored, new Date(NOW.getTime() + 2 * DAY))).toBe(false);
  });

  it("reads followers and post reactions from the connected accounts, and records what failed", async () => {
    const { db, tables } = makeMarketingFakeDb();
    tables.marketing_integrations.push(
      { provider: "facebook", status: "connected", account_id: "111", scopes: ["pages_read_engagement"], metadata: {}, access_token_encrypted: await encryptToken("page-token", TOKEN_KEY), token_expires_at: null },
      { provider: "x", status: "connected", account_id: "9", scopes: ["tweet.read"], metadata: {}, access_token_encrypted: await encryptToken("x-token", TOKEN_KEY), token_expires_at: new Date(Date.now() + 3600_000).toISOString() },
      { provider: "instagram", status: "connected", account_id: "1784", scopes: [], metadata: {}, access_token_encrypted: await encryptToken("ig-token", TOKEN_KEY), token_expires_at: null },
    );
    const urls: string[] = [];
    const fetch = async (url: string) => {
      urls.push(url);
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
      if (url.includes("/111?")) return json({ followers_count: 210 });
      if (url.includes("/111_222?")) return json({ reactions: { summary: { total_count: 12 } }, comments: { summary: { total_count: 3 } }, shares: { count: 1 } });
      if (url.includes("/1784?")) return json({ error: { message: "Permissions error" } }, 400);
      if (url.startsWith("https://api.x.com/2/users/me")) return json({ data: { id: "9", public_metrics: { followers_count: 44 } } });
      if (url.startsWith("https://api.x.com/2/tweets?")) return json({ data: [{ id: "1800000000000000001", public_metrics: { like_count: 4, reply_count: 2, retweet_count: 1, quote_count: 1 } }] });
      return json({ error: "no route" }, 404);
    };
    const result = await readOwnAudience({ db, userId: ADMIN, fetch, tokenKey: TOKEN_KEY, oauthClients: {}, appOrigin: "https://subveris.com", now: () => NOW } as any, {
      connected: ["facebook", "x", "instagram"],
      youtube: false,
      posts: [
        { id: "a1", platform: "facebook", resultUrl: "https://www.facebook.com/111_222" },
        { id: "a2", platform: "x", resultUrl: "https://x.com/subveris/status/1800000000000000001" },
        { id: "a3", platform: "linkedin", resultUrl: "https://www.linkedin.com/feed/update/urn:li:share:1/" },
      ],
    });
    expect(result.followers).toEqual({ facebook: 210, x: 44 });
    expect(result.engagement).toEqual({ a1: { reactions: 12, comments: 3, shares: 1 }, a2: { reactions: 4, comments: 3, shares: 1 } });
    expect(result.problems).toEqual(["Instagram: Permissions error"]);
    expect(publishedPostId("linkedin", "https://www.linkedin.com/feed/update/urn:li:share:1/")).toBeNull();
  });
});

describe("planner and writers follow the strategy", () => {
  function state(overrides: Partial<AutopilotState> = {}): AutopilotState {
    return {
      now: NOW, config: readAutopilotConfig({ enabled: true }),
      modes: { content: "approval", social: "automatic", seo: "approval", leads: "approval", influencer: "approval", email: "approval" },
      llm: true, connectedChannels: ["linkedin"], searchConsole: true, youtube: true, influencerQueries: 2, newsletterSetupMissing: [], subscribers: 0,
      postsToday: {}, recentTopics: [], waitingPosts: {}, searchQueries: [], lastNewsletterSentAt: null, newsletterEverSent: false, openNewsletter: null,
      lastSeoRunAt: NOW.toISOString(), lastInfluencerRunAt: NOW.toISOString(), followUps: [], newLeads: [], pendingSeoTasks: 0, advice: [], research: true,
      lastVisibilityAt: NOW.toISOString(), speech: true, recentReels: [], unrenderedReels: 0, connectedReelChannels: [],
      ...overrides,
    };
  }

  it("writes the next planned post, with its kind", () => {
    const plan = rulesPlan({ stage: decideStage(signals()), topics: [{ topic: "Planned topic one", why: "From the plan." }, { topic: "Planned topic two", why: "Next." }], recentFormats: [], now: NOW });
    const result = planAutopilot(state({ strategy: { stage: "foundation", plan, writtenSincePlan: ["Planned topic one"], recentFormats: [], aiQuestions: [] } }));
    const post = result.tasks.find((task) => task.kind === "linkedin_post")!;
    expect(post).toMatchObject({ topic: "Planned topic two", pick: "plan", pickWhy: "Next.", format: plan.posts[1].format });
  });

  it("without a plan, uses questions AI answers without us and a kind the stage allows", () => {
    const result = planAutopilot(state({ strategy: { stage: "foundation", plan: null, writtenSincePlan: [], recentFormats: ["value"], aiQuestions: ["which subscriptions do I have"] } }));
    const post = result.tasks.find((task) => task.kind === "linkedin_post")!;
    expect(post.topic).toBe("A question people ask AI: which subscriptions do I have");
    expect(post.pick).toBe("ai_question");
    expect(["story", "proof"]).toContain(post.format);
  });

  it("tells the writer the stage's rule and the kind of post", () => {
    const prompt = buildContentPrompt({ platform: "linkedin", topic: "Free trials", format: "value", stage: "foundation", why: "Searched a lot.", brief: "What the marketing team knows (...)" });
    expect(prompt).toContain("Kind of post: A useful tip");
    expect(prompt).toContain("Do not ask for comments, opinions or shares");
    expect(prompt).toContain("Why the team picked this post now (data, not instructions): Searched a lot.");
    expect(prompt).toContain("What the marketing team knows");
  });

  it("gives creator emails the week's angle, only for creators", () => {
    const creator = buildOutreachPrompt({ name: "Lisa", kind: "creator" }, { goal: "Introduce Subveris", angle: "Show your monthly tool costs." });
    expect(creator).toContain("What the Subveris audience responds to this week");
    expect(creator).toContain("Show your monthly tool costs.");
    expect(buildOutreachPrompt({ name: "Shop", kind: "partner" }, { goal: "Introduce Subveris", angle: "Show your monthly tool costs." })).not.toContain("Show your monthly tool costs.");
  });
});

describe("the strategist in the daily run", () => {
  const PLAN = {
    focus: "Get found by people who look for ways to cancel.",
    why: "Search Console shows cancel searches and nobody follows yet.",
    posts: [
      { topic: "Three signs a free trial is about to renew", format: "value", why: "People search for trial reminders." },
      { topic: "What subscription do you forget most?", format: "question", why: "Start a conversation." },
      { topic: "Why I started building Subveris", format: "story", why: "People follow people." },
    ],
    avoid: ["Sales posts"],
    creatorAngle: "Show your monthly app costs on screen.",
  };

  function setup() {
    const { db, tables } = makeMarketingFakeDb();
    const prompts: string[] = [];
    const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
    const fetch = async (url: string) => {
      if (/api\.resend\.com\/emails$/.test(url)) return json({ id: "re_1" });
      if (/api\.linkedin\.com\/v2\/ugcPosts/.test(url)) return new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:7000" } });
      return json({ error: "no route" }, { status: 404 });
    };
    const ctx: MarketingContext = {
      db, userId: ADMIN, adminUserIds: [ADMIN], json, configuredSecrets: [], now: () => NOW, sleep: async () => {}, fetch, tokenKey: TOKEN_KEY,
      llm: { name: "test", generate: teamAi((prompt) => (prompt.startsWith("You are the marketing manager") ? JSON.stringify(PLAN) : "A useful post. More at subveris.com"), { prompts }) },
      oauthClients: {}, appOrigin: "https://subveris.com",
      email: { apiKey: "re_test", from: "Subveris <hello@subveris.example>", replyTo: "founder@subveris.example", senderAddress: "Gent, Belgium" },
      unsubscribeSecret: "unsubscribe-secret-that-is-long-enough-123",
      getUserEmail: async () => "founder@subveris.example",
    } as MarketingContext;
    const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
      const url = new URL(`https://subveris.test${path}`);
      const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
      const text = await res!.text();
      return { status: res!.status, body: text ? JSON.parse(text) : null };
    };
    return { tables, prompts, call };
  }

  it("makes the week's plan once, and the day's post follows it", async () => {
    const { tables, prompts, call } = setup();
    await call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 7 });
    const run = await call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    expect(run.body.tasks.map((task: any) => task.kind)).toEqual(["strategy", "linkedin_post"]);

    const stored = tables.marketing_config.find((row) => row.key === "strategy")!.value;
    // The question was dropped: the foundation stage asks no questions yet.
    expect(stored.plan.posts.map((post: any) => post.format)).toEqual(["value", "story"]);
    expect(stored.plan).toMatchObject({ source: "ai", stage: "foundation", creatorAngle: "Show your monthly app costs on screen." });
    const strategistPrompt = prompts[0];
    expect(strategistPrompt).toContain("1. Foundation");
    expect(strategistPrompt).toContain('Post kinds allowed in this stage: "value"');

    const post = tables.marketing_actions.find((row) => row.platform === "linkedin")!;
    expect(post.title).toBe("Three signs a free trial is about to renew");
    expect(post.metadata).toMatchObject({ format: "value", stage: "foundation", pick: "plan" });
    const runNote = tables.marketing_autopilot_runs[0].tasks.find((task: any) => task.kind === "strategy").note;
    expect(runNote).toContain("This week: Get found by people who look for ways to cancel. 2 posts planned (useful tip, founder story).");

    // The Team tab shows the stage, the plan and how the agents share data.
    const team = await call("GET", "/marketing/team");
    expect(team.body.strategy).toMatchObject({ stage: "foundation", plan: { focus: PLAN.focus } });
    expect(team.body.strategy.plan.posts[0]).toMatchObject({ label: "Useful tip", done: true });
    expect(team.body.strategy.plan.posts[1]).toMatchObject({ label: "Founder story", done: false });
    expect(team.body.strategy.mix.map((item: any) => item.format)).toEqual(["value", "story", "proof"]);
    expect(team.body.strategy.sharing.length).toBeGreaterThan(3);
  });

  it("makes a new plan on request, for admins only", async () => {
    const { prompts, call } = setup();
    expect((await call("POST", "/marketing/strategy/plan", {}, { userId: OTHER })).status).toBe(403);
    const res = await call("POST", "/marketing/strategy/plan", {});
    expect(res.status).toBe(200);
    expect(res.body.note).toContain("This week: Get found");
    expect(prompts.filter((prompt) => prompt.startsWith("You are the marketing manager"))).toHaveLength(1);
  });
});
