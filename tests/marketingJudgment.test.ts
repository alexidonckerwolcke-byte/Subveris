import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import type { PlannedTask } from "../supabase/functions/api/marketing-autopilot";
import {
  applyDailyCheck,
  buildReviewPrompt,
  editorDecision,
  lookBackIsDue,
  planResultLines,
  planResults,
  postponeStreaks,
  readLookBack,
  SAME_POST_SIMILARITY,
  similarity,
  addMistake,
  buildFounderLessonPrompt,
  editorLesson,
  isHeld,
  meaningfulEdit,
  mistakesToAvoid,
  parseFounderLessons,
  recurringMistakes,
  secondDraftPrompt,
} from "../supabase/functions/api/marketing-judgment";
import { campaignFor } from "../supabase/functions/api/marketing-reports";
import { buildStrategyPrompt, buildTeamBrief, currentLessons, decideStage, readStoredStrategy, type StrategyPlan, type StrategySignals } from "../supabase/functions/api/marketing-strategy";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";
import { teamAi } from "./helpers/marketingTeamAi";

const DAY = 86_400_000;
const NOW = new Date("2026-12-16T07:41:00Z");
const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");

const signals = (overrides: Partial<StrategySignals> = {}): StrategySignals => ({
  followers: null, followersByChannel: {}, followerChange: null, postsPublished: 0, measuredPosts: 0,
  commentsPerPost: null, reactionsPerPost: null, visits28: 0, signups28: 0, subscribers: 0, creatorsTalking: 0, ...overrides,
});

const PLAN: StrategyPlan = {
  createdAt: new Date(NOW.getTime() - 7 * DAY).toISOString(),
  stage: "foundation",
  focus: "Get found by people who look for ways to cancel.",
  why: "Nobody follows us yet.",
  posts: [
    { topic: "Three signs a free trial is about to renew", format: "value", why: "Searched for." },
    { topic: "Why I started building Subveris", format: "story", why: "People follow people." },
    { topic: "How to cancel a gym membership in Belgium", format: "value", why: "Searched for." },
  ],
  avoid: ["Sales posts"],
  creatorAngle: null,
  source: "ai",
};

describe("the editor", () => {
  const draft = "Free trials turn into payments without a warning. Set a reminder the day you sign up. subveris.com";
  const base = { draft, recent: [], maxLength: 3000 };

  it("approves, or uses a rewrite that keeps to the rules", () => {
    expect(editorDecision({ ...base, answer: '{"verdict":"approve","reason":"Clear."}' })).toEqual({ verdict: "approve", reason: "Clear.", text: draft, source: "ai" });
    const rewrite = "A free trial ends in a payment, often without a warning. Set a reminder on the day you sign up: subveris.com";
    expect(editorDecision({ ...base, answer: JSON.stringify({ verdict: "rewrite", reason: "Sharper.", text: rewrite }) })).toMatchObject({ verdict: "rewrite", text: rewrite });
  });

  it("holds the item when the rewrite adds a link, is too long, or the answer is unusable", () => {
    const linked = editorDecision({ ...base, answer: JSON.stringify({ verdict: "rewrite", reason: "x", text: `${draft} https://example.com/deal` }) });
    expect(linked).toMatchObject({ verdict: "hold", text: draft, source: "rules" });
    expect(linked.reason).toContain("added a link");
    expect(editorDecision({ ...base, maxLength: 120, answer: JSON.stringify({ verdict: "rewrite", reason: "x", text: "A".repeat(200) }) }).reason).toContain("at most 120 fit");
    expect(editorDecision({ ...base, answer: "Looks good to me!" }).reason).toContain("could not be read");
    expect(editorDecision({ ...base, answer: null, failure: "The daily limit of 50 AI drafts is reached." }).reason).toBe("The editor could not check it (The daily limit of 50 AI drafts is reached), so it waits for you.");
    expect(editorDecision({ ...base, maxLength: 50, answer: '{"verdict":"approve","reason":"ok"}' }).verdict).toBe("hold");
    expect(editorDecision({ ...base, answer: '{"verdict":"hold","reason":"It claims a saving."}' })).toMatchObject({ verdict: "hold", reason: "It claims a saving.", source: "ai" });
  });

  it("holds a repeat of a recent post even when the AI approves it", () => {
    const recent = [{ platform: "linkedin", at: "2026-12-14T07:41:00Z", text: draft.replace("subveris.com", "Subveris helps.") }];
    expect(similarity(draft, recent[0].text)).toBeGreaterThanOrEqual(SAME_POST_SIMILARITY);
    const decision = editorDecision({ ...base, recent, answer: '{"verdict":"approve","reason":"ok"}' });
    expect(decision).toMatchObject({ verdict: "hold", source: "rules" });
    expect(decision.reason).toContain("Too close to the LinkedIn post of 2026-12-14");
    expect(similarity(draft, "Cancel your gym membership by letter before the end of the month.")).toBeLessThan(0.2);
  });

  it("gives the editor the facts, the plan, the lessons and the recent posts", () => {
    const prompt = buildReviewPrompt({ channel: "x", draft, topic: "Free trials", format: "value", stage: "foundation", plan: PLAN, recent: [{ platform: "facebook", at: "2026-12-14T07:41:00Z", text: "Older post" }], lessons: ["Short tips beat stories."], language: "en", maxLength: 280 });
    expect(prompt).toContain("It does not cancel subscriptions for people.");
    expect(prompt).toContain("This week's focus: Get found by people who look for ways to cancel.");
    expect(prompt).toContain("Avoid this week: Sales posts");
    expect(prompt).toContain("Short tips beat stories.");
    expect(prompt).toContain('Facebook, 2026-12-14: """Older post"""');
    expect(prompt).toContain("at most 280 characters");
  });
});

