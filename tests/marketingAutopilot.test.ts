import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import {
  type AutopilotState,
  buildAutopilotDigest,
  parseAutopilotUpdate,
  pickTopic,
  planAutopilot,
  postDays,
  readAutopilotConfig,
} from "../supabase/functions/api/marketing-autopilot";
import { encryptToken } from "../supabase/functions/api/marketing-crypto";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";
import { teamAi } from "./helpers/marketingTeamAi";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const SUBSCRIBER = "bbbbbbbb-0000-4000-8000-00000000000a";
const TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");
const DAY = 86_400_000;
// A Wednesday: a posting day with the default 3 posts a week (Mon, Wed, Fri).
const WEDNESDAY = new Date("2026-12-16T07:41:00Z");

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

// ---------------------------------------------------------------------------
// The manager's decisions (pure)
// ---------------------------------------------------------------------------

function state(overrides: Partial<AutopilotState> = {}): AutopilotState {
  return {
    now: WEDNESDAY,
    config: readAutopilotConfig({ enabled: true }),
    modes: { content: "approval", social: "automatic", seo: "approval", leads: "approval", influencer: "approval", email: "approval" },
    llm: true,
    connectedChannels: ["linkedin"],
    searchConsole: true,
    youtube: true,
    influencerQueries: 2,
    newsletterSetupMissing: [],
    subscribers: 40,
    postsToday: {},
    recentTopics: [],
    waitingPosts: {},
    searchQueries: [],
    lastNewsletterSentAt: new Date(WEDNESDAY.getTime() - 40 * DAY).toISOString(),
    newsletterEverSent: true,
    openNewsletter: null,
    lastSeoRunAt: new Date(WEDNESDAY.getTime() - 2 * DAY).toISOString(),
    lastInfluencerRunAt: new Date(WEDNESDAY.getTime() - 2 * DAY).toISOString(),
    creatorsWaiting: 5,
    followUps: [],
    newLeads: [],
    pendingSeoTasks: 0,
    advice: [],
    research: true,
    lastVisibilityAt: null,
    speech: true,
    recentReels: [],
    unrenderedReels: 0,
    connectedReelChannels: [],
    ...overrides,
  };
}

const kinds = (plan: ReturnType<typeof planAutopilot>) => plan.tasks.map((task) => task.kind);
const skippedReason = (plan: ReturnType<typeof planAutopilot>, kind: string) => plan.skipped.find((item) => item.kind === kind);

describe("Autopilot settings", () => {
  it("starts off, with safe defaults", () => {
    expect(readAutopilotConfig(undefined)).toEqual({
      enabled: false, hold: false, autoNewsletter: true, autoLimits: true, digest: true,
      postsPerWeek: 3, newsletterEveryDays: 28, aiCallsPerRun: 12, language: "en", topics: [], channels: ["linkedin"],
      seoPages: false, seoPagesPerWeek: 2, pageTopics: [], aiVisibility: false, visibilityQuestions: [], instructions: [],
      reels: false, reelsPerWeek: 2, reelChannels: ["tiktok", "youtube"], reelExamples: [], viralAccounts: [], viralSource: "instagram", autoOutreach: false, creatorReplies: false, checkCreatorEmails: true,
      fullAuto: false, guardNotes: [], backup: null,
    });
    // Out-of-range stored values fall back to the defaults.
    expect(readAutopilotConfig({ postsPerWeek: 50, newsletterEveryDays: 2, language: "de" })).toMatchObject({ postsPerWeek: 3, newsletterEveryDays: 28, language: "en" });
  });

  it("validates changes and never lets the settings form lift the stop switch", () => {
    const current = readAutopilotConfig({ enabled: false, hold: true });
    expect(parseAutopilotUpdate({ postsPerWeek: 8 }, current)).toMatchObject({ ok: false });
    expect(parseAutopilotUpdate({ postsPerWeek: 2.5 }, current)).toMatchObject({ ok: false });
    expect(parseAutopilotUpdate({ language: "de" }, current)).toMatchObject({ ok: false });
    expect(parseAutopilotUpdate({ enabled: "yes" }, current)).toMatchObject({ ok: false });
    expect(parseAutopilotUpdate({ topics: "Free trials" }, current)).toMatchObject({ ok: false });
    const ok = parseAutopilotUpdate({ enabled: true, hold: false, postsPerWeek: 5, topics: ["  Free   trials ", "free trials", "", "Family plans"] }, current);
    expect(ok).toEqual({ ok: true, value: { ...current, enabled: true, postsPerWeek: 5, topics: ["Free trials", "Family plans"] } });
    if (ok.ok) expect(ok.value.hold).toBe(true);
  });

  it("spreads posts over the week", () => {
    expect(postDays(0)).toEqual([]);
    expect(postDays(3)).toEqual([1, 3, 5]);
    expect(postDays(7)).toHaveLength(7);
  });

  it("picks search terms first, skips recent topics and reuses the oldest one last", () => {
    expect(pickTopic(["A", "B"], ["cancel netflix"], [])).toBe("What people search for: cancel netflix");
    expect(pickTopic(["A", "B"], [], ["A"])).toBe("B");
    // Everything used: the one used longest ago (last in the newest-first list) comes back.
    expect(pickTopic(["A", "B", "C"], [], ["C", "A", "B"])).toBe("B");
  });
});

