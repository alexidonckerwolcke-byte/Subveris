// The goal mode: "first 100 paying customers".
//
// Pure functions only (no database, no network), so every rule is tested:
// - who counts as a paying customer, and the daily history that gives the pace;
// - the funnel (visits, sign-ups, started, at the free limit, paying) and its weakest step;
// - the research desk: statistics found with Google Search, kept only when the
//   source is one the web search returned and the number is really on that page;
// - what each channel needs before people buy (the playbooks);
// - the Premium email to free users who asked for tips.
//
// Nothing here invents a number: what is not measured is null, and the
// writers may only use researched facts with their source.

export const GOAL_DEFAULT_TARGET = 100;
export const GOAL_MAX_TARGET = 100_000;
export const GOAL_HISTORY_DAYS = 180;

export interface GoalHistoryPoint {
  day: string;
  paying: number;
}

export interface GoalConfig {
  on: boolean;
  target: number;
  /** When goal mode was turned on, and how many paid then (null: not measured). */
  startedAt: string | null;
  baseline: number | null;
  reachedAt: string | null;
  /** Paying customers per day, oldest first. */
  history: GoalHistoryPoint[];
  /** The founder approved the Premium email; afterwards it goes out by itself. */
  conversionApprovedAt: string | null;
  /** The text version the founder approved; a new text needs a new approval. */
  conversionVersion: number | null;
  /** The record of that approval (a marketing action): payments from the email's link are counted for it. */
  conversionActionId: string | null;
  /** Accounts the founder marked as test accounts: never counted, never emailed. */
  excludedUserIds: string[];
}

export const GOAL_MAX_EXCLUDED = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Marks an account as a test account (or not). A new list starts the pace again: earlier counts included those accounts. */
export function setExcluded(goal: GoalConfig, input: { userId: unknown; excluded: unknown; now: Date; paying: number | null }): { ok: true; value: GoalConfig } | { ok: false; error: string } {
  if (typeof input.userId !== "string" || !UUID.test(input.userId)) return { ok: false, error: "Send the account's userId." };
  if (typeof input.excluded !== "boolean") return { ok: false, error: "Send excluded: true or false." };
  const id = input.userId.toLowerCase();
  const list = goal.excludedUserIds.filter((item) => item !== id);
  if (input.excluded) list.push(id);
  if (list.length > GOAL_MAX_EXCLUDED) return { ok: false, error: `At most ${GOAL_MAX_EXCLUDED} test accounts.` };
  const changed = list.length !== goal.excludedUserIds.length;
  if (!changed) return { ok: true, value: goal };
  const day = input.now.toISOString().slice(0, 10);
  return {
    ok: true,
    value: {
      ...goal,
      excludedUserIds: list,
      history: input.paying === null ? [] : [{ day, paying: input.paying }],
      baseline: goal.on ? input.paying : goal.baseline,
      startedAt: goal.on ? input.now.toISOString() : goal.startedAt,
      reachedAt: goal.reachedAt && input.paying !== null && input.paying >= goal.target ? goal.reachedAt : null,
    },
  };
}

const DAY_MS = 86_400_000;

function cleanDay(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
}

