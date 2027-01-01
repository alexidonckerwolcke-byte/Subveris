import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { planAutopilot, readAutopilotConfig, type AutopilotState } from "../supabase/functions/api/marketing-autopilot";
import {
  analyzeVisibility,
  checkStoredGuide,
  guidePathFor,
  pageNotDueReason,
  parseJsonObject,
  pickPageTopic,
  resolveGroundingUrls,
  type ResearchResult,
  serviceFromQuery,
  serviceSlug,
  validateGuide,
  verifySources,
} from "../supabase/functions/api/marketing-seo-pages";
import { renderIndex } from "../scripts/generated-guides";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const DAY = 86_400_000;
const NOW = new Date("2026-12-16T06:17:00Z");
const sample = JSON.parse(fs.readFileSync(path.join(process.cwd(), "tests/fixtures/generated-guide-sample.json"), "utf8"));
const REDIRECT = "https://vertexaisearch.cloud.google.com/grounding-api-redirect/";

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });

/** What the AI writes: the sample guide plus the fields only the model sends. */
function aiGuide(overrides: Record<string, unknown> = {}) {
  const { path: _path, lastChecked: _checked, ...rest } = sample;
  return { ...rest, officialDomain: "streamly.test", ...overrides };
}

const grounded: ResearchResult = {
  text: null,
  chunks: [
    { uri: `${REDIRECT}a1`, title: "streamly.test" },
    { uri: `${REDIRECT}a2`, title: "support.apple.com" },
    { uri: `${REDIRECT}a3`, title: "reddit.com" },
  ],
  queries: ["how to cancel streamly"],
};

/** Grounding redirects resolve to real pages; some pages load, made-up ones do not. */
function makeFetch(loads: Record<string, number> = {}) {
  const calls: string[] = [];
  const targets: Record<string, string> = {
    [`${REDIRECT}a1`]: "https://help.streamly.test/cancel",
    [`${REDIRECT}a2`]: "https://support.apple.com/en-us/118428",
    [`${REDIRECT}a3`]: "https://www.reddit.com/r/streamly/comments/1",
    [`${REDIRECT}s1`]: "https://subveris.com/cancel-netflix",
  };
  const fetch = async (url: string) => {
    calls.push(url);
    if (targets[url]) return new Response(null, { status: 302, headers: { location: targets[url] } });
    return new Response("", { status: loads[url] ?? 404 });
  };
  return { fetch, calls };
}

// ---------------------------------------------------------------------------
// Pure rules
// ---------------------------------------------------------------------------

