// Marketing Phase 4: campaign links, AI usage, results per agent, daily-limit
// advice and the weekly report. Pure functions only; marketing.ts reads and
// writes the database.

import { escapeHtml } from "./marketing-email.ts";

// ---------------------------------------------------------------------------
// Campaign links: every link to Subveris in a published post or a sent email
// gets utm tags. utm_campaign = mkt-<agent>-<first 8 hex of the action id>,
// so a visit can be traced back to the item and the agent that made it.
// ---------------------------------------------------------------------------

export const CAMPAIGN_PATTERN = /^mkt-([a-z]+)-([0-9a-f]{8})$/;

export function campaignFor(agent: string, actionId: string): string {
  return `mkt-${String(agent).toLowerCase().replace(/[^a-z]/g, "")}-${String(actionId).toLowerCase().slice(0, 8)}`;
}

export function parseCampaign(value: unknown): { agent: string; idPrefix: string } | null {
  if (typeof value !== "string") return null;
  const match = CAMPAIGN_PATTERN.exec(value.trim().toLowerCase());
  return match ? { agent: match[1], idPrefix: match[2] } : null;
}

/** The id range of the actions a campaign can belong to (uuid comparison). */
export function campaignIdRange(idPrefix: string): { from: string; to: string } {
  return { from: `${idPrefix}-0000-0000-0000-000000000000`, to: `${idPrefix}-ffff-ffff-ffff-ffffffffffff` };
}

const SOCIAL_PLATFORMS = new Set(["linkedin", "x", "instagram", "facebook", "tiktok", "reddit", "youtube"]);

/** utm source and medium for an item, or null when its links should stay as they are (SEO tasks, blog pages). */
export function utmFor(action: { agent: string; actionType: string; platform: string | null }): { source: string; medium: string } | null {
  if (action.platform === "newsletter") return { source: "newsletter", medium: "email" };
  if (action.actionType === "outreach_message") return action.platform === "email" || !action.platform ? { source: "email", medium: "outreach" } : { source: action.platform, medium: "outreach" };
  if (action.actionType === "post" && action.platform && SOCIAL_PLATFORMS.has(action.platform)) return { source: action.platform, medium: "social" };
  return null;
}

const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"'`]+|(?<![@\w./-])(?:www\.)?subveris\.com(?:\/[^\s<>"'`]*)?/gi;
const TRAILING = /[.,;:!?)\]}'"]+$/;

/**
 * Adds utm tags to links that point at Subveris. Other links, links that already
 * have a utm_campaign and email addresses stay as they are. A bare "subveris.com"
 * becomes https://subveris.com/?utm_...
 */
export function tagLinks(text: string, input: { hosts: string[]; source: string; medium: string; campaign: string }): { text: string; tagged: number } {
  const hosts = new Set(input.hosts.map((host) => host.toLowerCase().replace(/^www\./, "")));
  let tagged = 0;
  const result = text.replace(URL_IN_TEXT, (raw) => {
    const trailing = raw.match(TRAILING)?.[0] ?? "";
    const core = trailing ? raw.slice(0, raw.length - trailing.length) : raw;
    let url: URL;
    try {
      url = new URL(/^https?:\/\//i.test(core) ? core : `https://${core}`);
    } catch {
      return raw;
    }
    if (!hosts.has(url.hostname.toLowerCase().replace(/^www\./, ""))) return raw;
    if (url.searchParams.has("utm_campaign")) return raw;
    url.searchParams.set("utm_source", input.source);
    url.searchParams.set("utm_medium", input.medium);
    url.searchParams.set("utm_campaign", input.campaign);
    tagged++;
    return `${url.toString()}${trailing}`;
  });
  return { text: result, tagged };
}

export function siteHosts(appOrigin: string | null | undefined): string[] {
  const hosts = ["subveris.com"];
  try {
    if (appOrigin) hosts.push(new URL(appOrigin).hostname);
  } catch {
    // ignore a bad origin
  }
  return hosts;
}

// ---------------------------------------------------------------------------
// AI usage and cost. Tokens come from the provider when it reports them;
// otherwise they are estimated as text length / 4 and marked as estimated.
// Cost is only shown once the admin enters the prices of their AI plan.
// ---------------------------------------------------------------------------

export interface LlmUsage {
  text: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  model: string | null;
}

export function estimateTokens(text: string | null | undefined): number {
  return text ? Math.ceil(text.length / 4) : 0;
}

/** A provider may return plain text or { text, inputTokens, outputTokens, model }. */
export function normalizeLlmResult(raw: unknown): LlmUsage {
  if (typeof raw === "string") return { text: raw, inputTokens: null, outputTokens: null, model: null };
  if (!raw || typeof raw !== "object") return { text: null, inputTokens: null, outputTokens: null, model: null };
  const value = raw as Record<string, unknown>;
  const count = (item: unknown) => (typeof item === "number" && Number.isFinite(item) && item >= 0 ? Math.round(item) : null);
  return {
    text: typeof value.text === "string" ? value.text : null,
    inputTokens: count(value.inputTokens),
    outputTokens: count(value.outputTokens),
    model: typeof value.model === "string" ? value.model.slice(0, 80) : null,
  };
}

/** Token counts in a Gemini response (interactions or generateContent), or null when it has none. */
export function geminiUsage(response: any): { inputTokens: number | null; outputTokens: number | null } {
  const usage = response?.usage ?? response?.usageMetadata ?? response?.usage_metadata ?? null;
  if (!usage || typeof usage !== "object") return { inputTokens: null, outputTokens: null };
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = usage[key];
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.round(value);
    }
    return null;
  };
  return {
    inputTokens: pick("total_input_tokens", "input_tokens", "promptTokenCount", "prompt_token_count"),
    outputTokens: pick("total_output_tokens", "output_tokens", "candidatesTokenCount", "candidates_token_count"),
  };
}