describe("Autopilot plan", () => {
  it("publishes a LinkedIn post by itself only when LinkedIn is connected and Social is on Automatic", () => {
    const auto = planAutopilot(state());
    expect(auto.tasks.find((task) => task.kind === "linkedin_post")).toMatchObject({ publish: true, agent: "social" });

    const approval = planAutopilot(state({ modes: { ...state().modes, social: "approval" } }));
    expect(approval.tasks.find((task) => task.kind === "linkedin_post")).toMatchObject({ publish: false });

    const notConnected = planAutopilot(state({ connectedChannels: [] }));
    expect(notConnected.tasks.find((task) => task.kind === "linkedin_post")).toMatchObject({ publish: false });
    expect(notConnected.tasks.find((task) => task.kind === "linkedin_post")!.reason).toContain("post it by hand");
  });

  it("does not post on other days, twice a day, while drafts pile up, or without AI", () => {
    const thursday = planAutopilot(state({ now: new Date("2026-12-17T07:41:00Z") }));
    expect(kinds(thursday)).not.toContain("linkedin_post");
    expect(skippedReason(thursday, "linkedin_post")!.reason).toBe("Not a posting day. Next post: Friday.");

    expect(skippedReason(planAutopilot(state({ postsToday: { linkedin: 1 } })), "linkedin_post")!.reason).toContain("already done");

    const piled = planAutopilot(state({ connectedChannels: [], waitingPosts: { linkedin: 7 } }));
    expect(kinds(piled)).not.toContain("linkedin_post");
    expect(skippedReason(piled, "linkedin_post")).toMatchObject({ blocker: true });

    const noAi = planAutopilot(state({ llm: false }));
    expect(kinds(noAi)).not.toContain("linkedin_post");
    expect(skippedReason(noAi, "linkedin_post")).toMatchObject({ blocker: true });

    expect(kinds(planAutopilot(state({ modes: { ...state().modes, social: "manual" } })))).not.toContain("linkedin_post");
  });

  it("sends a newsletter by itself only after one was sent by hand", () => {
    const first = planAutopilot(state({ newsletterEverSent: false, lastNewsletterSentAt: null }));
    expect(first.tasks.find((task) => task.kind === "newsletter")).toMatchObject({ send: false });
    expect(first.tasks.find((task) => task.kind === "newsletter")!.reason).toContain("first one always waits");

    expect(planAutopilot(state()).tasks.find((task) => task.kind === "newsletter")).toMatchObject({ send: true });
    const off = planAutopilot(state({ config: readAutopilotConfig({ enabled: true, autoNewsletter: false }) }));
    expect(off.tasks.find((task) => task.kind === "newsletter")).toMatchObject({ send: false });
  });

  it("waits between newsletters and never writes a second one while one is open", () => {
    const recent = planAutopilot(state({ lastNewsletterSentAt: new Date(WEDNESDAY.getTime() - 10 * DAY).toISOString() }));
    expect(kinds(recent)).not.toContain("newsletter");
    expect(skippedReason(recent, "newsletter")!.reason).toBe("The last newsletter went out 10 days ago. Next one from 2027-01-03.");

    const pending = planAutopilot(state({ openNewsletter: { id: "n1", status: "pending", autopilot: true, error: null } }));
    expect(kinds(pending)).not.toContain("newsletter");
    expect(skippedReason(pending, "newsletter")!.reason).toContain("waits for your approval");

    const partly = planAutopilot(state({ openNewsletter: { id: "n1", status: "approved", autopilot: true, error: "200 subscribers left. Press Send again to continue." } }));
    expect(kinds(partly)[0]).toBe("newsletter_continue");
    expect(kinds(partly)).not.toContain("newsletter");

    // One the admin approved is theirs to send.
    const admins = planAutopilot(state({ openNewsletter: { id: "n1", status: "approved", autopilot: false, error: null } }));
    expect(kinds(admins)).not.toContain("newsletter_continue");

    const noSetup = planAutopilot(state({ newsletterSetupMissing: ["RESEND_API_KEY"] }));
    expect(skippedReason(noSetup, "newsletter")).toMatchObject({ blocker: true });
    expect(kinds(planAutopilot(state({ subscribers: 0 })))).not.toContain("newsletter");
  });

  it("drafts messages to leads for approval, five per AI call", () => {
    const leads = Array.from({ length: 12 }, (_, index) => ({ id: `lead-${index}`, name: `Lead ${index}`, score: 70 }));
    const plan = planAutopilot(state({ followUps: leads.slice(0, 5), newLeads: leads, config: readAutopilotConfig({ enabled: true, aiCallsPerRun: 30 }) }));
    expect(plan.tasks.find((task) => task.kind === "follow_ups")).toMatchObject({ aiCalls: 1 });
    expect(plan.tasks.find((task) => task.kind === "follow_ups")!.leadIds).toHaveLength(5);
    // At most ten first messages a run: two AI calls.
    expect(plan.tasks.find((task) => task.kind === "first_messages")).toMatchObject({ aiCalls: 2 });
    expect(plan.tasks.find((task) => task.kind === "first_messages")!.leadIds).toHaveLength(10);
    expect(plan.tasks.find((task) => task.kind === "first_messages")!.reason).toContain("Each draft waits for your OK");
  });

  it("keeps to the AI budget of one run", () => {
    const leads = Array.from({ length: 5 }, (_, index) => ({ id: `lead-${index}`, name: `Lead ${index}`, score: 70 }));
    const plan = planAutopilot(state({ config: readAutopilotConfig({ enabled: true, aiCallsPerRun: 3 }), followUps: leads, newLeads: leads }));
    // The post (written and reviewed: 2) + the five follow-ups (one AI call) fit; the newsletter (2) and first messages wait.
    expect(kinds(plan)).toEqual(["linkedin_post", "follow_ups"]);
    expect(plan.tasks.find((task) => task.kind === "follow_ups")!.leadIds).toHaveLength(5);
    expect(skippedReason(plan, "newsletter")!.reason).toContain("AI budget");
    expect(skippedReason(plan, "first_messages")!.reason).toContain("AI budget");
  });

  it("catches up on the weekly scans and says what is missing", () => {
    const overdue = planAutopilot(state({ lastSeoRunAt: null, lastInfluencerRunAt: new Date(WEDNESDAY.getTime() - 9 * DAY).toISOString() }));
    expect(kinds(overdue)).toEqual(expect.arrayContaining(["seo_scan", "creator_scan"]));
    expect(kinds(planAutopilot(state()))).not.toContain("seo_scan");
    const noGoogle = planAutopilot(state({ searchConsole: false, youtube: false, lastSeoRunAt: null }));
    expect(skippedReason(noGoogle, "seo_scan")).toMatchObject({ blocker: true });
    expect(skippedReason(noGoogle, "creator_scan")).toMatchObject({ blocker: true });
  });

  it("searches for creators daily while few wait for a first email, and still runs when the AI budget is tight", () => {
    const fewWaiting = planAutopilot(state({ creatorsWaiting: 2 }));
    const scan = fewWaiting.tasks.find((task) => task.kind === "creator_scan")!;
    expect(scan.reason).toMatch(/Only 2 new creators with a business email wait/);
    expect(scan.maxDrafts).toBeGreaterThanOrEqual(0);
    // One fit check, and five first emails per AI call.
    expect(scan.aiCalls).toBe(1 + Math.ceil(scan.maxDrafts! / 5));
    // Not twice on the same day.
    expect(kinds(planAutopilot(state({ creatorsWaiting: 0, lastInfluencerRunAt: new Date(WEDNESDAY.getTime() - 3 * 3_600_000).toISOString() })))).not.toContain("creator_scan");
    // Enough creators waiting: weekly as before.
    expect(kinds(planAutopilot(state({ creatorsWaiting: 6 })))).not.toContain("creator_scan");
    // A tight budget still runs the search, with fewer emails.
    const tight = planAutopilot(state({ creatorsWaiting: 0, config: readAutopilotConfig({ enabled: true, aiCallsPerRun: 1 }) }));
    const tightScan = tight.tasks.find((task) => task.kind === "creator_scan");
    if (tightScan) expect(tightScan).toMatchObject({ aiCalls: 1, maxDrafts: 0 });
  });

  it("plans the Instagram-only search with its AI calls: one Google search per topic, two topics a run", () => {
    const plan = planAutopilot(state({ creatorsWaiting: 0, creatorPlatforms: "instagram", instagramCreators: true, influencerQueries: 5 }));
    const scan = plan.tasks.find((task) => task.kind === "creator_scan");
    if (scan) {
      expect(scan.instagramTopics).toBe(2);
      // 1 fit check + 2 searches, plus the first emails that fit the budget.
      expect(scan.aiCalls).toBe(3 + Math.ceil(scan.maxDrafts! / 5));
    } else {
      expect(skippedReason(plan, "creator_scan")!.reason).toContain("AI budget");
    }
    const big = planAutopilot(state({ creatorsWaiting: 0, creatorPlatforms: "instagram", instagramCreators: true, influencerQueries: 5, config: readAutopilotConfig({ enabled: true, aiCallsPerRun: 50 }) }));
    expect(big.tasks.find((task) => task.kind === "creator_scan")).toMatchObject({ instagramTopics: 2, maxDrafts: 10, aiCalls: 5 });
    const notConnected = planAutopilot(state({ creatorsWaiting: 0, creatorPlatforms: "instagram", instagramCreators: false }));
    expect(skippedReason(notConnected, "creator_scan")).toMatchObject({ blocker: true, reason: expect.stringContaining("Connect Instagram") });
  });

  it("counts two AI calls for the posts of all channels of a day together", () => {
    const plan = planAutopilot(state({ config: readAutopilotConfig({ enabled: true, postsPerWeek: 7, channels: ["linkedin", "facebook", "x", "tiktok"] }) }));
    const posts = plan.tasks.filter((task) => task.kind.endsWith("_post"));
    expect(posts).toHaveLength(4);
    expect(posts.reduce((sum, task) => sum + task.aiCalls, 0)).toBe(2);
    // Too small a budget for the shared writing: none of the posts, not a free ride for the others.
    const tight = planAutopilot(state({ config: readAutopilotConfig({ enabled: true, postsPerWeek: 7, channels: ["linkedin", "x"], aiCallsPerRun: 1 }) }));
    expect(tight.tasks.filter((task) => task.kind.endsWith("_post"))).toHaveLength(0);
  });

  it("applies limit advice only when allowed", () => {
    const advice = [{ agent: "social", current: 5, suggested: 2, direction: "lower" as const, reason: "x" }];
    expect(kinds(planAutopilot(state({ advice })))).toContain("limits");
    const off = planAutopilot(state({ advice, config: readAutopilotConfig({ enabled: true, autoLimits: false }) }));
    expect(kinds(off)).not.toContain("limits");
    expect(skippedReason(off, "limits")!.reason).toContain("wait for you");
  });
});

