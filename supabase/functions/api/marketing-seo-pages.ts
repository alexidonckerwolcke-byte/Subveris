// Marketing: new SEO pages and the AI visibility check (GEO).
//
// New pages: a GitHub Actions workflow asks /marketing/jobs/seo-pages/next for a
// page. The server picks a subscription that has no cancellation guide yet,
// asks Gemini with Google Search grounding to write one in the CancelGuide
// shape, and checks it strictly: every field, no prices, no links in the text,
// and at least one source on the service's own website that Google Search
// really returned. The workflow then adds the page to the site, runs the type
// check, the tests and the build (with the SEO audit), and only commits when all
// of them pass. At most two pages a week.
//
// AI visibility: once a week Gemini with Google Search answers a few questions
// people ask about subscriptions, and we record whether subveris.com is among
// the sources. This measures Google's AI answers only, not ChatGPT or others.
//
// Pure functions only (fetch is passed in), so all of it is unit tested.

import type { FetchLike } from "./marketing-connections.ts";

export const SEO_PAGE_LIMITS = {
  perWeek: { min: 1, max: 2, default: 2 },
  /** Days between two new pages, so two pages never land on one day. */
  minDaysBetween: 3,
  /** A page handed to the workflow that never reported back counts as failed after this. */
  staleReadyHours: 3,
  /** A topic that failed is tried again after this many days. */
  retryFailedDays: 14,
  pageTopics: { max: 30, maxLength: 60 },
};

export const VISIBILITY_LIMITS = {
  questions: { max: 8, maxLength: 200 },
  /** Questions asked per weekly check (each one is an AI call with a Google search). */
  perCheck: 5,
  everyDays: 7,
};

export const DEFAULT_VISIBILITY_QUESTIONS = [
  "What is the best app to track all my subscriptions?",
  "How can I find subscriptions I forgot about?",
  "How do I see which subscriptions I am not using anymore?",
  "Is there a subscription tracker for families?",
  "How do I get reminded before a subscription renews?",
];

/**
 * Subscriptions people often want to cancel. The site has guides for some of
 * them already; those are skipped by their path.
 */
export const SERVICE_CANDIDATES = [
  "Paramount+", "Peacock", "Hulu", "Crunchyroll", "Apple TV+", "Apple Music", "Apple One",
  "Amazon Music Unlimited", "Kindle Unlimited", "Google One", "YouTube TV", "Dropbox", "Evernote",
  "Grammarly", "Headspace", "Calm", "Strava", "Peloton", "Fitbit Premium", "MyFitnessPal", "Noom",
  "Bumble", "Hinge", "Match.com", "Everand", "Storytel", "BookBeat", "Deezer", "Tidal",
  "SoundCloud Go", "Discord Nitro", "Nintendo Switch Online", "EA Play", "Ubisoft+", "Patreon",
  "Medium", "The New York Times", "The Economist", "The Washington Post", "Wall Street Journal",
  "ExpressVPN", "Surfshark", "Proton", "1Password", "LastPass", "Dashlane", "Norton 360", "McAfee",
  "Babbel", "Rosetta Stone", "Coursera Plus", "Skillshare", "MasterClass", "Ancestry", "Factor",
  "Blue Apron", "Gousto", "Uber One", "DashPass", "Instacart+", "Deliveroo Plus", "Squarespace",
  "Wix", "Zoom", "Google Workspace", "Shutterstock", "Scribd", "DAZN", "Sky", "NOW", "Videoland",
  "Streamz", "Disney+ Hotstar", "Starz", "BritBox", "Mubi", "Twitch Turbo", "Xbox Cloud Gaming",
  "Planet Fitness", "Amazon Kids+", "Audible Plus", "Adobe Lightroom",
];

/** Sites that are never accepted as the service's own website. */
const NOT_OFFICIAL = [
  "reddit.com", "quora.com", "wikipedia.org", "wikihow.com", "medium.com", "youtube.com", "facebook.com",
  "x.com", "twitter.com", "tiktok.com", "pinterest.com", "instagram.com", "linkedin.com", "cnet.com",
  "tomsguide.com", "techradar.com", "businessinsider.com", "lifewire.com", "howtogeek.com",
  "makeuseof.com", "androidauthority.com", "theverge.com", "trustpilot.com", "justuseapp.com",
  "donotpay.com", "rocketmoney.com", "subveris.com",
];

