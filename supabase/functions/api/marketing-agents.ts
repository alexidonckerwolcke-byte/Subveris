// Marketing agents (Phase 3): the rules the SEO and influencer agents follow.
// Pure functions only; marketing.ts does the reading and writing. Unit tested with vitest.

import type { SearchQueryPageRow, SeoOpportunity, YouTubeChannelCandidate } from "./marketing-connections.ts";
import { findSeoOpportunities } from "./marketing-connections.ts";

/** How long an SEO suggestion blocks the same query and page from being suggested again. */
export const SEO_REPEAT_AFTER_DAYS = 90;
export const INFLUENCER_MAX_QUERIES = 5;

// ---------------------------------------------------------------------------
// SEO agent
// ---------------------------------------------------------------------------

export function seoKey(page: string, query: string): string {
  let path = page;
  try {
    const url = new URL(page);
    path = url.pathname.replace(/\/+$/, "") || "/";
  } catch {
    // keep as given
  }
  return `seo:${path}|${query.trim().toLowerCase()}`.slice(0, 500);
}

export type SeoSuggestion = SearchQueryPageRow & { kind: SeoOpportunity["kind"]; advice: string; key: string };

/** The best new suggestions: rules from findSeoOpportunities, minus ones already in the queue. */
export function pickSeoSuggestions(rows: SearchQueryPageRow[], existingKeys: Set<string>, limit: number): { picked: SeoSuggestion[]; found: number; alreadyQueued: number; limitReached: boolean } {
  const opportunities = findSeoOpportunities(rows).map((item) => ({ ...item, key: seoKey(item.page, item.query) }));
  // One suggestion per page per run: two queries for the same page are one rewrite.
  const seenPages = new Set<string>();
  const picked: SeoSuggestion[] = [];
  let alreadyQueued = 0;
  let limitReached = false;
  for (const item of opportunities) {
    if (existingKeys.has(item.key)) {
      alreadyQueued++;
      continue;
    }
    const pageKey = item.key.split("|")[0];
    if (seenPages.has(pageKey)) continue;
    if (picked.length >= limit) {
      // Another page was waiting: the limit, not a lack of work, stopped this run.
      limitReached = true;
      break;
    }
    seenPages.add(pageKey);
    picked.push(item);
  }
  return { picked, found: opportunities.length, alreadyQueued, limitReached };
}

/** Only our own pages are fetched, never an address from somewhere else. */
export function isOwnPage(page: string, appOrigin: string): boolean {
  try {
    const url = new URL(page);
    const own = new URL(appOrigin);
    const host = url.hostname.replace(/^www\./, "");
    return url.protocol === "https:" && (host === own.hostname.replace(/^www\./, "") || host === "subveris.com");
  } catch {
    return false;
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

export function extractPageMeta(html: string): { title: string | null; description: string | null; h1: string | null } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const description = html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i)?.[1]
    ?? html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i)?.[1];
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, "");
  const clean = (value: string | undefined) => (value ? decodeEntities(value).replace(/\s+/g, " ").trim().slice(0, 300) || null : null);
  return { title: clean(title), description: clean(description), h1: clean(h1) };
}

export function buildSeoPrompt(item: SeoSuggestion, current: { title: string | null; description: string | null; h1: string | null } | null): string {
  return [
    "You help improve one page of subveris.com, a subscription tracker for individuals and families made in Belgium.",
    "Facts you may use: tracks subscriptions without connecting a bank account; a browser extension finds subscriptions and measures use; cost per use, renewal reminders and cancel guides; free plan available.",
    "Do not invent numbers, prices, reviews or features. Write in the language of the search query.",
    `Search query people type in Google: "${item.query}"`,
    `Page that shows up for it: ${item.page}`,
    `Last 28 days: ${item.impressions} impressions, ${item.clicks} clicks, CTR ${(item.ctr * 100).toFixed(1)}%, average position ${item.position.toFixed(1)}.`,
    current?.title ? `Current title: ${current.title}` : "",
    current?.description ? `Current meta description: ${current.description}` : "",
    current?.h1 ? `Current H1: ${current.h1}` : "",
    item.kind === "improve_snippet"
      ? "The page already ranks in the top 3 but few people click: the title and description do not match what they look for."
      : "The page ranks on page 1-2 but not at the top: the page probably does not answer the query directly enough.",
    "Answer in exactly this format, nothing else:",
    "Title: <new title, at most 60 characters>",
    "Description: <new meta description, at most 155 characters>",
    "Add to the page:",
    "- <one concrete section or answer to add>",
    "- <a second one>",
  ].filter(Boolean).join("\n");
}

