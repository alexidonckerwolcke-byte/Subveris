// The marketing team: one place that says who does what, when, and how it is
// going; the "run everything by itself" switch; learning from real results;
// and the safety stops that keep unattended runs from causing harm.
// Pure functions only, so every decision can be unit tested.
//
// The learning itself lives in marketing-learning.ts.

import type { AutopilotConfig, AutopilotTaskKind, PlannedTask, SkippedTask, TaskOutcome } from "./marketing-autopilot.ts";
import type { SocialChannel } from "./marketing-social.ts";
import type { ReelChannel } from "./marketing-reels.ts";
import { escapeHtml } from "./marketing-email.ts";

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// The one switch: run everything by itself
// ---------------------------------------------------------------------------

export type Mode = "manual" | "approval" | "automatic";

/** The settings the switch turns on. The agents' own limits stay as they are. */
export function fullAutoConfig(current: AutopilotConfig, connected: { social: SocialChannel[]; reels: ReelChannel[] }): AutopilotConfig {
  return {
    ...current,
    enabled: true,
    hold: false,
    fullAuto: true,
    autoNewsletter: true,
    autoLimits: true,
    digest: true,
    seoPages: true,
    aiVisibility: true,
    reels: true,
    autoOutreach: true,
    creatorReplies: true,
    postsPerWeek: Math.max(current.postsPerWeek, 3),
    // Post where an account is connected; keep the admin's choice when nothing is.
    channels: connected.social.length ? Array.from(new Set([...current.channels.filter((channel) => connected.social.includes(channel)), ...connected.social])) : current.channels,
    reelChannels: connected.reels.length ? Array.from(new Set([...current.reelChannels.filter((channel) => connected.reels.includes(channel)), ...connected.reels])) : current.reelChannels,
  };
}

/**
 * The agent modes for running by itself. Only the Social agent can be
 * Automatic (it needs a connected account); the others act through the
 * Autopilot settings, so they only must not be on Manual.
 */
export function fullAutoModes(current: Record<string, Mode>, socialCanBeAutomatic: boolean): Record<string, Mode> {
  const next: Record<string, Mode> = { ...current };
  next.social = socialCanBeAutomatic ? "automatic" : current.social === "manual" ? "approval" : current.social;
  for (const agent of ["email", "influencer", "seo"]) if (next[agent] === "manual" || !next[agent]) next[agent] = "approval";
  return next;
}

// ---------------------------------------------------------------------------
// Safety stops for unattended runs
// ---------------------------------------------------------------------------

export const GUARDS = {
  /** Outreach: one spam complaint from a lead stops sending to leads. */
  outreachComplaints: 1,
  /** Outreach: this many bounces in 7 days stops sending to leads (bad addresses). */
  outreachBounces: 3,
  /** Newsletter: this many spam complaints in 14 days stops the automatic newsletter. */
  newsletterComplaints: 2,
  /** Newsletter: unsubscribes after the last newsletter above this share of its recipients... */
  newsletterUnsubscribeShare: 0.05,
  /** ...and at least this many. */
  newsletterUnsubscribeMin: 3,
};

export interface GuardTrip {
  key: "outreach" | "newsletter";
  reason: string;
}

export interface GuardNote extends GuardTrip {
  at: string;
}