describe("Autopilot daily email", () => {
  it("lists what was done, what needs the admin and what would unlock more", () => {
    const email = buildAutopilotDigest({
      day: "2026-12-16",
      outcomes: [
        { kind: "linkedin_post", agent: "social", status: "done", note: 'Published a post about "<Free trials>" on LinkedIn.', url: "https://www.linkedin.com/feed/update/1/" },
        { kind: "follow_ups", agent: "email", status: "waiting", note: "1 follow-up waits for your approval: Ann." },
      ],
      blockers: [{ kind: "seo_scan", reason: "Connect Google with Search Console access (Integrations).", blocker: true }],
      needs: { approvals: 2, outreach: 1, newsletters: 0, seo: 0, posts: 1, ready: 1, followUpsDue: 0 },
    }, "https://subveris.com/");
    expect(email.subject).toBe("Subveris Autopilot 2026-12-16: 1 done, 3 items need you");
    expect(email.text).toContain("LinkedIn post: Published a post");
    expect(email.text).toContain("1 message to a lead to approve");
    expect(email.text).toContain("1 approved item to post or send");
    expect(email.text).toContain("SEO scan: Connect Google");
    expect(email.text).toContain("https://subveris.com/marketing?tab=approvals");
    expect(email.html).toContain("&lt;Free trials&gt;");
    expect(email.html).not.toContain("<Free trials>");
    expect(email.html).toContain('<a href="https://subveris.com/marketing?tab=approvals"');
  });
});

// ---------------------------------------------------------------------------
// The daily job and the admin routes
// ---------------------------------------------------------------------------

type Sent = { url: string; body: any; headers: Record<string, string> };

async function linkedInRow() {
  return {
    provider: "linkedin",
    status: "connected",
    account_label: "Alexi",
    account_id: "urn:li:person:abc123",
    scopes: ["openid", "profile", "w_member_social"],
    access_token_encrypted: await encryptToken("linkedin-access", TOKEN_KEY),
    refresh_token_encrypted: await encryptToken("linkedin-refresh", TOKEN_KEY),
    token_expires_at: new Date(Date.now() + 3600_000).toISOString(),
    metadata: {},
  };
}

function setup(options: { ctx?: Partial<MarketingContext>; llmText?: string } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const sent: Sent[] = [];
  const prompts: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const record = { url, body: init?.body ? JSON.parse(String(init.body)) : null, headers: (init?.headers ?? {}) as Record<string, string> };
    sent.push(record);
    if (/api\.resend\.com\/emails\/batch$/.test(url)) return jsonResponse({ data: record.body.map((_: unknown, index: number) => ({ id: `re_b${index}` })) });
    if (/api\.resend\.com\/emails$/.test(url)) return jsonResponse({ id: `re_${sent.length}` });
    if (/api\.linkedin\.com\/v2\/ugcPosts/.test(url)) return new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:7000" } });
    return jsonResponse({ error: "no route" }, 404);
  };
  const ctx: MarketingContext = {
    db,
    userId: ADMIN,
    adminUserIds: [ADMIN],
    json,
    llm: { name: "test", generate: teamAi(() => options.llmText ?? "Subject: Hello\n\nA short text. More at subveris.com", { prompts }) },
    configuredSecrets: [],
    now: () => new Date(),
    sleep: async () => {},
    fetch,
    tokenKey: TOKEN_KEY,
    oauthClients: { linkedin: { clientId: "li-client", clientSecret: "li-secret" } },
    appOrigin: "https://subveris.com",
    email: { apiKey: "re_test", from: "Subveris <hello@subveris.example>", replyTo: "founder@subveris.example", senderAddress: "Teststraat, Gent, Belgium" },
    unsubscribeSecret: "unsubscribe-secret-that-is-long-enough-123",
    apiBaseUrl: "https://project.supabase.co/functions/v1/api",
    getUserEmail: async (id) => (id === ADMIN ? "founder@subveris.example" : id === SUBSCRIBER ? "reader@example.org" : null),
    ...options.ctx,
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  const job = () => call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
  const turnOn = (settings: Record<string, unknown> = {}) => call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 7, ...settings });
  // The job's answer carries no notes (public log); the stored run has them.
  const storedTasks = () => (tables.marketing_autopilot_runs.find((row) => row.trigger === "schedule")?.tasks ?? []) as any[];
  const digests = () => sent.filter((item) => /emails$/.test(item.url) && String(item.body?.subject ?? "").startsWith("Subveris Autopilot"));
  return { ctx, tables, call, job, turnOn, sent, prompts, digests, storedTasks };
}

