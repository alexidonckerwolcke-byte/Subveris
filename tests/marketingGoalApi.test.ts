import { describe, expect, it } from "vitest";
import { handleMarketingRequest, runAutopilot, type MarketingContext } from "../supabase/functions/api/marketing";
import { planAutopilot, readAutopilotConfig, type AutopilotState } from "../supabase/functions/api/marketing-autopilot";
import { buildTeamView, TEAM } from "../supabase/functions/api/marketing-team";
import { postPerformance, topicPerformance, learningNotes } from "../supabase/functions/api/marketing-learning";
import { campaignFor } from "../supabase/functions/api/marketing-reports";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";
import { teamAi } from "./helpers/marketingTeamAi";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const FREE = "bbbbbbbb-0000-4000-8000-000000000002";
const PAYER = "cccccccc-0000-4000-8000-000000000003";
const FAMILY_A = "dddddddd-0000-4000-8000-000000000004";
const FAMILY_B = "eeeeeeee-0000-4000-8000-000000000005";
const NEWBIE = "ffffffff-0000-4000-8000-000000000006";
const DAY = 86_400_000;
const NOW = new Date("2026-12-23T07:41:00Z");
const SECRET = "unsubscribe-secret-that-is-long-enough-123";
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const json = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });

const STATS_PAGE = "<html><body><p>The average household spends €47.50 a month on streaming, and 42% forgot at least one subscription.</p></body></html>";

function setup(options: { research?: boolean; facts?: unknown } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const prompts: string[] = [];
  const reviews: string[] = [];
  const sent: Array<{ to: string; subject: string; text: string; key: string | null }> = [];
  const created: Record<string, string> = { [ADMIN]: ago(400), [FREE]: ago(10), [PAYER]: ago(30), [FAMILY_A]: ago(20), [FAMILY_B]: ago(20), [NEWBIE]: ago(1) };
  const emails: Record<string, string> = { [ADMIN]: "founder@subveris.example", [FREE]: "free@user.example", [PAYER]: "payer@user.example", [NEWBIE]: "new@user.example" };
  const ctx: MarketingContext = {
    db, userId: ADMIN, adminUserIds: [ADMIN], json,
    llm: {
      name: "test",
      generate: teamAi(() => "Households spend €47.50 a month on streaming (Stats Office, 2026). Here is how to check yours.", { prompts, reviews }),
      ...(options.research === false ? {} : {
        research: async () => ({
          text: JSON.stringify(options.facts ?? { facts: [
            { claim: "The average household spends €47.50 a month on streaming.", source: "Stats Office", url: "https://stats.test/streaming-2026", year: 2026 },
            { claim: "42% of people forgot at least one subscription.", source: "Stats Office", url: "https://stats.test/streaming-2026", year: 2026 },
            { claim: "Netflix has 900 million users.", source: "Made Up", url: "https://stats.test/streaming-2026", year: 2026 },
            { claim: "Subscriptions cost €1,000 a year.", source: "Blog", url: "https://not-grounded.test/post", year: 2025 },
          ] }),
          chunks: [{ uri: "https://stats.test/streaming-2026", title: "stats.test" }],
          queries: ["household subscription spending 2026"],
        }),
      }),
    },
    configuredSecrets: [], now: () => NOW, sleep: async () => {},
    fetch: async (url: string, init?: RequestInit) => {
      if (/stats\.test/.test(url)) return new Response(STATS_PAGE, { status: 200 });
      if (/resend/.test(url)) {
        const body = JSON.parse(String(init?.body ?? "{}"));
        const headers = (init?.headers ?? {}) as Record<string, string>;
        sent.push({ to: Array.isArray(body.to) ? body.to[0] : body.to, subject: body.subject, text: body.text, key: headers["Idempotency-Key"] ?? null });
        return json({ id: `re_${sent.length}` });
      }
      return json({}, { status: 404 });
    },
    appOrigin: "https://subveris.com",
    email: { apiKey: "re_test", from: "Subveris <hello@subveris.example>", replyTo: "founder@subveris.example", senderAddress: "Teststraat, Gent, Belgium" },
    unsubscribeSecret: SECRET, apiBaseUrl: "https://project.supabase.co/functions/v1/api",
    getUserEmail: async (id) => emails[id] ?? null,
    getUserCreatedAt: async (id) => created[id] ?? null,
    listSignups: async (sinceIso) => Object.entries(created).filter(([, at]) => at >= sinceIso).map(([id, createdAt]) => ({ id, createdAt })),
  };
  // Plans: one paying user, one family (two members, one Stripe subscription), one trial, the admin (left out), one free user.
  tables.user_subscriptions.push(
    { user_id: PAYER, plan_type: "premium", status: "active", stripe_subscription_id: "sub_1" },
    { user_id: FAMILY_A, plan_type: "family", status: "active", stripe_subscription_id: "sub_2" },
    { user_id: FAMILY_B, plan_type: "family", status: "active", stripe_subscription_id: "sub_2" },
    { user_id: NEWBIE, plan_type: "premium", status: "trialing", stripe_subscription_id: "sub_3" },
    { user_id: ADMIN, plan_type: "premium", status: "active", stripe_subscription_id: "sub_admin" },
    { user_id: FREE, plan_type: "free", status: "active", stripe_subscription_id: null },
  );
  tables.subscriptions.push(
    { user_id: FREE, amount: 12.99, currency: "EUR", frequency: "monthly", status: "active" },
    { user_id: FREE, amount: 120, currency: "EUR", frequency: "yearly", status: "active" },
    { user_id: FREE, amount: 5, currency: "EUR", frequency: "monthly", status: "active" },
    { user_id: PAYER, amount: 9.99, currency: "EUR", frequency: "monthly", status: "active" },
    { user_id: NEWBIE, amount: 9.99, currency: "EUR", frequency: "monthly", status: "active" },
  );
  // Everyone but the admin asked for tips.
  for (const id of [FREE, PAYER, NEWBIE]) tables.notification_preferences.push({ user_id: id, product_news: true });
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  return { ctx, tables, call, prompts, reviews, sent };
}

