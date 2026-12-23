// Learning from real results. Only what is measured counts: visits and
// sign-ups that arrive through the tagged links (utm_campaign =
// mkt-<agent>-<id>) in each post. Nothing is guessed. Topics that brought
// visits or sign-ups come back now and then; topics that brought nothing after
// several posts are rested. Pure functions, unit tested.

import { campaignFor } from "./marketing-reports.ts";

const DAY_MS = 86_400_000;

export const LEARNING = {
  /** A topic counts as a winner from this many visits (or any sign-up). */
  winnerMinVisits: 5,
  /** A winner comes back at most this often. */
  repeatAfterDays: 14,
  /** A topic is rested after this many posts with no visit and no sign-up. */
  loserMinPosts: 3,
  /** Topics used this recently are not picked again as a new topic. */
  freshWindow: 8,
  /** At most one winner in this many posts, so new topics keep being tried. */
  exploitEvery: 3,
};

// ---------------------------------------------------------------------------
// Results per post and per topic
// ---------------------------------------------------------------------------

export interface PostRecord {
  id: string;
  agent: string;
  platform: string | null;
  topic: string | null;
  createdAt: string;
  /** How the topic was chosen: "winner", "search", "new" or missing for older posts. */
  pick?: string | null;
}

export interface PostStat {
  id: string;
  agent: string;
  platform: string | null;
  topic: string | null;
  createdAt: string;
  visits: number;
  signups: number;
  /** Sign-ups from this post's link who pay now. */
  paid?: number;
}

export interface TopicStat {
  topic: string;
  posts: number;
  visits: number;
  signups: number;
  /** Sign-ups from these posts who pay now. */
  paid?: number;
  lastUsedAt: string;
  channels: string[];
}

/** A paying customer is the goal, a sign-up is a step towards it, a visit a smaller one. */
function score(item: { visits: number; signups: number; paid?: number }): number {
  return (item.paid ?? 0) * 100 + item.signups * 20 + item.visits;
}

/** Joins posts with the visits and sign-ups their links brought. */
export function postPerformance(posts: PostRecord[], visits: Array<{ campaign: string; visits: number }>, signups: Array<{ campaign: string }>, paid: Array<{ campaign: string }> = []): PostStat[] {
  const paidBy = new Map<string, number>();
  for (const row of paid) paidBy.set(row.campaign, (paidBy.get(row.campaign) ?? 0) + 1);
  const visitsBy = new Map<string, number>();
  for (const row of visits) visitsBy.set(row.campaign, (visitsBy.get(row.campaign) ?? 0) + (Number(row.visits) || 0));
  const signupsBy = new Map<string, number>();
  for (const row of signups) signupsBy.set(row.campaign, (signupsBy.get(row.campaign) ?? 0) + 1);
  return posts.map((post) => {
    const campaign = campaignFor(post.agent, post.id);
    return { id: post.id, agent: post.agent, platform: post.platform, topic: post.topic, createdAt: post.createdAt, visits: visitsBy.get(campaign) ?? 0, signups: signupsBy.get(campaign) ?? 0, paid: paidBy.get(campaign) ?? 0 };
  });
}

/** Results per topic, best first. */
export function topicPerformance(posts: PostStat[]): TopicStat[] {
  const byTopic = new Map<string, TopicStat>();
  for (const post of posts) {
    const topic = post.topic?.trim();
    if (!topic) continue;
    const key = topic.toLowerCase();
    const item = byTopic.get(key) ?? { topic, posts: 0, visits: 0, signups: 0, paid: 0, lastUsedAt: post.createdAt, channels: [] };
    item.posts++;
    item.visits += post.visits;
    item.signups += post.signups;
    item.paid = (item.paid ?? 0) + (post.paid ?? 0);
    if (post.createdAt > item.lastUsedAt) item.lastUsedAt = post.createdAt;
    if (post.platform && !item.channels.includes(post.platform)) item.channels.push(post.platform);
    byTopic.set(key, item);
  }
  return Array.from(byTopic.values()).sort((a, b) => score(b) / b.posts - score(a) / a.posts || b.posts - a.posts);
}

export function isWinner(stat: TopicStat): boolean {
  return (stat.paid ?? 0) > 0 || stat.signups > 0 || stat.visits >= LEARNING.winnerMinVisits;
}

export function isLoser(stat: TopicStat): boolean {
  return stat.posts >= LEARNING.loserMinPosts && stat.visits === 0 && stat.signups === 0;
}

export interface TopicChoice {
  topic: string;
  pick: "winner" | "search" | "ai_question" | "new" | "oldest";
  why: string;
}