describe("the daily check", () => {
  const task = (kind: PlannedTask["kind"]): PlannedTask => ({ kind, agent: "social", reason: "planned", aiCalls: 1 });
  const tasks = [task("linkedin_post"), task("limits"), task("newsletter_continue"), task("seo_scan")];
  const answer = (decisions: unknown[]) => JSON.stringify({ decisions, note: "A quiet day." });

  it("only takes postpones with a reason, for work that may wait", () => {
    const result = applyDailyCheck(tasks, answer([
      { item: 1, decision: "postpone", why: "Same topic two days ago." },
      { item: 2, decision: "postpone", why: "Limits can wait." },
      { item: 3, decision: "postpone", why: "Finish later." },
      { item: 4, decision: "postpone", why: "" },
      { item: 9, decision: "postpone", why: "No such item." },
    ]), {});
    if (!result.ok) throw new Error(result.error);
    expect(result.postponed.map((item) => [item.kind, item.why])).toEqual([["linkedin_post", "Same topic two days ago."]]);
    expect(result.tasks.map((item) => item.kind)).toEqual(["limits", "newsletter_continue", "seo_scan"]);
    expect(result.note).toBe("A quiet day.");
  });

  it("can never add work", () => {
    const result = applyDailyCheck(tasks, answer([{ item: 1, decision: "add", why: "More posts." }, { item: 5, decision: "go", why: "x" }]), {});
    expect(result.ok && result.tasks).toEqual(tasks);
  });

  it("stops postponing the same work after two runs in a row", () => {
    const streaks = postponeStreaks([{ postponed: [{ kind: "linkedin_post", why: "a" }] }, { postponed: [{ kind: "linkedin_post", why: "b" }, { kind: "reel", why: "c" }] }, { postponed: null }]);
    // The newest run did not postpone the reel, so it has no streak.
    expect(streaks).toEqual({ linkedin_post: 2 });
    expect(postponeStreaks([{ postponed: [{ kind: "reel", why: "a" }] }, { postponed: [] }, { postponed: [{ kind: "reel", why: "b" }] }])).toEqual({ reel: 1 });
    const result = applyDailyCheck(tasks, answer([{ item: 1, decision: "postpone", why: "Again." }]), streaks);
    expect(result.ok && result.postponed).toEqual([]);
  });

  it("reports an unreadable answer instead of guessing", () => {
    expect(applyDailyCheck(tasks, "Everything is fine.", {})).toEqual({ ok: false, error: "The check's answer could not be read." });
  });
});