describe("Autopilot job", () => {
  it("only runs for the scheduled job key, and does nothing while off or stopped", async () => {
    const { call, job, turnOn, tables } = setup();
    expect((await call("POST", "/marketing/jobs/autopilot", {})).status).toBe(403);
    expect((await job()).body).toMatchObject({ status: "skipped", reason: expect.stringContaining("Autopilot is off") });
    await turnOn();
    expect((await call("POST", "/marketing/autopilot/hold", { hold: true })).status).toBe(200);
    expect((await job()).body).toMatchObject({ status: "skipped", reason: expect.stringContaining("Marketing is stopped") });
    expect(tables.marketing_autopilot_runs).toHaveLength(0);
    expect(tables.marketing_actions).toHaveLength(0);
  });

  it("writes and publishes the day's LinkedIn post, then mails the admin what it did", async () => {
    const { call, job, turnOn, tables, sent, digests, prompts, storedTasks } = setup();
    tables.marketing_integrations.push(await linkedInRow());
    expect((await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" })).status).toBe(200);
    await turnOn({ topics: ["Free trials that renew"] });

    const result = await job();
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("done");
    // The head of marketing makes the week's plan first; the post follows it.
    expect(result.body.tasks).toEqual([{ kind: "strategy", status: "done" }, { kind: "linkedin_post", status: "done" }]);
    const post = storedTasks().find((task: any) => task.kind === "linkedin_post");
    expect(post).toMatchObject({ status: "done", url: "https://www.linkedin.com/feed/update/urn:li:share:7000/" });
    // The strategist saw the founder's topic; the AI answer here is not a plan, so the rules made it.
    expect(prompts[0]).toContain("You are the marketing manager of Subveris");
    expect(prompts[0]).toContain('"Free trials that renew"');
    const postPrompt = prompts.find((prompt) => prompt.includes("Topic: "))!;
    expect(postPrompt).toContain("Topic: Free trials that renew");
    expect(postPrompt).toContain("Where Subveris stands: 1. Foundation");
    expect(postPrompt).toContain("Kind of post: A useful tip");

    const action = tables.marketing_actions.find((row) => row.platform === "linkedin")!;
    expect(action).toMatchObject({ agent: "social", status: "executed", execution: "connected", decision_note: "Approved by Autopilot", metadata: expect.objectContaining({ autopilot: true, topic: "Free trials that renew" }) });
    // The published text carries the campaign tag of the post.
    const published = sent.find((item) => /ugcPosts/.test(item.url))!;
    expect(published.body.specificContent["com.linkedin.ugc.ShareContent"].shareCommentary.text).toContain(`utm_campaign=mkt-social-${action.id.slice(0, 8)}`);

    expect(digests()).toHaveLength(1);
    expect(digests()[0].body.to).toEqual(["founder@subveris.example"]);
    expect(digests()[0].body.text).toContain("LinkedIn post: Published a post");
    expect(tables.marketing_autopilot_runs[0]).toMatchObject({ trigger: "schedule", status: "done" });
    expect(tables.marketing_autopilot_runs[0].digest_sent_at).toBeTruthy();

    // The job runs once a day; Run now does not post a second time.
    expect((await job()).body).toMatchObject({ status: "skipped", reason: expect.stringContaining("already ran today") });
    const again = await call("POST", "/marketing/autopilot/run");
    expect(again.body.status).toBe("done");
    expect(again.body.tasks.find((task: any) => task.kind === "linkedin_post")).toBeUndefined();
    expect(again.body.skipped.find((task: any) => task.kind === "linkedin_post").reason).toContain("already done");
    expect(sent.filter((item) => /ugcPosts/.test(item.url))).toHaveLength(1);
  });

  it("queues the post for approval while the Social agent is on Approval", async () => {
    const { job, turnOn, tables, sent, storedTasks } = setup();
    tables.marketing_integrations.push(await linkedInRow());
    await turnOn();
    const result = await job();
    expect(result.body.tasks.find((task: any) => task.kind === "linkedin_post")).toMatchObject({ status: "waiting" });
    expect(storedTasks().find((task: any) => task.kind === "linkedin_post").note).toContain("It waits for your approval.");
    expect(tables.marketing_actions.find((row) => row.platform === "linkedin")).toMatchObject({ status: "pending" });
    expect(sent.some((item) => /ugcPosts/.test(item.url))).toBe(false);
  });

  it("hands the post over for posting by hand while LinkedIn is not connected", async () => {
    const { job, turnOn, tables, sent, storedTasks } = setup();
    await turnOn();
    await job();
    expect(storedTasks().find((task: any) => task.kind === "linkedin_post")).toMatchObject({ status: "waiting", note: expect.stringContaining("post it on LinkedIn yourself") });
    expect(tables.marketing_actions.find((row) => row.platform === "linkedin")).toMatchObject({ status: "pending" });
    expect(sent.some((item) => /linkedin/.test(item.url))).toBe(false);
  });

  it("keeps the first newsletter for the admin and sends later ones by itself", async () => {
    const first = setup();
    first.tables.notification_preferences.push({ user_id: SUBSCRIBER, product_news: true });
    await first.turnOn({ postsPerWeek: 0 });
    const firstRun = await first.job();
    expect(firstRun.body.tasks.find((task: any) => task.kind === "newsletter")).toMatchObject({ status: "waiting" });
    expect(first.tables.marketing_actions.find((row) => row.platform === "newsletter")).toMatchObject({ status: "pending" });
    expect(first.sent.some((item) => /emails\/batch$/.test(item.url))).toBe(false);
    expect(first.digests()[0].body.text).toContain("1 newsletter to approve");

    const later = setup();
    later.tables.notification_preferences.push({ user_id: SUBSCRIBER, product_news: true });
    later.tables.marketing_email_sends.push({ id: "old-send", action_id: "old-action", recipient_email: "reader@example.org", kind: "newsletter", status: "sent", created_at: new Date(Date.now() - 40 * DAY).toISOString() });
    await later.turnOn({ postsPerWeek: 0 });
    await later.job();
    expect(later.storedTasks().find((task: any) => task.kind === "newsletter")).toMatchObject({ status: "done", note: expect.stringContaining("Sent to 1 subscriber") });
    const batch = later.sent.find((item) => /emails\/batch$/.test(item.url))!;
    expect(batch.body).toHaveLength(1);
    expect(batch.body[0].to).toEqual(["reader@example.org"]);
    expect(later.tables.marketing_actions.find((row) => row.platform === "newsletter")).toMatchObject({ status: "executed" });
  });

  it("drafts one follow-up and first messages for approval, and never emails a lead itself", async () => {
    const { call, job, turnOn, tables, sent, storedTasks } = setup();
    const past = new Date(Date.now() - DAY).toISOString();
    tables.marketing_leads.push(
      { id: "aaaa0001-0000-4000-8000-000000000001", name: "Due Dana", kind: "person", email: "dana@example.org", status: "contacted", score: 40, next_follow_up_at: past, topics: [] },
      { id: "aaaa0002-0000-4000-8000-000000000002", name: "Twice Tom", kind: "person", email: "tom@example.org", status: "contacted", score: 40, next_follow_up_at: past, topics: [] },
      { id: "aaaa0003-0000-4000-8000-000000000003", name: "New Nina", kind: "creator", email: null, platform: "youtube", status: "new", score: 75, next_follow_up_at: null, topics: [] },
      { id: "aaaa0004-0000-4000-8000-000000000004", name: "Low Lars", kind: "person", email: "lars@example.org", status: "new", score: 20, next_follow_up_at: null, topics: [] },
      { id: "aaaa0005-0000-4000-8000-000000000005", name: "Blocked Bo", kind: "person", email: "bo@example.org", status: "new", score: 90, next_follow_up_at: null, topics: [] },
    );
    tables.marketing_suppressions.push({ email: "bo@example.org", reason: "unsubscribed" });
    const tenDaysAgo = new Date(Date.now() - 10 * DAY).toISOString();
    tables.marketing_email_sends.push(
      { id: "s1", lead_id: "aaaa0001-0000-4000-8000-000000000001", kind: "outreach", status: "sent", recipient_email: "dana@example.org", created_at: tenDaysAgo },
      { id: "s2", lead_id: "aaaa0002-0000-4000-8000-000000000002", kind: "outreach", status: "sent", recipient_email: "tom@example.org", created_at: tenDaysAgo },
      { id: "s3", lead_id: "aaaa0002-0000-4000-8000-000000000002", kind: "outreach", status: "sent", recipient_email: "tom@example.org", created_at: tenDaysAgo },
    );
    await turnOn({ postsPerWeek: 0 });
    const run = await job();
    expect(storedTasks().find((task: any) => task.kind === "follow_ups")).toMatchObject({ status: "waiting", note: expect.stringContaining("Due Dana") });
    expect(storedTasks().find((task: any) => task.kind === "first_messages")).toMatchObject({ status: "waiting", note: expect.stringContaining("New Nina") });
    // The job's answer ends up in a public GitHub Actions log: no lead names in it.
    expect(JSON.stringify(run.body)).not.toMatch(/Dana|Nina|example\.org/);
    const drafts = tables.marketing_actions.filter((row) => row.action_type === "outreach_message");
    expect(drafts.map((row) => row.title).sort()).toEqual(["Follow-up to Due Dana", "Message to New Nina"]);
    expect(drafts.every((row) => row.status === "pending")).toBe(true);
    expect(drafts.find((row) => row.title === "Message to New Nina")).toMatchObject({ agent: "influencer", platform: "youtube" });
    // The follow-up date is cleared so the same draft is not written again tomorrow.
    expect(tables.marketing_leads.find((row) => row.name === "Due Dana")!.next_follow_up_at).toBeNull();
    // Only the admin's daily email went out.
    const emails = sent.filter((item) => /api\.resend\.com/.test(item.url));
    expect(emails).toHaveLength(1);
    expect(emails[0].body.to).toEqual(["founder@subveris.example"]);

    // Run again (Run now): nothing new is drafted for the same people.
    const again = await call("POST", "/marketing/autopilot/run");
    expect(again.body.status).toBe("done");
    expect(again.body.tasks.filter((task: any) => task.kind === "follow_ups" || task.kind === "first_messages")).toHaveLength(0);
    expect(tables.marketing_actions.filter((row) => row.action_type === "outreach_message")).toHaveLength(2);
  });

  it("lowers a daily limit when most items were rejected", async () => {
    const { job, turnOn, tables, storedTasks } = setup();
    const decided = new Date(Date.now() - 2 * DAY).toISOString();
    for (let i = 0; i < 10; i++) {
      tables.marketing_actions.push({ id: `bbbb000${i}-0000-4000-8000-00000000000${i}`, agent: "social", action_type: "post", platform: "x", title: "Post", body: "x", status: i < 2 ? "approved" : "rejected", execution: "by_hand", decided_at: decided, created_at: decided, metadata: {} });
    }
    await turnOn({ postsPerWeek: 0 });
    await job();
    expect(storedTasks().find((task: any) => task.kind === "limits")).toMatchObject({ status: "done", note: "Changed daily limits: social 5 to 2." });
    expect(tables.marketing_settings.find((row) => row.agent === "social")!.daily_limit).toBe(2);
    expect(tables.marketing_audit_log.some((row) => row.action === "settings.updated" && row.details?.autopilot === true)).toBe(true);
  });

  it("sends no daily email when it is turned off", async () => {
    const { job, turnOn, digests, tables } = setup();
    tables.notification_preferences.push({ user_id: SUBSCRIBER, product_news: true });
    await turnOn({ postsPerWeek: 0, digest: false });
    const run = await job();
    expect(run.body.digest).toEqual({ sent: 0, reason: "The daily email is off." });
    expect(digests()).toHaveLength(0);
  });
});

describe("Autopilot stop switch and admin routes", () => {
  it("stops every publish and send until resumed", async () => {
    const { call, tables } = setup();
    tables.marketing_integrations.push(await linkedInRow());
    const created = await call("POST", "/marketing/actions", { title: "Launch", body: "We built Subveris.", platform: "linkedin" });
    await call("POST", "/marketing/actions/update", { id: created.body.action.id, status: "approved" });
    tables.marketing_leads.push({ id: "cccc0001-0000-4000-8000-000000000001", name: "Eve", kind: "person", email: "eve@example.org", status: "new", score: 50, topics: [] });
    tables.marketing_actions.push({ id: "cccc0002-0000-4000-8000-000000000002", agent: "email", action_type: "outreach_message", platform: "email", title: "Hi", body: "Subject: Hi\n\nHello", lead_id: "cccc0001-0000-4000-8000-000000000001", status: "approved", execution: "by_hand", metadata: {}, created_at: new Date().toISOString() });

    await call("POST", "/marketing/autopilot/hold", { hold: true });
    expect(await call("POST", "/marketing/actions/publish", { id: created.body.action.id })).toMatchObject({ status: 423, body: { error: expect.stringContaining("Marketing is stopped") } });
    expect((await call("POST", "/marketing/actions/send-email", { id: "cccc0002-0000-4000-8000-000000000002" })).status).toBe(423);
    await call("POST", "/marketing/actions/update", { id: created.body.action.id, publishAt: new Date(Date.now() - 60_000).toISOString() });
    const due = await call("POST", "/marketing/jobs/publish-due", {}, { isJob: true, userId: null });
    expect(due.body).toMatchObject({ published: 0, results: [expect.objectContaining({ skipped: true })] });
    expect(tables.marketing_actions.find((row) => row.id === created.body.action.id)).toMatchObject({ status: "approved" });

    await call("POST", "/marketing/autopilot/hold", { hold: false });
    expect((await call("POST", "/marketing/actions/publish", { id: created.body.action.id })).status).toBe(200);
    expect(tables.marketing_audit_log.map((row) => row.action)).toEqual(expect.arrayContaining(["autopilot.stopped", "autopilot.resumed"]));
  });

  it("shows the plan, what needs the admin and the run log, to admins only", async () => {
    const { call, job, turnOn, tables } = setup({ ctx: { llm: null } });
    tables.marketing_actions.push({ id: "dddd0001-0000-4000-8000-000000000001", agent: "seo", action_type: "seo_task", platform: "blog", title: "SEO", body: "x", status: "pending", execution: "by_hand", metadata: {}, created_at: new Date().toISOString() });
    await turnOn();
    await job();
    const page = await call("GET", "/marketing/autopilot");
    expect(page.status).toBe(200);
    expect(page.body.config).toMatchObject({ enabled: true, postsPerWeek: 7 });
    expect(page.body.needs).toMatchObject({ approvals: 1, seo: 1 });
    expect(page.body.preview.skipped.find((item: any) => item.kind === "linkedin_post")).toMatchObject({ blocker: true, reason: expect.stringContaining("GEMINI_API_KEY") });
    expect(page.body.runs).toHaveLength(1);
    expect(page.body.runs[0]).toMatchObject({ trigger: "schedule", status: "done" });
    expect(page.body.schedule).toBe("every day at 07:41 UTC");

    expect((await call("GET", "/marketing/autopilot", undefined, { userId: "eeeeeeee-0000-4000-8000-000000000001" })).status).toBe(403);
    expect((await call("POST", "/marketing/autopilot/config", { postsPerWeek: 9 })).status).toBe(400);
    expect((await call("POST", "/marketing/autopilot/hold", { hold: "yes" })).status).toBe(400);
  });

  it("refuses Run now while off", async () => {
    const { call, tables } = setup();
    const run = await call("POST", "/marketing/autopilot/run");
    expect(run.body).toMatchObject({ status: "skipped", reason: expect.stringContaining("Autopilot is off") });
    expect(tables.marketing_autopilot_runs).toHaveLength(0);
  });

  it("says when a new run can start while one runs, and frees a run that was cut off", async () => {
    const { call, turnOn, tables } = setup();
    await turnOn();
    const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    tables.marketing_autopilot_runs.push({ id: "run-busy", day: minutesAgo(0).slice(0, 10), trigger: "admin", status: "running", tasks: [], summary: {}, created_at: minutesAgo(2), updated_at: minutesAgo(2) });
    const busy = await call("POST", "/marketing/autopilot/run");
    expect(busy.body).toMatchObject({ status: "skipped", reason: expect.stringMatching(/already running: a run started at \d\d:\d\d UTC\. A run takes at most 3 minutes; if it was cut off, you can start a new one in 3 minutes\./) });

    // Six minutes without progress: the run was cut off. The Team tab says where.
    tables.marketing_autopilot_runs[0].updated_at = minutesAgo(6);
    tables.marketing_autopilot_runs[0].summary = { step: "LinkedIn post" };
    const team = await call("GET", "/marketing/team");
    expect(team.body.lastRun).toMatchObject({ status: "cut off", error: expect.stringContaining("The run stopped during: LinkedIn post and did not finish.") });
    const next = await call("POST", "/marketing/autopilot/run");
    expect(next.body.status).toBe("done");
    expect(tables.marketing_autopilot_runs.find((row) => row.id === "run-busy")).toMatchObject({ status: "failed", error: expect.stringContaining("cut off") });
  });

  it("does not retry an AI call when the retry would run past the run's time", async () => {
    let tries = 0;
    const busy = () => Object.assign(new Error("503 UNAVAILABLE"), { status: 503 });
    const { call } = setup({ ctx: { llm: { name: "test", generate: async () => { tries++; throw busy(); } } } });
    // Just enough time for one call, not for a retry.
    const late = await call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "x" }, { deadline: Date.now() - 3_000 });
    expect(tries).toBe(1);
    expect(late.body.error).toContain("Gemini was busy or briefly down.");
    // No time for even one call: the AI is not asked, and no AI call is counted.
    tries = 0;
    const none = await call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "x" }, { deadline: Date.now() - 20_000 });
    expect(tries).toBe(0);
    expect(none.body.error).toBe("Out of time for this run, so the AI was not asked. It is done on the next run.");
    tries = 0;
    await call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "x" }, { deadline: Date.now() + 60_000 });
    expect(tries).toBe(3);
  });

  it("stops asking Gemini for the rest of the run once its daily limit is used up", async () => {
    let asked = 0;
    const daily = () => Object.assign(new Error('429 {"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Quota exceeded","details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}}'), { status: 429 });
    const { job, turnOn, tables, storedTasks } = setup({ ctx: { llm: { name: "test", generate: async () => { asked++; throw daily(); } } } });
    tables.marketing_integrations.push(await linkedInRow());
    expect((await turnOn()).status).toBe(200);
    await job();
    expect(asked).toBe(1);
    const failed = storedTasks().filter((task: any) => task.status === "failed");
    expect(failed.length).toBeGreaterThan(0);
    for (const task of failed) expect(task.note).toContain("daily free limit");
  });

  it("retries a scheduled run that failed earlier the same day", async () => {
    const { job, turnOn, tables } = setup();
    await turnOn({ postsPerWeek: 0 });
    tables.marketing_autopilot_runs.push({ id: "eeee0001-0000-4000-8000-000000000001", day: new Date().toISOString().slice(0, 10), trigger: "schedule", status: "failed", tasks: [], summary: {}, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    const run = await job();
    expect(run.body.status).toBe("done");
    expect(tables.marketing_autopilot_runs).toHaveLength(1);
    expect(tables.marketing_autopilot_runs[0].status).toBe("done");
  });
});