describe("SEO page topics", () => {
  it("makes clean paths from service names", () => {
    expect(serviceSlug("Paramount+")).toBe("paramount-plus");
    expect(serviceSlug("Match.com")).toBe("match-com");
    expect(serviceSlug("Disney+ Hotstar")).toBe("disney-plus-hotstar");
    expect(guidePathFor("Crème Brûlée Club")).toBe("/cancel-creme-brulee-club");
    expect(guidePathFor("+")).toBe("/cancel-plus");
    expect(guidePathFor("!")).toBeNull();
  });

  it("reads the service out of a cancel search, and ignores general searches", () => {
    expect(serviceFromQuery("how to cancel paramount plus subscription")).toBe("paramount plus");
    expect(serviceFromQuery("cancel hulu membership on iphone")).toBe("hulu");
    expect(serviceFromQuery("unsubscribe from Medium")).toBe("medium");
    expect(serviceFromQuery("cancel all subscriptions")).toBeNull();
    expect(serviceFromQuery("cancel subscription iphone")).toBeNull();
    expect(serviceFromQuery("best subscription tracker")).toBeNull();
  });

  it("takes your list first, then searches, then the built-in list, skipping what exists", () => {
    expect(pickPageTopic({ queue: ["Streamly"], searchQueries: ["cancel hulu"], existingPaths: [], blockedPaths: [] })).toEqual({ topic: "Streamly", path: "/cancel-streamly", source: "your list" });
    expect(pickPageTopic({ queue: ["Streamly"], searchQueries: ["cancel hulu"], existingPaths: ["/cancel-streamly"], blockedPaths: [] })).toEqual({ topic: "hulu", path: "/cancel-hulu", source: "search" });
    expect(pickPageTopic({ queue: [], searchQueries: [], existingPaths: [], blockedPaths: ["/cancel-paramount-plus"] })).toEqual({ topic: "Peacock", path: "/cancel-peacock", source: "built-in list" });
  });

  it("allows at most the weekly number, 3 days apart, one try a day and one page at a time", () => {
    const at = (days: number, status = "published") => ({ status, created_at: new Date(NOW.getTime() - days * DAY).toISOString() });
    expect(pageNotDueReason([], 2, NOW)).toBeNull();
    expect(pageNotDueReason([at(4)], 2, NOW)).toBeNull();
    expect(pageNotDueReason([at(1)], 2, NOW)).toContain("less than 3 days");
    expect(pageNotDueReason([at(6), at(3)], 2, NOW)).toContain("2 new pages were made in the last 7 days (limit 2)");
    expect(pageNotDueReason([at(4)], 1, NOW)).toContain("Next one from 2026-12-19");
    expect(pageNotDueReason([at(8), at(9)], 2, NOW)).toBeNull();
    expect(pageNotDueReason([at(0.2, "failed")], 2, NOW)).toContain("failed its checks today");
    expect(pageNotDueReason([at(1, "failed")], 2, NOW)).toBeNull();
    expect(pageNotDueReason([at(8, "ready")], 2, NOW)).toContain("being published");
  });
});

describe("SEO page checks", () => {
  const input = { path: "/cancel-streamly", topic: "Streamly", today: "2026-12-16", sources: sample.sources };

  it("accepts a complete guide and returns exactly the page's shape", () => {
    const result = validateGuide(aiGuide(), input);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.guide).toEqual(sample);
      expect(result.guide).not.toHaveProperty("officialDomain");
    }
    expect(parseJsonObject("```json\n" + JSON.stringify(aiGuide()) + "\n```")).toMatchObject({ productName: "Streamly" });
    expect(parseJsonObject("no json here")).toBeNull();
  });

  it("rejects prices, links, markup, missing parts and repeats", () => {
    const errors = (overrides: Record<string, unknown>, extra: Partial<typeof input> = {}) => {
      const result = validateGuide(aiGuide(overrides), { ...input, ...extra });
      return result.ok ? [] : result.errors.join(" | ");
    };
    expect(errors({ quickAnswer: `${sample.quickAnswer} It costs €9.99 a month.` })).toContain("quickAnswer mentions a price");
    expect(errors({ quickAnswer: `${sample.quickAnswer} See https://streamly.test/account.` })).toContain("link, code or placeholder");
    expect(errors({ cta: "<b>Sign up</b> for Subveris and never miss a renewal date again." })).toContain("cta contains a link");
    expect(errors({ title: "How to stop Streamly: web and app steps" })).toContain("title must include the word Cancel");
    expect(errors({ productName: "Netflix" })).toContain('productName "Netflix" is not Streamly');
    expect(errors({ faqs: sample.faqs.slice(0, 2) })).toContain("faqs must have 3 to 6 items");
    expect(errors({ faqs: [...sample.faqs.slice(0, 2), { ...sample.faqs[2], answer: sample.faqs[0].answer }] })).toContain("faqs repeat an answer");
    expect(errors({ faqs: [...sample.faqs.slice(0, 2), { ...sample.faqs[2], question: "Is this a question" }] })).toContain("must end with ?");
    expect(errors({ methods: [{ ...sample.methods[0] }, { ...sample.methods[1], heading: sample.methods[0].heading }] })).toContain("same heading");
    expect(errors({ afterCancel: { heading: "After" } })).toContain("needs paragraphs or points");
    expect(errors({}, { sources: [] })).toContain("No source could be verified");
    expect(validateGuide(null, input)).toEqual({ ok: false, errors: ["The AI did not return a JSON object"] });
  });

  it("re-checks a stored guide before the workflow adds it to the site", () => {
    expect(checkStoredGuide(sample)).toEqual({ ok: true, guide: sample });
    expect(checkStoredGuide({ ...sample, extra: "x" })).toMatchObject({ ok: false });
    expect(checkStoredGuide({ ...sample, title: ` ${sample.title}` })).toMatchObject({ ok: false });
    expect(checkStoredGuide({ ...sample, path: "/pricing" })).toMatchObject({ ok: false });
    expect(checkStoredGuide({ ...sample, sources: [{ label: "Streamly Help", url: "javascript:alert(1)" }] })).toMatchObject({ ok: false });
  });

  it("keeps sources Google returned or that load, and needs one on the service's own site", async () => {
    const { fetch } = makeFetch({ "https://help.streamly.test/extra": 200 });
    const urls = await resolveGroundingUrls(grounded.chunks, fetch);
    expect(urls).toEqual(["https://help.streamly.test/cancel", "https://support.apple.com/en-us/118428", "https://www.reddit.com/r/streamly/comments/1"]);
    const domains = ["streamly.test", "support.apple.com", "reddit.com"];
    const sources = [
      { label: "Apple Support: Cancel a subscription", url: "https://support.apple.com/en-us/118428" },
      { label: "Streamly Help: Cancel", url: "https://help.streamly.test/cancel/" },
      { label: "Streamly Help: Billing", url: "https://help.streamly.test/extra" },
      { label: "Streamly Help: Made up", url: "https://help.streamly.test/made-up" },
      { label: "Streamly over http", url: "http://help.streamly.test/cancel" },
    ];
    const verified = await verifySources(sources, "www.streamly.test", { urls, domains }, fetch);
    expect(verified.errors).toEqual([]);
    expect(verified.sources.map((item) => item.url)).toEqual(["https://help.streamly.test/cancel/", "https://help.streamly.test/extra", "https://support.apple.com/en-us/118428"]);

    expect((await verifySources(sources, "reddit.com", { urls, domains }, fetch)).errors.join()).toContain("not the service's own website");
    expect((await verifySources(sources, "other.test", { urls, domains }, fetch)).errors.join()).toContain("Google Search did not return other.test");
    const onlyApple = await verifySources(sources.slice(0, 1), "streamly.test", { urls, domains }, fetch);
    expect(onlyApple.errors.join()).toContain("No source on streamly.test could be verified");
  });
});

