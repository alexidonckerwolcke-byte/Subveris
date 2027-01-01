// Marketing Phase 5: Autopilot. Every day a manager looks at the state of the
// marketing work (connections, queue, leads, newsletter, results) and plans the
// day's tasks. marketing.ts runs each task through the agent that owns it.
// Pure functions only, so the decisions can be unit tested.
//
// What runs without the admin, and what waits for them:
// - Posts (LinkedIn, Facebook Page, X) publish by themselves only while that
//   account is connected and the Social agent is on Automatic; otherwise they
//   wait for approval. TikTok posts go to the TikTok inbox: TikTok leaves the
//   final Post tap to the account owner.
// - A newsletter goes out by itself only after the admin sent one by hand
//   before, and only to users who turned on product news.
// - Messages to leads (first contact and follow-ups) are always drafts that
//   wait for approval: the first email to a stranger needs a person.
// - SEO changes to existing pages are suggestions. New guide pages (when turned
//   on) are written by AI and published by a GitHub workflow only after the
//   type check, the tests and the build pass; at most two a week.
// - The AI visibility check (when turned on) only reads and records.

import { escapeHtml } from "./marketing-email.ts";
import type { LimitAdvice } from "./marketing-reports.ts";
import { CHANNEL_LABELS, cleanChannels, SOCIAL_CHANNELS, type SocialChannel } from "./marketing-social.ts";
import { cleanPageTopics, cleanQuestions, DEFAULT_VISIBILITY_QUESTIONS, SEO_PAGE_LIMITS, VISIBILITY_LIMITS } from "./marketing-seo-pages.ts";
import { cleanInstructions, VOICE_LIMITS } from "./marketing-voice.ts";
import { pickLearnedTopic, type PostStat, type TopicStat } from "./marketing-learning.ts";
import { type GrowthStage, nextPlannedPost, pickFormat, type PostFormat, type StrategyPlan } from "./marketing-strategy.ts";
import { cleanReelChannels, REEL_CHANNEL_LABELS, REEL_CHANNELS, type ReelChannel } from "./marketing-reels.ts";
import { EMAILS_PER_CALL } from "./marketing-pack.ts";
import { cleanReelExamples, cleanViralAccounts, cleanViralSource, parseAccountLine, VIRAL_RULES, VIRAL_SOURCES, type ViralSource } from "./marketing-viral.ts";

export const AUTOPILOT_DEFAULT_TOPICS = [
  "How to find subscriptions you forgot about",
  "Cost per use: is a subscription still worth it?",
  "Free trials that quietly turn into paid plans",
  "Sharing family plans without losing track of who pays",
  "Monthly or yearly billing: when each one makes sense",
  "Price increases on streaming services and what to do about them",
  "Cancelling a subscription without the stress",
  "Renewal reminders: knowing before you pay",
  "A yearly subscription check-up for your household",
  "Subscriptions you pay twice without noticing",
];

export const AUTOPILOT_LIMITS = {
  postsPerWeek: { min: 0, max: 7, default: 3 },
  newsletterEveryDays: { min: 14, max: 90, default: 28 },
  aiCallsPerRun: { min: 1, max: 30, default: 12 },
  topics: { max: 20, maxLength: 120 },
  /** Daily limits the manager may set by itself. */
  autoLimit: { min: 1, max: 20 },
  reelsPerWeek: { min: 1, max: 7, default: 2 },
};
/** Reels written but not rendered yet; no new script while this many wait. */
export const MAX_UNRENDERED_REELS = 2;
/** Messages to leads drafted per run, so the queue stays reviewable. */
export const FOLLOW_UPS_PER_RUN = 10;
/** AI calls for n emails: several are written in one call (marketing-pack.ts). */
export const emailCalls = (n: number) => Math.ceil(Math.max(0, n) / EMAILS_PER_CALL);
export const FIRST_MESSAGES_PER_RUN = 10;
export const FIRST_MESSAGE_MIN_SCORE = 50;
/** Unpublished Autopilot posts that may wait before the manager writes more. */
/** A week of daily posts may wait for approval before the manager stops writing more. */
export const MAX_WAITING_POSTS = 7;
/** The weekly agents run on Mondays; Autopilot catches up when they are this late. */
export const SCAN_OVERDUE_DAYS = 8;
/** First emails written right after a creator search (each is one AI call). */
export const CREATOR_DRAFTS_PER_SCAN = 10;
/** Fewer creators than this waiting for a first email: search again the next day, not next week. */
export const CREATOR_PIPELINE_MIN = 5;
/** Instagram topics searched per Autopilot run (each is one AI call with Google Search); they rotate. */
export const INSTAGRAM_TOPICS_PER_RUN = 2;

export type AutopilotLanguage = "en" | "nl" | "fr";

export interface AutopilotConfig {
  enabled: boolean;
  /** Stop switch: nothing is published or sent, by Autopilot or by hand, until resumed. */
  hold: boolean;
  autoNewsletter: boolean;
  autoLimits: boolean;
  digest: boolean;
  postsPerWeek: number;
  newsletterEveryDays: number;
  aiCallsPerRun: number;
  language: AutopilotLanguage;
  topics: string[];
  /** Where Autopilot posts on posting days. */
  channels: SocialChannel[];
  /** New cancellation guides, published by the GitHub workflow. */
  seoPages: boolean;
  seoPagesPerWeek: number;
  /** Services to write guides for first; the built-in list comes after. */
  pageTopics: string[];
  /** Weekly check: does Google's AI answer cite subveris.com? */
  aiVisibility: boolean;
  /** Empty: the default questions. */
  visibilityQuestions: string[];
  /** Standing instructions from the founder (Marketing page or phone), used when Autopilot writes. */
  instructions: string[];
  /** Short videos: script and voice by AI, rendered by the reels workflow, posted to the reel channels. */
  reels: boolean;
  reelsPerWeek: number;
  reelChannels: ReelChannel[];
  /** Viral videos the founder wants the reels to learn from: a link per line, then what happens in it. */
  reelExamples: string[];
  /** Instagram accounts (and reel links) whose reels the formats are learned from; also examples for the creator search. */
  viralAccounts: string[];
  /** Where the weekly search for viral reels looks: Instagram hashtags (default), YouTube shorts or both. */
  viralSource: ViralSource;
  /** First messages and follow-ups to creators with a public business email go out without approval. */
  autoOutreach: boolean;
  /** Replies from creators are answered by AI without approval (money and contracts always go to the founder). */
  creatorReplies: boolean;
  /**
   * First emails and follow-ups to creators always wait for the founder's OK, even with autoOutreach or
   * "run everything by itself" on. The founder gets each one by email with a Send and a Don't send button.
   * On unless turned off.
   */
  checkCreatorEmails: boolean;
  /** "Run everything by itself" is on: set by the switch, which also keeps the earlier settings to go back to. */
  fullAuto: boolean;
  /** Why a safety stop turned something off, newest first (at most 10). */
  guardNotes: Array<{ key: "outreach" | "newsletter"; reason: string; at: string }>;
  /** The settings from before "run everything by itself" was turned on, to go back to. */
  backup: { config: Record<string, unknown>; modes: Record<string, string> } | null;
}