/** Decides what to stop. Only stops what is running by itself; the admin turns it back on. */
export function checkGuards(input: {
  now: Date;
  config: Pick<AutopilotConfig, "autoOutreach" | "creatorReplies" | "autoNewsletter">;
  suppressions: Array<{ email: string; reason: string; created_at: string }>;
  sends: Array<{ recipient_email: string; kind: string; created_at: string }>;
  lastNewsletter: { sentAt: string; recipients: number } | null;
}): GuardTrip[] {
  const trips: GuardTrip[] = [];
  const kindOf = new Map<string, { kind: string; at: string }>();
  for (const send of input.sends) {
    const email = send.recipient_email.toLowerCase();
    const known = kindOf.get(email);
    if (!known || send.created_at > known.at) kindOf.set(email, { kind: send.kind, at: send.created_at });
  }
  const within = (value: string, days: number) => input.now.getTime() - new Date(value).getTime() <= days * DAY_MS;
  const of = (kind: string, reason: string, days: number) => input.suppressions.filter((row) => row.reason === reason && within(row.created_at, days) && kindOf.get(row.email.toLowerCase())?.kind === kind);

  if (input.config.autoOutreach || input.config.creatorReplies) {
    const complaints = of("outreach", "complained", 14).length;
    const bounces = of("outreach", "bounced", 7).length;
    if (complaints >= GUARDS.outreachComplaints) trips.push({ key: "outreach", reason: `${complaints === 1 ? "A creator" : `${complaints} creators`} marked our email as spam in the last 14 days, so emails to creators stopped going out by themselves.` });
    else if (bounces >= GUARDS.outreachBounces) trips.push({ key: "outreach", reason: `${bounces} emails to creators bounced in the last 7 days (wrong addresses), so emails to creators stopped going out by themselves.` });
  }
  if (input.config.autoNewsletter) {
    const complaints = of("newsletter", "complained", 14).length;
    let unsubscribes = 0;
    if (input.lastNewsletter) {
      const since = input.lastNewsletter.sentAt;
      unsubscribes = input.suppressions.filter((row) => row.reason === "unsubscribed" && row.created_at >= since && kindOf.get(row.email.toLowerCase())?.kind === "newsletter").length;
    }
    const limit = input.lastNewsletter ? Math.max(GUARDS.newsletterUnsubscribeMin, Math.ceil(input.lastNewsletter.recipients * GUARDS.newsletterUnsubscribeShare)) : Infinity;
    if (complaints >= GUARDS.newsletterComplaints) trips.push({ key: "newsletter", reason: `${complaints} people marked the newsletter as spam in the last 14 days, so the newsletter stopped going out by itself.` });
    else if (unsubscribes >= limit) trips.push({ key: "newsletter", reason: `${unsubscribes} people unsubscribed after the last newsletter (more than usual), so the newsletter stopped going out by itself.` });
  }
  return trips;
}

/** Applies the stops to the settings and remembers why (the last 10 stops). */
export function applyGuardTrips(config: AutopilotConfig, trips: GuardTrip[], now: Date): AutopilotConfig {
  if (!trips.length) return config;
  const next: AutopilotConfig = { ...config };
  for (const trip of trips) {
    if (trip.key === "outreach") {
      next.autoOutreach = false;
      next.creatorReplies = false;
    } else next.autoNewsletter = false;
  }
  const notes = [...trips.map((trip) => ({ ...trip, at: now.toISOString() })), ...config.guardNotes];
  next.guardNotes = notes.slice(0, 10);
  return next;
}

// ---------------------------------------------------------------------------
// The team: who does what, and how it is going
// ---------------------------------------------------------------------------

export type MemberId = "manager" | "social" | "reels" | "newsletter" | "creators" | "seo_writer" | "seo_analyst" | "ai_visibility" | "analyst" | "research" | "conversion";
/**
 * done: the latest run today did its work; due: it gets work on the next run;
 * waiting: nothing is due; blocked: a setup step is missing.
 */
export type MemberState = "done" | "tried" | "due" | "waiting" | "blocked" | "off" | "problem";

export interface TeamMember {
  id: MemberId;
  title: string;
  what: string;
  kinds: AutopilotTaskKind[];
}