describe("AI visibility (pure)", () => {
  it("records a citation of subveris.com and a mention of Subveris separately", () => {
    const cited = analyzeVisibility("Best tracker?", "Try Rocket Money.", [{ uri: `${REDIRECT}s1`, title: "subveris.com" }, { uri: `${REDIRECT}x`, title: "rocketmoney.com" }], ["https://subveris.com/cancel-netflix"]);
    expect(cited).toEqual({ question: "Best tracker?", mentioned: false, cited: true, citedUrls: ["https://subveris.com/cancel-netflix"], otherDomains: ["rocketmoney.com"] });
    const named = analyzeVisibility("Best tracker?", "Subveris tracks usage.", [{ uri: `${REDIRECT}x`, title: "rocketmoney.com" }], []);
    expect(named).toMatchObject({ mentioned: true, cited: false });
  });

  it("is planned weekly, only when turned on and AI with search is there", () => {
    const base: AutopilotState = {
      now: NOW, config: readAutopilotConfig({ enabled: true, aiVisibility: true, postsPerWeek: 0 }), modes: { content: "approval", social: "manual", seo: "approval", leads: "approval", influencer: "manual", email: "manual" },
      llm: true, connectedChannels: [], searchConsole: false, youtube: false, influencerQueries: 0, newsletterSetupMissing: [], subscribers: 0, postsToday: {}, recentTopics: [], waitingPosts: {},
      searchQueries: [], lastNewsletterSentAt: null, newsletterEverSent: false, openNewsletter: null, lastSeoRunAt: null, lastInfluencerRunAt: null, followUps: [], newLeads: [], pendingSeoTasks: 0, advice: [],
      research: true, lastVisibilityAt: null, speech: true, recentReels: [], unrenderedReels: 0, connectedReelChannels: [],
    };
    const task = planAutopilot(base).tasks.find((item) => item.kind === "ai_visibility");
    expect(task).toMatchObject({ agent: "seo", aiCalls: 5 });
    expect(task!.questions).toHaveLength(5);
    expect(planAutopilot({ ...base, lastVisibilityAt: new Date(NOW.getTime() - 3 * DAY).toISOString() }).tasks.some((item) => item.kind === "ai_visibility")).toBe(false);
    expect(planAutopilot({ ...base, research: false }).skipped.find((item) => item.kind === "ai_visibility")).toMatchObject({ blocker: true });
    expect(planAutopilot({ ...base, config: { ...base.config, aiVisibility: false } }).skipped.find((item) => item.kind === "ai_visibility")).toMatchObject({ blocker: false, reason: "The AI visibility check is off." });
    // Over the AI budget: it waits for the next run.
    expect(planAutopilot({ ...base, config: { ...base.config, aiCallsPerRun: 3 } }).skipped.find((item) => item.kind === "ai_visibility")!.reason).toContain("AI budget");
  });
});