function cleanBackup(value: unknown): AutopilotConfig["backup"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (!raw.config || typeof raw.config !== "object" || Array.isArray(raw.config)) return null;
  if (!raw.modes || typeof raw.modes !== "object" || Array.isArray(raw.modes)) return null;
  const modes: Record<string, string> = {};
  for (const [agent, mode] of Object.entries(raw.modes as Record<string, unknown>)) {
    if (mode === "manual" || mode === "approval" || mode === "automatic") modes[agent] = mode;
  }
  // The earlier settings never carry their own backup.
  const { backup: _ignored, ...config } = raw.config as Record<string, unknown>;
  return { config, modes };
}

function cleanGuardNotes(value: unknown): AutopilotConfig["guardNotes"] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item: any) => item && (item.key === "outreach" || item.key === "newsletter") && typeof item.reason === "string" && typeof item.at === "string")
    .slice(0, 10)
    .map((item: any) => ({ key: item.key, reason: String(item.reason).slice(0, 300), at: String(item.at).slice(0, 40) }));
}

function intIn(value: unknown, range: { min: number; max: number; default: number }): number {
  const number = typeof value === "number" ? value : Number.NaN;
  return Number.isInteger(number) && number >= range.min && number <= range.max ? number : range.default;
}

function cleanTopics(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const topic = item.replace(/\s+/g, " ").trim().slice(0, AUTOPILOT_LIMITS.topics.maxLength);
    if (!topic || seen.has(topic.toLowerCase())) continue;
    seen.add(topic.toLowerCase());
    result.push(topic);
    if (result.length >= AUTOPILOT_LIMITS.topics.max) break;
  }
  return result;
}

/** The stored settings, with defaults for anything missing. Autopilot starts off. */
export function readAutopilotConfig(value: Record<string, unknown> | null | undefined): AutopilotConfig {
  const raw = value ?? {};
  return {
    enabled: raw.enabled === true,
    hold: raw.hold === true,
    autoNewsletter: raw.autoNewsletter !== false,
    autoLimits: raw.autoLimits !== false,
    digest: raw.digest !== false,
    postsPerWeek: intIn(raw.postsPerWeek, AUTOPILOT_LIMITS.postsPerWeek),
    newsletterEveryDays: intIn(raw.newsletterEveryDays, AUTOPILOT_LIMITS.newsletterEveryDays),
    aiCallsPerRun: intIn(raw.aiCallsPerRun, AUTOPILOT_LIMITS.aiCallsPerRun),
    language: raw.language === "nl" || raw.language === "fr" ? raw.language : "en",
    topics: cleanTopics(raw.topics),
    channels: cleanChannels(raw.channels),
    seoPages: raw.seoPages === true,
    seoPagesPerWeek: intIn(raw.seoPagesPerWeek, SEO_PAGE_LIMITS.perWeek),
    pageTopics: cleanPageTopics(raw.pageTopics),
    aiVisibility: raw.aiVisibility === true,
    visibilityQuestions: cleanQuestions(raw.visibilityQuestions),
    instructions: cleanInstructions(raw.instructions),
    reels: raw.reels === true,
    reelsPerWeek: intIn(raw.reelsPerWeek, AUTOPILOT_LIMITS.reelsPerWeek),
    reelChannels: cleanReelChannels(raw.reelChannels),
    reelExamples: cleanReelExamples(raw.reelExamples),
    viralAccounts: cleanViralAccounts(raw.viralAccounts),
    viralSource: cleanViralSource(raw.viralSource),
    autoOutreach: raw.autoOutreach === true,
    creatorReplies: raw.creatorReplies === true,
    checkCreatorEmails: raw.checkCreatorEmails !== false,
    fullAuto: raw.fullAuto === true,
    guardNotes: cleanGuardNotes(raw.guardNotes),
    backup: cleanBackup(raw.backup),
  };
}