export interface AiPrices {
  /** Price per 1 million input tokens. */
  inputPerMillion: number;
  /** Price per 1 million output tokens. */
  outputPerMillion: number;
  currency: "USD" | "EUR";
}

export function parseAiPrices(value: unknown): { ok: true; value: AiPrices } | { ok: false; error: string } {
  const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const input = Number(body.inputPerMillion);
  const output = Number(body.outputPerMillion);
  if (!Number.isFinite(input) || input < 0 || input > 1000) return { ok: false, error: "The input price must be a number from 0 to 1000 per million tokens." };
  if (!Number.isFinite(output) || output < 0 || output > 1000) return { ok: false, error: "The output price must be a number from 0 to 1000 per million tokens." };
  const currency = body.currency === "EUR" ? "EUR" : body.currency === "USD" || body.currency === undefined ? "USD" : null;
  if (!currency) return { ok: false, error: "The currency must be USD or EUR." };
  return { ok: true, value: { inputPerMillion: input, outputPerMillion: output, currency } };
}

export function readAiPrices(value: unknown): AiPrices | null {
  if (!value || typeof value !== "object" || !("inputPerMillion" in value)) return null;
  const parsed = parseAiPrices(value);
  return parsed.ok ? parsed.value : null;
}

export interface AiCallRow {
  purpose: string;
  agent: string | null;
  status: string;
  input_tokens: number;
  output_tokens: number;
  tokens_estimated: boolean;
  created_at: string;
}

export function summarizeAiUsage(rows: AiCallRow[], prices: AiPrices | null) {
  const byAgent: Record<string, { calls: number; inputTokens: number; outputTokens: number }> = {};
  let calls = 0;
  let failed = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let estimated = 0;
  for (const row of rows) {
    calls++;
    if (row.status === "failed") failed++;
    if (row.tokens_estimated) estimated++;
    inputTokens += Number(row.input_tokens) || 0;
    outputTokens += Number(row.output_tokens) || 0;
    const key = row.agent || "other";
    const item = (byAgent[key] ??= { calls: 0, inputTokens: 0, outputTokens: 0 });
    item.calls++;
    item.inputTokens += Number(row.input_tokens) || 0;
    item.outputTokens += Number(row.output_tokens) || 0;
  }
  const cost = (input: number, output: number) => (prices ? Math.round(((input * prices.inputPerMillion + output * prices.outputPerMillion) / 1_000_000) * 10000) / 10000 : null);
  return {
    calls,
    failed,
    inputTokens,
    outputTokens,
    /** How many calls have estimated (not reported) token counts. */
    estimatedCalls: estimated,
    estimatedCost: cost(inputTokens, outputTokens),
    currency: prices?.currency ?? null,
    prices,
    byAgent: Object.entries(byAgent)
      .map(([agent, item]) => ({ agent, ...item, estimatedCost: cost(item.inputTokens, item.outputTokens) }))
      .sort((a, b) => b.calls - a.calls),
  };
}

// ---------------------------------------------------------------------------
// Results per agent
// ---------------------------------------------------------------------------