export const TEAM: TeamMember[] = [
  { id: "manager", title: "Head of marketing", what: "Decides the growth stage from measured numbers (followers, reactions, visits, sign-ups), makes the week's plan from what every agent learned, gives each post its topic and kind, and adjusts the daily limits from the results. Every week it first looks back: what last week's plan brought, and what the team changes because of it. Every day it checks the planned work before it starts and can postpone what does not make sense today (never add to it). It sends you one email.", kinds: ["strategy", "limits"] },
  { id: "social", title: "Social media manager", what: "Writes posts for the connected channels on posting days. An editor rereads each one before it goes out: it approves it, rewrites it once, or holds it back for you. It brings back topics that got visits and sign-ups, tries new ones, and rests topics that got nothing.", kinds: ["linkedin_post", "facebook_post", "x_post", "tiktok_post"] },
  { id: "reels", title: "Video producer", what: "Writes a short video script with a voice-over. A GitHub workflow renders the video, then it is posted to the connected reel channels.", kinds: ["reel"] },
  { id: "newsletter", title: "Newsletter editor", what: "Writes the product newsletter, has the editor reread it, and sends it only to users who turned on product news. Stops by itself if people complain or unsubscribe more than usual.", kinds: ["newsletter", "newsletter_continue"] },
  { id: "creators", title: "Creator partnerships", what: "Finds YouTube and Instagram creators on money and subscriptions, emails those with a public business email, follows up once, and answers replies. Money and contracts always go to you. Stops by itself on a spam complaint or bounces.", kinds: ["creator_scan", "first_messages", "follow_ups"] },
  { id: "seo_writer", title: "SEO writer", what: "Writes new cancellation guides from official sources. A GitHub workflow publishes a guide only when the type check, the tests and the build pass.", kinds: [] },
  { id: "seo_analyst", title: "SEO analyst", what: "Reads Google Search Console and lists search terms to write about. Those terms also feed the topics of the posts.", kinds: ["seo_scan"] },
  { id: "ai_visibility", title: "AI visibility analyst", what: "Asks Google's AI the questions people ask about subscriptions and records whether subveris.com is cited. It only reads.", kinds: ["ai_visibility"] },
  { id: "research", title: "Research desk", what: "In goal mode, once a week: looks up recent statistics about subscriptions and spending with Google Search. A statistic is kept only when its source is a page Google returned and the number is really on that page. The writers may quote only these, with the source named.", kinds: ["research"] },
  { id: "conversion", title: "Conversion", what: "In goal mode: free users who turned on \"Product news and tips\" get one email about Premium, with their own numbers and the real prices. You approve the text once; it never goes to paying customers or to anyone twice.", kinds: ["conversion_emails"] },
  { id: "analyst", title: "Analyst", what: "Counts visits and sign-ups per post and per agent from the tagged links, and sends the weekly report on Mondays.", kinds: [] },
];

export interface MemberView {
  id: MemberId;
  title: string;
  what: string;
  when: string;
  state: MemberState;
  /** One plain sentence: what it is doing or why it is not. */
  status: string;
  /** What it did last, from the latest run that did something for it. */
  last: { note: string; at: string } | null;
  /** Things only the admin can fix (a connection or a secret). */
  fix: string[];
  results: { created: number; published: number; visits: number; signups: number; emails: number };
}

export interface TeamInput {
  config: AutopilotConfig;
  modes: Record<string, Mode>;
  /** Today's plan, as the manager would make it now. */
  plan: { tasks: PlannedTask[]; skipped: SkippedTask[] };
  /** Recent runs, newest first. */
  runs: Array<{ createdAt: string; status: string; tasks: TaskOutcome[] }>;
  schedule: { autopilot: string; seoPages: string; agents: string };
  /** lastFailed: the first check that failed on the latest attempt; failedInARow: latest attempts that all failed. */
  seoPages: { notDue: string | null; lastPublishedAt: string | null; lastFailed: string | null; lastFailedTopic?: string | null; lastFailedAt?: string | null; failedInARow?: number };
  weeklyReport: { enabled: boolean; emailReady: boolean; lastSentAt: string | null; lastFailed?: { at: string; error: string } | null };
  results: Record<string, { created: number; published: number; visits: number; signups: number; emailsSent: number }>;
  /** Goal mode: off makes the goal members "off". */
  goal?: { on: boolean };
  /** The time the view is made (UTC days decide "today"). */
  now?: Date;
}

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDay = (date: Date) => `${WEEKDAY[date.getUTCDay()]} ${date.getUTCDate()} ${MONTH[date.getUTCMonth()]}`;

/** The next Monday (today when it is Monday and the report was not sent yet). */
function nextMonday(now: Date, sentToday: boolean): Date {
  const day = now.getUTCDay();
  const add = day === 1 && !sentToday ? 0 : (8 - day) % 7 || 7;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add));
}

