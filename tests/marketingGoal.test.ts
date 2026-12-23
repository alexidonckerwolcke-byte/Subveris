import { describe, expect, it } from "vitest";
import {
  buildConversionEmail,
  claimNumbers,
  conversionEligible,
  countPaying,
  diagnoseFunnel,
  factLines,
  goalBrief,
  goalProgress,
  mergeFacts,
  numbersOnPage,
  parseFactCandidates,
  parseGoalUpdate,
  playbookFor,
  readGoal,
  recordPaying,
} from "../supabase/functions/api/marketing-goal";

const NOW = new Date("2026-12-23T08:00:00Z");

describe("goal: counting paying customers", () => {
  it("counts active Stripe-paid Premium and Family plans once per household, without admins or trials", () => {
    const counts = countPaying([
      { user_id: "a", plan_type: "premium", status: "active", stripe_subscription_id: "sub_1" },
      { user_id: "b", plan_type: "family", status: "active", stripe_subscription_id: "sub_2" },
      { user_id: "c", plan_type: "family", status: "active", stripe_subscription_id: "sub_2" }, // family member, same subscription
      { user_id: "d", plan_type: "premium", status: "trialing", stripe_subscription_id: "sub_3" },
      { user_id: "e", plan_type: "premium", status: "active", stripe_subscription_id: null }, // granted by hand: not paying
      { user_id: "f", plan_type: "free", status: "active", stripe_subscription_id: "sub_4" },
      { user_id: "g", plan_type: "premium", status: "canceled", stripe_subscription_id: "sub_5" },
      { user_id: "admin", plan_type: "premium", status: "active", stripe_subscription_id: "sub_6" },
    ], ["admin"]);
    expect(counts).toMatchObject({ paying: 2, trialing: 1 });
    expect(counts.payingUserIds.sort()).toEqual(["a", "b", "c"]);
  });

  it("keeps a daily history, gives the pace from four weeks of counts and marks the goal reached", () => {
    let goal = readGoal({ on: true, target: 10, baseline: 2, startedAt: "2026-11-01T00:00:00Z" });
    goal = recordPaying(goal, new Date("2026-11-25T07:00:00Z"), 2);
    goal = recordPaying(goal, NOW, 6);
    goal = recordPaying(goal, NOW, 6); // same day: replaced, not added
    expect(goal.history).toHaveLength(2);
    const progress = goalProgress(goal, { paying: 6, trialing: 1 }, NOW);
    expect(progress).toMatchObject({ paying: 6, left: 4, gained: 4, last28: 4, perWeek: 1, weeksLeft: 4, reached: false });
    expect(progress.summary).toBe("6 of 10 paying customers, about 1 more a week: 4 weeks to go at this pace.");

    const young = goalProgress(readGoal({ on: true, target: 100, history: [{ day: "2026-12-20", paying: 1 }] }), { paying: 1, trialing: 0 }, NOW);
    expect(young.perWeek).toBeNull();
    expect(young.summary).toContain("The pace shows once there are four weeks of counts");

    const reached = recordPaying(goal, new Date("2026-12-30T07:00:00Z"), 10);
    expect(reached.reachedAt).toBe("2026-12-30T07:00:00.000Z");
    expect(goalProgress(reached, { paying: 10, trialing: 0 }, new Date("2026-12-30T08:00:00Z")).summary).toBe("Goal reached: 10 paying customers (goal 10).");
  });

  it("turns on with today's count as the starting point, and checks the target", () => {
    const off = readGoal(null);
    expect(off).toMatchObject({ on: false, target: 100 });
    const on = parseGoalUpdate({ on: true }, off, { now: NOW, paying: 3 });
    expect(on.ok && on.value).toMatchObject({ on: true, baseline: 3, startedAt: NOW.toISOString(), reachedAt: null });
    expect(parseGoalUpdate({ target: 0 }, off, { now: NOW, paying: 3 }).ok).toBe(false);
    expect(parseGoalUpdate({ target: 2.5 }, off, { now: NOW, paying: 3 }).ok).toBe(false);
    expect(parseGoalUpdate({}, off, { now: NOW, paying: 3 }).ok).toBe(false);
    const lower = parseGoalUpdate({ target: 3 }, off, { now: NOW, paying: 3 });
    expect(lower.ok && lower.value.reachedAt).toBe(NOW.toISOString());
  });
});

describe("goal: the funnel", () => {
  it("finds the weakest step and only judges rates with enough data", () => {
    expect(diagnoseFunnel({ visits: 20, signups: 3, started: 2, atLimit: 0, paid: 0 }).bottleneck).toBe("reach");
    expect(diagnoseFunnel({ visits: 900, signups: 8, started: 5, atLimit: 1, paid: 0 }).bottleneck).toBe("signup");
    expect(diagnoseFunnel({ visits: 300, signups: 40, started: 10, atLimit: 2, paid: 1 }).bottleneck).toBe("activation");
    const conversion = diagnoseFunnel({ visits: 300, signups: 40, started: 30, atLimit: 12, paid: 0 });
    expect(conversion.bottleneck).toBe("conversion");
    expect(conversion.finding).toBe("Users start but few pay: 0 of 30 active new users pay (0%).");
    expect(diagnoseFunnel({ visits: 300, signups: 40, started: 30, atLimit: 12, paid: 3 }).finding).toContain("The funnel works");
    expect(diagnoseFunnel({ visits: null, signups: null, started: null, atLimit: null, paid: null }).bottleneck).toBe("unknown");
  });
});