export interface ResultActionRow {
  id: string;
  agent: string;
  action_type: string;
  platform: string | null;
  status: string;
  execution: string | null;
  title: string;
  created_at: string;
  executed_at: string | null;
  decided_at: string | null;
}

export interface AgentResult {
  agent: string;
  created: number;
  pending: number;
  kept: number;
  rejected: number;
  /** Share of decided items that were not rejected, or null with nothing decided. */
  approvalRate: number | null;
  published: number;
  doneByHand: number;
  failed: number;
  emailsSent: number;
  visits: number;
  signups: number;
  leadsAdded: number;
  runs: { ok: number; skipped: number; failed: number };
}

export interface CampaignResult {
  campaign: string;
  agent: string;
  actionId: string | null;
  title: string | null;
  platform: string | null;
  visits: number;
  signups: number;
}

function inPeriod(value: string | null | undefined, since: number): boolean {
  return Boolean(value) && new Date(value as string).getTime() >= since;
}

export function buildResults(input: {
  agents: readonly string[];
  since: Date;
  actions: ResultActionRow[];
  sends: Array<{ action_id: string; kind: string; status: string; created_at: string }>;
  visits: Array<{ campaign: string; day: string; visits: number }>;
  signups: Array<{ campaign: string; created_at: string }>;
  leads: Array<{ source: string; created_at: string }>;
  runs: Array<{ agent: string; status: string; created_at: string }>;
}): { agents: AgentResult[]; campaigns: CampaignResult[]; totals: { visits: number; signups: number; published: number; emailsSent: number } } {
  const since = input.since.getTime();
  const sinceDay = input.since.toISOString().slice(0, 10);
  const blank = (agent: string): AgentResult => ({ agent, created: 0, pending: 0, kept: 0, rejected: 0, approvalRate: null, published: 0, doneByHand: 0, failed: 0, emailsSent: 0, visits: 0, signups: 0, leadsAdded: 0, runs: { ok: 0, skipped: 0, failed: 0 } });
  const results = new Map(input.agents.map((agent) => [agent, blank(agent)]));
  const get = (agent: string) => results.get(agent) ?? results.set(agent, blank(agent)).get(agent)!;
  const actionById = new Map(input.actions.map((row) => [row.id, row]));
  const actionByPrefix = new Map(input.actions.map((row) => [String(row.id).slice(0, 8).toLowerCase(), row]));

  for (const row of input.actions) {
    const item = get(row.agent);
    if (inPeriod(row.created_at, since)) {
      item.created++;
      if (row.status === "pending") item.pending++;
    }
    if (inPeriod(row.decided_at, since)) {
      if (row.status === "rejected") item.rejected++;
      else if (row.status !== "pending") item.kept++;
    }
    if (row.status === "executed" && inPeriod(row.executed_at, since)) {
      if (row.execution === "connected" && row.action_type === "post") item.published++;
      else if (row.execution !== "connected") item.doneByHand++;
    }
    if (row.status === "failed" && inPeriod(row.decided_at ?? row.created_at, since)) item.failed++;
  }
  for (const item of results.values()) {
    const decided = item.kept + item.rejected;
    item.approvalRate = decided ? Math.round((item.kept / decided) * 100) / 100 : null;
  }
  for (const send of input.sends) {
    if (send.status !== "sent" || !inPeriod(send.created_at, since)) continue;
    const action = actionById.get(send.action_id);
    get(action?.agent ?? "email").emailsSent++;
  }

  const campaigns = new Map<string, CampaignResult>();
  const campaign = (name: string) => {
    const parsed = parseCampaign(name);
    if (!parsed) return null;
    if (!campaigns.has(name)) {
      const action = actionByPrefix.get(parsed.idPrefix);
      const matches = action && action.agent === parsed.agent ? action : null;
      campaigns.set(name, { campaign: name, agent: parsed.agent, actionId: matches?.id ?? null, title: matches?.title ?? null, platform: matches?.platform ?? null, visits: 0, signups: 0 });
    }
    return campaigns.get(name)!;
  };
  for (const row of input.visits) {
    if (String(row.day).slice(0, 10) < sinceDay) continue;
    const item = campaign(row.campaign);
    if (!item) continue;
    item.visits += Number(row.visits) || 0;
    get(item.agent).visits += Number(row.visits) || 0;
  }
  for (const row of input.signups) {
    if (!inPeriod(row.created_at, since)) continue;
    const item = campaign(row.campaign);
    if (!item) continue;
    item.signups++;
    get(item.agent).signups++;
  }
  for (const lead of input.leads) {
    if (!inPeriod(lead.created_at, since)) continue;
    get(lead.source === "youtube_api" ? "influencer" : "leads").leadsAdded++;
  }
  for (const run of input.runs) {
    if (!inPeriod(run.created_at, since)) continue;
    const item = get(run.agent);
    if (run.status === "ok" || run.status === "skipped" || run.status === "failed") item.runs[run.status]++;
  }

  const agents = Array.from(results.values());
  return {
    agents,
    campaigns: Array.from(campaigns.values()).sort((a, b) => b.signups - a.signups || b.visits - a.visits).slice(0, 50),
    totals: {
      visits: agents.reduce((sum, item) => sum + item.visits, 0),
      signups: agents.reduce((sum, item) => sum + item.signups, 0),
      published: agents.reduce((sum, item) => sum + item.published, 0),
      emailsSent: agents.reduce((sum, item) => sum + item.emailsSent, 0),
    },
  };
}

