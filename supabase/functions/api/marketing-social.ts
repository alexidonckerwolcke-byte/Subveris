// Marketing Stage 2: social channels Autopilot posts to (LinkedIn, Facebook Page,
// X, TikTok). Pure helpers, unit tested.
//
// TikTok takes no text-only posts. Autopilot sends a photo post: brand slides
// served from the site (client/public/marketing/tiktok) plus an AI caption, to
// the TikTok inbox. The account owner adds a sound and taps Post in the app.

export const SOCIAL_CHANNELS = ["linkedin", "facebook", "x", "tiktok"] as const;
export type SocialChannel = (typeof SOCIAL_CHANNELS)[number];

export const CHANNEL_LABELS: Record<SocialChannel, string> = { linkedin: "LinkedIn", facebook: "Facebook", x: "X", tiktok: "TikTok" };

export function isSocialChannel(value: unknown): value is SocialChannel {
  return typeof value === "string" && (SOCIAL_CHANNELS as readonly string[]).includes(value);
}

/** Channels in a fixed order, without duplicates or unknown names. Missing setting: LinkedIn only (what Autopilot did before). */
export function cleanChannels(value: unknown): SocialChannel[] {
  if (!Array.isArray(value)) return ["linkedin"];
  return SOCIAL_CHANNELS.filter((channel) => value.includes(channel));
}

/** Writing instructions per channel for Autopilot posts. */
export const CHANNEL_GUIDES: Record<SocialChannel, string> = {
  linkedin: "a LinkedIn post: 120-220 words, short paragraphs, first line that makes people stop, no more than 3 hashtags at the end",
  facebook: "a Facebook Page post: 60-120 words, friendly and plain, at most 2 hashtags",
  // Links cost more to post through the X API and are counted as 23 characters, so none.
  x: "a post for X: at most 240 characters in total, no links, at most one hashtag",
  tiktok: "a TikTok photo post caption: a first line that makes people stop, then 2-4 short lines, then 3-5 hashtags; at most 600 characters; it goes with slides about tracking subscriptions",
};

export const TIKTOK_SLIDE_LANGUAGES = ["en", "nl", "fr"] as const;
export const TIKTOK_SLIDE_PATH = "/marketing/tiktok";

/** Slide 1 is the cover, 6 the close. 2-5 are matched to the topic: 2 forgotten subscriptions, 3 cost per use, 4 value score, 5 what to cancel. */
const SLIDE_MATCHES: Array<{ slide: number; words: RegExp }> = [
  { slide: 2, words: /forg|twice|double|trial|free|hidden|vergeten|oubli|essai|proef/i },
  { slide: 3, words: /cost per use|\buse|usage|gebruik|utilis/i },
  { slide: 4, words: /worth|value|price|increase|renew|yearly|monthly|billing|waard|prijs|verleng|vaut|valeur|prix|renouvel/i },
  { slide: 5, words: /cancel|stop|save|saving|opzeg|bespar|résili|annul|économ/i },
];

function hash(text: string): number {
  let value = 0;
  for (const char of text) value = (value * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return value;
}

/** Four slide URLs for a TikTok photo post: cover, two topic slides, close. */
export function tiktokSlides(topic: string, language: string, origin: string): string[] {
  const lang = (TIKTOK_SLIDE_LANGUAGES as readonly string[]).includes(language) ? language : "en";
  const middle: number[] = [];
  for (const match of SLIDE_MATCHES) if (match.words.test(topic) && middle.length < 2) middle.push(match.slide);
  const rest = [2, 3, 4, 5].filter((slide) => !middle.includes(slide));
  let index = hash(topic.toLowerCase()) % rest.length;
  while (middle.length < 2) {
    middle.push(rest[index % rest.length]);
    rest.splice(index % rest.length, 1);
    index += 1;
  }
  const base = origin.replace(/\/$/, "");
  return [1, ...middle, 6].map((slide) => `${base}${TIKTOK_SLIDE_PATH}/${lang}-${slide}.jpg`);
}