describe("goal: the research desk", () => {
  it("keeps only facts whose source Google returned, with a number, and nothing about Subveris", () => {
    const text = JSON.stringify({ facts: [
      { claim: "UK adults spend £1,200 a year on subscriptions they do not use.", source: "Example Bank", url: "https://www.examplebank.co.uk/research/subs", year: 2025 },
      { claim: "Belgians love subscriptions.", source: "Nobody", url: "https://news.example.org/a", year: 2025 },
      { claim: "42% of people forgot a subscription.", source: "Made up", url: "https://invented.example/x", year: 2024 },
      { claim: "Subveris saves 30% for its users.", source: "Us", url: "https://news.example.org/b", year: 2026 },
    ] });
    const parsed = parseFactCandidates(text, ["examplebank.co.uk", "news.example.org"]);
    expect(parsed.candidates).toHaveLength(1);
    expect(parsed.candidates[0]).toMatchObject({ source: "Example Bank", year: 2025 });
    expect(parsed.dropped).toBe(3);
    expect(parseFactCandidates("not json", ["a.com"]).candidates).toEqual([]);
  });

  it("checks that the number is really on the page", () => {
    expect(claimNumbers("UK adults spend £1,200 a year (2025) on 3 apps")).toEqual(["1200"]);
    expect(claimNumbers("42% of people forgot one")).toEqual(["42"]);
    expect(numbersOnPage("UK adults spend £1,200 a year", "<p>They spend <b>£1.200</b> each year</p>")).toBe(true);
    expect(numbersOnPage("UK adults spend £1,200 a year", "<p>They spend £900</p><script>var x=1200</script>")).toBe(false);
    expect(numbersOnPage("42% forgot one", "<div>42 %</div>")).toBe(true);
  });

  it("merges new facts first without duplicates and drops old ones", () => {
    const old = [
      { claim: "UK adults spend £1,200 a year on unused subscriptions.", source: "A", url: "https://a.example/1", year: 2024, foundAt: "2026-12-01T00:00:00Z" },
      { claim: "Streaming prices rose 25% in two years.", source: "B", url: "https://b.example/1", year: 2023, foundAt: "2025-01-01T00:00:00Z" },
    ];
    const fresh = [{ claim: "UK adults spend £1,200 a year on unused subscriptions, a survey found.", source: "A", url: "https://a.example/2", year: 2025, foundAt: NOW.toISOString() }];
    const merged = mergeFacts(old, fresh, NOW);
    expect(merged).toHaveLength(1);
    expect(merged[0].url).toBe("https://a.example/2");
    expect(factLines(merged)).toContain("(source: A, 2025)");
    expect(factLines([])).toBe("");
  });
});

describe("goal: playbooks and the brief", () => {
  it("tells writers how LinkedIn works: trust first, no link before the conversion stage", () => {
    const early = playbookFor("linkedin", "foundation");
    expect(early).toContain("no link and no sales pitch");
    expect(early).toContain("researched number");
    const late = playbookFor("linkedin", "conversion");
    expect(late).toContain("may include the link once");
    expect(late).not.toContain("no link and no sales pitch");
    expect(playbookFor("unknown", null)).toBe("");
  });

  it("gives the head of marketing the goal, the pace and the weakest step", () => {
    const goal = readGoal({ on: true, target: 100 });
    const progress = goalProgress(goal, { paying: 7, trialing: 0 }, NOW);
    const brief = goalBrief(progress, diagnoseFunnel({ visits: 20, signups: 3, started: 2, atLimit: 0, paid: 0 }));
    expect(brief).toContain("The team's goal: 100 paying customers. 7 of 100");
    expect(brief).toContain("Reach first");
    expect(goalBrief(goalProgress(readGoal(null), null, NOW), null)).toBe("");
  });
});

describe("goal: the Premium email", () => {
  it("goes once to free users with an older account who track something", () => {
    const base = { userId: "u1", createdAt: "2026-12-10T00:00:00Z", subscriptions: 2, monthly: 23.5 };
    const input = { now: NOW, alreadySent: new Set<string>(), paying: new Set<string>() };
    expect(conversionEligible(base, input)).toBe(true);
    expect(conversionEligible({ ...base, createdAt: "2026-12-22T00:00:00Z" }, input)).toBe(false);
    expect(conversionEligible({ ...base, subscriptions: 0 }, input)).toBe(false);
    expect(conversionEligible(base, { ...input, alreadySent: new Set(["u1"]) })).toBe(false);
    expect(conversionEligible(base, { ...input, paying: new Set(["u1"]) })).toBe(false);
  });

  it("uses the user's own numbers and only plan facts", () => {
    const email = buildConversionEmail({ subscriptions: 2, monthly: 23.5, appOrigin: "https://subveris.com/", language: "en" });
    expect(email.text).toContain("You track 2 subscriptions in Subveris, €23.50 a month together, or €282.00 a year.");
    expect(email.text).toContain("https://subveris.com/pricing");
    expect(email.text).toContain("Premium is €7.99 a month or €79.99 a year");
    const dutch = buildConversionEmail({ subscriptions: 1, monthly: null, appOrigin: "https://subveris.com", language: "nl" });
    expect(dutch.text).toContain("Je volgt nu 1 abonnement in Subveris.");
    expect(dutch.subject).toBe("Wat je abonnementen je echt kosten");
  });
});