// ---------------------------------------------------------------------------
// Daily-limit advice. Only a suggestion: the admin applies it or not.
// ---------------------------------------------------------------------------

export const LIMIT_ADVICE_AGENTS = ["content", "social", "seo", "email"] as const;
export const ADVICE_MIN_DECIDED_TO_LOWER = 10;
export const ADVICE_MIN_DECIDED_TO_RAISE = 5;
export const ADVICE_LOW_RATE = 0.3;
export const ADVICE_HIGH_RATE = 0.7;
export const ADVICE_BUSY_DAYS = 4;
export const ADVICE_LIMITED_RUNS = 2;

export interface LimitAdviceInput {
  agent: string;
  limit: number;
  /** Items decided (approved or rejected) in the last 30 days, and how many were not rejected. */
  decided: number;
  kept: number;
  /** Days in the last 7 on which the agent reached its limit (posts or emails per day). */
  busyDays: number;
  /** Weekly runs in the last 30 days that stopped at the limit (SEO agent). */
  limitedRuns: number;
}

export interface LimitAdvice {
  agent: string;
  current: number;
  suggested: number;
  direction: "lower" | "raise";
  reason: string;
}

export function adviseLimit(input: LimitAdviceInput): LimitAdvice | null {
  if (input.limit <= 0) return null;
  const rate = input.decided ? input.kept / input.decided : null;
  const percent = rate === null ? "" : `${Math.round(rate * 100)}%`;
  if (rate !== null && input.decided >= ADVICE_MIN_DECIDED_TO_LOWER && rate < ADVICE_LOW_RATE) {
    const suggested = Math.max(1, Math.floor(input.limit / 2));
    if (suggested < input.limit) {
      return { agent: input.agent, current: input.limit, suggested, direction: "lower", reason: `You kept only ${percent} of the last ${input.decided} items (${input.kept} kept, ${input.decided - input.kept} rejected). Fewer, better items save review time and AI calls.` };
    }
  }
  const busy = input.busyDays >= ADVICE_BUSY_DAYS || input.limitedRuns >= ADVICE_LIMITED_RUNS;
  if (rate !== null && input.decided >= ADVICE_MIN_DECIDED_TO_RAISE && rate >= ADVICE_HIGH_RATE && busy) {
    const suggested = Math.min(100, input.limit + Math.max(1, Math.ceil(input.limit / 2)));
    if (suggested > input.limit) {
      const where = input.busyDays >= ADVICE_BUSY_DAYS ? `it reached its limit on ${input.busyDays} of the last 7 days` : `${input.limitedRuns} runs stopped at the limit with more work waiting`;
      return { agent: input.agent, current: input.limit, suggested, direction: "raise", reason: `You kept ${percent} of the last ${input.decided} items and ${where}.` };
    }
  }
  return null;
}

/** Days (UTC dates) on which the count of items reached the limit. */
export function busyDays(timestamps: Array<string | null | undefined>, limit: number, now: Date, days = 7): number {
  if (limit <= 0) return 0;
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (days - 1) * 86_400_000).getTime();
  const counts = new Map<string, number>();
  for (const value of timestamps) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (!Number.isFinite(time) || time < start) continue;
    const day = new Date(time).toISOString().slice(0, 10);
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return Array.from(counts.values()).filter((count) => count >= limit).length;
}

// ---------------------------------------------------------------------------
// Weekly report
// ---------------------------------------------------------------------------

/** Monday (UTC) of the week a date falls in, as YYYY-MM-DD. */
export function weekStart(date: Date): string {
  const day = date.getUTCDay();
  const monday = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - ((day + 6) % 7) * 86_400_000;
  return new Date(monday).toISOString().slice(0, 10);
}

