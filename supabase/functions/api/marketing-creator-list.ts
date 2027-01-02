/**
 * Creator lists from a creator database (Modash, Influencers.club, HypeAuditor...):
 * the rows of their CSV export, one general email with placeholders that is
 * filled in per creator, and the slow start that keeps the domain off spam lists.
 * Pure: no database, no network.
 */

export interface ListCreator {
  name: string;
  firstName: string | null;
  handle: string | null;
  platform: "instagram" | "tiktok" | "youtube" | "other";
  email: string | null;
  followers: number | null;
  topic: string | null;
  country: string | null;
  url: string | null;
}

export interface ListTemplate {
  subject: string;
  body: string;
}

export interface ListPace {
  /** Emails a day on the first day. */
  start: number;
  /** Added each day after that. */
  step: number;
  /** Never more than this a day. */
  max: number;
}

export const LIST_LIMITS = { rows: 5000, subject: 150, body: 4000, paceMax: 500 };

export const DEFAULT_LIST_PACE: ListPace = { start: 20, step: 10, max: 100 };

export const LIST_PLACEHOLDERS = ["first_name", "name", "handle", "platform", "followers", "topic", "commission", "apply_link"] as const;

/**
 * The general email. {placeholders} are filled in per creator; a line whose
 * placeholder has no value for that creator is dropped or reworded.
 */
export const DEFAULT_LIST_TEMPLATE: ListTemplate = {
  subject: "Subveris x {handle}",
  body: [
    "Hi {first_name},",
    "",
    "I'm the founder of Subveris, a small app that shows people every subscription they pay for (streaming, apps, AI tools) and which ones they barely use, so they know what to cancel.",
    "",
    "I came across your {platform} and your posts about {topic}, and I think your audience would get real value out of it.",
    "",
    "Would you be open to working together? Through the Subveris creator program you get your own code, your followers get a discount, and you earn {commission} of what the people you bring in pay. You can see how it works and apply here: {apply_link}",
    "",
    "If you'd rather do a paid post, reply with your rates and I'll get back to you.",
    "",
    "Thanks for reading,",
  ].join("\n"),
};

const HEADERS: Record<string, keyof ListCreator | "first" | "last"> = {
  name: "name", "full name": "name", full_name: "name", fullname: "name", "display name": "name", naam: "name", "creator name": "name", "influencer name": "name",
  "first name": "first", first_name: "first", firstname: "first", voornaam: "first",
  "last name": "last", last_name: "last", lastname: "last", achternaam: "last",
  username: "handle", handle: "handle", "user name": "handle", account: "handle", "instagram username": "handle", "instagram handle": "handle", "tiktok username": "handle", "youtube handle": "handle", "channel name": "handle",
  email: "email", "e-mail": "email", mail: "email", "email address": "email", "business email": "email", "contact email": "email", emails: "email", "public email": "email",
  followers: "followers", "followers count": "followers", followers_count: "followers", follower_count: "followers", subscribers: "followers", audience: "followers", volgers: "followers",
  topic: "topic", topics: "topic", niche: "topic", category: "topic", categories: "topic", interests: "topic", "main topic": "topic",
  country: "country", location: "country", land: "country",
  platform: "platform", network: "platform", "social network": "platform",
  url: "url", link: "url", "profile url": "url", profile: "url", "instagram url": "url", "tiktok url": "url", "youtube url": "url", "profile link": "url",
};

/** "48.2K", "1,2M", "48200" → a number; null when it is not one. */
export function parseFollowers(value: string | null | undefined): number | null {
  const text = String(value ?? "").trim().toLowerCase().replace(/\s/g, "");
  const match = /^(\d+(?:[.,]\d+)?)([km])?$/.exec(text.replace(/,(?=\d{3}\b)/g, ""));
  if (!match) return null;
  const number = Number(match[1].replace(",", "."));
  if (!Number.isFinite(number)) return null;
  return Math.round(number * (match[2] === "m" ? 1_000_000 : match[2] === "k" ? 1_000 : 1));
}