export function seoTaskBody(item: SeoSuggestion, aiText: string | null, current: { title: string | null; description: string | null } | null): string {
  const lines = [
    `Query: "${item.query}"`,
    `Page: ${item.page}`,
    `Last 28 days: ${item.impressions} impressions, ${item.clicks} clicks, CTR ${(item.ctr * 100).toFixed(1)}%, position ${item.position.toFixed(1)}`,
    "",
    item.advice,
  ];
  if (current?.title || current?.description) {
    lines.push("", "Now:");
    if (current.title) lines.push(`Title: ${current.title}`);
    if (current.description) lines.push(`Description: ${current.description}`);
  }
  if (aiText) lines.push("", "Suggested (AI draft, check before using):", aiText.trim());
  lines.push("", "When the page is changed and deployed, mark this item done. Search Console shows the effect after 2-4 weeks.");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Influencer agent
// ---------------------------------------------------------------------------

export interface InfluencerConfig {
  queries: string[];
  region: string | null;
  minSubscribers: number;
  maxSubscribers: number;
  /** Median views of their recent videos must reach this (YouTube). */
  minAvgViews: number;
  /** The language the creator speaks: "any" turns the check off. */
  language: CreatorLanguage;
  /** Where to look for creators. */
  platforms: CreatorPlatforms;
  /** Median likes of their recent posts must reach this (Instagram; hidden likes pass). */
  minAvgLikes: number;
}

export const CREATOR_PLATFORMS = ["both", "instagram", "youtube"] as const;
export type CreatorPlatforms = typeof CREATOR_PLATFORMS[number];

export const CREATOR_LANGUAGES = ["en", "nl", "fr", "de", "any"] as const;
export type CreatorLanguage = typeof CREATOR_LANGUAGES[number];

export const DEFAULT_INFLUENCER_CONFIG: InfluencerConfig = { queries: [], region: null, minSubscribers: 10_000, maxSubscribers: 1_000_000, minAvgViews: 5_000, language: "en", platforms: "both", minAvgLikes: 100 };

export function readInfluencerConfig(raw: unknown): InfluencerConfig {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const parsed = parseInfluencerConfig(value);
  return parsed.ok ? parsed.value : DEFAULT_INFLUENCER_CONFIG;
}

export function parseInfluencerConfig(body: Record<string, unknown>): { ok: true; value: InfluencerConfig } | { ok: false; error: string } {
  const source = Array.isArray(body.queries) ? body.queries : typeof body.queries === "string" ? body.queries.split(/\n|;/) : [];
  const queries = Array.from(new Set(source
    .map((item) => (typeof item === "string" ? item.replace(/\s+/g, " ").trim().slice(0, 100) : ""))
    .filter(Boolean)));
  if (queries.length > INFLUENCER_MAX_QUERIES) return { ok: false, error: `Use at most ${INFLUENCER_MAX_QUERIES} search topics (each one costs YouTube quota).` };
  const regionRaw = typeof body.region === "string" ? body.region.trim().toUpperCase() : "";
  if (regionRaw && !/^[A-Z]{2}$/.test(regionRaw)) return { ok: false, error: "Country must be a 2-letter code such as BE or NL." };
  const min = body.minSubscribers === undefined || body.minSubscribers === null || body.minSubscribers === "" ? DEFAULT_INFLUENCER_CONFIG.minSubscribers : Number(body.minSubscribers);
  const max = body.maxSubscribers === undefined || body.maxSubscribers === null || body.maxSubscribers === "" ? DEFAULT_INFLUENCER_CONFIG.maxSubscribers : Number(body.maxSubscribers);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 1 || max > 1_000_000_000 || min >= max) {
    return { ok: false, error: "Subscriber range must be two whole numbers, the minimum below the maximum." };
  }
  const views = body.minAvgViews === undefined || body.minAvgViews === null || body.minAvgViews === "" ? DEFAULT_INFLUENCER_CONFIG.minAvgViews : Number(body.minAvgViews);
  if (!Number.isInteger(views) || views < 0 || views > 100_000_000) return { ok: false, error: "Minimum views must be a whole number." };
  const language = body.language === undefined || body.language === null || body.language === "" ? DEFAULT_INFLUENCER_CONFIG.language : String(body.language).toLowerCase();
  if (!(CREATOR_LANGUAGES as readonly string[]).includes(language)) return { ok: false, error: "Language must be en, nl, fr, de or any." };
  const platforms = body.platforms === undefined || body.platforms === null || body.platforms === "" ? DEFAULT_INFLUENCER_CONFIG.platforms : String(body.platforms).toLowerCase();
  if (!(CREATOR_PLATFORMS as readonly string[]).includes(platforms)) return { ok: false, error: "Platforms must be both, instagram or youtube." };
  const likes = body.minAvgLikes === undefined || body.minAvgLikes === null || body.minAvgLikes === "" ? DEFAULT_INFLUENCER_CONFIG.minAvgLikes : Number(body.minAvgLikes);
  if (!Number.isInteger(likes) || likes < 0 || likes > 100_000_000) return { ok: false, error: "Minimum likes must be a whole number." };
  return { ok: true, value: { queries, region: regionRaw || null, minSubscribers: min, maxSubscribers: max, minAvgViews: views, language: language as CreatorLanguage, platforms: platforms as CreatorPlatforms, minAvgLikes: likes } };
}