describe("goal mode API", () => {
  it("counts paying customers honestly: a family once, trials apart, the admin left out", async () => {
    const { call } = setup();
    const view = await call("GET", "/marketing/goal");
    expect(view.status).toBe(200);
    expect(view.body.progress).toMatchObject({ on: false, target: 100, paying: 2, trialing: 1 });
    // 28 days: the paying user signed up 30 days ago, so 4 sign-ups; two of them track a subscription, one reached the free limit, the family pays.
    expect(view.body.funnel).toMatchObject({ signups: 4, started: 2, atLimit: 1, paid: 2 });
    expect(view.body.conversion).toMatchObject({ approved: false, optIns: 3, sent: 0, eligible: 1 });
    expect(view.body.conversion.preview.text).toContain("€7.99");
    expect(view.body.research).toMatchObject({ facts: [], available: true, due: true });
  });

  it("turning goal mode on records the starting point and turns the Autopilot on", async () => {
    const { call, tables } = setup();
    const on = await call("POST", "/marketing/goal", { on: true, target: 50 });
    expect(on.status).toBe(200);
    expect(on.body).toMatchObject({ autopilotOn: true, goal: { on: true, target: 50 } });
    const stored = tables.marketing_config.find((row) => row.key === "goal")!.value;
    expect(stored).toMatchObject({ on: true, target: 50, baseline: 2, history: [{ day: "2026-12-23", paying: 2 }] });
    expect(readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value).enabled).toBe(true);
    expect((await call("POST", "/marketing/goal", { target: 0 })).status).toBe(400);
    expect((await call("POST", "/marketing/goal", {})).status).toBe(400);
  });

  it("does not turn the Autopilot on while marketing is stopped", async () => {
    const { call, tables } = setup();
    await call("POST", "/marketing/autopilot/hold", { hold: true });
    const on = await call("POST", "/marketing/goal", { on: true });
    expect(on.body.autopilotOn).toBe(false);
    expect(readAutopilotConfig(tables.marketing_config.find((row) => row.key === "autopilot")!.value).enabled).toBe(false);
  });

  it("the research desk keeps only statistics whose source Google returned and whose number is on the page", async () => {
    const { call, tables } = setup();
    const result = await call("POST", "/marketing/goal/research");
    expect(result.status).toBe(200);
    const claims = result.body.research.facts.map((fact: any) => fact.claim);
    expect(claims).toEqual(expect.arrayContaining(["The average household spends €47.50 a month on streaming.", "42% of people forgot at least one subscription."]));
    // 900 million is not on the page; the blog was not a Google result.
    expect(claims.join(" ")).not.toContain("900 million");
    expect(claims.join(" ")).not.toContain("1,000");
    expect(result.body.note).toContain("2 left out");
    expect(tables.marketing_config.find((row) => row.key === "research")!.value.facts).toHaveLength(2);
  });

  it("the research desk says so when AI with Google Search is off", async () => {
    const { call } = setup({ research: false });
    const result = await call("POST", "/marketing/goal/research");
    expect(result.status).toBe(503);
    expect(result.body.error).toContain("GEMINI_API_KEY");
  });

  it("approving the Premium email keeps a record whose id tags the links", async () => {
    const { call, tables } = setup();
    expect((await call("POST", "/marketing/goal/conversion", {})).status).toBe(400);
    const approved = await call("POST", "/marketing/goal/conversion", { approve: true });
    expect(approved.status).toBe(200);
    expect(approved.body.conversion.approved).toBe(true);
    const record = tables.marketing_actions.find((row) => row.action_type === "conversion_email")!;
    expect(record).toMatchObject({ agent: "email", status: "executed", ai_generated: false });
    expect(tables.marketing_config.find((row) => row.key === "goal")!.value.conversionActionId).toBe(record.id);
    const stopped = await call("POST", "/marketing/goal/conversion", { approve: false });
    expect(stopped.body.conversion.approved).toBe(false);
  });
});