describe("the weekly look-back", () => {
  const posts = [
    { id: "p1", topic: PLAN.posts[0].topic, platform: "linkedin", status: "executed", createdAt: new Date(NOW.getTime() - 6 * DAY).toISOString() },
    { id: "p2", topic: PLAN.posts[0].topic, platform: "x", status: "executed", createdAt: new Date(NOW.getTime() - 6 * DAY).toISOString() },
    { id: "p3", topic: PLAN.posts[1].topic, platform: "linkedin", status: "pending", createdAt: new Date(NOW.getTime() - 4 * DAY).toISOString() },
    { id: "p4", topic: "Something else", platform: "linkedin", status: "executed", createdAt: new Date(NOW.getTime() - 3 * DAY).toISOString() },
    { id: "old", topic: PLAN.posts[2].topic, platform: "linkedin", status: "executed", createdAt: new Date(NOW.getTime() - 20 * DAY).toISOString() },
  ];
  const results = planResults({
    plan: PLAN,
    now: NOW,
    posts,
    stats: { p1: { visits: 9, signups: 1 }, p2: { visits: 3, signups: 0 }, old: { visits: 50, signups: 5 } },
    engagement: { p2: { reactions: 4, comments: 1, shares: 0, at: NOW.toISOString() } },
    readings: [
      { at: new Date(NOW.getTime() - 1 * DAY).toISOString(), followers: { x: 40, facebook: 12 } },
      { at: new Date(NOW.getTime() - 8 * DAY).toISOString(), followers: { x: 31, facebook: 10 } },
    ],
  });

  it("counts only what happened after the plan, with only measured numbers", () => {
    expect(results.posts[0]).toMatchObject({ published: ["linkedin", "x"], visits: 12, signups: 1, reactions: 4, comments: 1 });
    expect(results.posts[1]).toMatchObject({ published: [], waiting: ["linkedin"] });
    expect(results.posts[2]).toMatchObject({ published: [], waiting: [], visits: 0, reactions: null });
    expect(results).toMatchObject({ extra: 1, visits: 12, signups: 1, followers: { start: 41, end: 52, change: 11 } });
    expect(planResultLines(results, NOW)).toEqual([
      '"Three signs a free trial is about to renew" (useful tip): published on LinkedIn, X; 12 visits, 1 sign-up, 4 reactions, 1 comment.',
      '"Why I started building Subveris" (founder story): written, still waits for approval or posting by hand (LinkedIn).',
      '"How to cancel a gym membership in Belgium" (useful tip): not written.',
      "Total: 2 of 3 planned posts written; their links brought 12 visits and 1 sign-up. 1 other post outside the plan.",
      "Followers on the measured accounts: 41 to 52 (+11).",
    ]);
  });

  it("says when a post is too early to judge, or followers were not measured", () => {
    const fresh = planResults({ plan: PLAN, now: NOW, posts: [{ ...posts[0], createdAt: new Date(NOW.getTime() - DAY).toISOString() }], stats: {}, engagement: {}, readings: [] });
    const lines = planResultLines(fresh, NOW);
    expect(lines[0]).toContain("less than two days ago (too early to judge)");
    expect(lines[0]).toContain("reactions not measured");
    expect(lines.at(-1)).toBe("Followers: not measured over this week.");
  });

  it("is due once per plan, after the plan ran a few days", () => {
    expect(lookBackIsDue(PLAN, [], NOW)).toBe(true);
    expect(lookBackIsDue({ ...PLAN, createdAt: new Date(NOW.getTime() - DAY).toISOString() }, [], NOW)).toBe(false);
    expect(lookBackIsDue(PLAN, [readLookBack(null, { plan: PLAN, results, now: NOW })], NOW)).toBe(false);
    expect(lookBackIsDue(null, [], NOW)).toBe(false);
  });

  it("keeps the strategist's lessons, or only the facts without AI", () => {
    const ai = readLookBack(JSON.stringify({ focus: "x", posts: [], lookBack: { summary: "Tips brought visits; the story was never posted.", worked: ["Free-trial tip: 12 visits."], didNotWork: ["Story waited all week."], lessons: ["Approve stories the same day or plan fewer."] } }), { plan: PLAN, results, now: NOW });
    expect(ai).toMatchObject({ source: "ai", summary: "Tips brought visits; the story was never posted.", lessons: ["Approve stories the same day or plan fewer."], focus: PLAN.focus, planCreatedAt: PLAN.createdAt });
    expect(ai.results).toHaveLength(5);
    const rules = readLookBack(null, { plan: PLAN, results, now: NOW });
    expect(rules).toMatchObject({ source: "rules", lessons: [], worked: ['"Three signs a free trial is about to renew" brought 12 visits and 1 sign-up.'], didNotWork: ["1 planned post was not written."] });
    expect(rules.summary).toContain("2 of 3 planned posts written");
  });

  it("is stored, and its lessons reach the brief and the next plan", () => {
    const lookBack = readLookBack(JSON.stringify({ lookBack: { summary: "S", lessons: ["Lesson A", "Lesson B"] } }), { plan: PLAN, results, now: NOW });
    const stored = readStoredStrategy({ lookBacks: [lookBack, { ...lookBack, at: "2026-12-01T00:00:00Z", planCreatedAt: "2026-11-24T00:00:00Z", lessons: ["Lesson A", "Lesson C"] }, { bad: true }] });
    expect(stored.lookBacks).toHaveLength(2);
    expect(currentLessons(stored.lookBacks)).toEqual(["Lesson A", "Lesson B", "Lesson C"]);
    const brief = buildTeamBrief({ stage: decideStage(signals()), signals: signals(), searchQueries: [], aiMisses: [], aiCited: [], topicStats: [], creatorReplies: {}, instructions: [], lessons: ["Lesson A"] });
    expect(brief.find((item) => item.label === "What we learned")?.text).toBe("Lesson A");
    const prompt = buildStrategyPrompt({ stage: decideStage(signals()), brief, slots: 3, candidates: [], recentTopics: [], language: "en", lastWeek: { focus: PLAN.focus, lines: planResultLines(results, NOW) } });
    expect(prompt).toContain("Look back first.");
    expect(prompt).toContain("not written.");
    expect(prompt).toContain('"lookBack"');
    expect(buildStrategyPrompt({ stage: decideStage(signals()), brief, slots: 3, candidates: [], recentTopics: [], language: "en" })).not.toContain("lookBack");
  });
});