/** Validates a settings change from the admin page. Only the fields sent change. */
export function parseAutopilotUpdate(body: unknown, current: AutopilotConfig): { ok: true; value: AutopilotConfig } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "Send the settings to change" };
  const input = body as Record<string, unknown>;
  const next: AutopilotConfig = { ...current, guardNotes: [...current.guardNotes], topics: [...current.topics], channels: [...current.channels], pageTopics: [...current.pageTopics], visibilityQuestions: [...current.visibilityQuestions], instructions: [...current.instructions], reelChannels: [...current.reelChannels], reelExamples: [...current.reelExamples], viralAccounts: [...current.viralAccounts] };
  for (const key of ["enabled", "autoNewsletter", "autoLimits", "digest", "seoPages", "aiVisibility", "reels", "autoOutreach", "creatorReplies", "checkCreatorEmails"] as const) {
    if (key in input) {
      if (typeof input[key] !== "boolean") return { ok: false, error: `${key} must be true or false` };
      next[key] = input[key] as boolean;
    }
  }
  for (const key of ["postsPerWeek", "newsletterEveryDays", "aiCallsPerRun", "seoPagesPerWeek", "reelsPerWeek"] as const) {
    if (key in input) {
      const range = key === "seoPagesPerWeek" ? SEO_PAGE_LIMITS.perWeek : AUTOPILOT_LIMITS[key];
      const value = input[key];
      if (typeof value !== "number" || !Number.isInteger(value) || value < range.min || value > range.max) {
        return { ok: false, error: `${key} must be a whole number from ${range.min} to ${range.max}` };
      }
      next[key] = value;
    }
  }
  if ("language" in input) {
    if (input.language !== "en" && input.language !== "nl" && input.language !== "fr") return { ok: false, error: "language must be en, nl or fr" };
    next.language = input.language;
  }
  if ("viralSource" in input) {
    if (!(VIRAL_SOURCES as readonly string[]).includes(input.viralSource as string)) return { ok: false, error: "viralSource must be instagram, youtube or both" };
    next.viralSource = input.viralSource as ViralSource;
  }
  if ("reelExamples" in input) {
    if (!Array.isArray(input.reelExamples) || input.reelExamples.some((item) => typeof item !== "string")) return { ok: false, error: "reelExamples must be a list of text" };
    const lines = input.reelExamples.map((item) => String(item).trim()).filter(Boolean);
    if (lines.length > VIRAL_RULES.examplesMax) return { ok: false, error: `At most ${VIRAL_RULES.examplesMax} example videos` };
    if (lines.some((line) => !/^https:\/\/\S+/.test(line))) return { ok: false, error: "Each example video starts with its link (https://...)" };
    next.reelExamples = cleanReelExamples(lines);
  }
  if ("viralAccounts" in input) {
    if (!Array.isArray(input.viralAccounts) || input.viralAccounts.some((item) => typeof item !== "string")) return { ok: false, error: "viralAccounts must be a list of text" };
    const lines = input.viralAccounts.map((item) => String(item).trim()).filter(Boolean);
    if (lines.length > VIRAL_RULES.accountsMax) return { ok: false, error: `At most ${VIRAL_RULES.accountsMax} Instagram accounts` };
    const wrong = lines.find((line) => !parseAccountLine(line));
    if (wrong) return { ok: false, error: `Not an Instagram account or reel link: ${wrong.slice(0, 60)}` };
    next.viralAccounts = cleanViralAccounts(lines);
  }
  if ("topics" in input) {
    if (!Array.isArray(input.topics) || input.topics.some((item) => typeof item !== "string")) return { ok: false, error: "topics must be a list of text" };
    if (input.topics.length > AUTOPILOT_LIMITS.topics.max) return { ok: false, error: `At most ${AUTOPILOT_LIMITS.topics.max} topics` };
    next.topics = cleanTopics(input.topics);
  }
  if ("channels" in input) {
    if (!Array.isArray(input.channels) || input.channels.some((item) => !(SOCIAL_CHANNELS as readonly unknown[]).includes(item))) {
      return { ok: false, error: `channels must be a list of: ${SOCIAL_CHANNELS.join(", ")}` };
    }
    next.channels = cleanChannels(input.channels);
  }
  if ("pageTopics" in input) {
    if (!Array.isArray(input.pageTopics) || input.pageTopics.some((item) => typeof item !== "string")) return { ok: false, error: "pageTopics must be a list of text" };
    if (input.pageTopics.length > SEO_PAGE_LIMITS.pageTopics.max) return { ok: false, error: `At most ${SEO_PAGE_LIMITS.pageTopics.max} services` };
    next.pageTopics = cleanPageTopics(input.pageTopics);
  }
  if ("visibilityQuestions" in input) {
    if (!Array.isArray(input.visibilityQuestions) || input.visibilityQuestions.some((item) => typeof item !== "string")) return { ok: false, error: "visibilityQuestions must be a list of text" };
    if (input.visibilityQuestions.length > VISIBILITY_LIMITS.questions.max) return { ok: false, error: `At most ${VISIBILITY_LIMITS.questions.max} questions` };
    next.visibilityQuestions = cleanQuestions(input.visibilityQuestions);
  }
  if ("reelChannels" in input) {
    if (!Array.isArray(input.reelChannels) || input.reelChannels.some((item) => !(REEL_CHANNELS as readonly unknown[]).includes(item))) {
      return { ok: false, error: `reelChannels must be a list of: ${REEL_CHANNELS.join(", ")}` };
    }
    next.reelChannels = cleanReelChannels(input.reelChannels);
  }
  if ("instructions" in input) {
    if (!Array.isArray(input.instructions) || input.instructions.some((item) => typeof item !== "string")) return { ok: false, error: "instructions must be a list of text" };
    if (input.instructions.length > VOICE_LIMITS.instructions.max) return { ok: false, error: `At most ${VOICE_LIMITS.instructions.max} instructions` };
    next.instructions = cleanInstructions(input.instructions);
  }
  return { ok: true, value: next };
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** UTC weekdays (0 = Sunday) on which Autopilot posts, spread over the week. */
export function postDays(perWeek: number): number[] {
  switch (perWeek) {
    case 0: return [];
    case 1: return [2];
    case 2: return [2, 4];
    case 3: return [1, 3, 5];
    case 4: return [1, 2, 4, 5];
    case 5: return [1, 2, 3, 4, 5];
    case 6: return [1, 2, 3, 4, 5, 6];
    default: return [0, 1, 2, 3, 4, 5, 6];
  }
}

function nextPostDay(now: Date, days: number[]): string | null {
  for (let i = 1; i <= 7; i++) {
    const day = (now.getUTCDay() + i) % 7;
    if (days.includes(day)) return WEEKDAY_NAMES[day];
  }
  return null;
}

/**
 * The topic for the next post: a search term people already find Subveris with
 * comes first, then the topic list. Anything used recently is skipped; when
 * everything was used, the one used longest ago comes back.
 */
export function pickTopic(topics: string[], searchQueries: string[], recentTopics: string[]): string {
  const fromSearch = searchQueries.slice(0, 3).map((query) => `What people search for: ${query}`);
  const candidates = [...fromSearch, ...(topics.length ? topics : AUTOPILOT_DEFAULT_TOPICS)];
  const used = recentTopics.map((item) => item.toLowerCase());
  const fresh = candidates.find((item) => !used.includes(item.toLowerCase()));
  if (fresh) return fresh;
  // recentTopics is newest first: the highest index was used longest ago.
  return candidates.slice().sort((a, b) => used.indexOf(b.toLowerCase()) - used.indexOf(a.toLowerCase()))[0];
}

export interface AutopilotLeadRef {
  id: string;
  name: string;
  score: number;
}