function memberResults(input: TeamInput, agents: string[]) {
  const sum = { created: 0, published: 0, visits: 0, signups: 0, emails: 0 };
  for (const agent of agents) {
    const item = input.results[agent];
    if (!item) continue;
    sum.created += item.created;
    sum.published += item.published;
    sum.visits += item.visits;
    sum.signups += item.signups;
    sum.emails += item.emailsSent;
  }
  return sum;
}

function lastOutcome(input: TeamInput, kinds: AutopilotTaskKind[]): { note: string; at: string } | null {
  for (const run of input.runs) {
    const outcome = run.tasks.find((task) => kinds.includes(task.kind) && task.status !== "skipped");
    if (outcome) return { note: outcome.note, at: run.createdAt };
  }
  return null;
}

/** What a member did in today's run, if anything. */
function doneToday(input: TeamInput, kinds: AutopilotTaskKind[], run: TeamInput["runs"][number] | null): string | null {
  const task = run?.tasks.find((item) => kinds.includes(item.kind) && (item.status === "done" || item.status === "waiting"));
  return task ? task.note : null;
}

/** One card per team member for the dashboard. */
export function buildTeamView(input: TeamInput): MemberView[] {
  const { config } = input;
  const offAll = !config.enabled ? "Autopilot is off." : config.hold ? "Everything is stopped (the stop switch is on)." : null;
  const now = input.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const todaysRun = input.runs.find((run) => run.createdAt.slice(0, 10) === today && run.status === "done") ?? null;
  const nextRun = todaysRun ? "tomorrow's run" : "today's run";
  return TEAM.map((member): MemberView => {
    const planned = input.plan.tasks.filter((task) => member.kinds.includes(task.kind));
    const skipped = input.plan.skipped.filter((task) => member.kinds.includes(task.kind));
    const fix = Array.from(new Set(skipped.filter((task) => task.blocker).map((task) => task.reason)));
    const last = lastOutcome(input, member.kinds);
    const failedLast = input.runs[0]?.tasks.some((task) => member.kinds.includes(task.kind) && task.status === "failed") ?? false;
    let when = `Checked ${input.schedule.autopilot}`;
    let state: MemberState;
    let status: string;
    let agents: string[] = [];

    if (member.id === "seo_writer") {
      when = config.seoPages ? `${input.schedule.seoPages}, at most ${config.seoPagesPerWeek} a week` : input.schedule.seoPages;
      agents = ["seo"];
      const lastDone = input.seoPages.lastPublishedAt ? { note: "Published a new guide.", at: input.seoPages.lastPublishedAt } : null;
      if (offAll) return { ...member, when, state: "off", status: offAll, last: lastDone, fix: [], results: memberResults(input, []) };
      if (!config.seoPages) return { ...member, when, state: "off", status: "New guides are off.", last: lastDone, fix: [], results: memberResults(input, []) };
      if (input.seoPages.lastFailed) {
        const inARow = input.seoPages.failedInARow ?? 1;
        const what = input.seoPages.lastFailedTopic ? `The guide for ${input.seoPages.lastFailedTopic}` : "The last guide";
        // One failed guide is the checks doing their job: nothing wrong went live, and the next run tries another service.
        // It ran today but published nothing: say so, not "not due today".
        if (inARow < 3 && input.seoPages.lastFailedAt?.slice(0, 10) === today) return { ...member, when, state: "tried", status: `Ran today. ${what} did not pass its checks, so it was not published: ${input.seoPages.lastFailed} Next try: tomorrow (${input.schedule.seoPages}), with another service; this one is tried again in 14 days.`, last: lastDone, fix: [], results: memberResults(input, []) };
        if (inARow < 3) return { ...member, when, state: input.seoPages.notDue ? "waiting" : "due", status: `${what} did not pass its checks, so it was not published: ${input.seoPages.lastFailed} The next run tries another service; this one is tried again in 14 days.`, last: lastDone, fix: [], results: memberResults(input, []) };
        return { ...member, when, state: "problem", status: `The last ${inARow} guides did not pass their checks, the latest: ${input.seoPages.lastFailed} Check the GEMINI_API_KEY and the services under Marketing > Autopilot.`, last: lastDone, fix: [], results: memberResults(input, []) };
      }
      if (input.seoPages.lastPublishedAt?.slice(0, 10) === today) return { ...member, when, state: "done", status: "Published a new guide today.", last: lastDone, fix: [], results: memberResults(input, []) };
      return { ...member, when, state: input.seoPages.notDue ? "waiting" : "due", status: input.seoPages.notDue ?? `Writes the next guide on the next run of its own workflow (${input.schedule.seoPages}). It is published only when the checks pass; nothing comes to Approvals.`, last: lastDone, fix: [], results: memberResults(input, []) };
    }
    if (member.id === "analyst") {
      when = `Mondays (${input.schedule.agents})`;
      const lastDone = input.weeklyReport.lastSentAt ? { note: "Sent the weekly report.", at: input.weeklyReport.lastSentAt } : null;
      if (!input.weeklyReport.enabled) return { ...member, when, state: "off", status: "The weekly report is off.", last: lastDone, fix: [], results: memberResults(input, []) };
      if (!input.weeklyReport.emailReady) return { ...member, when, state: "blocked", status: "It counts results, but cannot email the report.", last: lastDone, fix: ["Set the RESEND_API_KEY secret in Supabase."], results: memberResults(input, []) };
      const sentToday = input.weeklyReport.lastSentAt?.slice(0, 10) === today;
      if (sentToday) return { ...member, when, state: "done", status: "Emailed the weekly report today.", last: lastDone, fix: [], results: memberResults(input, []) };
      const failed = input.weeklyReport.lastFailed;
      if (failed) {
        const fix = /domain is not verified/i.test(failed.error)
          ? ["Set the Supabase secret MARKETING_EMAIL_FROM to an address on a domain Resend shows as Verified, for example Subveris <hello@subveris.com>.", "Then press \"Send a test to me\" under Results to check it."]
          : ["Read the reason above, fix it, then press \"Send a test to me\" under Results to check it."];
        return { ...member, when, state: "problem", status: `The last weekly report could not be sent: ${failed.error} The next one goes out ${shortDay(nextMonday(now, true))}.`, last: lastDone, fix, results: memberResults(input, []) };
      }
      return { ...member, when, state: "waiting", status: `Counts visits and sign-ups as they come in. Next weekly report by email: ${shortDay(nextMonday(now, false))}. It only reads; nothing comes to Approvals.`, last: lastDone, fix: [], results: memberResults(input, []) };
    }

    if ((member.id === "research" || member.id === "conversion") && !input.goal?.on) {
      return { ...member, when: member.id === "research" ? "Once a week, in goal mode" : "Every day, in goal mode", state: "off", status: "Goal mode is off. Turn it on under Team > Goal.", last, fix: [], results: memberResults(input, []) };
    }
    if (member.id === "research") when = "Once a week";
    if (member.id === "conversion") when = "Every day, once per user";

    if (member.id === "social") agents = ["social", "content"];
    if (member.id === "reels") agents = [];
    if (member.id === "newsletter") agents = [];
    if (member.id === "creators") agents = ["influencer"];
    if (member.id === "seo_analyst") agents = ["seo"];
    if (member.id === "creators") when = `Search ${input.schedule.agents}; messages and replies every day`;
    if (member.id === "newsletter") when = `Every ${config.newsletterEveryDays} days`;
    if (member.id === "social") when = `${config.postsPerWeek} ${config.postsPerWeek === 1 ? "post" : "posts"} a week, in the morning run`;
    if (member.id === "reels") when = `${config.reelsPerWeek} ${config.reelsPerWeek === 1 ? "reel" : "reels"} a week`;
    if (member.id === "seo_analyst" || member.id === "ai_visibility") when = "Once a week";

    if (offAll) {
      state = "off";
      status = offAll;
    } else if (failedLast) {
      state = "problem";
      status = `Its task failed on the last run (the reason is under "Last"). It tries again on ${todaysRun ? "tomorrow's run" : "today's run"} (${input.schedule.autopilot}), or right away when you press "Run today's work now".`;
    } else if (doneToday(input, member.kinds, todaysRun)) {
      state = "done";
      status = doneToday(input, member.kinds, todaysRun)!;
    } else if (planned.length) {
      state = "due";
      status = `Has work in ${nextRun} (${input.schedule.autopilot}): ${planned.map((task) => task.reason).join(" ")}`;
    } else if (fix.length) {
      state = "blocked";
      status = fix[0];
    } else if (skipped.length) {
      const offReasons = skipped.filter((task) => /\boff\b|Manual|set to 0/i.test(task.reason));
      state = offReasons.length === skipped.length ? "off" : "waiting";
      status = skipped[0].reason;
    } else {
      state = "waiting";
      status = "Nothing is due today.";
    }
    return { ...member, when, state, status, last, fix, results: memberResults(input, agents) };
  });
}