/** A URL slug for a service name: "Paramount+" -> "paramount-plus", "Match.com" -> "match-com". */
export function serviceSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\+/g, " plus ")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
}

export function guidePathFor(name: string): string | null {
  const slug = serviceSlug(name);
  return slug.length >= 2 ? `/cancel-${slug}` : null;
}

/** "how to cancel paramount plus subscription" -> "paramount plus". Null when it is not a cancel search. */
export function serviceFromQuery(query: string): string | null {
  const text = query.toLowerCase().replace(/[?!.]/g, " ").replace(/\s+/g, " ").trim();
  const match = text.match(/^(?:how (?:do i |can i |to )?)?(?:cancel|unsubscribe from|unsubscribe|stop|end|quit)(?: my| a| the)? (.+?)(?: (?:subscription|membership|account|plan|free trial|trial|auto renew|auto-renew|renewal))?(?: (?:on|in|from|via|with) .+)?$/);
  if (!match) return null;
  const name = match[1].replace(/\b(subscription|membership|account|plan|trial)s?\b/g, "").trim();
  if (name.length < 2 || name.length > 40) return null;
  if (/\b(all|every|my|subscriptions?|apps?|iphone|android|paypal|google play|app store|bank|card)\b/.test(name)) return null;
  return name;
}

export interface PageTopicChoice {
  topic: string;
  path: string;
  source: "your list" | "search" | "built-in list";
}

/**
 * The next page to write: the admin's own list first, then services people
 * already search for, then the built-in list. Paths that exist on the site or
 * were written before (unless they failed long ago) are skipped.
 */
export function pickPageTopic(input: { queue: string[]; searchQueries: string[]; existingPaths: Iterable<string>; blockedPaths: Iterable<string> }): PageTopicChoice | null {
  const taken = new Set<string>([...input.existingPaths, ...input.blockedPaths].map((path) => path.toLowerCase()));
  const candidates: Array<{ topic: string; source: PageTopicChoice["source"] }> = [
    ...input.queue.map((topic) => ({ topic, source: "your list" as const })),
    ...input.searchQueries.map(serviceFromQuery).filter((name): name is string => Boolean(name)).map((topic) => ({ topic, source: "search" as const })),
    ...SERVICE_CANDIDATES.map((topic) => ({ topic, source: "built-in list" as const })),
  ];
  for (const candidate of candidates) {
    const path = guidePathFor(candidate.topic);
    if (!path || taken.has(path)) continue;
    return { topic: candidate.topic, path, source: candidate.source };
  }
  return null;
}

export function cleanPageTopics(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const topic = item.replace(/\s+/g, " ").trim().slice(0, SEO_PAGE_LIMITS.pageTopics.maxLength);
    const slug = serviceSlug(topic);
    if (slug.length < 2 || seen.has(slug)) continue;
    seen.add(slug);
    result.push(topic);
    if (result.length >= SEO_PAGE_LIMITS.pageTopics.max) break;
  }
  return result;
}

export function cleanQuestions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const question = item.replace(/\s+/g, " ").trim().slice(0, VISIBILITY_LIMITS.questions.maxLength);
    if (question.length < 8 || seen.has(question.toLowerCase())) continue;
    seen.add(question.toLowerCase());
    result.push(question);
    if (result.length >= VISIBILITY_LIMITS.questions.max) break;
  }
  return result;
}

// ---------------------------------------------------------------------------
// When a new page is due
// ---------------------------------------------------------------------------

export interface PageRowLite {
  status: string;
  created_at: string;
}