describe("the team thinks before it acts", () => {
  const EDITOR = "You are the editor of the Subveris marketing team.";
  const CHECK = "You are the head of marketing of Subveris";
  const DRAFT = "Most people pay for two subscriptions they forgot. Find yours in five minutes at subveris.com";

  function brain(answers: { editor?: (prompt: string) => string; check?: (prompt: string) => string; founder?: (prompt: string) => string }) {
    const seen = { editor: [] as string[], check: [] as string[], writer: [] as string[], founder: [] as string[] };
    const generate = async (prompt: string) => {
      if (prompt.startsWith("You help the Subveris marketing team learn from the founder")) {
        seen.founder.push(prompt);
        return answers.founder ? answers.founder(prompt) : JSON.stringify({ lessons: [] });
      }
      if (prompt.startsWith("You write marketing drafts")) seen.writer.push(prompt);
      if (prompt.startsWith(EDITOR)) {
        seen.editor.push(prompt);
        return answers.editor ? answers.editor(prompt) : JSON.stringify({ verdict: "approve", reason: "Good." });
      }
      if (prompt.startsWith(CHECK)) {
        seen.check.push(prompt);
        return answers.check ? answers.check(prompt) : JSON.stringify({ decisions: [], note: "Go." });
      }
      return DRAFT;
    };
    return { llm: { name: "test", generate }, seen };
  }

  it("publishes the editor's rewrite, not the first draft", async () => {
    const rewrite = "You probably pay for a subscription you forgot. Here is how to find it in five minutes: subveris.com";
    const { llm, seen } = brain({ editor: () => JSON.stringify({ verdict: "rewrite", reason: "A sharper first line.", text: rewrite }) });
    const { call, job, turnOn, tables, sent, storedTasks, digests } = setup({ ctx: { llm } });
    tables.marketing_integrations.push(await linkedInRow());
    await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" });
    await turnOn();
    await job();
    const published = sent.find((item) => /ugcPosts/.test(item.url))!;
    expect(JSON.stringify(published.body)).toContain("You probably pay for a subscription you forgot.");
    expect(JSON.stringify(published.body)).not.toContain("Most people pay for two");
    const action = tables.marketing_actions.find((row) => row.platform === "linkedin")!;
    expect(action.metadata.review).toEqual({ verdict: "rewrite", reason: "A sharper first line.", source: "ai" });
    expect(action.metadata.firstDraft).toBe(DRAFT);
    expect(storedTasks().find((task: any) => task.kind === "linkedin_post").note).toContain("The editor rewrote it: A sharper first line.");
    // The editor saw the plan's stage and the draft.
    expect(seen.editor[0]).toContain("Stage: 1. Foundation");
    expect(seen.editor[0]).toContain(DRAFT);
    expect(digests()[0].body.text).toContain("The editor rewrote it");
  });

  it("does not publish what the editor holds back, even when the Social agent is on Automatic", async () => {
    const { llm } = brain({ editor: () => JSON.stringify({ verdict: "hold", reason: "It promises a saving Subveris cannot prove." }) });
    const { call, job, turnOn, tables, sent, storedTasks } = setup({ ctx: { llm } });
    tables.marketing_integrations.push(await linkedInRow());
    await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" });
    await turnOn();
    const result = await job();
    expect(result.body.tasks.find((task: any) => task.kind === "linkedin_post")).toMatchObject({ status: "waiting" });
    expect(sent.some((item) => /ugcPosts/.test(item.url))).toBe(false);
    expect(tables.marketing_actions.find((row) => row.platform === "linkedin")).toMatchObject({ status: "pending" });
    expect(storedTasks().find((task: any) => task.kind === "linkedin_post").note).toContain("The editor held it back: It promises a saving Subveris cannot prove.");
  });

  it("holds a draft that repeats an earlier post, whatever the AI says", async () => {
    const { llm } = brain({});
    const { call, job, turnOn, tables, sent } = setup({ ctx: { llm } });
    tables.marketing_integrations.push(await linkedInRow());
    await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" });
    tables.marketing_actions.push({ id: "old-post", agent: "social", action_type: "post", platform: "linkedin", status: "executed", title: "Forgotten subscriptions", body: DRAFT, metadata: { autopilot: true, topic: "Forgotten subscriptions" }, created_at: new Date(Date.now() - 3 * DAY).toISOString() });
    await turnOn();
    await job();
    expect(sent.some((item) => /ugcPosts/.test(item.url))).toBe(false);
    const action = tables.marketing_actions.find((row) => row.platform === "linkedin" && row.id !== "old-post")!;
    expect(action.metadata.review).toMatchObject({ verdict: "hold", source: "rules" });
    expect(action.metadata.review.reason).toContain("Too close to the LinkedIn post of");
  });

  it("can postpone the day's post with a reason, and the email says why", async () => {
    const { llm, seen } = brain({
      check: (prompt) => {
        const item = Number(prompt.match(/(\d+)\. LinkedIn post/)![1]);
        return JSON.stringify({ decisions: [{ item, decision: "postpone", why: "The same topic went out two days ago." }], note: "A quieter day." });
      },
    });
    const { job, turnOn, tables, storedTasks, digests } = setup({ ctx: { llm } });
    await turnOn();
    await job();
    expect(seen.check).toHaveLength(1);
    expect(seen.check[0]).toContain("You cannot add work");
    expect(tables.marketing_actions.filter((row) => row.platform === "linkedin")).toHaveLength(0);
    expect(storedTasks().find((task: any) => task.kind === "linkedin_post")).toMatchObject({ status: "skipped", note: "Postponed by the head of marketing: The same topic went out two days ago." });
    expect(tables.marketing_autopilot_runs[0].summary.check).toMatchObject({ status: "done", note: "A quieter day.", postponed: [{ kind: "linkedin_post", why: "The same topic went out two days ago." }] });
    const text = digests()[0].body.text;
    expect(text).toContain("The head of marketing's check before the work started:");
    expect(text).toContain("- Postponed LinkedIn post: The same topic went out two days ago.");
  });

  it("cannot postpone the same work a third run in a row", async () => {
    const { llm } = brain({
      check: (prompt) => {
        const item = Number(prompt.match(/(\d+)\. LinkedIn post/)![1]);
        return JSON.stringify({ decisions: [{ item, decision: "postpone", why: "Not today." }], note: "" });
      },
    });
    const { job, turnOn, tables } = setup({ ctx: { llm } });
    for (const daysAgo of [1, 2]) {
      const at = new Date(Date.now() - daysAgo * DAY).toISOString();
      tables.marketing_autopilot_runs.push({ id: `run-${daysAgo}`, day: at.slice(0, 10), trigger: "schedule", status: "done", tasks: [], summary: { check: { status: "done", note: null, postponed: [{ kind: "linkedin_post", why: "Not today." }] } }, created_at: at, updated_at: at });
    }
    await turnOn();
    await job();
    const today = tables.marketing_autopilot_runs.find((row) => !String(row.id).startsWith("run-"))!;
    expect(today.tasks.find((task: any) => task.kind === "linkedin_post").status).toBe("waiting");
    expect(today.summary.check.postponed).toEqual([]);
    expect(tables.marketing_actions.filter((row) => row.platform === "linkedin")).toHaveLength(1);
  });

  it("lets all work go ahead when the check's answer cannot be read", async () => {
    const { llm } = brain({ check: () => "I think everything is fine." });
    const { job, turnOn, tables, storedTasks } = setup({ ctx: { llm } });
    await turnOn();
    await job();
    expect(storedTasks().find((task: any) => task.kind === "linkedin_post").status).toBe("waiting");
    expect(tables.marketing_autopilot_runs.find((row) => row.trigger === "schedule").summary.check).toMatchObject({ status: "failed" });
  });

  it("writes the post again when the editor holds the first draft, and remembers why", async () => {
    let reviews = 0;
    const { llm, seen } = brain({ editor: () => (++reviews === 1 ? JSON.stringify({ verdict: "hold", reason: "It promises a saving in euros that Subveris cannot prove." }) : JSON.stringify({ verdict: "approve", reason: "Fixed." })) });
    const { call, job, turnOn, tables, sent, storedTasks } = setup({ ctx: { llm } });
    tables.marketing_integrations.push(await linkedInRow());
    await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" });
    await turnOn();
    await job();
    expect(seen.writer).toHaveLength(2);
    expect(seen.writer[1]).toContain("The editor held back an earlier draft of this post because: It promises a saving in euros");
    expect(sent.some((item) => /ugcPosts/.test(item.url))).toBe(true);
    const note = storedTasks().find((task: any) => task.kind === "linkedin_post").note;
    expect(note).toContain("The editor held back the first draft (It promises a saving in euros that Subveris cannot prove), so it was written again. The editor approved it: Fixed.");
    const mistakes = tables.marketing_config.find((row) => row.key === "strategy")!.value.mistakes;
    expect(mistakes).toEqual([expect.objectContaining({ lesson: "LinkedIn: It promises a saving in euros that Subveris cannot prove.", source: "editor", count: 1 })]);
  });

  it("sets aside held posts nobody approved, and held posts never stop new posts", async () => {
    const { llm } = brain({});
    const { job, turnOn, tables } = setup({ ctx: { llm } });
    const held = (id: string, daysAgo: number) => ({ id, agent: "social", action_type: "post", platform: "linkedin", status: "pending", title: "Old", body: `Held post ${id} about something else entirely`, metadata: { autopilot: true, topic: `Topic ${id}`, review: { verdict: "hold", reason: "x", source: "ai" } }, created_at: new Date(Date.now() - daysAgo * DAY).toISOString() });
    tables.marketing_actions.push(held("held-old", 4), held("held-1", 1), held("held-2", 1), held("held-3", 2));
    await turnOn();
    await job();
    expect(tables.marketing_actions.find((row) => row.id === "held-old")).toMatchObject({ status: "rejected", decision_note: expect.stringContaining("not approved within 3 days") });
    expect(tables.marketing_actions.find((row) => row.id === "held-1")!.status).toBe("pending");
    // Three held posts still wait, but today's post is written anyway.
    expect(tables.marketing_actions.filter((row) => row.platform === "linkedin" && !String(row.id).startsWith("held"))).toHaveLength(1);
    const run = tables.marketing_autopilot_runs.find((row) => row.trigger === "schedule");
    expect(run.summary.expired).toBe(1);
  });

  it("learns from the founder's edit, and the next writers and the editor avoid it", async () => {
    const { llm, seen } = brain({ founder: () => JSON.stringify({ lessons: [{ item: 1, lesson: "Keep LinkedIn posts under 60 words and skip the opening question." }] }) });
    const { call, job, turnOn, tables } = setup({ ctx: { llm } });
    const id = "eeeeeeee-0000-4000-8000-000000000001";
    tables.marketing_actions.push({ id, agent: "social", action_type: "post", platform: "linkedin", status: "pending", title: "Trials", body: "Did you ever wonder how many free trials you forgot? Long text that goes on and on about trials and renewals and more.", metadata: { autopilot: true, topic: "Trials" }, created_at: new Date(Date.now() - DAY).toISOString() });
    const edited = await call("POST", "/marketing/actions/update", { id, body: "Free trials renew without a warning. Set a reminder the day you sign up.", status: "approved" });
    expect(edited.status).toBe(200);
    expect(tables.marketing_actions.find((row) => row.id === id)!.metadata.founderChange).toMatchObject({ kind: "edit", before: expect.stringContaining("Did you ever wonder") });

    await turnOn();
    await job();
    expect(seen.founder).toHaveLength(1);
    expect(seen.founder[0]).toContain("Never guess the founder's taste.");
    expect(seen.founder[0]).toContain("Free trials renew without a warning.");
    const mistakes = tables.marketing_config.find((row) => row.key === "strategy")!.value.mistakes;
    expect(mistakes[0]).toMatchObject({ source: "founder", lesson: "Keep LinkedIn posts under 60 words and skip the opening question." });
    expect(tables.marketing_actions.find((row) => row.id === id)!.metadata.founderLearned).toBe(true);
    // Today's writer and editor already work with the rule.
    expect(seen.writer.at(-1)).toContain("Mistakes to avoid: Keep LinkedIn posts under 60 words");
    expect(seen.editor.at(-1)).toContain("Mistakes the team made before");
    expect(seen.editor.at(-1)).toContain("Keep LinkedIn posts under 60 words");

    // The founder can remove a rule that is wrong.
    const team = await call("GET", "/marketing/team");
    const rule = team.body.strategy.mistakes.find((item: any) => item.source === "founder");
    const forgotten = await call("POST", "/marketing/strategy/mistakes/forget", { id: rule.id });
    expect(forgotten.status).toBe(200);
    expect(forgotten.body.strategy.mistakes.some((item: any) => item.id === rule.id)).toBe(false);
  });

  it("keeps the founder's reason for a rejection, even without AI", async () => {
    const { call, job, turnOn, tables } = setup({ ctx: { llm: null } });
    const id = "eeeeeeee-0000-4000-8000-000000000002";
    tables.marketing_actions.push({ id, agent: "social", action_type: "post", platform: "linkedin", status: "pending", title: "Deals", body: "Save 50% today!", metadata: { autopilot: true, topic: "Deals" }, created_at: new Date(Date.now() - DAY).toISOString() });
    expect((await call("POST", "/marketing/actions/update", { id, status: "rejected", note: "Too salesy, we never use discounts as a hook." })).status).toBe(200);
    await turnOn();
    await job();
    const mistakes = tables.marketing_config.find((row) => row.key === "strategy")!.value.mistakes;
    expect(mistakes[0]).toMatchObject({ source: "founder", lesson: "The founder rejected a LinkedIn post: Too salesy, we never use discounts as a hook." });
  });
});