/**
 * The topic for the next post. About one post in three repeats a proven topic
 * (not used for two weeks); the others try search terms people use and new
 * topics. Topics that brought nothing after several posts are rested.
 */
export function pickLearnedTopic(input: {
  /** The topic list to draw new topics from (never empty: pass the defaults). */
  topics: string[];
  searchQueries: string[];
  stats: TopicStat[];
  /** Topics of earlier posts, newest first. */
  recentTopics: string[];
  /** How earlier topics were picked, newest first. */
  recentPicks: Array<string | null | undefined>;
  now: Date;
  /** Questions Google's AI answers without citing Subveris (AI visibility check). */
  aiQuestions?: string[];
}): TopicChoice {
  const lower = (value: string) => value.toLowerCase();
  const rested = new Set(input.stats.filter(isLoser).map((stat) => lower(stat.topic)));
  const winners = input.stats
    .filter((stat) => isWinner(stat) && input.now.getTime() - new Date(stat.lastUsedAt).getTime() >= LEARNING.repeatAfterDays * DAY_MS)
    .sort((a, b) => score(b) / b.posts - score(a) / a.posts);
  const recentWinner = input.recentPicks.slice(0, LEARNING.exploitEvery - 1).includes("winner");
  if (winners.length && !recentWinner) {
    const best = winners[0];
    const paid = best.paid ?? 0;
    return { topic: best.topic, pick: "winner", why: `Earlier posts on this topic brought ${best.visits} ${best.visits === 1 ? "visit" : "visits"} and ${best.signups} ${best.signups === 1 ? "sign-up" : "sign-ups"}${paid ? `, ${paid} of them ${paid === 1 ? "pays" : "pay"} now` : ""}.` };
  }
  const used = new Set(input.recentTopics.slice(0, LEARNING.freshWindow).map(lower));
  const fromSearch = input.searchQueries.slice(0, 3).map((query) => `What people search for: ${query}`);
  for (const topic of fromSearch) {
    if (!used.has(lower(topic)) && !rested.has(lower(topic))) return { topic, pick: "search", why: "People find Subveris with this search term (Search Console)." };
  }
  const fromAi = (input.aiQuestions ?? []).slice(0, 3).map((question) => `A question people ask AI: ${question}`);
  for (const topic of fromAi) {
    if (!used.has(lower(topic)) && !rested.has(lower(topic))) return { topic, pick: "ai_question", why: "Google's AI answers this question without linking to Subveris (AI visibility check)." };
  }
  const list = input.topics;
  for (const topic of list) {
    if (!used.has(lower(topic)) && !rested.has(lower(topic))) return { topic, pick: "new", why: "A topic that was not used recently." };
  }
  // Everything was used: the one used longest ago that is not rested.
  const all = [...fromSearch, ...fromAi, ...list];
  const order = input.recentTopics.map(lower);
  const candidates = all.filter((topic) => !rested.has(lower(topic)));
  const pool = candidates.length ? candidates : all;
  const oldest = pool.slice().sort((a, b) => {
    const ia = order.indexOf(lower(a));
    const ib = order.indexOf(lower(b));
    return (ib === -1 ? Infinity : ib) - (ia === -1 ? Infinity : ia);
  })[0];
  return { topic: oldest, pick: "oldest", why: "Every topic was used recently; this one was used longest ago." };
}

/** Notes for the writer, from measured results only. Null while there is nothing to learn from. */
export function learningNotes(stats: TopicStat[]): string | null {
  const best = stats.filter(isWinner).slice(0, 3);
  const worst = stats.filter(isLoser).slice(0, 3);
  if (!best.length && !worst.length) return null;
  const lines = ["What earlier posts taught us (measured visits and sign-ups from the links in each post; do not mention these numbers):"];
  for (const stat of best) lines.push(`- Worked: "${stat.topic}" (${stat.posts} ${stat.posts === 1 ? "post" : "posts"}, ${stat.visits} visits, ${stat.signups} sign-ups${stat.paid ? `, ${stat.paid} paying customers` : ""}).`);
  for (const stat of worst) lines.push(`- Did not work: "${stat.topic}" (${stat.posts} posts, no visits).`);
  lines.push("Use what made the posts that worked work (the angle, the hook, the length), but write something new. Never repeat sentences from earlier posts.");
  return lines.join("\n");
}

/** The best earlier post on the same channel, as an example of what works. */
export function bestPostOn(posts: PostStat[], platform: string): PostStat | null {
  const candidates = posts.filter((post) => post.platform === platform && (post.signups > 0 || post.visits >= LEARNING.winnerMinVisits));
  return candidates.sort((a, b) => score(b) - score(a))[0] ?? null;
}