describe("the look-back in the weekly run", () => {
  it("compares last week's plan with what happened before making the new plan, and keeps the lessons", async () => {
    const { db, tables } = makeMarketingFakeDb();
    const prompts: string[] = [];
    const answer = {
      focus: "Keep answering what people search for.",
      why: "The tip brought visits.",
      posts: [{ topic: "How to spot a free trial before it renews", format: "value", why: "The last tip worked." }],
      avoid: [],
      creatorAngle: null,
      lookBack: { summary: "The free-trial tip brought 12 visits; the story was never approved.", worked: ["Free-trial tip: 12 visits."], didNotWork: ["Founder story waited all week."], lessons: ["Plan tips first; stories only when you can approve them the same day."] },
    };
    const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
    const ctx = {
      db, userId: ADMIN, adminUserIds: [ADMIN], json, configuredSecrets: [], now: () => NOW, sleep: async () => {}, tokenKey: TOKEN_KEY,
      fetch: async (url: string) => (/api\.resend\.com/.test(url) ? json({ id: "re_1" }) : json({}, { status: 404 })),
      llm: { name: "test", generate: teamAi((prompt) => (prompt.startsWith("You are the marketing manager") ? JSON.stringify(answer) : "A useful post. More at subveris.com"), { prompts }) },
      oauthClients: {}, appOrigin: "https://subveris.com",
      email: { apiKey: "re_test", from: "Subveris <hello@subveris.example>", replyTo: "founder@subveris.example", senderAddress: "Gent, Belgium" },
      unsubscribeSecret: "unsubscribe-secret-that-is-long-enough-123",
      getUserEmail: async () => "founder@subveris.example",
    } as unknown as MarketingContext;
    const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
      const url = new URL(`https://subveris.test${path}`);
      const res = await handleMarketingRequest(new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), url.pathname, url, { ...ctx, ...extra });
      const text = await res!.text();
      return { status: res!.status, body: text ? JSON.parse(text) : null };
    };

    const postId = "dddddddd-0000-4000-8000-000000000001";
    const at = new Date(NOW.getTime() - 5 * DAY).toISOString();
    tables.marketing_actions.push({ id: postId, agent: "social", action_type: "post", platform: "linkedin", status: "executed", title: PLAN.posts[0].topic, body: "Old tip", metadata: { autopilot: true, topic: PLAN.posts[0].topic, format: "value" }, created_at: at, executed_at: at });
    tables.marketing_campaign_visits.push({ campaign: campaignFor("social", postId), day: at.slice(0, 10), visits: 12 });
    tables.marketing_config.push({ key: "strategy", value: { plan: PLAN } });

    await call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 7 });
    const run = await call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    expect(run.status).toBe(200);

    const strategist = prompts.find((prompt) => prompt.startsWith("You are the marketing manager"))!;
    expect(strategist).toContain("Look back first.");
    expect(strategist).toContain('"Three signs a free trial is about to renew" (useful tip): published on LinkedIn; 12 visits, 0 sign-ups');
    expect(strategist).toContain('"Why I started building Subveris" (founder story): not written.');

    const stored = tables.marketing_config.find((row) => row.key === "strategy")!.value;
    expect(stored.plan.focus).toBe("Keep answering what people search for.");
    expect(stored.lookBacks[0]).toMatchObject({ source: "ai", planCreatedAt: PLAN.createdAt, lessons: ["Plan tips first; stories only when you can approve them the same day."] });
    const note = tables.marketing_autopilot_runs[0].tasks.find((task: any) => task.kind === "strategy").note;
    expect(note).toContain("Looked back at last week: The free-trial tip brought 12 visits");

    // Today's post is written with the lesson already in the brief.
    const writer = prompts.find((prompt) => prompt.startsWith("You write marketing drafts"))!;
    expect(writer).toContain("What we learned: Plan tips first;");

    const team = await call("GET", "/marketing/team");
    expect(team.body.strategy.lookBack).toMatchObject({ summary: answer.lookBack.summary, worked: answer.lookBack.worked });
    expect(team.body.strategy.lessons).toEqual(answer.lookBack.lessons);
    expect(team.body.strategy.lastCheck).toMatchObject({ status: "done", note: "Everything planned fits today.", postponed: [] });

    // The same plan is not looked back at twice.
    const again = await call("POST", "/marketing/strategy/plan", {});
    expect(again.status).toBe(200);
    expect(tables.marketing_config.find((row) => row.key === "strategy")!.value.lookBacks).toHaveLength(1);
  });
});