describe("test accounts", () => {
  it("a marked test account is not counted, not in the funnel, and never gets the Premium email", async () => {
    const { ctx, call, tables, sent } = setup();
    const before = await call("GET", "/marketing/goal");
    expect(before.body.accounts.list.map((item: any) => item.email)).toEqual(expect.arrayContaining(["payer@user.example", "new@user.example"]));
    expect(before.body.accounts.list.some((item: any) => item.userId === ADMIN)).toBe(false);
    await call("POST", "/marketing/goal", { on: true });

    // The family member and the free user are test accounts.
    expect((await call("POST", "/marketing/goal/exclude", { userId: "nope", excluded: true })).status).toBe(400);
    await call("POST", "/marketing/goal/exclude", { userId: FAMILY_A, excluded: true });
    await call("POST", "/marketing/goal/exclude", { userId: FAMILY_B, excluded: true });
    const after = await call("POST", "/marketing/goal/exclude", { userId: FREE, excluded: true });
    expect(after.status).toBe(200);
    expect(after.body.progress.paying).toBe(1);
    expect(after.body.funnel).toMatchObject({ signups: 1, paid: 0 });
    expect(after.body.conversion.eligible).toBe(0);
    expect(after.body.accounts.excluded).toBe(3);
    // The pace starts again from today's honest count.
    expect(tables.marketing_config.find((row) => row.key === "goal")!.value).toMatchObject({ baseline: 1, history: [{ day: "2026-12-23", paying: 1 }] });

    await call("POST", "/marketing/autopilot/config", { enabled: true, digest: false, channels: [], aiCallsPerRun: 7 });
    await call("POST", "/marketing/goal/conversion", { approve: true });
    await runAutopilot(ctx, "admin");
    expect(sent.map((item) => item.to)).not.toContain("free@user.example");

    // Unmarking counts it again.
    const back = await call("POST", "/marketing/goal/exclude", { userId: FAMILY_A, excluded: false });
    expect(back.body.progress.paying).toBe(2);
  });
});