/** Null when a page may be written now, otherwise the reason it waits. */
export function pageNotDueReason(rows: PageRowLite[], perWeek: number, now: Date): string | null {
  if (rows.some((row) => row.status === "ready")) return "A new page is being published right now.";
  const counted = rows.filter((row) => ["ready", "published", "remove_requested", "removed"].includes(row.status));
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const thisWeek = counted.filter((row) => new Date(row.created_at).getTime() > weekAgo);
  if (thisWeek.length >= perWeek) {
    const oldest = Math.min(...thisWeek.map((row) => new Date(row.created_at).getTime()));
    return `${thisWeek.length === 1 ? "1 new page was" : `${thisWeek.length} new pages were`} made in the last 7 days (limit ${perWeek}). Next one from ${new Date(oldest + 7 * 86_400_000).toISOString().slice(0, 10)}.`;
  }
  const latest = Math.max(0, ...counted.map((row) => new Date(row.created_at).getTime()));
  if (latest && now.getTime() - latest < SEO_PAGE_LIMITS.minDaysBetween * 86_400_000) {
    return `The last new page was made less than ${SEO_PAGE_LIMITS.minDaysBetween} days ago.`;
  }
  const dayAgo = now.getTime() - 20 * 3_600_000;
  if (rows.some((row) => row.status === "failed" && new Date(row.created_at).getTime() > dayAgo)) {
    return "A page failed its checks today. The next try is tomorrow.";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Writing the page
// ---------------------------------------------------------------------------

export function buildGuidePrompt(topic: string, today: string): string {
  return [
    `Research how to cancel ${topic} today, using Google Search. Use the official help pages of ${topic} (and of Apple, Google Play or PayPal when they bill it) as the main sources.`,
    "Then write a cancellation guide for the website subveris.com (a subscription tracker) as ONE JSON object, with no text before or after it and no markdown fences.",
    "",
    "Rules:",
    "- English, plain and practical. Short sentences. No hype, no emojis, no exclamation marks.",
    "- Only steps the official sources support. If the steps differ by device or by who bills the user, make one method per way.",
    "- Never mention prices, amounts or currencies (they change and differ by country).",
    "- No links, URLs, HTML or markdown inside the text fields; links go only in sources.",
    "- Do not invent phone numbers, email addresses or menu names that the sources do not show.",
    "- Do not claim Subveris can cancel anything: Subveris tracks subscriptions and reminds people before renewals.",
    `- Facts must be true on ${today}.`,
    "",
    "JSON shape (all fields required unless marked optional):",
    "{",
    `  "productName": "the service's name, e.g. ${topic}",`,
    '  "officialDomain": "the service\'s own website domain, e.g. example.com",',
    '  "badge": "2 to 4 words, e.g. Streaming guide",',
    `  "title": "20 to 60 characters, includes the word Cancel and ${topic}",`,
    '  "description": "70 to 160 characters: what the reader learns",',
    '  "h1": "the page heading, includes the word Cancel",',
    '  "quickAnswer": "80 to 600 characters: the short answer, what to do first",',
    '  "warning": { "heading": "...", "text": "..." } (optional: one real pitfall, e.g. deleting the app does not cancel),',
    '  "findBiller": { "heading": "...", "paragraphs": ["..."], "points": ["..."] } (optional: how to see who bills you),',
    '  "methods": [ { "heading": "e.g. Cancel on the website", "intro": "optional", "steps": ["3 to 10 steps"], "note": "optional" } ] (1 to 5 methods),',
    '  "afterCancel": { "heading": "What happens after you cancel", "paragraphs": ["..."], "points": ["..."] },',
    '  "faqs": [ { "question": "ends with ?", "answer": "30 to 600 characters" } ] (3 to 6, each answer different),',
    '  "sources": [ { "label": "e.g. Paramount+ Help: Cancel your subscription", "url": "https://..." } ] (1 to 6, the exact pages you used, official ones first),',
    '  "cta": "40 to 300 characters: why tracking renewals in Subveris helps after this, no promises"',
    "}",
  ].join("\n");
}

/** The JSON object in a model answer (also when it is wrapped in a code fence). */
export function parseJsonObject(text: string | null | undefined): Record<string, unknown> | null {
  if (!text) return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export interface GuideSource { label: string; url: string }
export interface GuideSection { heading: string; paragraphs?: string[]; points?: string[] }
export interface GeneratedGuide {
  path: string;
  productName: string;
  badge: string;
  title: string;
  description: string;
  h1: string;
  quickAnswer: string;
  lastChecked: string;
  warning?: { heading: string; text: string };
  findBiller?: GuideSection;
  methods: Array<{ heading: string; intro?: string; steps: string[]; note?: string }>;
  afterCancel: GuideSection;
  faqs: Array<{ question: string; answer: string }>;
  sources: GuideSource[];
  cta: string;
}

const PRICE = /[$€£¥]\s?\d|\d\s?[$€£¥]|\b\d+(?:[.,]\d+)?\s?(?:usd|eur|gbp|dollars?|euros?|pounds?|cents?)\b|\bprice[sd]? (?:at|of|from) \d/i;
const BAD_TEXT = /<\/?[a-z][^>]*>|https?:\/\/|www\.|\]\(|\{|\}|\blorem\b|\bTODO\b|as an ai\b|language model|example\.com|\[(?:insert|your)/i;

function str(value: unknown, field: string, min: number, max: number, errors: string[]): string {
  if (typeof value !== "string") {
    errors.push(`${field} is missing`);
    return "";
  }
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length < min || text.length > max) errors.push(`${field} must be ${min} to ${max} characters (has ${text.length})`);
  if (BAD_TEXT.test(text)) errors.push(`${field} contains a link, code or placeholder text`);
  if (PRICE.test(text)) errors.push(`${field} mentions a price`);
  return text;
}

function strList(value: unknown, field: string, minItems: number, maxItems: number, min: number, max: number, errors: string[]): string[] {
  if (value === undefined && minItems === 0) return [];
  if (!Array.isArray(value)) {
    errors.push(`${field} must be a list`);
    return [];
  }
  if (value.length < minItems || value.length > maxItems) errors.push(`${field} must have ${minItems} to ${maxItems} items (has ${value.length})`);
  const items = value.slice(0, maxItems).map((item, index) => str(item, `${field}[${index + 1}]`, min, max, errors));
  if (new Set(items.map((item) => item.toLowerCase())).size !== items.length) errors.push(`${field} repeats an item`);
  return items;
}

function section(value: unknown, field: string, errors: string[], required: boolean): GuideSection | undefined {
  if (value === undefined || value === null) {
    if (required) errors.push(`${field} is missing`);
    return undefined;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    errors.push(`${field} must be an object`);
    return undefined;
  }
  const raw = value as Record<string, unknown>;
  const result: GuideSection = { heading: str(raw.heading, `${field}.heading`, 3, 80, errors) };
  const paragraphs = strList(raw.paragraphs, `${field}.paragraphs`, 0, 4, 20, 600, errors);
  const points = strList(raw.points, `${field}.points`, 0, 8, 5, 300, errors);
  if (!paragraphs.length && !points.length) errors.push(`${field} needs paragraphs or points`);
  if (paragraphs.length) result.paragraphs = paragraphs;
  if (points.length) result.points = points;
  return result;
}

function words(guide: GeneratedGuide): number {
  const parts = [
    guide.quickAnswer, guide.warning?.text ?? "",
    ...(guide.findBiller?.paragraphs ?? []), ...(guide.findBiller?.points ?? []),
    ...guide.methods.flatMap((method) => [method.intro ?? "", ...method.steps, method.note ?? ""]),
    ...(guide.afterCancel.paragraphs ?? []), ...(guide.afterCancel.points ?? []),
    ...guide.faqs.flatMap((faq) => [faq.question, faq.answer]),
  ];
  return parts.join(" ").split(/\s+/).filter(Boolean).length;
}

function headingId(heading: string) {
  return heading.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/**
 * Checks a guide the AI wrote and returns it in the exact CancelGuide shape.
 * Sources are checked separately (verifySources) and passed in.
 */
export function validateGuide(raw: Record<string, unknown> | null, input: { path: string; topic: string; today: string; sources: GuideSource[] }): { ok: true; guide: GeneratedGuide } | { ok: false; errors: string[] } {
  if (!raw) return { ok: false, errors: ["The AI did not return a JSON object"] };
  const errors: string[] = [];
  const productName = str(raw.productName, "productName", 2, 60, errors);
  const topicWords = serviceSlug(input.topic).split("-").filter((word) => word.length > 1 && word !== "plus");
  const productSlug = serviceSlug(productName);
  if (topicWords.length && !topicWords.some((word) => productSlug.includes(word))) errors.push(`productName "${productName}" is not ${input.topic}`);
  const title = str(raw.title, "title", 20, 60, errors);
  if (!/cancel/i.test(title)) errors.push("title must include the word Cancel");
  const h1 = str(raw.h1, "h1", 10, 90, errors);
  if (!/cancel/i.test(h1)) errors.push("h1 must include the word Cancel");
  const guide: GeneratedGuide = {
    path: input.path,
    productName,
    badge: str(raw.badge, "badge", 3, 40, errors),
    title,
    description: str(raw.description, "description", 70, 160, errors),
    h1,
    quickAnswer: str(raw.quickAnswer, "quickAnswer", 80, 600, errors),
    lastChecked: input.today,
    methods: [],
    afterCancel: { heading: "" },
    faqs: [],
    sources: input.sources,
    cta: str(raw.cta, "cta", 40, 300, errors),
  };
  if (raw.warning !== undefined && raw.warning !== null) {
    const warning = raw.warning as Record<string, unknown>;
    if (typeof warning !== "object" || Array.isArray(warning)) errors.push("warning must be an object");
    else guide.warning = { heading: str(warning.heading, "warning.heading", 3, 80, errors), text: str(warning.text, "warning.text", 20, 500, errors) };
  }
  const findBiller = section(raw.findBiller, "findBiller", errors, false);
  if (findBiller) guide.findBiller = findBiller;
  if (!Array.isArray(raw.methods) || raw.methods.length < 1 || raw.methods.length > 5) {
    errors.push("methods must have 1 to 5 items");
  } else {
    guide.methods = raw.methods.map((item, index) => {
      const method = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const result: GeneratedGuide["methods"][number] = {
        heading: str(method.heading, `methods[${index + 1}].heading`, 3, 80, errors),
        steps: strList(method.steps, `methods[${index + 1}].steps`, 2, 10, 8, 300, errors),
      };
      if (method.intro !== undefined && method.intro !== null && method.intro !== "") result.intro = str(method.intro, `methods[${index + 1}].intro`, 10, 500, errors);
      if (method.note !== undefined && method.note !== null && method.note !== "") result.note = str(method.note, `methods[${index + 1}].note`, 10, 500, errors);
      return result;
    });
  }
  guide.afterCancel = section(raw.afterCancel, "afterCancel", errors, true) ?? { heading: "" };
  if (!Array.isArray(raw.faqs) || raw.faqs.length < 3 || raw.faqs.length > 6) {
    errors.push("faqs must have 3 to 6 items");
  } else {
    guide.faqs = raw.faqs.map((item, index) => {
      const faq = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const question = str(faq.question, `faqs[${index + 1}].question`, 10, 150, errors);
      if (question && !question.endsWith("?")) errors.push(`faqs[${index + 1}].question must end with ?`);
      return { question, answer: str(faq.answer, `faqs[${index + 1}].answer`, 30, 600, errors) };
    });
    if (new Set(guide.faqs.map((faq) => faq.question.toLowerCase())).size !== guide.faqs.length) errors.push("faqs repeat a question");
    if (new Set(guide.faqs.map((faq) => faq.answer.toLowerCase())).size !== guide.faqs.length) errors.push("faqs repeat an answer");
  }
  // Section headings become anchors; two equal ones would break the page's table of contents.
  const headings = [guide.findBiller?.heading, ...guide.methods.map((method) => method.heading), guide.afterCancel.heading].filter((item): item is string => Boolean(item)).map(headingId);
  if (new Set(headings).size !== headings.length) errors.push("Two sections have the same heading");
  if (headings.includes("faq")) errors.push("A section may not be called FAQ");
  if (!input.sources.length) errors.push("No source could be verified");
  if (!errors.length && words(guide) < 250) errors.push(`The guide is too short (${words(guide)} words, at least 250)`);
  return errors.length ? { ok: false, errors: Array.from(new Set(errors)).slice(0, 15) } : { ok: true, guide };
}

// ---------------------------------------------------------------------------
// Sources: only pages Google Search really returned, or that load.
// ---------------------------------------------------------------------------

export interface GroundingChunk { uri?: string | null; title?: string | null }

export interface ResearchResult {
  text: string | null;
  chunks: GroundingChunk[];
  queries: string[];
  inputTokens?: number | null;
  outputTokens?: number | null;
  model?: string | null;
}

export function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function onDomain(host: string, domain: string) {
  return host === domain || host.endsWith(`.${domain}`);
}

export function normalizeUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    parsed.hash = "";
    for (const key of [...parsed.searchParams.keys()]) if (/^utm_|^hl$|^ref$/i.test(key)) parsed.searchParams.delete(key);
    return `${parsed.hostname.toLowerCase().replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
  } catch {
    return null;
  }
}

const REDIRECT_HOSTS = ["vertexaisearch.cloud.google.com"];

/**
 * The real addresses behind the grounding links. The Gemini API returns
 * redirect links; the Location header of each one is the page Google found.
 */
export async function resolveGroundingUrls(chunks: GroundingChunk[], fetchFn: FetchLike, max = 12): Promise<string[]> {
  const resolved = await Promise.all(chunks.slice(0, max).map(async (chunk): Promise<string | null> => {
    const uri = typeof chunk.uri === "string" ? chunk.uri : "";
    const host = hostOf(uri);
    if (!host) return null;
    if (!REDIRECT_HOSTS.includes(host)) return uri;
    try {
      const response = await fetchFn(uri, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(8000) });
      const location = response.headers.get("location");
      return location && hostOf(location) ? location : null;
    } catch {
      return null; // A link that does not resolve is left out.
    }
  }));
  return Array.from(new Set(resolved.filter((item): item is string => Boolean(item))));
}

/** Domains Google Search returned (the chunk titles are domains in the Gemini API). */
export function groundingDomains(chunks: GroundingChunk[], resolved: string[]): string[] {
  const domains = new Set<string>();
  for (const url of resolved) {
    const host = hostOf(url);
    if (host) domains.add(host);
  }
  for (const chunk of chunks) {
    const title = typeof chunk.title === "string" ? chunk.title.trim().toLowerCase().replace(/^www\./, "") : "";
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(title)) domains.add(title);
  }
  return Array.from(domains);
}

async function pageLoads(url: string, fetchFn: FetchLike): Promise<boolean> {
  try {
    const response = await fetchFn(url, { method: "GET", redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (compatible; SubverisLinkCheck/1.0; +https://subveris.com)" }, signal: AbortSignal.timeout(8000) });
    return response.status >= 200 && response.status < 300;
  } catch {
    return false;
  }
}

/**
 * Keeps a source only when Google Search returned that exact page, or when the
 * page loads. At least one kept source must be on the service's own website,
 * and that website must be among the domains Google Search returned.
 */
export async function verifySources(raw: unknown, officialDomainRaw: unknown, grounded: { urls: string[]; domains: string[] }, fetchFn: FetchLike): Promise<{ sources: GuideSource[]; officialDomain: string | null; errors: string[] }> {
  const errors: string[] = [];
  const officialDomain = typeof officialDomainRaw === "string" ? officialDomainRaw.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "") : "";
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(officialDomain)) errors.push("officialDomain is missing");
  else if (NOT_OFFICIAL.some((domain) => onDomain(officialDomain, domain))) errors.push(`${officialDomain} is not the service's own website`);
  else if (!grounded.domains.some((domain) => onDomain(domain, officialDomain))) errors.push(`Google Search did not return ${officialDomain}, so the steps cannot be checked against it`);
  if (!Array.isArray(raw)) return { sources: [], officialDomain: null, errors: [...errors, "sources must be a list"] };

  const groundedSet = new Set(grounded.urls.map(normalizeUrl).filter((item): item is string => Boolean(item)));
  const candidates: Array<GuideSource & { grounded: boolean }> = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const source = item as Record<string, unknown>;
    const url = typeof source.url === "string" ? source.url.trim() : "";
    const label = typeof source.label === "string" ? source.label.replace(/\s+/g, " ").trim() : "";
    const normalized = normalizeUrl(url);
    if (!normalized || !url.startsWith("https://") || seen.has(normalized)) continue;
    if (label.length < 5 || label.length > 120 || BAD_TEXT.test(label)) continue;
    const host = hostOf(url)!;
    if (host === "subveris.com" || REDIRECT_HOSTS.includes(host)) continue;
    seen.add(normalized);
    candidates.push({ label, url, grounded: groundedSet.has(normalized) });
  }
  // A page Google Search did not return must load now; otherwise it may be made up.
  const loads = await Promise.all(candidates.map((item) => (item.grounded ? Promise.resolve(true) : pageLoads(item.url, fetchFn))));
  const sources: GuideSource[] = candidates.filter((_, index) => loads[index]).slice(0, 6).map(({ label, url }) => ({ label, url }));
  if (!errors.length && !sources.some((source) => onDomain(hostOf(source.url)!, officialDomain))) {
    errors.push(`No source on ${officialDomain} could be verified`);
  }
  // Official pages first.
  sources.sort((a, b) => Number(onDomain(hostOf(b.url)!, officialDomain)) - Number(onDomain(hostOf(a.url)!, officialDomain)));
  return { sources, officialDomain: errors.length ? null : officialDomain, errors };
}

// ---------------------------------------------------------------------------
// AI visibility (GEO)
// ---------------------------------------------------------------------------

export function buildVisibilityPrompt(question: string): string {
  return [
    "Answer this question the way a helpful search assistant would, using Google Search.",
    "Name the specific apps, websites or tools you would recommend, if any.",
    "",
    question,
  ].join("\n");
}

export interface VisibilityResult {
  question: string;
  mentioned: boolean;
  cited: boolean;
  citedUrls: string[];
  otherDomains: string[];
}

/** Whether the answer names Subveris, and whether subveris.com is among its sources. */
export function analyzeVisibility(question: string, text: string | null, chunks: GroundingChunk[], resolved: string[], siteHost = "subveris.com"): VisibilityResult {
  const domains = groundingDomains(chunks, resolved);
  const citedUrls = resolved.filter((url) => {
    const host = hostOf(url);
    return host ? onDomain(host, siteHost) : false;
  }).slice(0, 5);
  const cited = citedUrls.length > 0 || domains.some((domain) => onDomain(domain, siteHost));
  return {
    question,
    mentioned: /\bsubveris\b/i.test(text ?? ""),
    cited,
    citedUrls,
    otherDomains: domains.filter((domain) => !onDomain(domain, siteHost)).slice(0, 8),
  };
}

// ---------------------------------------------------------------------------
// The publish workflow checks the page again before it goes into the repo.
// ---------------------------------------------------------------------------

export const GUIDE_PATH = /^\/cancel-[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Re-checks a guide as stored (from the API or from a file in the repo). */
export function checkStoredGuide(value: unknown): { ok: true; guide: GeneratedGuide } | { ok: false; errors: string[] } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, errors: ["The guide is not an object"] };
  const raw = value as Record<string, unknown>;
  const errors: string[] = [];
  const path = typeof raw.path === "string" ? raw.path : "";
  if (!GUIDE_PATH.test(path) || path.length > 70) errors.push("path must look like /cancel-service-name");
  const lastChecked = typeof raw.lastChecked === "string" ? raw.lastChecked : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lastChecked) || Number.isNaN(Date.parse(`${lastChecked}T00:00:00Z`))) errors.push("lastChecked must be a date (YYYY-MM-DD)");
  const sources: GuideSource[] = [];
  if (!Array.isArray(raw.sources) || raw.sources.length < 1 || raw.sources.length > 6) errors.push("sources must have 1 to 6 items");
  else {
    for (const item of raw.sources) {
      const source = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      const url = typeof source.url === "string" ? source.url : "";
      const label = typeof source.label === "string" ? source.label : "";
      if (!url.startsWith("https://") || !hostOf(url) || label.length < 5 || label.length > 120 || BAD_TEXT.test(label)) errors.push("A source has a bad label or link");
      else sources.push({ label, url });
    }
  }
  if (errors.length) return { ok: false, errors };
  const productName = typeof raw.productName === "string" ? raw.productName : "";
  const checked = validateGuide(raw, { path, topic: productName, today: lastChecked, sources });
  if (!checked.ok) return checked;
  // validateGuide collapses spaces and drops unknown fields; a stored guide must already be in that form.
  if (canonicalJson(checked.guide) !== canonicalJson(raw)) return { ok: false, errors: ["The guide has extra fields or untrimmed text"] };
  return checked;
}

/** JSON with sorted keys, to compare two objects whatever their key order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().filter((key) => (value as Record<string, unknown>)[key] !== undefined).map((key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