export interface ReadinessItem {
  label: string;
  ok: boolean;
  /** What to do when it is not ok. */
  fix: string;
  /** False when the rest still runs without it. */
  required: boolean;
}

/** What has to be in place to leave everything to the team. */
export function readiness(input: {
  ai: boolean;
  email: boolean;
  unsubscribe: boolean;
  sender: boolean;
  social: SocialChannel[];
  reels: ReelChannel[];
  speech: boolean;
  searchConsole: boolean;
  youtube: boolean;
  instagram?: boolean;
  creatorTopics: number;
  replyTo: boolean;
}): ReadinessItem[] {
  return [
    { label: "AI writing (Gemini)", ok: input.ai, fix: "Set the GEMINI_API_KEY secret in Supabase. Without it no agent can write.", required: true },
    { label: "Email sending (Resend)", ok: input.email && input.unsubscribe && input.sender, fix: "Set RESEND_API_KEY, UNSUBSCRIBE_TOKEN_SECRET and MARKETING_SENDER_ADDRESS in Supabase. Needed for the daily email to you, the newsletter and creator emails.", required: true },
    { label: "At least one social account connected", ok: input.social.length > 0, fix: "Connect LinkedIn, a Facebook Page or X under Integrations. Without one, posts wait for you to post them by hand.", required: true },
    { label: "Google Search Console", ok: input.searchConsole, fix: "Connect Google with Search Console access (Integrations), so topics follow what people search for.", required: false },
    { label: "YouTube (creator search)", ok: input.youtube && input.creatorTopics > 0, fix: input.youtube ? "Add creator search topics (Agents tab)." : "Connect Google with YouTube access (Integrations), and add creator search topics.", required: false },
    { label: "Instagram (creator search)", ok: Boolean(input.instagram) && input.creatorTopics > 0, fix: input.instagram ? "Add creator search topics (Agents tab)." : "Connect Instagram (Integrations) with a business or creator account. The creator search then also finds Instagram creators through Google Search.", required: false },
    { label: "Replies from creators reach the AI", ok: input.replyTo, fix: "Set MARKETING_REPLY_TO to your Resend receiving address and turn on the email.received webhook event.", required: false },
    { label: "Reels (voice and video)", ok: input.speech && input.reels.length > 0, fix: input.speech ? "Connect a reel channel (Instagram, Facebook or YouTube) under Integrations." : "Reels need Gemini speech and Supabase storage.", required: false },
  ];
}