describe("goal mode in the Autopilot run", () => {
  it("researches first, gives the writers the facts and playbook, and emails only eligible free users once", async () => {
    const { ctx, call, tables, prompts, reviews, sent } = setup();
    await call("POST", "/marketing/autopilot/config", { enabled: true, digest: false, channels: ["linkedin"], postsPerWeek: 7, aiCallsPerRun: 7 });
    await call("POST", "/marketing/goal", { on: true });
    await call("POST", "/marketing/goal/conversion", { approve: true });

    const run = await runAutopilot(ctx, "admin");
    expect(run.status).toBe("done");
    const kinds = (run as any).tasks.map((task: any) => task.kind);
    expect(kinds.indexOf("research")).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf("research")).toBeLessThan(kinds.indexOf("linkedin_post"));
    const research = (run as any).tasks.find((task: any) => task.kind === "research");
    expect(research.status).toBe("done");

    // The writer got the goal, the researched facts and the LinkedIn playbook.
    const post = prompts.find((prompt) => prompt.includes("LinkedIn"))!;
    expect(post).toContain("Researched facts");
    expect(post).toContain("€47.50");
    expect(post).toContain("paying customers");
    expect(post).toMatch(/see more/i);
    // The editor may allow those facts, and only those.
    expect(reviews.some((review) => review.includes("€47.50") && review.includes("researched facts"))).toBe(true);

    // The Premium email: only the free user who asked for tips, has had the account 3+ days and is not paying.
    const conversion = (run as any).tasks.find((task: any) => task.kind === "conversion_emails");
    expect(conversion).toMatchObject({ status: "done" });
    expect(sent.map((item) => item.to)).toEqual(["free@user.example"]);
    expect(sent[0].text).toContain("3 subscriptions");
    expect(sent[0].text).toContain("utm_campaign=" + campaignFor("email", tables.marketing_actions.find((row) => row.action_type === "conversion_email")!.id));
    expect(sent[0].key).toBe(`conversion-${FREE}`);
    expect(tables.marketing_conversion_emails).toEqual([expect.objectContaining({ user_id: FREE, status: "sent" })]);
    expect((run as any).tasks.length).toBeGreaterThan(0);

    // The next day nobody gets it again.
    const nextDay = new Date(NOW.getTime() + DAY);
    const again = await runAutopilot({ ...ctx, now: () => nextDay }, "admin");
    expect((again as any).tasks.some((task: any) => task.kind === "conversion_emails")).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it("never sends the Premium email when the plans cannot be read", async () => {
    const { ctx, call, sent } = setup();
    await call("POST", "/marketing/autopilot/config", { enabled: true, digest: false, channels: [], aiCallsPerRun: 7 });
    await call("POST", "/marketing/goal", { on: true });
    await call("POST", "/marketing/goal/conversion", { approve: true });
    const broken: any = new Proxy(ctx.db, {
      get(target, prop) {
        if (prop === "from") return (table: string) => (table === "user_subscriptions" ? { select: () => ({ limit: async () => ({ data: null, error: { message: "down" } }), in: async () => ({ data: null, error: { message: "down" } }) }) } : target.from(table));
        return (target as any)[prop];
      },
    });
    const run = await runAutopilot({ ...ctx, db: broken }, "admin");
    expect(run.status).toBe("done");
    expect(sent).toHaveLength(0);
  });
});

describe("goal mode planning and team", () => {
  const base = (): AutopilotState => ({
    now: NOW, config: readAutopilotConfig({ enabled: true, channels: [] }), modes: { email: "approval", social: "approval", influencer: "approval", seo: "approval" },
    llm: true, connectedChannels: [], searchConsole: false, youtube: false, influencerQueries: 0, newsletterSetupMissing: [], subscribers: 0,
    postsToday: {}, recentTopics: [], waitingPosts: {}, searchQueries: [], lastNewsletterSentAt: null, newsletterEverSent: false, openNewsletter: null,
    lastSeoRunAt: null, lastInfluencerRunAt: null, followUps: [], newLeads: [], pendingSeoTasks: 0, advice: [], research: true, lastVisibilityAt: NOW.toISOString(),
    speech: false, recentReels: [], unrenderedReels: 0, connectedReelChannels: [],
  });

  it("plans research weekly and the Premium email only when approved and due", () => {
    const off = planAutopilot(base());
    expect(off.tasks.some((task) => task.kind === "research" || task.kind === "conversion_emails")).toBe(false);
    const on = planAutopilot({ ...base(), goal: { on: true, researchDue: true, conversionApproved: false, conversionDue: 3 } });
    expect(on.tasks.find((task) => task.kind === "research")).toMatchObject({ aiCalls: 1 });
    expect(on.skipped.find((item) => item.kind === "conversion_emails")).toMatchObject({ blocker: true, reason: expect.stringContaining("Approve the Premium email") });
    const approved = planAutopilot({ ...base(), goal: { on: true, researchDue: false, conversionApproved: true, conversionDue: 3 } });
    expect(approved.tasks.find((task) => task.kind === "conversion_emails")).toMatchObject({ aiCalls: 0 });
    const manual = planAutopilot({ ...base(), modes: { ...base().modes, email: "manual" }, goal: { on: true, researchDue: false, conversionApproved: true, conversionDue: 3 } });
    expect(manual.tasks.some((task) => task.kind === "conversion_emails")).toBe(false);
    const noAi = planAutopilot({ ...base(), research: false, goal: { on: true, researchDue: true, conversionApproved: true, conversionDue: 0 } });
    expect(noAi.skipped.find((item) => item.kind === "research")).toMatchObject({ blocker: true });
  });

  it("shows the research desk and conversion as off until goal mode is on", () => {
    const input = {
      config: readAutopilotConfig({ enabled: true }), modes: {}, plan: { tasks: [], skipped: [] }, runs: [],
      schedule: { autopilot: "daily", seoPages: "daily", agents: "Mondays" }, now: NOW,
      seoPages: { notDue: null, lastPublishedAt: null, lastFailed: null }, weeklyReport: { enabled: true, emailReady: true, lastSentAt: null }, results: {},
    };
    const off = buildTeamView({ ...input, goal: { on: false } });
    expect(off.find((member) => member.id === "research")).toMatchObject({ state: "off", status: expect.stringContaining("Goal mode is off") });
    const on = buildTeamView({ ...input, goal: { on: true } });
    expect(on.find((member) => member.id === "conversion")?.state).not.toBe("off");
    expect(TEAM.map((member) => member.id)).toEqual(expect.arrayContaining(["research", "conversion"]));
  });

  it("learns most from posts that brought paying customers", () => {
    const posts = [
      { id: "11111111-aaaa-4000-8000-000000000001", agent: "social", platform: "linkedin", topic: "Visits only", createdAt: ago(30) },
      { id: "22222222-aaaa-4000-8000-000000000002", agent: "social", platform: "linkedin", topic: "Brought a customer", createdAt: ago(30) },
    ];
    const stats = postPerformance(posts, [{ campaign: campaignFor("social", posts[0].id), visits: 60 }], [{ campaign: campaignFor("social", posts[1].id) }], [{ campaign: campaignFor("social", posts[1].id) }]);
    const topics = topicPerformance(stats);
    expect(topics[0]).toMatchObject({ topic: "Brought a customer", paid: 1 });
    expect(learningNotes(topics)).toContain("1 paying customers");
  });
});
