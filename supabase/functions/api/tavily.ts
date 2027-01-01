// Web research on free plans: Tavily searches the web (Supabase secret
// TAVILY_API_KEY) and a text AI (Groq) writes the answer from short pieces of
// the pages it found. This stays within Groq's free limits, where Groq's own
// browser search read whole pages (over a million tokens for one search).
// https://docs.tavily.com
// Kept free of Deno-only APIs so it can be unit tested with vitest.

export const TAVILY_URL = "https://api.tavily.com/search";
/** Per research: queries, results per query, characters kept per result, results in all. */
export const RESEARCH_LIMITS = { queries: 3, resultsPerQuery: 4, charsPerResult: 600, results: 10 } as const;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface SearchHit {
  url: string;
  title: string | null;
  content: string;
}

export interface WrittenAnswer {
  text: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  model?: string | null;
}

export interface WebResearchAnswer {
  text: string | null;
  chunks: { uri: string; title: string | null }[];
  queries: string[];
  inputTokens: number | null;
  outputTokens: number | null;
  model: string | null;
}

/** An error the shared AI error handling reads: the status code and Tavily's message, never the key. */
export class TavilyError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(`[Tavily] ${status} ${message}`.slice(0, 400));
    this.name = "TavilyError";
    this.status = status;
  }
}

export async function tavilySearch(fetch: FetchLike, apiKey: string, query: string, maxResults: number = RESEARCH_LIMITS.resultsPerQuery, includeDomains: string[] = []): Promise<SearchHit[]> {
  const response = await fetch(TAVILY_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", Accept: "application/json" },
    // A basic search costs one credit; no generated answer and no full pages.
    body: JSON.stringify({ api_key: apiKey, query, search_depth: "basic", max_results: maxResults, include_answer: false, include_raw_content: false, ...(includeDomains.length ? { include_domains: includeDomains } : {}) }),
  });
  let body: any = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok) {
    const detail = body?.detail;
    const message = typeof detail?.error === "string" ? detail.error : typeof detail === "string" ? detail : typeof body?.error === "string" ? body.error : `HTTP ${response.status}`;
    throw new TavilyError(response.status, message);
  }
  const hits: SearchHit[] = [];
  for (const item of Array.isArray(body?.results) ? body.results : []) {
    const url = typeof item?.url === "string" ? item.url : "";
    if (!/^https?:\/\//.test(url)) continue;
    const content = typeof item?.content === "string" ? item.content.replace(/\s+/g, " ").trim() : "";
    hits.push({ url, title: typeof item?.title === "string" && item.title.trim() ? item.title.trim() : null, content });
  }
  return hits;
}

/** Reads the search queries the AI asked for; the task itself, shortened, when it gave none. */
export function parseQueries(text: string | null, prompt: string): string[] {
  let queries: string[] = [];
  const match = typeof text === "string" ? /\{[\s\S]*\}/.exec(text) : null;
  if (match) {
    try {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed?.queries)) queries = parsed.queries.filter((item: unknown): item is string => typeof item === "string");
    } catch {
      queries = [];
    }
  }
  queries = Array.from(new Set(queries.map((item) => item.replace(/\s+/g, " ").trim().slice(0, 200)).filter(Boolean))).slice(0, RESEARCH_LIMITS.queries);
  if (queries.length) return queries;
  const firstLine = prompt.split("\n").map((line) => line.trim()).find(Boolean) ?? prompt;
  return [firstLine.slice(0, 200)];
}

export function queriesPrompt(prompt: string): string {
  return [
    `Write at most ${RESEARCH_LIMITS.queries} short web search queries that find the facts this task needs, in the language the task's facts are published in.`,
    'Reply with one JSON object only: {"queries": ["..."]}',
    "",
    "The task:",
    prompt,
  ].join("\n");
}

export function answerPrompt(prompt: string, hits: SearchHit[]): string {
  const sources = hits.length
    ? hits.map((hit, index) => `[${index + 1}] ${hit.title ?? hit.url}\n${hit.url}\n${hit.content.slice(0, RESEARCH_LIMITS.charsPerResult)}`).join("\n\n")
    : "(The search found nothing.)";
  return [
    prompt,
    "",
    "Web search results from today. Use them as your only sources for facts: cite only these URLs, and say so when they do not answer something rather than filling it in from memory.",
    "",
    sources,
  ].join("\n");
}

/**
 * Research in three steps: the AI writes search queries, Tavily searches, and
 * the AI answers the task from the results. Returns the pages in the shape of a
 * Google Search answer, so every research task reads it the same way.
 */
export async function webResearch(fetch: FetchLike, tavilyKey: string, write: (prompt: string, options?: { json?: boolean }) => Promise<WrittenAnswer>, prompt: string): Promise<WebResearchAnswer> {
  const planned = await write(queriesPrompt(prompt), { json: true });
  const queries = parseQueries(planned.text, prompt);
  const found = await Promise.all(queries.map((query) => tavilySearch(fetch, tavilyKey, query)));
  const seen = new Set<string>();
  const hits: SearchHit[] = [];
  // One result of each query in turn, so every query is represented.
  for (let round = 0; round < RESEARCH_LIMITS.resultsPerQuery; round++) {
    for (const list of found) {
      const hit = list[round];
      if (!hit || seen.has(hit.url) || hits.length >= RESEARCH_LIMITS.results) continue;
      seen.add(hit.url);
      hits.push(hit);
    }
  }
  const answer = await write(answerPrompt(prompt, hits));
  const add = (a?: number | null, b?: number | null) => (typeof a === "number" || typeof b === "number" ? (a ?? 0) + (b ?? 0) : null);
  return {
    text: answer.text,
    chunks: hits.map((hit) => ({ uri: hit.url, title: hit.title })),
    queries,
    inputTokens: add(planned.inputTokens, answer.inputTokens),
    outputTokens: add(planned.outputTokens, answer.outputTokens),
    model: answer.model ?? planned.model ?? null,
  };
}