function cleanIso(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function readGoal(value: Record<string, unknown> | null | undefined): GoalConfig {
  const raw = value ?? {};
  const target = Math.round(Number(raw.target));
  const history = (Array.isArray(raw.history) ? raw.history : [])
    .map((item: any) => ({ day: cleanDay(item?.day), paying: Math.round(Number(item?.paying)) }))
    .filter((item): item is GoalHistoryPoint => Boolean(item.day) && Number.isFinite(item.paying) && item.paying >= 0)
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(-GOAL_HISTORY_DAYS);
  const baseline = Number(raw.baseline);
  const version = Number(raw.conversionVersion);
  return {
    on: raw.on === true,
    target: Number.isFinite(target) && target >= 1 && target <= GOAL_MAX_TARGET ? target : GOAL_DEFAULT_TARGET,
    startedAt: cleanIso(raw.startedAt),
    baseline: raw.baseline !== null && raw.baseline !== undefined && Number.isFinite(baseline) && baseline >= 0 ? Math.round(baseline) : null,
    reachedAt: cleanIso(raw.reachedAt),
    history,
    conversionApprovedAt: cleanIso(raw.conversionApprovedAt),
    conversionVersion: Number.isFinite(version) && version > 0 ? Math.round(version) : null,
    conversionActionId: typeof raw.conversionActionId === "string" && /^[0-9a-f-]{36}$/i.test(raw.conversionActionId) ? raw.conversionActionId.toLowerCase() : null,
    excludedUserIds: Array.from(new Set((Array.isArray(raw.excludedUserIds) ? raw.excludedUserIds : []).filter((item): item is string => typeof item === "string" && UUID.test(item)).map((item) => item.toLowerCase()))).slice(0, GOAL_MAX_EXCLUDED),
  };
}

/** Turning goal mode on or off, or changing the target. */
export function parseGoalUpdate(body: unknown, current: GoalConfig, input: { now: Date; paying: number | null }): { ok: true; value: GoalConfig } | { ok: false; error: string } {
  const raw = (body ?? {}) as Record<string, unknown>;
  const next: GoalConfig = { ...current, history: [...current.history] };
  if (raw.target !== undefined) {
    const target = Number(raw.target);
    if (!Number.isInteger(target) || target < 1 || target > GOAL_MAX_TARGET) return { ok: false, error: `The goal must be a whole number from 1 to ${GOAL_MAX_TARGET}.` };
    if (target !== current.target) {
      next.target = target;
      // A new target is a new goal: reached again only when the new number is reached.
      next.reachedAt = input.paying !== null && input.paying >= target ? input.now.toISOString() : null;
    }
  }
  if (raw.on !== undefined) {
    if (typeof raw.on !== "boolean") return { ok: false, error: "Send on: true or false." };
    if (raw.on && !current.on) {
      next.on = true;
      next.startedAt = input.now.toISOString();
      next.baseline = input.paying;
      next.reachedAt = input.paying !== null && input.paying >= next.target ? input.now.toISOString() : null;
    }
    if (!raw.on) next.on = false;
  }
  if (raw.target === undefined && raw.on === undefined) return { ok: false, error: "Send on or target." };
  return { ok: true, value: next };
}

export interface PlanRow {
  user_id: string | null;
  plan_type?: string | null;
  status?: string | null;
  stripe_subscription_id?: string | null;
}

/**
 * Paying customers: a Premium or Family plan that Stripe charges (it has a Stripe
 * subscription) and that is active. Family members share one Stripe subscription,
 * so a household counts once. Admin and test accounts are left out. Trials count
 * apart: they have not paid yet.
 */
export function countPaying(rows: PlanRow[], excludeUserIds: string[] = []): { paying: number; trialing: number; payingUserIds: string[] } {
  const exclude = new Set(excludeUserIds);
  const paid = new Set<string>();
  const trials = new Set<string>();
  const payingUsers = new Set<string>();
  for (const row of rows) {
    if (!row.user_id || exclude.has(row.user_id)) continue;
    const plan = String(row.plan_type ?? "").toLowerCase();
    const status = String(row.status ?? "").toLowerCase();
    const subscription = typeof row.stripe_subscription_id === "string" ? row.stripe_subscription_id.trim() : "";
    if (!["premium", "family"].includes(plan) || !subscription) continue;
    if (status === "active") {
      paid.add(subscription);
      payingUsers.add(row.user_id);
    } else if (status === "trialing") trials.add(subscription);
  }
  for (const id of paid) trials.delete(id);
  return { paying: paid.size, trialing: trials.size, payingUserIds: Array.from(payingUsers) };
}

/** Writes today's count into the history (one point per day, the latest count wins). */
export function recordPaying(goal: GoalConfig, now: Date, paying: number): GoalConfig {
  const day = now.toISOString().slice(0, 10);
  const history = goal.history.filter((point) => point.day !== day);
  history.push({ day, paying });
  history.sort((a, b) => a.day.localeCompare(b.day));
  const reached = goal.on && !goal.reachedAt && paying >= goal.target;
  return { ...goal, history: history.slice(-GOAL_HISTORY_DAYS), reachedAt: reached ? now.toISOString() : goal.reachedAt };
}

/** The count about `days` ago: the newest point on or before that day. */
function pointAgo(history: GoalHistoryPoint[], now: Date, days: number): GoalHistoryPoint | null {
  const day = new Date(now.getTime() - days * DAY_MS).toISOString().slice(0, 10);
  let found: GoalHistoryPoint | null = null;
  for (const point of history) if (point.day <= day) found = point;
  return found;
}

export interface GoalProgress {
  on: boolean;
  target: number;
  paying: number | null;
  trialing: number | null;
  left: number | null;
  /** Gained since goal mode was turned on. */
  gained: number | null;
  /** Net new paying customers in the last 28 days; null without a count from back then. */
  last28: number | null;
  /** Net new per week (last 28 days); null when not measured yet. */
  perWeek: number | null;
  /** Weeks to the goal at this pace; null when there is no pace yet. */
  weeksLeft: number | null;
  reached: boolean;
  reachedAt: string | null;
  /** One plain sentence. */
  summary: string;
}

export function goalProgress(goal: GoalConfig, counts: { paying: number; trialing: number } | null, now: Date): GoalProgress {
  const paying = counts?.paying ?? null;
  const left = paying === null ? null : Math.max(0, goal.target - paying);
  const then = pointAgo(goal.history, now, 28);
  const last28 = paying !== null && then ? paying - then.paying : null;
  const perWeek = last28 === null ? null : Math.round((last28 / 4) * 10) / 10;
  const weeksLeft = left !== null && left > 0 && perWeek !== null && perWeek > 0 ? Math.ceil(left / perWeek) : null;
  const reached = paying !== null && paying >= goal.target;
  let summary: string;
  if (paying === null) summary = "Paying customers could not be counted.";
  else if (reached) summary = `Goal reached: ${paying} paying customers (goal ${goal.target}).`;
  else if (perWeek === null) summary = `${paying} of ${goal.target} paying customers. The pace shows once there are four weeks of counts.`;
  else if (perWeek <= 0) summary = `${paying} of ${goal.target} paying customers, with no net growth in the last four weeks.`;
  else summary = `${paying} of ${goal.target} paying customers, about ${perWeek} more a week: ${weeksLeft} ${weeksLeft === 1 ? "week" : "weeks"} to go at this pace.`;
  return {
    on: goal.on,
    target: goal.target,
    paying,
    trialing: counts?.trialing ?? null,
    left,
    gained: paying !== null && goal.baseline !== null ? paying - goal.baseline : null,
    last28,
    perWeek,
    weeksLeft,
    reached,
    reachedAt: goal.reachedAt,
    summary,
  };
}

// ---------------------------------------------------------------------------
// The funnel and its weakest step
// ---------------------------------------------------------------------------

/** The last 28 days, measured. null = not measured. */
export interface Funnel {
  /** Visits through the team's tagged links. */
  visits: number | null;
  /** New accounts (all, not only from the links). */
  signups: number | null;
  /** New accounts that added at least one subscription. */
  started: number | null;
  /** New accounts that reached the free limit of 3 subscriptions. */
  atLimit: number | null;
  /** New accounts that pay now. */
  paid: number | null;
}

export type Bottleneck = "reach" | "signup" | "activation" | "conversion" | "unknown";

export interface FunnelDiagnosis {
  bottleneck: Bottleneck;
  /** One plain sentence for the founder. */
  finding: string;
  /** What the team does about it (also given to the head of marketing and the writers). */
  focus: string;
}

/** Below these the team does not draw conclusions from rates. */
export const FUNNEL_RULES = {
  minVisits: 150,
  signupRate: 0.02,
  minSignups: 10,
  startRate: 0.4,
  minStarted: 10,
  paidRate: 0.03,
};

const pct = (value: number) => `${Math.round(value * 1000) / 10}%`;

export function diagnoseFunnel(f: Funnel): FunnelDiagnosis {
  const r = FUNNEL_RULES;
  if (f.signups === null) return { bottleneck: "unknown", finding: "New accounts could not be counted.", focus: "Keep building reach with useful posts, guides and creators." };
  // Too few people arrive: everything else is noise until reach grows.
  if (f.signups < r.minSignups && (f.visits ?? 0) < r.minVisits) {
    return {
      bottleneck: "reach",
      finding: `Too few people find Subveris yet: ${f.visits ?? "no measured"} visits through the links and ${f.signups} new accounts in 28 days.`,
      focus: "Reach first: useful posts that earn trust and followers, guides for what people search, and creators who already have the audience. No sales posts yet.",
    };
  }
  if (f.visits !== null && f.visits >= r.minVisits && f.signups / f.visits < r.signupRate) {
    return {
      bottleneck: "signup",
      finding: `People come but few sign up: ${f.signups} new accounts for ${f.visits} visits (${pct(f.signups / f.visits)}).`,
      focus: "Make the next step clear: posts that show one concrete thing Subveris does and say it is free to start, and links that go straight to sign-up.",
    };
  }
  if (f.started !== null && f.signups >= r.minSignups && f.started / f.signups < r.startRate) {
    return {
      bottleneck: "activation",
      finding: `Many new accounts never add a subscription: ${f.started} of ${f.signups} started (${pct(f.started / f.signups)}).`,
      focus: "Help new users get value in the first minutes: tips on adding subscriptions and installing the extension, in posts, the newsletter and the Premium email.",
    };
  }
  if (f.paid !== null && f.started !== null && f.started >= r.minStarted && f.paid / f.started < r.paidRate) {
    return {
      bottleneck: "conversion",
      finding: `Users start but few pay: ${f.paid} of ${f.started} active new users pay (${pct(f.paid / f.started)}).`,
      focus: "Show what Premium adds for people who use the free plan: automatic usage tracking, every saving with the amount, Gmail discovery. Invitations to try it, and the Premium email to users who asked for tips.",
    };
  }
  return {
    bottleneck: "reach",
    finding: `The funnel works (${f.signups} new accounts, ${f.started ?? "?"} started, ${f.paid ?? "?"} paying): more people at the top means more paying customers.`,
    focus: "Grow reach with what already works: the topics and channels that brought paying customers, and more creators.",
  };
}

// ---------------------------------------------------------------------------
// The research desk: statistics with a source
// ---------------------------------------------------------------------------

export interface ResearchedFact {
  /** The statistic in one sentence, in English. */
  claim: string;
  /** Who published it (for example "Ofcom" or "C+R Research"). */
  source: string;
  url: string;
  year: number | null;
  foundAt: string;
}

export const FACT_LIMITS = { kept: 24, perRun: 8, claim: 260, source: 80, maxAgeDays: 400 };
export const RESEARCH_EVERY_DAYS = 7;

export function buildFactResearchPrompt(input: { have: string[]; today: string }): string {
  return [
    "You are the research desk of Subveris, a subscription tracker for people and families in Belgium, the Netherlands and the rest of Europe.",
    "Find recent, real statistics about subscriptions that marketing posts can quote with their source. Useful subjects:",
    "- how much people spend on subscriptions per month or year (Europe, Belgium, the Netherlands, the UK, the US);",
    "- how many subscriptions people forget, do not use, or underestimate;",
    "- price increases of streaming, software and other subscriptions;",
    "- free trials that turn into paid plans, and how hard cancelling is;",
    "- how often people check or cancel their subscriptions.",
    "Rules:",
    "- Only numbers that appear on the page you cite, from surveys, studies, regulators, statistics offices or well-known news outlets. Prefer the original study.",
    "- Each statistic is one plain sentence that contains its number, the place and the group (for example 'UK adults', 'Belgian households').",
    "- Do not round or change numbers. Do not combine numbers from different sources.",
    "- Nothing about Subveris itself.",
    input.have.length ? `- Do not repeat these, the team has them already: ${input.have.slice(0, 12).map((item) => `"${item.slice(0, 100)}"`).join("; ")}` : "",
    `Today is ${input.today}. Prefer statistics from the last three years.`,
    `Reply with JSON only: {"facts": [{"claim": "...", "source": "who published it", "url": "the page with the number", "year": 2025}]}, at most ${FACT_LIMITS.perRun} facts.`,
  ].filter(Boolean).join("\n");
}

function jsonFrom(text: string): any {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

/** The numbers in a claim that must be found on the source page ("€240", "42%", "1,200"). */
export function claimNumbers(claim: string): string[] {
  const found = new Set<string>();
  for (const match of claim.matchAll(/\d[\d.,\u00a0 ]*\d|\d/g)) {
    const raw = match[0].replace(/[\u00a0 ]/g, "");
    const digits = raw.replace(/[.,]/g, "");
    // Years alone and single digits say little; "3" subscriptions still counts when it is the only number.
    if (/^(19|20)\d{2}$/.test(digits)) continue;
    found.add(digits);
  }
  const list = Array.from(found);
  const strong = list.filter((item) => item.length >= 2);
  return strong.length ? strong : list;
}

/** The page text with every number written without separators, for matching. */
export function pageNumbers(html: string): Set<string> {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ");
  const out = new Set<string>();
  for (const match of text.matchAll(/\d[\d.,\u00a0 ]*\d|\d/g)) {
    out.add(match[0].replace(/[\u00a0 .,]/g, ""));
    // Numbers in separate cells ("42 55") are also kept one by one.
    for (const part of match[0].split(/[\u00a0 ]+/)) if (part) out.add(part.replace(/[.,]/g, ""));
  }
  return out;
}

export interface FactCandidate {
  claim: string;
  source: string;
  url: string;
  year: number | null;
}

/**
 * Reads the research answer. A candidate is kept only when its address is on a
 * domain Google Search returned for this answer, so the AI cannot make up a source.
 * The page check (the number is really on the page) is done by the caller.
 */
export function parseFactCandidates(text: string, groundedDomains: string[]): { candidates: FactCandidate[]; dropped: number } {
  const raw = jsonFrom(text);
  const list: any[] = Array.isArray(raw?.facts) ? raw.facts : [];
  const domains = groundedDomains.map((item) => item.toLowerCase().replace(/^www\./, ""));
  const candidates: FactCandidate[] = [];
  let dropped = 0;
  for (const item of list.slice(0, FACT_LIMITS.perRun * 2)) {
    const claim = typeof item?.claim === "string" ? item.claim.replace(/\s+/g, " ").trim().slice(0, FACT_LIMITS.claim) : "";
    const source = typeof item?.source === "string" ? item.source.replace(/\s+/g, " ").trim().slice(0, FACT_LIMITS.source) : "";
    const url = typeof item?.url === "string" ? item.url.trim() : "";
    let host = "";
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      host = "";
    }
    const year = Number(item?.year);
    const grounded = host && domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
    if (!claim || !source || !grounded || !claimNumbers(claim).length || /subveris/i.test(claim)) {
      dropped++;
      continue;
    }
    candidates.push({ claim, source, url, year: Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : null });
  }
  return { candidates: candidates.slice(0, FACT_LIMITS.perRun), dropped };
}

/** True when every important number of the claim is on the page. */
export function numbersOnPage(claim: string, html: string): boolean {
  const wanted = claimNumbers(claim);
  if (!wanted.length) return false;
  const onPage = pageNumbers(html);
  return wanted.every((number) => onPage.has(number));
}

function sameFact(a: string, b: string): boolean {
  const words = (text: string) => new Set(text.toLowerCase().replace(/[^a-z0-9%€$£ ]/g, " ").split(/\s+/).filter((word) => word.length > 2));
  const left = words(a);
  const right = words(b);
  if (!left.size || !right.size) return false;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / Math.min(left.size, right.size) >= 0.7;
}

export function readFacts(value: unknown): ResearchedFact[] {
  const list: any[] = Array.isArray(value) ? value : [];
  return list
    .map((item) => ({
      claim: typeof item?.claim === "string" ? item.claim.slice(0, FACT_LIMITS.claim) : "",
      source: typeof item?.source === "string" ? item.source.slice(0, FACT_LIMITS.source) : "",
      url: typeof item?.url === "string" ? item.url : "",
      year: Number.isInteger(item?.year) ? item.year : null,
      foundAt: cleanIso(item?.foundAt) ?? "",
    }))
    .filter((item) => item.claim && item.source && /^https?:\/\//.test(item.url) && item.foundAt)
    .slice(0, FACT_LIMITS.kept);
}

/** New facts first, no duplicates, nothing older than about a year, at most FACT_LIMITS.kept. */
export function mergeFacts(old: ResearchedFact[], fresh: ResearchedFact[], now: Date): ResearchedFact[] {
  const out: ResearchedFact[] = [];
  for (const fact of [...fresh, ...old]) {
    if (now.getTime() - new Date(fact.foundAt).getTime() > FACT_LIMITS.maxAgeDays * DAY_MS) continue;
    if (out.some((item) => item.url === fact.url && sameFact(item.claim, fact.claim))) continue;
    if (out.some((item) => sameFact(item.claim, fact.claim))) continue;
    out.push(fact);
  }
  return out.slice(0, FACT_LIMITS.kept);
}

/** The facts as prompt lines for writers and the editor. */
export function factLines(facts: ResearchedFact[], max = 8): string {
  if (!facts.length) return "";
  return [
    "Researched facts (checked: the number is on the source page). These are the ONLY numbers about spending or subscriptions you may use. When you use one, name its source in the text (for example 'according to Ofcom'). Keep the number exactly as written:",
    ...facts.slice(0, max).map((fact) => `- ${fact.claim} (source: ${fact.source}${fact.year ? `, ${fact.year}` : ""})`),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Channel playbooks: what each channel needs before people buy
// ---------------------------------------------------------------------------

export type GoalStage = "foundation" | "audience" | "conversation" | "conversion";

const PLAYBOOKS: Record<string, { always: string[]; early: string[]; late: string[] }> = {
  linkedin: {
    always: [
      "LinkedIn rewards posts people read to the end: a first line that makes people stop (the 'see more' cut comes after about two lines), short paragraphs, one idea per post.",
      "Write as the founder, in the first person, honest and specific: people trust people more than brands.",
      "Informative posts with a researched number and its source build trust, for example how much people spend on subscriptions they forget.",
      "No engagement bait ('comment YES', 'tag a friend'): LinkedIn shows such posts less.",
      "At most 3 hashtags at the end.",
    ],
    early: [
      "Nobody knows Subveris yet: no link and no sales pitch in the post. Give the value in the post itself. Subveris gets one short line at most.",
    ],
    late: [
      "The audience knows Subveris now: an invitation post may include the link once, near the end, and say the free plan exists.",
    ],
  },
  facebook: {
    always: [
      "Facebook Pages reach people who already follow: friendly, plain, practical tips for households.",
      "A researched number with its source works well as the first line.",
    ],
    early: ["No sales pitch yet: useful tips first."],
    late: ["Now and then invite people to try the free plan, once per post."],
  },
  x: {
    always: [
      "X: one sharp point in one or two sentences; a researched number with its source travels well.",
      "No links (they cost reach and money through the API).",
    ],
    early: [],
    late: [],
  },
  tiktok: {
    always: [
      "TikTok: the first line must stop the scroll within two seconds; speak to one everyday situation (a trial that renewed, a forgotten app).",
      "A surprising researched number with its source makes a strong hook.",
    ],
    early: ["No sales pitch: entertain and teach."],
    late: ["End with a soft line that Subveris can help, once."],
  },
  instagram: {
    always: ["Instagram: a clear first line, useful and visual, up to 5 hashtags at the end."],
    early: ["No sales pitch yet."],
    late: ["Invite people to try the free plan via the link in the bio, once."],
  },
  newsletter: {
    always: [
      "The newsletter goes to users who asked for it: give one useful thing first, then at most one call to action.",
      "Free users: show what Premium adds for them, factually (unlimited subscriptions, automatic usage tracking with the extension, every saving with the amount, Gmail receipt discovery).",
    ],
    early: [],
    late: [],
  },
  reel: {
    always: [
      "Short videos: a hook in the first two seconds, one everyday situation, a researched number with its source if one fits, and a calm close.",
    ],
    early: ["No sales pitch."],
    late: ["One soft line that Subveris can help, at the end."],
  },
};

/** The playbook for one channel at this stage of growth, as prompt text. */
export function playbookFor(channel: string, stage: GoalStage | null): string {
  const book = PLAYBOOKS[channel];
  if (!book) return "";
  const late = stage === "conversion";
  const lines = [...book.always, ...(late ? book.late : book.early)];
  return lines.length ? `How ${channel === "x" ? "X" : channel === "reel" ? "short videos" : channel.charAt(0).toUpperCase() + channel.slice(1)} works (the team's playbook):\n${lines.map((line) => `- ${line}`).join("\n")}` : "";
}

// ---------------------------------------------------------------------------
// The goal as prompt text for the head of marketing and the writers
// ---------------------------------------------------------------------------

export function goalBrief(progress: GoalProgress, diagnosis: FunnelDiagnosis | null): string {
  if (!progress.on) return "";
  const parts = [`The team's goal: ${progress.target} paying customers. ${progress.summary}`];
  if (diagnosis) parts.push(`Weakest step now: ${diagnosis.finding} What the team does about it: ${diagnosis.focus}`);
  parts.push("Every post serves this goal over time: trust and reach first, so that people later sign up and pay. Never pressure, never invent numbers.");
  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// The Premium email to free users who asked for tips
// ---------------------------------------------------------------------------

/** Raised whenever the text below changes, so the founder approves the new text once. */
export const CONVERSION_EMAIL_VERSION = 1;
export const CONVERSION_RULES = { minAccountDays: 3, minSubscriptions: 1, perRun: 20, maxPerUser: 1 };

export interface ConversionCandidate {
  userId: string;
  createdAt: string;
  subscriptions: number;
  /** Monthly cost of their tracked subscriptions, in euro; null when unknown. */
  monthly: number | null;
}

/**
 * Who gets the Premium email: free users who turned on "Product news and tips",
 * have had their account a few days, track at least one subscription and never got it.
 */
export function conversionEligible(c: ConversionCandidate, input: { now: Date; alreadySent: Set<string>; paying: Set<string> }): boolean {
  if (input.alreadySent.has(c.userId) || input.paying.has(c.userId)) return false;
  if (c.subscriptions < CONVERSION_RULES.minSubscriptions) return false;
  const age = input.now.getTime() - new Date(c.createdAt).getTime();
  return Number.isFinite(age) && age >= CONVERSION_RULES.minAccountDays * DAY_MS;
}

/**
 * What a user's tracked subscriptions cost a month, in euro. Null when any of
 * them is in another currency (no exchange rates are guessed) or none is active.
 */
export function monthlyCost(rows: Array<{ amount: unknown; currency?: unknown; frequency?: unknown; status?: unknown }>): number | null {
  let total = 0;
  let counted = 0;
  for (const row of rows) {
    if (String(row.status ?? "active").toLowerCase() !== "active") continue;
    const amount = Number(row.amount);
    if (!Number.isFinite(amount) || amount < 0) continue;
    if (String(row.currency ?? "EUR").toUpperCase() !== "EUR") return null;
    const frequency = String(row.frequency ?? "monthly").toLowerCase();
    total += frequency === "yearly" ? amount / 12 : frequency === "quarterly" ? amount / 3 : frequency === "weekly" ? (amount * 52) / 12 : amount;
    counted++;
  }
  return counted ? Math.round(total * 100) / 100 : null;
}

/** Euro amounts as each language writes them: €38,96 in Dutch and French, €38.96 in English. */
const euro = (value: number, comma = true) => `€${comma ? value.toFixed(2).replace(".", ",") : value.toFixed(2)}`;

/** The email. Only facts from the pricing page; the user's own numbers from their account. */
export function buildConversionEmail(input: { subscriptions: number; monthly: number | null; appOrigin: string; language: "en" | "nl" | "fr" }): { subject: string; text: string } {
  const origin = input.appOrigin.replace(/\/$/, "");
  const pricing = `${origin}/pricing`;
  const yearly = input.monthly !== null && input.monthly > 0 ? input.monthly * 12 : null;
  if (input.language === "nl") {
    const yours = yearly !== null
      ? `Je volgt nu ${input.subscriptions} ${input.subscriptions === 1 ? "abonnement" : "abonnementen"} in Subveris, samen ${euro(input.monthly!)} per maand, of ${euro(yearly)} per jaar.`
      : `Je volgt nu ${input.subscriptions} ${input.subscriptions === 1 ? "abonnement" : "abonnementen"} in Subveris.`;
    return {
      subject: "Wat je abonnementen je echt kosten",
      text: [
        "Hallo,",
        "",
        yours,
        "",
        "Met het gratis plan zie je wat je betaalt. Premium laat ook zien wat je echt gebruikt:",
        "- onbeperkt abonnementen volgen;",
        "- automatisch gebruik meten met de browserextensie (alleen actieve tijd);",
        "- elke besparing met de reden en het bedrag;",
        "- abonnementen terugvinden in je Gmail-ontvangstbewijzen;",
        "- meldingen bij prijsstijgingen en goedkopere plannen.",
        "",
        `Premium kost €7,99 per maand of €79,99 per jaar, en je kunt op elk moment stoppen. Bekijk het hier: ${pricing}`,
        "",
        "Je krijgt deze e-mail omdat je 'Productnieuws en tips' aanzette. Je krijgt hem maar één keer.",
        "Het Subveris-team",
      ].join("\n"),
    };
  }
  if (input.language === "fr") {
    const yours = yearly !== null
      ? `Vous suivez ${input.subscriptions} abonnement${input.subscriptions === 1 ? "" : "s"} dans Subveris, soit ${euro(input.monthly!)} par mois, ou ${euro(yearly)} par an.`
      : `Vous suivez ${input.subscriptions} abonnement${input.subscriptions === 1 ? "" : "s"} dans Subveris.`;
    return {
      subject: "Ce que vos abonnements vous coûtent vraiment",
      text: [
        "Bonjour,",
        "",
        yours,
        "",
        "Le plan gratuit montre ce que vous payez. Premium montre aussi ce que vous utilisez vraiment :",
        "- un nombre illimité d'abonnements ;",
        "- la mesure automatique de l'utilisation avec l'extension du navigateur (temps actif seulement) ;",
        "- chaque économie possible, avec la raison et le montant ;",
        "- la découverte des abonnements dans vos reçus Gmail ;",
        "- des alertes en cas de hausse de prix et de formule moins chère.",
        "",
        `Premium coûte 7,99 € par mois ou 79,99 € par an, sans engagement. Plus d'informations : ${pricing}`,
        "",
        "Vous recevez cet e-mail parce que vous avez activé « Nouveautés et conseils ». Vous ne le recevrez qu'une fois.",
        "L'équipe Subveris",
      ].join("\n"),
    };
  }
  const yours = yearly !== null
    ? `You track ${input.subscriptions} ${input.subscriptions === 1 ? "subscription" : "subscriptions"} in Subveris, ${euro(input.monthly!, false)} a month together, or ${euro(yearly, false)} a year.`
    : `You track ${input.subscriptions} ${input.subscriptions === 1 ? "subscription" : "subscriptions"} in Subveris.`;
  return {
    subject: "What your subscriptions really cost you",
    text: [
      "Hi,",
      "",
      yours,
      "",
      "The free plan shows what you pay. Premium also shows what you actually use:",
      "- unlimited subscriptions;",
      "- automatic usage tracking with the browser extension (active time only);",
      "- every saving, with the reason and the amount;",
      "- subscriptions found in your Gmail receipts;",
      "- alerts for price increases and cheaper plans.",
      "",
      `Premium is €7.99 a month or €79.99 a year, and you can stop any time. See it here: ${pricing}`,
      "",
      "You get this email because you turned on 'Product news and tips'. You get it only once.",
      "The Subveris team",
    ].join("\n"),
  };
}