/** What the team cannot do, even when it runs by itself (platform rules, or kept for the founder on purpose). */
export const ALWAYS_WITH_YOU = [
  "TikTok: TikTok only lets the account owner press Post. The slides go to your TikTok inbox.",
  "Creators without a public business email are never contacted by the AI.",
  "Anything about money, contracts or payments in a creator reply goes to you.",
  "Changes to existing pages (SEO suggestions) are listed for you; new guides are published by themselves.",
];


// ---------------------------------------------------------------------------
// Creator emails to check: one email to the founder with each draft and its buttons.
// ---------------------------------------------------------------------------

export interface CreatorEmailToCheck {
  creator: string;
  platform: string | null;
  handle: string | null;
  audience: number | null;
  to: string;
  followUp: boolean;
  subject: string;
  text: string;
  /** Opens the page that shows the draft; the send happens only after a tap there (link scanners only open links). */
  sendUrl: string;
  skipUrl: string;
}

function audienceText(item: CreatorEmailToCheck): string {
  const where = item.platform === "instagram" ? "Instagram" : item.platform === "youtube" ? "YouTube" : item.platform ?? "";
  const size = item.audience ? `${item.audience.toLocaleString("en-US")} ${item.platform === "youtube" ? "subscribers" : "followers"}` : "";
  return [where && item.handle ? `${where} ${item.handle}` : where || item.handle || "", size].filter(Boolean).join(", ");
}