function platformOf(value: string, url: string | null): ListCreator["platform"] {
  const text = `${value} ${url ?? ""}`.toLowerCase();
  if (text.includes("tiktok")) return "tiktok";
  if (text.includes("youtube") || text.includes("youtu.be")) return "youtube";
  if (text.includes("instagram") || text.trim() === "ig") return "instagram";
  return value.trim() || url ? "other" : "instagram";
}

/** The account name from a profile link (instagram.com/name, tiktok.com/@name, youtube.com/@name). */
function handleFromUrl(url: string | null): string | null {
  if (!url) return null;
  const match = /(?:instagram\.com|tiktok\.com|youtube\.com)\/@?([A-Za-z0-9._-]{1,40})/i.exec(url);
  const name = match?.[1]?.toLowerCase() ?? null;
  return name && !["p", "reel", "reels", "channel", "c", "user", "watch"].includes(name) ? name : null;
}

/**
 * The first name to greet: the first word of a person's name, without emojis or
 * what follows "|" ("Lisa | Budget tips" → "Lisa"). Null when the name looks like a brand or a handle.
 */
/** Words that start account names but are not first names ("Budget Queen", "The Money Guy"). */
const NOT_FIRST_NAMES = new Set(["the", "budget", "money", "finance", "finances", "tips", "daily", "official", "team", "ai", "tech", "save", "saving", "savings", "frugal", "mr", "mrs", "miss", "dr", "your", "my", "real", "best", "smart", "simple", "debt", "rich", "wealth", "crypto", "coding", "code", "dev", "studio", "de", "het", "le", "la", "les"]);