export interface WeeklyReportData {
  periodStart: string;
  periodEnd: string;
  results: ReturnType<typeof buildResults>;
  ai: ReturnType<typeof summarizeAiUsage>;
  pendingApprovals: number;
  followUpsDue: number;
  newsletterSubscribers: number;
  suppressionsAdded: number;
  advice: LimitAdvice[];
}

const AGENT_NAMES: Record<string, string> = {
  content: "Content",
  social: "Social",
  seo: "SEO",
  leads: "Leads",
  influencer: "Creators",
  email: "Email",
};

function money(value: number | null, currency: string | null): string {
  if (value === null || !currency) return "not set (enter your AI prices in Results)";
  return `${currency === "EUR" ? "€" : "$"}${value.toFixed(value < 1 ? 4 : 2)} (estimate)`;
}

export function buildWeeklyReport(data: WeeklyReportData, appOrigin: string): { subject: string; text: string; html: string } {
  const origin = appOrigin.replace(/\/+$/, "");
  const { results, ai } = data;
  const subject = `Subveris marketing week ${data.periodStart} to ${data.periodEnd}: ${results.totals.signups} sign-ups, ${results.totals.visits} visits`;
  const lines: string[] = [];
  lines.push(`Marketing results from ${data.periodStart} to ${data.periodEnd}.`);
  lines.push("");
  lines.push(`Visits from campaign links: ${results.totals.visits}`);
  lines.push(`Sign-ups from campaign links: ${results.totals.signups} (only visitors who allowed marketing cookies)`);
  lines.push(`Posts published: ${results.totals.published}`);
  lines.push(`Emails sent: ${results.totals.emailsSent}`);
  lines.push("");
  lines.push("Per agent:");
  for (const item of results.agents) {
    const parts = [
      `${item.created} new`,
      `${item.kept} approved`,
      `${item.rejected} rejected`,
      item.published ? `${item.published} published` : null,
      item.doneByHand ? `${item.doneByHand} done by hand` : null,
      item.emailsSent ? `${item.emailsSent} emails sent` : null,
      item.leadsAdded ? `${item.leadsAdded} leads added` : null,
      item.visits ? `${item.visits} visits` : null,
      item.signups ? `${item.signups} sign-ups` : null,
      item.failed ? `${item.failed} failed` : null,
    ].filter(Boolean);
    lines.push(`- ${AGENT_NAMES[item.agent] ?? item.agent}: ${parts.join(", ")}`);
  }
  const top = results.campaigns.filter((item) => item.visits || item.signups).slice(0, 5);
  if (top.length) {
    lines.push("");
    lines.push("Best campaigns:");
    for (const item of top) lines.push(`- ${item.title ?? item.campaign} (${item.campaign}): ${item.visits} visits, ${item.signups} sign-ups`);
  }
  lines.push("");
  lines.push("Waiting for you:");
  lines.push(`- ${data.pendingApprovals} items to approve`);
  lines.push(`- ${data.followUpsDue} lead follow-ups due`);
  lines.push("");
  lines.push(`AI drafts: ${ai.calls} calls${ai.failed ? ` (${ai.failed} failed)` : ""}, ${ai.inputTokens + ai.outputTokens} tokens, cost ${money(ai.estimatedCost, ai.currency)}`);
  lines.push(`Newsletter subscribers: ${data.newsletterSubscribers}. New suppressions this week: ${data.suppressionsAdded}.`);
  if (data.advice.length) {
    lines.push("");
    lines.push("Daily limit suggestions (nothing changes until you apply them):");
    for (const item of data.advice) lines.push(`- ${AGENT_NAMES[item.agent] ?? item.agent}: ${item.direction} from ${item.current} to ${item.suggested}. ${item.reason}`);
  }
  lines.push("");
  lines.push(`Open the marketing workspace: ${origin}/marketing`);
  lines.push("");
  lines.push("You get this email because you are a Subveris marketing admin. Turn it off under Marketing > Results.");
  const text = lines.join("\n");

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827">
<div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:24px">
${text
  .split("\n\n")
  .map((block) => `<p style="margin:0 0 16px;font-size:14px;line-height:1.6">${escapeHtml(block).replace(/\n/g, "<br>").replace(`${escapeHtml(origin)}/marketing`, `<a href="${escapeHtml(origin)}/marketing" style="color:#2563eb">${escapeHtml(origin)}/marketing</a>`)}</p>`)
  .join("\n")}
</div></body></html>`;
  return { subject: subject.slice(0, 200), text, html };
}