export type ChannelCandidate = YouTubeChannelCandidate & { query: string };

/** New channels inside the subscriber range, best score first. Hidden subscriber counts are skipped. */
export function pickChannels<T extends ChannelCandidate>(
  candidates: T[],
  known: { channelIds: Set<string>; urls: Set<string> },
  config: InfluencerConfig,
  limit: number,
  score: (candidate: T) => number,
): { picked: Array<T & { score: number }>; outOfRange: number; known: number } {
  const seen = new Set<string>();
  let outOfRange = 0;
  let knownCount = 0;
  const fresh: Array<T & { score: number }> = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.channelId)) continue;
    seen.add(candidate.channelId);
    if (known.channelIds.has(candidate.channelId) || known.urls.has(candidate.url)) {
      knownCount++;
      continue;
    }
    if (candidate.subscribers === null || candidate.subscribers < config.minSubscribers || candidate.subscribers > config.maxSubscribers) {
      outOfRange++;
      continue;
    }
    fresh.push({ ...candidate, score: score(candidate) });
  }
  fresh.sort((a, b) => b.score - a.score || (b.subscribers ?? 0) - (a.subscribers ?? 0));
  return { picked: fresh.slice(0, Math.max(0, limit)), outOfRange, known: knownCount };
}

// ---------------------------------------------------------------------------
// Creator program invite (no AI: a fixed, honest text the admin can edit)
// ---------------------------------------------------------------------------

export function affiliateInviteText(lead: { name: string }, appOrigin: string): string {
  const firstName = String(lead.name).split(/\s+/)[0] || lead.name;
  const link = `${appOrigin.replace(/\/+$/, "")}/affiliate`;
  return [
    "Subject: Subveris creator program",
    "",
    `Hi ${firstName},`,
    "",
    "Thanks for getting back to me. As promised, here is how the Subveris creator program works: you get your own code, your audience gets a discount on a paid plan, and you earn a commission on the payments of people who sign up through you. The exact terms are on the page below.",
    "",
    `Apply here (it takes two minutes; create a free account first): ${link}`,
    "",
    "Once you have applied, I approve it and you see your code and results in your own dashboard.",
    "",
    "If it is not for you, no problem at all.",
  ].join("\n");
}