export function firstNameOf(name: string | null | undefined): string | null {
  if (/^\s*@/.test(String(name ?? ""))) return null;
  const clean = String(name ?? "")
    .split(/[|•·–—(]/)[0]
    .replace(/[^\p{L}\p{M}' -]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const first = clean.split(" ")[0] ?? "";
  if (first.length < 2 || first.length > 20) return null;
  // All capitals (a brand or a shout) or no vowel: not a first name.
  if (first === first.toUpperCase()) return null;
  if (!/[aeiouyàáâäèéêëìíîïòóôöùúûü]/i.test(first)) return null;
  if (NOT_FIRST_NAMES.has(first.toLowerCase())) return null;
  return first.charAt(0).toUpperCase() + first.slice(1);
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;

/** The rows of a creator database export: the columns are recognised by their names. */
export function parseCreatorRows(rows: string[][]): { creators: ListCreator[]; errors: string[] } {
  if (rows.length < 2) return { creators: [], errors: ["The file needs a header row and at least one creator."] };
  const header = rows[0].map((cell) => HEADERS[cell.trim().toLowerCase().replace(/^\ufeff/, "")] ?? null);
  if (!header.some((key) => key === "handle" || key === "url" || key === "email")) {
    return { creators: [], errors: ["No column with the username, profile link or email was found. Name one of them username, profile url or email."] };
  }
  const errors: string[] = [];
  const body = rows.slice(1).filter((cells) => cells.some((cell) => cell.trim()));
  if (body.length > LIST_LIMITS.rows) errors.push(`Only the first ${LIST_LIMITS.rows} rows were read.`);
  const creators: ListCreator[] = [];
  body.slice(0, LIST_LIMITS.rows).forEach((cells, index) => {
    const cell: Record<string, string> = {};
    header.forEach((key, column) => {
      const value = String(cells[column] ?? "").trim();
      if (key && value && !cell[key]) cell[key] = value;
    });
    const url = /^https?:\/\//i.test(cell.url ?? "") ? cell.url.slice(0, 300) : null;
    const handle = (cell.handle ? cell.handle.replace(/^@/, "").toLowerCase() : handleFromUrl(url))?.slice(0, 60) ?? null;
    // An export can put several emails in one cell: the first one.
    const email = (cell.email ?? "").split(/[\s,;]+/).map((item) => item.trim().toLowerCase()).find((item) => EMAIL.test(item)) ?? null;
    const name = (cell.name ?? [cell.first, cell.last].filter(Boolean).join(" ")).slice(0, 200) || (handle ? `@${handle}` : email ?? "");
    if (!name) {
      errors.push(`Row ${index + 2}: no name, username or email.`);
      return;
    }
    creators.push({
      name,
      firstName: firstNameOf(cell.first ?? cell.name ?? null),
      handle,
      platform: platformOf(cell.platform ?? "", url),
      email,
      followers: parseFollowers(cell.followers),
      topic: cell.topic ? cell.topic.split(/[,;|/]/)[0].trim().slice(0, 60) || null : null,
      country: cell.country ? cell.country.slice(0, 60) : null,
      url,
    });
  });
  return { creators, errors };
}

const PLATFORM_NAMES: Record<ListCreator["platform"], string> = { instagram: "Instagram", tiktok: "TikTok", youtube: "YouTube channel", other: "profile" };

/**
 * The general email filled in for one creator. A placeholder without a value:
 * {first_name} becomes "there", {handle} the name, {topic} "money and apps",
 * {commission} "a share", {followers} drops out with the words around it.
 */
export function fillListTemplate(template: ListTemplate, creator: ListCreator, facts: { commissionPercent: number | null; applyUrl: string }): ListTemplate {
  const values: Record<(typeof LIST_PLACEHOLDERS)[number], string> = {
    first_name: creator.firstName ?? "there",
    name: creator.name,
    handle: creator.handle ? `@${creator.handle}` : creator.firstName ?? creator.name,
    platform: PLATFORM_NAMES[creator.platform],
    followers: creator.followers !== null ? creator.followers.toLocaleString("en") : "",
    topic: creator.topic ? creator.topic.toLowerCase() : "money and apps",
    commission: facts.commissionPercent !== null ? `${facts.commissionPercent}%` : "a share",
    apply_link: facts.applyUrl,
  };
  const fill = (text: string) =>
    text
      .replace(/\s*\(?\{followers\}\s*followers\)?/gi, creator.followers !== null ? ` (${values.followers} followers)` : "")
      .replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? values[key as keyof typeof values] : whole))
      .replace(/[ \t]+\n/g, "\n")
      .replace(/ {2,}/g, " ");
  return { subject: fill(template.subject).trim().slice(0, LIST_LIMITS.subject), body: fill(template.body).trim() };
}

/** Placeholders in a template that Subveris does not know. */
export function unknownPlaceholders(template: ListTemplate): string[] {
  const found = [...`${template.subject}\n${template.body}`.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
  return Array.from(new Set(found.filter((key) => !(LIST_PLACEHOLDERS as readonly string[]).includes(key))));
}

export function readListTemplate(raw: unknown): ListTemplate {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const subject = typeof value.subject === "string" && value.subject.trim() ? value.subject.trim().slice(0, LIST_LIMITS.subject) : DEFAULT_LIST_TEMPLATE.subject;
  const body = typeof value.body === "string" && value.body.trim() ? value.body.trim().slice(0, LIST_LIMITS.body) : DEFAULT_LIST_TEMPLATE.body;
  return { subject, body };
}

export function readListPace(raw: unknown): ListPace {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const int = (item: unknown, fallback: number, min: number) => (typeof item === "number" && Number.isInteger(item) && item >= min && item <= LIST_LIMITS.paceMax ? item : fallback);
  const pace = { start: int(value.start, DEFAULT_LIST_PACE.start, 1), step: int(value.step, DEFAULT_LIST_PACE.step, 0), max: int(value.max, DEFAULT_LIST_PACE.max, 1) };
  return { ...pace, start: Math.min(pace.start, pace.max) };
}

/** How many list emails a day may get, counting days from the first one. */
export function listEmailsForDay(pace: ListPace, daysSinceStart: number): number {
  return Math.min(pace.max, pace.start + pace.step * Math.max(0, Math.floor(daysSinceStart)));
}
