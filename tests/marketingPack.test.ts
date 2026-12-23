import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { buildPackPrompt, chunk, PACK_PROMPT_START, packAnswer, packJobs, parsePackAnswer } from "../supabase/functions/api/marketing-pack";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";
import { teamAi } from "./helpers/marketingTeamAi";

const NOW = new Date("2026-12-16T07:41:00Z");
const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");

describe("several writing jobs in one AI call", () => {
  it("keeps each job's own instructions and reads the answers back per job", () => {
    const prompt = buildPackPrompt([{ id: "linkedin", prompt: "Write a LinkedIn post." }, { id: "x", prompt: "Write a post for X." }]);
    expect(prompt.startsWith(PACK_PROMPT_START)).toBe(true);
    expect(packJobs(prompt)).toEqual([{ id: "linkedin", prompt: "Write a LinkedIn post." }, { id: "x", prompt: "Write a post for X." }]);
    const answer = "```\n=== JOB linkedin ===\nA longer post.\n\nWith two paragraphs.\n=== JOB x ===\nShort post.\n=== JOB other ===\nNot asked for.\n```";
    const parsed = parsePackAnswer(answer, ["linkedin", "x"]);
    expect(parsed.get("linkedin")).toBe("A longer post.\n\nWith two paragraphs.");
    expect(parsed.get("x")).toBe("Short post.");
    expect(parsed.has("other")).toBe(false);
    expect(parsePackAnswer(packAnswer([{ id: "a1b2-c3", text: "Hi" }]), ["a1b2-c3"]).get("a1b2-c3")).toBe("Hi");
    // An answer that ignored the format gives nothing, so each job is written on its own.
    expect(parsePackAnswer("Just one post.", ["linkedin", "x"]).size).toBe(0);
    expect(chunk([1, 2, 3, 4, 5, 6, 7], 5)).toEqual([[1, 2, 3, 4, 5], [6, 7]]);
  });
});

function setup(options: { dropFromPack?: string } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const prompts: string[] = [];
  const raw: string[] = [];
  let n = 0;
  const team = teamAi((prompt) => `Post ${++n} about subscriptions${/LinkedIn/.test(prompt) ? " for LinkedIn readers" : ""}. Read more at subveris.com`, { prompts });
  const generate = async (prompt: string) => {
    raw.push(prompt);
    const answer = await team(prompt);
    // The AI leaves one job out of its answer.
    if (options.dropFromPack && prompt.startsWith(PACK_PROMPT_START) && packJobs(prompt).some((job) => job.id === options.dropFromPack) && prompt.includes("You write marketing drafts")) {
      return String(answer).split(/(?==== JOB )/).filter((part) => !part.startsWith(`=== JOB ${options.dropFromPack} ===`)).join("");
    }
    return answer;
  };
  const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
  const ctx = {
    db, userId: ADMIN, adminUserIds: [ADMIN], json, configuredSecrets: [], now: () => NOW, sleep: async () => {}, tokenKey: TOKEN_KEY,
    fetch: async () => json({}, { status: 404 }),
    llm: { name: "test", generate },
    oauthClients: {}, appOrigin: "https://subveris.com",
  } as unknown as MarketingContext;
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const res = await handleMarketingRequest(new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }), url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  return { tables, prompts, raw, call };
}

describe("the posts of all channels of a day", () => {
  it("are written in one AI call and reviewed in one, each in its own channel's style", async () => {
    const env = setup();
    await env.call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 7, channels: ["linkedin", "facebook", "x"] });
    const run = await env.call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    expect(run.status).toBe(200);
    const posts = env.tables.marketing_actions.filter((row: any) => row.action_type === "post");
    expect(posts.map((row: any) => row.platform).sort()).toEqual(["facebook", "linkedin", "x"]);
    expect(new Set(posts.map((row: any) => row.body)).size).toBe(3);
    expect(posts.find((row: any) => row.platform === "linkedin").body).toContain("for LinkedIn readers");
    expect(posts.every((row: any) => row.metadata.review.verdict === "approve")).toBe(true);
    // Each channel still got its own full instructions.
    expect(env.prompts.filter((prompt) => prompt.startsWith("You write marketing drafts"))).toHaveLength(3);
    const calls = env.tables.marketing_ai_calls as any[];
    expect(calls.filter((row) => row.purpose === "posts_draft")).toHaveLength(1);
    expect(calls.filter((row) => row.purpose === "editor_review")).toHaveLength(1);
    const tasks = env.tables.marketing_autopilot_runs[0].tasks as any[];
    expect(tasks.filter((task) => /_post$/.test(task.kind)).every((task) => task.status === "waiting")).toBe(true);
  });

  it("writes a post on its own when the AI left it out of the shared answer", async () => {
    const env = setup({ dropFromPack: "x" });
    await env.call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 7, channels: ["linkedin", "x"] });
    await env.call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    const posts = env.tables.marketing_actions.filter((row: any) => row.action_type === "post");
    expect(posts.map((row: any) => row.platform).sort()).toEqual(["linkedin", "x"]);
    const writing = (env.tables.marketing_ai_calls as any[]).filter((row) => /_draft$/.test(row.purpose));
    // The shared call, then X on its own.
    expect(writing).toHaveLength(2);
  });
});