describe("generated guides in the repository", () => {
  it("the committed index matches the guide files", () => {
    const committed = fs.readFileSync(path.join(process.cwd(), "client/src/content/generated-guides/index.ts"), "utf8");
    expect(committed).toBe(renderIndex());
  });
});

// ---------------------------------------------------------------------------
// The jobs
// ---------------------------------------------------------------------------

function setup(options: { research?: (prompt: string) => Promise<ResearchResult>; loads?: Record<string, number>; now?: Date } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const { fetch } = makeFetch({ "https://support.apple.com/en-us/118428": 200, ...options.loads });
  const prompts: string[] = [];
  let clock = options.now ?? NOW;
  const ctx: MarketingContext = {
    db,
    userId: ADMIN,
    adminUserIds: [ADMIN],
    json,
    llm: {
      name: "test",
      generate: async () => "Subject: Hi\n\nText",
      research: options.research ?? (async (prompt: string) => {
        prompts.push(prompt);
        return { ...grounded, text: JSON.stringify(aiGuide()), inputTokens: 900, outputTokens: 1200, model: "gemini-test" };
      }),
    },
    configuredSecrets: [],
    now: () => clock,
    sleep: async () => {},
    fetch,
    appOrigin: "https://subveris.com",
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  const next = (existingPaths: string[] = ["/", "/cancel-netflix"]) => call("POST", "/marketing/jobs/seo-pages/next", { existingPaths }, { isJob: true, userId: null });
  const report = (body: Record<string, unknown>) => call("POST", "/marketing/jobs/seo-pages/report", body, { isJob: true, userId: null });
  const turnOn = (settings: Record<string, unknown> = {}) => call("POST", "/marketing/autopilot/config", { enabled: true, seoPages: true, pageTopics: ["Streamly"], ...settings });
  const advance = (ms: number) => { clock = new Date(clock.getTime() + ms); };
  return { tables, call, next, report, turnOn, advance, prompts };
}

describe("SEO pages job", () => {
  it("only answers the job key, needs the site's paths, and waits while off or stopped", async () => {
    const { call, next, turnOn, tables } = setup();
    expect((await call("POST", "/marketing/jobs/seo-pages/next", { existingPaths: [] })).status).toBe(403);
    expect((await call("POST", "/marketing/jobs/seo-pages/report", { id: "x" })).status).toBe(403);
    expect((await call("POST", "/marketing/jobs/seo-pages/next", {}, { isJob: true, userId: null })).status).toBe(400);
    expect((await next()).body).toEqual({ status: "skipped", reason: "Autopilot is off.", remove: [] });
    await turnOn({ seoPages: false });
    expect((await next()).body.reason).toContain("New SEO pages are off");
    await turnOn();
    await call("POST", "/marketing/autopilot/hold", { hold: true });
    expect((await next()).body.reason).toContain("Marketing is stopped");
    expect(tables.marketing_seo_pages).toHaveLength(0);
    expect(tables.marketing_ai_calls).toHaveLength(0);
  });

  it("writes a checked page with verified sources, then waits for the next slot", async () => {
    const { next, turnOn, tables, prompts } = setup();
    await turnOn();
    const first = await next();
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ status: "ready", page: { path: "/cancel-streamly", topic: "Streamly" }, remove: [] });
    const guide = first.body.page.guide;
    expect(guide).toMatchObject({ path: "/cancel-streamly", lastChecked: "2026-12-16", productName: "Streamly" });
    expect(guide.sources.map((item: any) => item.url)).toEqual(["https://help.streamly.test/cancel", "https://support.apple.com/en-us/118428"]);
    expect(checkStoredGuide(guide)).toMatchObject({ ok: true });
    expect(prompts[0]).toContain("Research how to cancel Streamly today");
    expect(prompts[0]).toContain("Never mention prices");
    expect(tables.marketing_seo_pages).toEqual([expect.objectContaining({ path: "/cancel-streamly", status: "ready", source: "your list" })]);
    expect(tables.marketing_ai_calls).toEqual([expect.objectContaining({ purpose: "seo_page", agent: "seo", status: "ok", input_tokens: 900, output_tokens: 1200 })]);

    // While the workflow publishes it, no second page.
    expect((await next()).body).toMatchObject({ status: "skipped", reason: expect.stringContaining("being published") });
    expect(prompts).toHaveLength(1);
  });

  it("skips paths the site already has", async () => {
    const { next, turnOn } = setup({
      research: async () => ({ ...grounded, text: JSON.stringify(aiGuide({ productName: "Paramount+", title: "How to Cancel Paramount+ on Web, iPhone and Android", h1: "How to cancel Paramount+" })) }),
    });
    await turnOn({ pageTopics: [] });
    const result = await next(["/cancel-streamly"]);
    // The built-in list's first service; the made-up answer then fails the source check.
    expect(result.body.reason ?? result.body.page?.topic).toContain("Paramount+");
  });

  it("records a page that fails its checks without putting the details in the public answer", async () => {
    const { next, turnOn, tables } = setup({
      research: async () => ({ ...grounded, text: JSON.stringify(aiGuide({ quickAnswer: `${sample.quickAnswer} Only $5.99 a month.`, officialDomain: "elsewhere.test" })) }),
    });
    await turnOn();
    const result = await next();
    expect(result.body).toEqual({ status: "failed", reason: "The page for Streamly did not pass its checks (2 problems). Details under Marketing > Autopilot.", remove: [] });
    expect(tables.marketing_seo_pages[0]).toMatchObject({ status: "failed", guide: null });
    expect(tables.marketing_seo_pages[0].errors).toEqual(["Google Search did not return elsewhere.test, so the steps cannot be checked against it", "quickAnswer mentions a price"]);
    // One try a day.
    expect((await next()).body.reason).toContain("failed its checks today");
  });

  it("needs real Google Search results", async () => {
    const { next, turnOn, tables } = setup({ research: async () => ({ text: JSON.stringify(aiGuide()), chunks: [], queries: [] }) });
    await turnOn();
    expect((await next()).body.status).toBe("failed");
    expect(tables.marketing_seo_pages[0].errors).toContain("The web search returned no sources, so the steps could not be checked.");
  });

  it("goes live on the workflow's report, and an admin can take it down", async () => {
    const { call, next, report, turnOn, tables, advance } = setup();
    await turnOn();
    const id = (await next()).body.page.id;
    expect((await report({ id, status: "removed" })).status).toBe(409);
    expect((await report({ id, status: "done" })).status).toBe(400);
    expect((await report({ id, status: "published", commit: "abc1234" })).body).toEqual({ ok: true, status: "published" });
    expect(tables.marketing_seo_pages[0]).toMatchObject({ status: "published", commit_sha: "abc1234" });
    expect((await report({ id, status: "failed" })).status).toBe(409);

    // The admin page lists it; a non-admin cannot take it down.
    const page = await call("GET", "/marketing/autopilot");
    expect(page.body.seoPages.pages[0]).toMatchObject({ id, path: "/cancel-streamly", status: "published", title: sample.title, commit: "abc1234" });
    expect((await call("POST", `/marketing/seo-pages/${id}/remove`, {}, { userId: "cccccccc-0000-4000-8000-000000000009" })).status).toBe(403);
    expect((await call("POST", `/marketing/seo-pages/${id}/remove`, {})).body).toEqual({ ok: true, status: "remove_requested" });
    expect((await call("POST", `/marketing/seo-pages/${id}/remove`, {})).status).toBe(409);

    // The next workflow run removes the file and reports it.
    advance(DAY);
    const run = await next();
    expect(run.body.remove).toEqual([{ id, path: "/cancel-streamly" }]);
    expect((await report({ id, status: "removed", commit: "def5678" })).body).toEqual({ ok: true, status: "removed" });
    expect(tables.marketing_seo_pages[0]).toMatchObject({ status: "removed", commit_sha: "def5678" });
    // A removed page is never written again by itself.
    advance(4 * DAY);
    const later = await next(["/"]);
    expect(later.body.page?.path ?? "").not.toBe("/cancel-streamly");
  });

  it("marks a page failed when the workflow never reports back", async () => {
    const { next, report, turnOn, tables, advance } = setup();
    await turnOn();
    const id = (await next()).body.page.id;
    advance(4 * 3_600_000);
    await next();
    expect(tables.marketing_seo_pages.find((row) => row.id === id)).toMatchObject({ status: "failed", errors: ["The publish workflow did not report back."] });
    expect((await report({ id, status: "published" })).status).toBe(409);
  });

  it("stores the workflow's failure", async () => {
    const { next, report, turnOn, tables } = setup();
    await turnOn();
    const id = (await next()).body.page.id;
    expect((await report({ id, status: "failed", errors: ["The build failed"] })).body).toEqual({ ok: true, status: "failed" });
    expect(tables.marketing_seo_pages[0]).toMatchObject({ status: "failed", errors: ["The build failed"] });
  });
});