export interface AutopilotState {
  now: Date;
  config: AutopilotConfig;
  modes: Record<string, "manual" | "approval" | "automatic">;
  llm: boolean;
  /** Channels whose account is connected and can publish. */
  connectedChannels: SocialChannel[];
  searchConsole: boolean;
  youtube: boolean;
  /** Instagram connected with account lookups, and Gemini with Google Search: creators can be found on Instagram too. */
  instagramCreators?: boolean;
  influencerQueries: number;
  /** Where the creator search looks: both (default), instagram or youtube. */
  creatorPlatforms?: "both" | "instagram" | "youtube";
  newsletterSetupMissing: string[];
  subscribers: number;
  /** Autopilot posts made today (UTC), per channel. */
  postsToday: Partial<Record<SocialChannel, number>>;
  /** Topics of earlier Autopilot posts, newest first. */
  recentTopics: string[];
  /** Autopilot posts not published yet (waiting for approval or to be posted by hand), per channel. */
  waitingPosts: Partial<Record<SocialChannel, number>>;
  /** Search terms from recent SEO suggestions, best first. */
  searchQueries: string[];
  lastNewsletterSentAt: string | null;
  newsletterEverSent: boolean;
  /** A newsletter that is not finished: waiting for approval, or approved and partly sent. */
  openNewsletter: { id: string; status: string; autopilot: boolean; error: string | null } | null;
  lastSeoRunAt: string | null;
  lastInfluencerRunAt: string | null;
  followUps: AutopilotLeadRef[];
  newLeads: AutopilotLeadRef[];
  /** New creators with a business email who did not get a first email yet. */
  creatorsWaiting?: number;
  /** Pending SEO suggestions; no new scan while many still wait. */
  pendingSeoTasks: number;
  advice: LimitAdvice[];
  /** Gemini with Google Search is available (needed for the AI visibility check). */
  research: boolean;
  lastVisibilityAt: string | null;
  /** Gemini speech is available (the reel voice-over). */
  speech: boolean;
  /** Reels made in the last 7 days, newest first (created_at). */
  recentReels: string[];
  /** Reels whose video is not rendered yet. */
  unrenderedReels: number;
  /** Reel channels whose account is connected. */
  connectedReelChannels: ReelChannel[];
  /** Viral formats for the reels: when the search last ran, and founder examples not studied yet. */
  viral?: { checkedAt: string | null; formats: number; examplesPending: number; sourceReady: boolean; blocker: string | null };
  /** Measured results per topic of earlier posts (empty: no learning yet). */
  topicStats?: TopicStat[];
  /** How the topics of earlier Autopilot posts were picked, newest first. */
  recentPicks?: Array<string | null>;
  /** Earlier Autopilot posts with their measured visits and sign-ups. */
  posts?: PostStat[];
  /** The team's strategy (marketing-strategy.ts): the stage, this week's plan and the recent post kinds. */
  strategy?: {
    stage: GrowthStage;
    plan: StrategyPlan | null;
    /** Topics of Autopilot posts written since the plan was made. */
    writtenSincePlan: string[];
    /** Kinds of earlier Autopilot posts, newest first. */
    recentFormats: Array<string | null>;
    /** Questions Google's AI answers without citing Subveris. */
    aiQuestions: string[];
  };
  /** Goal mode ("first paying customers"), when it is on. */
  goal?: {
    on: boolean;
    /** The research desk is due (weekly). */
    researchDue: boolean;
    /** The founder approved the current Premium email text. */
    conversionApproved: boolean;
    /** Free users who asked for tips and are due the Premium email (null: not known). */
    conversionDue: number | null;
  };
}

export type AutopilotTaskKind =
  | "strategy"
  | "newsletter_continue"
  | "linkedin_post"
  | "facebook_post"
  | "x_post"
  | "tiktok_post"
  | "viral_formats"
  | "reel"
  | "newsletter"
  | "follow_ups"
  | "first_messages"
  | "seo_scan"
  | "creator_scan"
  | "ai_visibility"
  | "research"
  | "conversion_emails"
  | "limits";

export interface PlannedTask {
  kind: AutopilotTaskKind;
  agent: string;
  /** Why the manager picked this task today. */
  reason: string;
  topic?: string;
  channel?: SocialChannel;
  publish?: boolean;
  send?: boolean;
  actionId?: string;
  leadIds?: string[];
  advice?: LimitAdvice[];
  questions?: string[];
  /** AI calls the task may use. */
  aiCalls: number;
  /** How the topic was picked (learning), and why. */
  pick?: string;
  pickWhy?: string;
  /** The kind of post the stage calls for (marketing-strategy.ts). */
  format?: PostFormat;
  /** How creators could mention Subveris this week (from the plan). */
  angle?: string | null;
  /** Creator search: how many first emails it may write in this run. */
  maxDrafts?: number;
  /** Creator search: how many Instagram topics it may search in this run. */
  instagramTopics?: number;
}

export interface SkippedTask {
  kind: AutopilotTaskKind;
  reason: string;
  /** True when the admin can fix it (a connection or a secret is missing). */
  blocker: boolean;
}

export const TASK_LABELS: Record<AutopilotTaskKind, string> = {
  strategy: "Weekly plan",
  newsletter_continue: "Finish sending the newsletter",
  linkedin_post: "LinkedIn post",
  facebook_post: "Facebook post",
  x_post: "X post",
  tiktok_post: "TikTok post",
  viral_formats: "Viral formats for reels",
  reel: "Reel (short video)",
  newsletter: "Newsletter",
  follow_ups: "Follow-ups to leads",
  first_messages: "First messages to new leads",
  seo_scan: "SEO scan",
  creator_scan: "Creator search",
  ai_visibility: "AI visibility check",
  research: "Research desk (statistics with sources)",
  conversion_emails: "Premium email to free users",
  limits: "Daily limits",
};

function daysSince(value: string | null, now: Date): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? (now.getTime() - time) / 86_400_000 : null;
}

/**
 * The newsletter goes to people who already use Subveris: the topic that brought the
 * most visits and sign-ups lately, else a topic from the list.
 */
export function newsletterTopic(state: AutopilotState): string {
  const best = (state.topicStats ?? [])
    .filter((stat) => (stat.signups > 0 || stat.visits >= 5) && !/^(What people search for|A question people ask AI): /.test(stat.topic))
    .sort((a, b) => (b.signups * 20 + b.visits) - (a.signups * 20 + a.visits))[0];
  return best?.topic ?? pickTopic(state.config.topics, [], state.recentTopics);
}