export function buildCreatorApprovalEmail(items: CreatorEmailToCheck[], appOrigin: string): { subject: string; text: string; html: string } {
  const count = items.length;
  const subject = count === 1 ? `Check 1 email to ${items[0].creator} before it goes out` : `Check ${count} emails to creators before they go out`;
  const approvals = `${appOrigin.replace(/\/+$/, "")}/marketing?tab=approvals`;
  const text = [
    `The marketing team wrote ${count === 1 ? "an email" : `${count} emails`} to creators. Nothing is sent until you press Send.`,
    "",
    ...items.flatMap((item, index) => [
      `${index + 1}. ${item.followUp ? "Follow-up to" : "First email to"} ${item.creator}${audienceText(item) ? ` (${audienceText(item)})` : ""}`,
      `To: ${item.to}`,
      `Subject: ${item.subject}`,
      "",
      item.text,
      "",
      `Send this email: ${item.sendUrl}`,
      `Don't send: ${item.skipUrl}`,
      "",
      "----------",
      "",
    ]),
    `Want to change the text first? Edit it under Approvals: ${approvals}`,
    "The links work for 7 days. An email you edit needs to be approved in Approvals.",
  ].join("\n");
  const button = (href: string, label: string, color: string) => `<a href="${escapeHtml(href)}" style="display:inline-block;padding:10px 16px;margin:0 8px 0 0;border-radius:6px;background:${color};color:#fff;text-decoration:none;font-weight:600;font-size:14px">${label}</a>`;
  const blocks = items.map((item, index) => `<div style="margin:0 0 20px;padding:16px;border:1px solid #e5e7eb;border-radius:8px;background:#fff">
<p style="margin:0 0 4px;font-size:15px;font-weight:600">${index + 1}. ${item.followUp ? "Follow-up to" : "First email to"} ${escapeHtml(item.creator)}</p>
${audienceText(item) ? `<p style="margin:0 0 12px;font-size:13px;color:#6b7280">${escapeHtml(audienceText(item))}</p>` : ""}
<p style="margin:0 0 4px;font-size:13px"><strong>To:</strong> ${escapeHtml(item.to)}</p>
<p style="margin:0 0 12px;font-size:13px"><strong>Subject:</strong> ${escapeHtml(item.subject)}</p>
<div style="margin:0 0 16px;padding:12px;border-left:3px solid #d1d5db;background:#f9fafb;font-size:14px;line-height:1.6;white-space:pre-wrap">${escapeHtml(item.text)}</div>
${button(item.sendUrl, "Send this email", "#15803d")}${button(item.skipUrl, "Don't send", "#6b7280")}
</div>`).join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827">
<div style="max-width:640px;margin:0 auto">
<p style="margin:0 0 20px;font-size:14px;line-height:1.6">The marketing team wrote ${count === 1 ? "an email" : `${count} emails`} to creators. <strong>Nothing is sent until you press Send.</strong></p>
${blocks}
<p style="margin:0;font-size:13px;line-height:1.6;color:#6b7280">Want to change the text first? Edit it under <a href="${escapeHtml(approvals)}" style="color:#2563eb">Approvals</a>. The buttons work for 7 days.</p>
</div></body></html>`;
  return { subject, text, html };
}
