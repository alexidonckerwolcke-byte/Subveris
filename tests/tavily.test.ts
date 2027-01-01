import { describe, expect, it, vi } from "vitest";
import { RESEARCH_LIMITS, TAVILY_URL, answerPrompt, parseQueries, tavilySearch, webResearch } from "../supabase/functions/api/tavily";
import { describeAiError } from "../supabase/functions/api/marketing";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const results = (prefix: string, n = 4) => ({ results: Array.from({ length: n }, (_, i) => ({ title: `${prefix} ${i}`, url: `https://${prefix}.example/${i}`, content: `About ${prefix} ${i}. `.repeat(100), score: 0.9 })) });

describe("Tavily search", () => {
  it("asks for a basic search with the key and reads the results", async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json({ results: [{ title: "Cancel Netflix", url: "https://help.netflix.com/en/node/407", content: "Go to  Account.\n Then cancel." }, { title: "no url", url: "javascript:x" }] }));
    const hits = await tavilySearch(fetch, "tvly-test", "cancel netflix");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(TAVILY_URL);
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer tvly-test");
    expect(JSON.parse(String(init!.body))).toMatchObject({ query: "cancel netflix", search_depth: "basic", max_results: 4, include_raw_content: false });
    expect(hits).toEqual([{ url: "https://help.netflix.com/en/node/407", title: "Cancel Netflix", content: "Go to Account. Then cancel." }]);
  });

  it("names Tavily and its secret in errors", async () => {
    const fail = (status: number, detail: unknown) => tavilySearch(async () => json({ detail }, status), "k", "q").catch((e) => e);
    expect(describeAiError(await fail(401, { error: "Unauthorized: missing or invalid API key." })).reason).toBe("Tavily refused the API key. Check the TAVILY_API_KEY secret in Supabase.");
    const used = describeAiError(await fail(432, { error: "This request exceeds your plan's set usage limit." }));
    expect(used).toEqual({ retry: false, reason: expect.stringContaining("free searches for this month are used up") });
    expect(describeAiError(await fail(502, "Bad gateway")).retry).toBe(true);
  });
});

describe("Web research with Tavily and Groq", () => {
  it("reads the queries the AI asked for, or falls back to the task", () => {
    expect(parseQueries('{"queries":["a","a"," b ","c","d"]}', "task")).toEqual(["a", "b", "c"]);
    expect(parseQueries("not json", "\nFind Belgian creators\nmore")).toEqual(["Find Belgian creators"]);
  });

  it("searches each query, keeps short pieces, and answers from them within the free limits", async () => {
    const searched: string[] = [];
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const query = JSON.parse(String(init!.body)).query;
      searched.push(query);
      return json(results(query === "q1" ? "one" : "two"));
    });
    const prompts: string[] = [];
    const write = vi.fn(async (prompt: string, options?: { json?: boolean }) => {
      prompts.push(prompt);
      return options?.json ? { text: '{"queries":["q1","q2"]}', inputTokens: 300, outputTokens: 20, model: "openai/gpt-oss-120b" } : { text: "The answer [1].", inputTokens: 2500, outputTokens: 400, model: "openai/gpt-oss-120b" };
    });
    const answer = await webResearch(fetch, "k", write, "How do I cancel Netflix?");
    expect(searched).toEqual(["q1", "q2"]);
    expect(answer.text).toBe("The answer [1].");
    expect(answer.queries).toEqual(["q1", "q2"]);
    expect(answer.chunks.length).toBe(8);
    expect(answer.chunks.slice(0, 2).map((c) => c.uri)).toEqual(["https://one.example/0", "https://two.example/0"]);
    expect(answer).toMatchObject({ inputTokens: 2800, outputTokens: 420, model: "openai/gpt-oss-120b" });
    // The answer prompt stays small: well under Groq's 8,000 tokens a minute (about 4 characters a token).
    expect(prompts[1].length).toBeLessThan(RESEARCH_LIMITS.results * (RESEARCH_LIMITS.charsPerResult + 120) + 200);
    expect(prompts[1]).toContain("https://one.example/0");
  });

  it("never sends more than 10 results to the AI", () => {
    const hits = Array.from({ length: 30 }, (_, i) => ({ url: `https://x.example/${i}`, title: null, content: "y".repeat(2000) }));
    expect(answerPrompt("task", hits.slice(0, 10)).length).toBeLessThan(8000);
  });
});