/** Decides the day's work. Tasks come in priority order and fit the AI budget of one run. */
export function planAutopilot(state: AutopilotState): { tasks: PlannedTask[]; skipped: SkippedTask[] } {
  const { config, now, modes } = state;
  const wanted: PlannedTask[] = [];
  const skipped: SkippedTask[] = [];
  const picked: { value: { topic: string; pick: string; why: string; format?: PostFormat } | null } = { value: null };
  const strategy = state.strategy;
  const chooseTopic = () => {
    if (picked.value) return picked.value;
    // This week's plan first: the strategist chose the topic and the kind together.
    const planned = strategy ? nextPlannedPost(strategy.plan, strategy.writtenSincePlan) : null;
    if (planned) {
      picked.value = { topic: planned.topic, pick: planned.pick ?? "plan", why: planned.why || "This week's plan.", format: planned.format };
      return picked.value;
    }
    const learned = pickLearnedTopic({
      topics: config.topics.length ? config.topics : AUTOPILOT_DEFAULT_TOPICS,
      searchQueries: state.searchQueries,
      aiQuestions: strategy?.aiQuestions ?? [],
      stats: state.topicStats ?? [],
      recentTopics: state.recentTopics,
      recentPicks: state.recentPicks ?? [],
      now,
    });
    picked.value = { ...learned, format: strategy ? pickFormat(strategy.stage, strategy.recentFormats) : undefined };
    return picked.value;
  };
  const skip = (kind: AutopilotTaskKind, reason: string, blocker = false) => skipped.push({ kind, reason, blocker });
  const noAi = "AI drafts are off: set the GEMINI_API_KEY secret in Supabase.";

  // 1. A newsletter Autopilot started and could not finish in one go.
  const open = state.openNewsletter;
  if (open && open.status === "approved" && open.autopilot && modes.email !== "manual") {
    wanted.push({ kind: "newsletter_continue", agent: "email", reason: open.error ?? "The newsletter has subscribers left.", actionId: open.id, aiCalls: 0 });
  }

  // 1b. Goal mode: the research desk finds statistics with a checked source first, so today's writers can use them.
  const goal = state.goal?.on ? state.goal : null;
  if (goal?.researchDue) {
    if (!state.research) skip("research", noAi, true);
    else wanted.push({ kind: "research", agent: "manager", reason: "Goal mode: the writers need fresh statistics with a source (weekly).", aiCalls: 1 });
  }

  // 2. Posts on posting days, one per chosen channel, all on the same topic.
  const days = postDays(config.postsPerWeek);
  let topic: string | null = null;
  // All channels' posts of a day are written in one AI call and reviewed in one.
  let postCalls = 2;
  for (const channel of config.channels) {
    const kind = `${channel}_post` as AutopilotTaskKind;
    const label = CHANNEL_LABELS[channel];
    const connected = state.connectedChannels.includes(channel);
    const waiting = state.waitingPosts[channel] ?? 0;
    if (config.postsPerWeek === 0) skip(kind, "Posts are set to 0 a week.");
    else if (modes.social === "manual") skip(kind, "The Social agent is on Manual, so Autopilot writes no posts.");
    else if (!days.includes(now.getUTCDay())) skip(kind, `Not a posting day. Next post: ${nextPostDay(now, days)}.`);
    else if ((state.postsToday[channel] ?? 0) > 0) skip(kind, `Today's ${label} post is already done.`);
    else if (!state.llm) skip(kind, noAi, true);
    else if (waiting >= MAX_WAITING_POSTS) {
      skip(kind, connected
        ? `${waiting} earlier ${label} posts still wait for your approval. Approve or reject them, or set the Social agent to Automatic.`
        : `${waiting} ${label} posts wait for you to post them by hand. Connect ${label} (Integrations) so Autopilot can ${channel === "tiktok" ? "send them to your TikTok inbox" : "publish them itself"}.`, true);
    } else {
      topic ??= chooseTopic().topic;
      const publish = connected && modes.social === "automatic";
      const week = `Posting day (${config.postsPerWeek} a week).`;
      wanted.push({
        kind,
        agent: "social",
        channel,
        topic,
        publish,
        pick: chooseTopic().pick,
        pickWhy: chooseTopic().why,
        format: chooseTopic().format,
        reason: publish
          ? channel === "tiktok"
            ? `${week} TikTok is connected and the Social agent is on Automatic, so the slides and caption go to your TikTok inbox. You add a sound and tap Post in the app.`
            : `${week} ${label} is connected and the Social agent is on Automatic, so it is published right away.`
          : connected
            ? `${week} The Social agent is on Approval, so the post waits for you.`
            : `${week} ${label} is not connected, so you post it by hand.`,
        // Writing, then the editor's review: shared by all of today's posts.
        aiCalls: postCalls,
      });
      postCalls = 0;
    }
  }

  // 2a. Viral formats: weekly, the formats of short videos that went viral on our topics.
  const viral = state.viral ?? { checkedAt: null, formats: 0, examplesPending: 0, sourceReady: false, blocker: null };
  const viralAge = daysSince(viral.checkedAt, now);
  if (config.reels && modes.social !== "manual" && state.llm) {
    if (!viral.sourceReady && !viral.examplesPending) {
      if (!viral.formats) skip("viral_formats", viral.blocker ?? "Connect Instagram (Integrations) so the reels can learn from viral reels, or add example videos under Autopilot > Reels.", true);
    } else if (viral.examplesPending || viralAge === null || viralAge >= VIRAL_RULES.everyDays - 0.25) {
      wanted.push({
        kind: "viral_formats",
        agent: "social",
        reason: viral.examplesPending
          ? `${viral.examplesPending} example ${viral.examplesPending === 1 ? "video" : "videos"} you added ${viral.examplesPending === 1 ? "is" : "are"} not studied yet.`
          : viralAge === null ? "The reels have no viral formats yet: it studies the short videos about subscriptions with the most views." : `The last look at viral short videos was ${Math.floor(viralAge)} days ago.`,
        aiCalls: 1,
      });
    }
  }

  // 2b. Reels: the script now, the video from the reels workflow, publishing when it is rendered.
  const reelGap = Math.floor(7 / Math.max(1, config.reelsPerWeek));
  const lastReel = state.recentReels[0] ?? null;
  const sinceReel = daysSince(lastReel, now);
  const reelsThisWeek = state.recentReels.filter((value) => (daysSince(value, now) ?? 99) < 7).length;
  if (!config.reels) skip("reel", "Reels are off (Autopilot settings).");
  else if (!config.reelChannels.length) skip("reel", "No channels are picked for reels.", true);
  else if (modes.social === "manual") skip("reel", "The Social agent is on Manual, so Autopilot makes no reels.");
  else if (!state.llm || !state.speech) skip("reel", noAi, true);
  else if (state.unrenderedReels >= MAX_UNRENDERED_REELS) skip("reel", `${state.unrenderedReels} reels still wait for their video. Check that the "Marketing reels" workflow runs (GitHub > Actions).`, true);
  else if (reelsThisWeek >= config.reelsPerWeek) skip("reel", `This week's ${config.reelsPerWeek === 1 ? "reel is" : `${config.reelsPerWeek} reels are`} done.`);
  else if (sinceReel !== null && sinceReel < reelGap - 0.25) skip("reel", `The last reel was made ${Math.floor(sinceReel)} ${Math.floor(sinceReel) === 1 ? "day" : "days"} ago; reels are spread over the week.`);
  else {
    topic ??= chooseTopic().topic;
    const connected = config.reelChannels.filter((channel) => state.connectedReelChannels.includes(channel));
    const publish = connected.length > 0 && modes.social === "automatic";
    const where = config.reelChannels.map((channel) => REEL_CHANNEL_LABELS[channel]).join(", ");
    wanted.push({
      kind: "reel",
      agent: "social",
      topic,
      publish,
      pick: chooseTopic().pick,
      pickWhy: chooseTopic().why,
      format: chooseTopic().format,
      reason: publish
        ? `${config.reelsPerWeek} ${config.reelsPerWeek === 1 ? "reel" : "reels"} a week. Once the video is rendered it goes to ${connected.map((channel) => REEL_CHANNEL_LABELS[channel]).join(", ")} by itself${connected.length < config.reelChannels.length ? "; the other channels are not connected, so you post it there by hand" : ""}.`
        : `${config.reelsPerWeek} ${config.reelsPerWeek === 1 ? "reel" : "reels"} a week for ${where}. ${connected.length ? "The Social agent is on Approval, so the video waits for you." : "No reel channel is connected, so you download the video and post it yourself."}`,
      aiCalls: 1,
    });
  }

  // 3. Newsletter.
  const sinceNewsletter = daysSince(state.lastNewsletterSentAt, now);
  if (modes.email === "manual") skip("newsletter", "The Email agent is on Manual, so Autopilot writes no newsletter.");
  else if (open && !(open.status === "approved" && open.autopilot)) skip("newsletter", open.status === "pending" ? "A newsletter waits for your approval (Approvals)." : "An approved newsletter waits for you to send it (Approvals).");
  else if (open) { /* being finished above */ }
  else if (state.newsletterSetupMissing.length) skip("newsletter", `Email is not set up. Add these Supabase secrets: ${state.newsletterSetupMissing.join(", ")}.`, true);
  else if (state.subscribers === 0) skip("newsletter", "Nobody has turned on product news yet.");
  else if (sinceNewsletter !== null && sinceNewsletter < config.newsletterEveryDays) {
    const next = new Date(new Date(state.lastNewsletterSentAt!).getTime() + config.newsletterEveryDays * 86_400_000).toISOString().slice(0, 10);
    skip("newsletter", `The last newsletter went out ${Math.floor(sinceNewsletter)} days ago. Next one from ${next}.`);
  } else if (!state.llm) skip("newsletter", noAi, true);
  else {
    // "Run everything by itself" also sends the first newsletter (only to people who opted in).
    const send = config.autoNewsletter && (state.newsletterEverSent || config.fullAuto);
    wanted.push({
      kind: "newsletter",
      agent: "email",
      topic: newsletterTopic(state),
      send,
      reason: send
        ? `${state.subscribers} subscribers and the last newsletter is ${sinceNewsletter === null ? "long" : Math.floor(sinceNewsletter) + " days"} ago. ${state.newsletterEverSent ? "You sent one before" : "Everything runs by itself"}, so this one goes out by itself.`
        : state.newsletterEverSent
          ? "Time for a newsletter. Sending without you is off, so it waits for your approval."
          : "Time for a newsletter. The first one always waits for you: approve it and send it yourself once.",
      aiCalls: 2,
    });
  }

  // 4 and 5. Messages to leads: drafts that wait for approval.
  const leadModes = modes.email !== "manual" || modes.influencer !== "manual";
  const autoSend = config.autoOutreach && !config.checkCreatorEmails;
  const checkNote = config.checkCreatorEmails
    ? "Each draft waits for your OK: you get it by email with the creator and the exact text, and a Send and a Don't send button."
    : "The drafts wait for your approval.";
  if (state.followUps.length) {
    if (!leadModes) skip("follow_ups", "The Email and Creator agents are on Manual.");
    else if (!state.llm) skip("follow_ups", noAi, true);
    else {
      const leads = state.followUps.slice(0, FOLLOW_UPS_PER_RUN);
      wanted.push({ kind: "follow_ups", agent: "email", leadIds: leads.map((lead) => lead.id), send: autoSend, angle: strategy?.plan?.creatorAngle ?? null, reason: `${state.followUps.length === 1 ? "1 follow-up is" : `${state.followUps.length} follow-ups are`} due. ${autoSend ? "Follow-ups to creators with an email address go out by themselves; the rest wait for your approval." : checkNote}`, aiCalls: emailCalls(leads.length) });
    }
  }
  if (state.newLeads.length) {
    if (!leadModes) skip("first_messages", "The Email and Creator agents are on Manual.");
    else if (!state.llm) skip("first_messages", noAi, true);
    else {
      const leads = state.newLeads.slice(0, FIRST_MESSAGES_PER_RUN);
      wanted.push({ kind: "first_messages", agent: "email", leadIds: leads.map((lead) => lead.id), send: autoSend, angle: strategy?.plan?.creatorAngle ?? null, reason: `${state.newLeads.length === 1 ? "1 new lead scores" : `${state.newLeads.length} new leads score`} ${FIRST_MESSAGE_MIN_SCORE} or more. ${autoSend ? "First emails to creators with a public business email go out by themselves; the rest wait for your approval." : checkNote}`, aiCalls: emailCalls(leads.length) });
    }
  }

  // 3b. Goal mode: free users who asked for tips get the approved Premium email once (no AI).
  if (goal) {
    if (modes.email === "manual") skip("conversion_emails", "The Email agent is on Manual.");
    else if (state.newsletterSetupMissing.length) skip("conversion_emails", `Email is not set up: add ${state.newsletterSetupMissing.join(", ")} in Supabase.`, true);
    else if (!goal.conversionApproved) skip("conversion_emails", "Approve the Premium email once (Team > Goal); afterwards it goes out by itself.", true);
    else if (goal.conversionDue) wanted.push({ kind: "conversion_emails", agent: "email", reason: `${goal.conversionDue} free ${goal.conversionDue === 1 ? "user who asked" : "users who asked"} for tips ${goal.conversionDue === 1 ? "is" : "are"} due the Premium email.`, aiCalls: 0 });
  }

  // 6. The weekly scans, when the Monday job did not run.
  const seoAge = daysSince(state.lastSeoRunAt, now);
  if (modes.seo === "manual") skip("seo_scan", "The SEO agent is on Manual.");
  else if (!state.searchConsole) skip("seo_scan", "Connect Google with Search Console access (Integrations) so Autopilot can find search terms to work on.", true);
  else if (seoAge !== null && seoAge < SCAN_OVERDUE_DAYS) { /* ran this week */ }
  else if (state.pendingSeoTasks >= 10) skip("seo_scan", `${state.pendingSeoTasks} SEO suggestions still wait for you.`);
  else wanted.push({ kind: "seo_scan", agent: "seo", reason: seoAge === null ? "The SEO scan never ran." : `The last SEO scan was ${Math.floor(seoAge)} days ago.`, aiCalls: 5 });

  const creatorAge = daysSince(state.lastInfluencerRunAt, now);
  if (modes.influencer === "manual") skip("creator_scan", "The Creator agent is on Manual.");
  const platforms = state.creatorPlatforms ?? "both";
  const searchYouTube = platforms !== "instagram" && state.youtube;
  const searchInstagram = platforms !== "youtube" && Boolean(state.instagramCreators);
  const instagramTopics = searchInstagram ? Math.min(INSTAGRAM_TOPICS_PER_RUN, state.influencerQueries || INSTAGRAM_TOPICS_PER_RUN) : 0;
  // AI calls of the search itself: one fit check per platform, one Google search per Instagram topic.
  const searchCalls = state.llm ? (searchYouTube ? 1 : 0) + (searchInstagram ? 1 + instagramTopics : 0) : 0;
  if (modes.influencer === "manual") skip("creator_scan", "The Creator agent is on Manual.");
  else if (!searchYouTube && !searchInstagram) {
    skip("creator_scan", platforms === "instagram"
      ? "Connect Instagram (Integrations) with a business or creator account and permission to look up other accounts; the Instagram search also needs the AI (GEMINI_API_KEY)."
      : platforms === "youtube" ? "Connect Google with YouTube access (Integrations)." : "Connect Google with YouTube access, or Instagram (Integrations), so Autopilot can find creators.", true);
  }
  else if (creatorAge !== null && creatorAge < 1) { /* ran today */ }
  // Weekly, or daily while fewer than a handful of creators wait for a first email.
  else if (creatorAge !== null && creatorAge < SCAN_OVERDUE_DAYS && (state.creatorsWaiting ?? 0) >= CREATOR_PIPELINE_MIN) { /* enough creators to email this week */ }
  else {
    const waiting = state.creatorsWaiting ?? 0;
    const reason = creatorAge === null
      ? "The creator search never ran."
      : creatorAge >= SCAN_OVERDUE_DAYS ? `The last creator search was ${Math.floor(creatorAge)} days ago.` : `Only ${waiting} new creator${waiting === 1 ? "" : "s"} with a business email ${waiting === 1 ? "waits" : "wait"} for a first email, so it looks for more today.`;
    const drafts = state.llm ? CREATOR_DRAFTS_PER_SCAN : 0;
    wanted.push({ kind: "creator_scan", agent: "influencer", reason, send: autoSend, angle: strategy?.plan?.creatorAngle ?? null, maxDrafts: drafts, instagramTopics, aiCalls: searchCalls + emailCalls(drafts) });
  }

  // 7. Weekly AI visibility check: read-only, one AI call per question.
  const visibilityAge = daysSince(state.lastVisibilityAt, now);
  if (!config.aiVisibility) skip("ai_visibility", "The AI visibility check is off.");
  else if (!state.research) skip("ai_visibility", noAi, true);
  else if (visibilityAge !== null && visibilityAge < VISIBILITY_LIMITS.everyDays - 0.5) { /* checked this week */ }
  else {
    const questions = (config.visibilityQuestions.length ? config.visibilityQuestions : DEFAULT_VISIBILITY_QUESTIONS).slice(0, VISIBILITY_LIMITS.perCheck);
    wanted.push({ kind: "ai_visibility", agent: "seo", questions, reason: visibilityAge === null ? "The AI visibility check never ran." : `The last check was ${Math.floor(visibilityAge)} days ago.`, aiCalls: questions.length });
  }

  // 8. Daily limits from the results (no AI).
  if (state.advice.length) {
    if (config.autoLimits) wanted.push({ kind: "limits", agent: "manager", advice: state.advice, reason: "Your approvals and results suggest new daily limits.", aiCalls: 0 });
    else skip("limits", `${state.advice.length} daily limit suggestions wait for you (Results).`);
  }

  // The AI budget of one run.
  let budget = config.aiCallsPerRun;
  const tasks: PlannedTask[] = [];
  let postsOut = false;
  for (const task of wanted) {
    const isPost = task.kind.endsWith("_post");
    if (isPost && postsOut) {
      skip(task.kind, `The AI budget of ${config.aiCallsPerRun} calls per run is used up. It continues on the next run.`);
      continue;
    }
    if (task.aiCalls > budget) {
      if (isPost) postsOut = true;
      // The creator search still runs, with fewer first emails, when the search itself fits.
      const searchOnly = task.kind === "creator_scan" ? task.aiCalls - emailCalls(task.maxDrafts ?? 0) : Infinity;
      if (task.kind === "creator_scan" && budget >= searchOnly && budget > 0) {
        tasks.push({ ...task, maxDrafts: Math.min(task.maxDrafts ?? 0, (budget - searchOnly) * EMAILS_PER_CALL), aiCalls: budget });
        budget = 0;
        continue;
      }
      if (task.leadIds && budget > 0) {
        tasks.push({ ...task, leadIds: task.leadIds.slice(0, budget * EMAILS_PER_CALL), aiCalls: budget });
        budget = 0;
        continue;
      }
      skip(task.kind, `The AI budget of ${config.aiCallsPerRun} calls per run is used up. It continues on the next run.`);
      continue;
    }
    budget -= task.aiCalls;
    tasks.push(task);
  }
  return { tasks, skipped };
}