describe("mistakes the team does not make twice", () => {
  const at = (days: number) => new Date(NOW.getTime() - days * DAY);

  it("counts the same rule up instead of adding it twice, and the founder's wording wins", () => {
    let list = addMistake([], { lesson: "LinkedIn: It promises a saving in euros that Subveris cannot prove.", source: "editor", channel: "linkedin", now: at(3) });
    list = addMistake(list, { lesson: "LinkedIn: It promises a saving in euros Subveris cannot prove.", source: "editor", channel: "linkedin", now: at(2) });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ count: 2, source: "editor" });
    list = addMistake(list, { lesson: "Never promise a saving in euros that Subveris cannot prove.", source: "founder", channel: "x", now: at(1) });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ count: 3, source: "founder", lesson: "Never promise a saving in euros that Subveris cannot prove." });
    expect(recurringMistakes(list)).toHaveLength(1);
    expect(addMistake(list, { lesson: "short", source: "editor", channel: null, now: NOW })).toBe(list);
  });

  it("keeps at most 20 rules, dropping the one seen least and longest ago", () => {
    let list = addMistake([], { lesson: "Rule seen often: no hype words like revolutionary", source: "editor", channel: null, now: at(30) });
    list = addMistake(list, { lesson: "Rule seen often: avoid hype words like revolutionary", source: "editor", channel: null, now: at(29) });
    const topics = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliet", "kilo", "lima", "mike", "november", "oscar", "papa", "quebec", "romeo", "sierra", "tango"];
    topics.forEach((word, index) => { list = addMistake(list, { lesson: `Unique ${word} ${word}word ${word}thing rule`, source: "editor", channel: null, now: at(20 - index) }); });
    expect(list).toHaveLength(20);
    expect(list.some((item) => item.lesson.includes("Unique alpha"))).toBe(false);
    expect(mistakesToAvoid(list, 2)[0]).toBe("Rule seen often: no hype words like revolutionary");
  });

  it("turns the editor's findings into rules, but not failures to check", () => {
    expect(editorLesson({ verdict: "rewrite", reason: "The opening was a cliché.", text: "x", source: "ai" }, "x")).toBe("X: The opening was a cliché.");
    expect(editorLesson({ verdict: "hold", reason: "Too close to the LinkedIn post of 2026-12-10 (70% the same words).", text: "x", source: "rules" }, "linkedin")).toBe("Do not repeat the point or opening of a recent post; find a new angle.");
    expect(editorLesson({ verdict: "hold", reason: "The editor could not check it, so it waits for you.", text: "x", source: "rules" }, "linkedin")).toBeNull();
    expect(editorLesson({ verdict: "approve", reason: "Good.", text: "x", source: "ai" }, "linkedin")).toBeNull();
  });

  it("asks for rules from the founder's changes without guessing", () => {
    const prompt = buildFounderLessonPrompt([
      { channel: "linkedin", topic: "Trials", kind: "edit", before: "Long draft", after: "Short version", note: null },
      { channel: "x", topic: "Deals", kind: "reject", before: "Save 50%!", after: null, note: null },
    ]);
    expect(prompt).toContain("Never guess the founder's taste.");
    expect(prompt).toContain("The founder's version");
    expect(prompt).toContain("The founder rejected it. No reason given.");
    expect(parseFounderLessons('{"lessons":[{"item":1,"lesson":"Keep it short."},{"item":2,"lesson":null},{"item":7,"lesson":"x"}]}', 2)).toEqual(["Keep it short.", null]);
    expect(parseFounderLessons("no json", 2)).toEqual([null, null]);
  });

  it("ignores typo fixes and treats held items apart", () => {
    const text = "Free trials renew without a warning. Set a reminder the day you sign up for one.";
    expect(meaningfulEdit(text, text.replace("warning", "warnin"))).toBe(false);
    expect(meaningfulEdit(text, `${text}\n\n`)).toBe(false);
    expect(meaningfulEdit(text, "Cancel the gym by letter before the month ends.")).toBe(true);
    expect(isHeld({ status: "pending", metadata: { review: { verdict: "hold" } } })).toBe(true);
    expect(isHeld({ status: "approved", metadata: { review: { verdict: "hold" } } })).toBe(false);
    expect(secondDraftPrompt("Write a post.", "It repeats last week.")).toContain("held back an earlier draft of this post because: It repeats last week.");
  });

  it("reach the writers through the brief", () => {
    const brief = buildTeamBrief({ stage: decideStage(signals()), signals: signals(), searchQueries: [], aiMisses: [], aiCited: [], topicStats: [], creatorReplies: {}, instructions: [], mistakes: ["Keep it short", "No discounts as a hook."] });
    expect(brief.find((item) => item.label === "Mistakes to avoid")?.text).toBe("Keep it short. No discounts as a hook.");
    expect(readStoredStrategy({ mistakes: [{ id: "m1", lesson: "Keep it short please", lastAt: NOW.toISOString(), count: 2 }, { lesson: "no id" }] }).mistakes).toEqual([
      { id: "m1", lesson: "Keep it short please", source: "editor", channel: null, count: 2, firstAt: NOW.toISOString(), lastAt: NOW.toISOString() },
    ]);
  });
});