describe("AI visibility check (Autopilot)", () => {
  it("asks the questions, records citations and keeps the answers out of the public log", async () => {
    let asked = 0;
    const { call, tables } = setup({
      research: async () => {
        asked++;
        return asked === 1
          ? { text: "Subveris and Rocket Money both work.", chunks: [{ uri: `${REDIRECT}s1`, title: "subveris.com" }, { uri: `${REDIRECT}x`, title: "rocketmoney.com" }], queries: [] }
          : { text: "Try a budgeting app.", chunks: [{ uri: `${REDIRECT}x`, title: "rocketmoney.com" }], queries: [] };
      },
    });
    await call("POST", "/marketing/autopilot/config", { enabled: true, aiVisibility: true, postsPerWeek: 0, visibilityQuestions: ["Which app tracks subscriptions?", "How do I find forgotten subscriptions?"] });
    const job = await call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    expect(job.body.tasks).toContainEqual({ kind: "ai_visibility", status: "done" });
    expect(JSON.stringify(job.body)).not.toContain("subveris.com/cancel-netflix");
    expect(tables.marketing_ai_visibility).toEqual([
      expect.objectContaining({ question: "Which app tracks subscriptions?", status: "ok", mentioned: true, cited: true, cited_urls: ["https://subveris.com/cancel-netflix"], other_domains: ["rocketmoney.com"] }),
      expect.objectContaining({ question: "How do I find forgotten subscriptions?", status: "ok", mentioned: false, cited: false }),
    ]);
    const run = tables.marketing_autopilot_runs[0];
    expect(run.tasks.find((task: any) => task.kind === "ai_visibility").note).toBe("Asked Google's AI 2 questions: subveris.com was a source in 1 of 2 answers and Subveris was named in 1 of 2.");
    const page = await call("GET", "/marketing/autopilot");
    expect(page.body.visibility).toHaveLength(2);
    expect(page.body.searchReady).toBe(true);
  });
});