/** Clamps a limit suggestion to what Autopilot may set on its own. */
export function autoLimitValue(advice: LimitAdvice): number | null {
  const value = Math.min(AUTOPILOT_LIMITS.autoLimit.max, Math.max(AUTOPILOT_LIMITS.autoLimit.min, advice.suggested));
  return value === advice.current ? null : value;
}

export type TaskStatus = "done" | "waiting" | "skipped" | "failed";

export interface TaskOutcome {
  kind: AutopilotTaskKind;
  agent: string;
  status: TaskStatus;
  note: string;
  reason?: string;
  actionIds?: string[];
  url?: string | null;
}

export interface NeedsYou {
  approvals: number;
  outreach: number;
  newsletters: number;
  seo: number;
  posts: number;
  /** Approved items that still wait for the admin to post or send them. */
  ready: number;
  followUpsDue: number;
}

export function needsYouTotal(needs: NeedsYou): number {
  return needs.approvals + needs.ready;
}

/** The daily email: what Autopilot did and what waits for the admin. */
export function buildAutopilotDigest(input: { day: string; outcomes: TaskOutcome[]; blockers: SkippedTask[]; needs: NeedsYou; stops?: string[]; pauseUrl?: string | null; check?: { note: string | null; postponed: Array<{ kind: AutopilotTaskKind; why: string }> } | null; expired?: number; founderLessons?: number; goal?: string | null }, appOrigin: string): { subject: string; text: string; html: string } {
  const origin = appOrigin.replace(/\/+$/, "");
  const done = input.outcomes.filter((item) => item.status === "done");
  const waiting = input.outcomes.filter((item) => item.status === "waiting");
  const failed = input.outcomes.filter((item) => item.status === "failed");
  const needCount = needsYouTotal(input.needs);
  const subject = `Subveris Autopilot ${input.day}: ${done.length} done, ${needCount} ${needCount === 1 ? "item needs" : "items need"} you`;
  const lines: string[] = [];
  if (input.goal) lines.push(`The goal: ${input.goal}`, "");
  if (input.stops?.length) {
    lines.push("Safety stops today:");
    for (const stop of input.stops) lines.push(`- ${stop}`);
    lines.push("Turn it back on under Marketing > Team when you have checked it.");
    lines.push("");
  }
  if (input.check && (input.check.note || input.check.postponed.length)) {
    lines.push("The head of marketing's check before the work started:");
    if (input.check.note) lines.push(`- ${input.check.note}`);
    for (const item of input.check.postponed) lines.push(`- Postponed ${TASK_LABELS[item.kind]}: ${item.why}`);
    lines.push("");
  }
  if (input.founderLessons) lines.push(`Learned from your changes: ${input.founderLessons} new ${input.founderLessons === 1 ? "rule" : "rules"} for the writers (Team tab > Mistakes the team avoids).`, "");
  if (input.expired) lines.push(`${input.expired} ${input.expired === 1 ? "item the editor held back was" : "items the editor held back were"} set aside: nobody approved ${input.expired === 1 ? "it" : "them"} within 3 days.`, "");
  lines.push(`What Autopilot did on ${input.day}:`);
  if (!done.length && !waiting.length && !failed.length) lines.push("- Nothing was due today.");
  for (const item of done) lines.push(`- ${TASK_LABELS[item.kind]}: ${item.note}${item.url ? ` (${item.url})` : ""}`);
  for (const item of waiting) lines.push(`- ${TASK_LABELS[item.kind]}: ${item.note}`);
  for (const item of failed) lines.push(`- ${TASK_LABELS[item.kind]} failed: ${item.note}`);
  lines.push("");
  lines.push("What needs you:");
  const needs = input.needs;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [
    needs.outreach ? `${count(needs.outreach, "message to a lead", "messages to leads")} to approve` : null,
    needs.newsletters ? `${count(needs.newsletters, "newsletter", "newsletters")} to approve` : null,
    needs.seo ? `${count(needs.seo, "SEO suggestion", "SEO suggestions")} to review` : null,
    needs.posts ? `${count(needs.posts, "post", "posts")} to approve` : null,
    needs.ready ? `${count(needs.ready, "approved item", "approved items")} to post or send` : null,
    needs.followUpsDue ? `${count(needs.followUpsDue, "lead", "leads")} with a follow-up date (replies and conversations stay with you)` : null,
  ].filter(Boolean) as string[];
  const otherApprovals = needs.approvals - needs.outreach - needs.newsletters - needs.seo - needs.posts;
  if (otherApprovals > 0) parts.push(`${count(otherApprovals, "other item", "other items")} to approve`);
  if (!parts.length) lines.push("- Nothing. Autopilot keeps going.");
  for (const part of parts) lines.push(`- ${part}`);
  if (input.blockers.length) {
    lines.push("");
    lines.push("To let Autopilot do more:");
    for (const item of input.blockers) lines.push(`- ${TASK_LABELS[item.kind]}: ${item.reason}`);
  }
  lines.push("");
  lines.push(`Open the approvals: ${origin}/marketing?tab=approvals`);
  lines.push("");
  if (input.pauseUrl) {
    lines.push(`Something looks wrong? Stop all marketing with one click: ${input.pauseUrl}`);
    lines.push("");
  }
  lines.push("You get this email because Autopilot is on and you are a Subveris marketing admin. Turn the daily email off, or stop Autopilot, under Marketing > Autopilot.");
  const text = lines.join("\n");
  const link = `${origin}/marketing?tab=approvals`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827">
<div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:24px">
${text
  .split("\n\n")
  .map((block) => {
    let html = escapeHtml(block).replace(/\n/g, "<br>").replace(escapeHtml(link), `<a href="${escapeHtml(link)}" style="color:#2563eb">${escapeHtml(link)}</a>`);
    if (input.pauseUrl) html = html.replace(escapeHtml(input.pauseUrl), `<a href="${escapeHtml(input.pauseUrl)}" style="color:#b91c1c">${escapeHtml(input.pauseUrl)}</a>`);
    return `<p style="margin:0 0 16px;font-size:14px;line-height:1.6">${html}</p>`;
  })
  .join("\n")}
</div></body></html>`;
  return { subject: subject.slice(0, 200), text, html };
}
