import { describe, expect, it } from "vitest";
import {
  answerQuestion,
  buildFamilyIntelligence,
  fromUSD,
  buildPortfolioIntelligence,
  buildPriceIntelligence,
  calculateIntelligenceScore,
  detectIntent,
  identifyPlan,
  matchCatalogService,
  monthlyCost,
  nextRenewalKey,
  summarizeUsage,
  toIntelSubscription,
  shiftDateKey,
  type DailyUsageRow,
} from "../shared/intelligence/index.ts";

const NOW = new Date("2026-12-10T12:00:00Z");
const TODAY = "2026-12-10";

function sub(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1",
    user_id: "u1",
    name: "Netflix",
    category: "streaming",
    amount: 17.99,
    currency: "USD",
    frequency: "monthly",
    status: "active",
    next_billing_at: "2026-12-20",
    created_at: "2026-01-01T00:00:00Z",
    website_domain: "netflix.com",
    is_detected: false,
    ...overrides,
  };
}

/** Extension rows: one row per listed day-offset (0 = today) with `minutes` of active time. */
function rows(subscriptionId: string, offsets: number[], minutes = 30, userId = "u1"): DailyUsageRow[] {
  return offsets.map((offset) => ({
    subscriptionId,
    userId,
    date: shiftDateKey(TODAY, -offset),
    activeSeconds: minutes * 60,
    idleSeconds: 120,
    backgroundSeconds: 300,
    sessions: 1,
    manualSessions: 0,
  }));
}

/** A heartbeat row on another subscription proves the extension has been running since `sinceDays`. */
function trackingSince(sinceDays: number) {
  return { extensionFirstSeen: shiftDateKey(TODAY, -sinceDays), extensionLastSeen: TODAY };
}

describe("money", () => {
  it("normalises billing periods to monthly cost", () => {
    expect(monthlyCost(120, "yearly")).toBe(10);
    expect(monthlyCost(30, "quarterly")).toBe(10);
    expect(monthlyCost(12, "weekly")).toBeCloseTo(52, 5);
    expect(monthlyCost(-5, "monthly")).toBe(0);
  });
});

describe("catalog", () => {
  it("matches services by domain and by name", () => {
    expect(matchCatalogService("Anything", "www.netflix.com")?.id).toBe("netflix");
    expect(matchCatalogService("Spotify Premium Family")?.id).toBe("spotify");
    expect(matchCatalogService("YouTube Music", "music.youtube.com")?.id).toBe("youtube-premium");
    expect(matchCatalogService("My local gym")).toBeNull();
  });

  it("identifies a plan by name first and by price otherwise", () => {
    const spotify = matchCatalogService("Spotify")!;
    expect(identifyPlan(spotify, "Spotify Premium Family", 19.99, "USD")?.id).toBe("spotify-family");
    expect(identifyPlan(spotify, "Spotify", 16.99, "USD")?.id).toBe("spotify-duo");
    expect(identifyPlan(spotify, "Spotify", 13.5, "USD")).toBeNull();
  });
});

describe("usage intelligence", () => {
  // Regression: a use logged by hand was ignored while the extension was installed but
  // still collecting data (or paused), so the Assistant said there was no usage data at all.
  function manualRow(subscriptionId: string, offset: number): DailyUsageRow {
    return {
      subscriptionId,
      userId: "u1",
      date: shiftDateKey(TODAY, -offset),
      activeSeconds: 0,
      idleSeconds: 0,
      backgroundSeconds: 0,
      sessions: 0,
      manualSessions: 1,
    };
  }
  const claude = () => toIntelSubscription(sub({ id: "claude", name: "Claude Pro", category: "productivity", amount: 20, website_domain: "claude.ai" }));

  it("counts manual logs while the extension is still collecting data", () => {
    const summary = summarizeUsage(claude(), [manualRow("claude", 1)], trackingSince(3), NOW, "UTC");
    expect(summary.coverage.status).toBe("manual");
    expect(summary.activeDays30).toBe(1);
  });

  it("counts manual logs when the extension stopped reporting", () => {
    const tracking = { extensionFirstSeen: shiftDateKey(TODAY, -60), extensionLastSeen: shiftDateKey(TODAY, -20) };
    const summary = summarizeUsage(claude(), [manualRow("claude", 1)], tracking, NOW, "UTC");
    expect(summary.coverage.status).toBe("manual");
  });

  it("gives the usage page the same uses this month as the subscription card", () => {
    const month = NOW.toISOString().slice(0, 7);
    const portfolio = buildPortfolioIntelligence({
      subscriptions: [
        sub({ id: "netflix", name: "Netflix", category: "streaming", amount: 13.99, currency: "EUR", website_domain: "netflix.com", monthly_usage_count: 3, usage_month: month }),
        sub({ id: "max", name: "Max", category: "streaming", amount: 9.99, currency: "EUR", website_domain: "max.com", monthly_usage_count: 5, usage_month: "2001-01" }),
      ],
      usageRows: [],
      history: [],
      actions: [],
      now: NOW,
      timeZone: "UTC",
      tracking: { extensionFirstSeen: null, extensionLastSeen: null },
    } as any);
    const uses = Object.fromEntries(portfolio.subscriptions.map((item) => [item.subscription.id, item.subscription.usesThisMonth]));
    expect(uses).toEqual({ netflix: 3, max: 0 });
  });

  it("does not judge low use from one use logged yesterday", () => {
    const portfolio = buildPortfolioIntelligence({
      subscriptions: [
        sub({ id: "claude", name: "Claude Pro", category: "productivity", amount: 21.78, currency: "EUR", website_domain: "claude.ai" }),
        sub({ id: "chatgpt", name: "ChatGPT Plus", category: "productivity", amount: 23, currency: "EUR", website_domain: "chatgpt.com" }),
      ],
      usageRows: [manualRow("claude", 1)],
      history: [],
      actions: [],
      now: NOW,
      timeZone: "UTC",
      tracking: { extensionFirstSeen: null, extensionLastSeen: null },
    } as any);
    const claudeItem = portfolio.subscriptions.find((item) => item.subscription.id === "claude")!;
    expect(claudeItem.usage.coverage.status).toBe("manual");
    expect(claudeItem.usage.coverage.daysObserved).toBe(2);
    expect(claudeItem.score.status).toBe("insufficient-data");
    expect(portfolio.savings.opportunities.some((opp) => opp.type === "low-usage" || opp.type === "unused")).toBe(false);
    expect(portfolio.alerts.some((alert) => alert.subscriptionId === "claude")).toBe(false);

    // Two AI assistants, but not enough data to say which one to drop.
    const overlap = portfolio.savings.opportunities.find((opp) => opp.type === "overlap")!;
    expect(overlap.title).toBe("2 AI assistants: do you need both?");
    expect(overlap.action.kind).toBe("review");
    expect(overlap.countsTowardTotal).toBe(false);

    // Facts are still answered; judgements wait.
    expect(answerQuestion("Which subscriptions do I use the least?", portfolio, "EUR").answer).toContain("Claude Pro, with 1 active day");
    expect(answerQuestion("What are my most expensive subscriptions relative to usage?", portfolio, "EUR").answer).toContain("too early");
    expect(answerQuestion("Which subscriptions should I reconsider?", portfolio, "EUR").answer).toContain("Nothing stands out yet");
    expect(answerQuestion("How does my usage compare to last month?", portfolio, "EUR").answer).toContain("nothing to compare yet");
  });

  it("judges low use once logging has run for two weeks", () => {
    // Logging started 30 days ago (Spotify); Claude was logged once, 20 days ago.
    const portfolio = buildPortfolioIntelligence({
      subscriptions: [
        sub({ id: "claude", name: "Claude Pro", category: "productivity", amount: 21.78, currency: "EUR", website_domain: "claude.ai" }),
        sub({ id: "spotify", name: "Spotify Premium", category: "music", amount: 11.99, currency: "EUR", website_domain: null }),
      ],
      usageRows: [manualRow("spotify", 29), manualRow("claude", 20), ...[1, 3, 5, 8, 12].map((offset) => manualRow("spotify", offset))],
      history: [],
      actions: [],
      now: NOW,
      timeZone: "UTC",
      tracking: { extensionFirstSeen: null, extensionLastSeen: null },
    } as any);
    const claudeItem = portfolio.subscriptions.find((item) => item.subscription.id === "claude")!;
    expect(claudeItem.usage.coverage.daysObserved).toBe(30);
    expect(claudeItem.score.status).toBe("scored");
    expect(portfolio.savings.opportunities.some((opp) => opp.primarySubscriptionId === "claude" && opp.type === "low-usage")).toBe(true);
  });

  it("still waits for data when the extension is new and nothing was logged", () => {
    const summary = summarizeUsage(claude(), [], trackingSince(3), NOW, "UTC");
    expect(summary.coverage.status).toBe("partial");
  });

  it("lets the Assistant answer from one logged use while the extension collects data", () => {
    const portfolio = buildPortfolioIntelligence({
      subscriptions: [sub({ id: "claude", name: "Claude Pro", category: "productivity", amount: 20, website_domain: "claude.ai" })],
      usageRows: [manualRow("claude", 1)],
      history: [],
      actions: [],
      now: NOW,
      timeZone: "UTC",
      tracking: trackingSince(3),
    } as any);
    const answer = answerQuestion("Which subscriptions do I use the least?", portfolio, "EUR");
    expect(JSON.stringify(answer)).not.toContain("I can't tell yet");
  });

  it("counts only active days, not open tabs", () => {
    const usageRows: DailyUsageRow[] = [
      ...rows("s1", [0, 2, 4], 40),
      // A tab left open in the background all day is not a use.
      { subscriptionId: "s1", userId: "u1", date: shiftDateKey(TODAY, -1), activeSeconds: 20, idleSeconds: 3000, backgroundSeconds: 20000, sessions: 1, manualSessions: 0 },
    ];
    const summary = summarizeUsage(toIntelSubscription(sub()), usageRows, trackingSince(40), NOW);
    expect(summary.coverage.status).toBe("measured");
    expect(summary.activeDays30).toBe(3);
    expect(summary.activeMinutes30).toBe(120);
    expect(summary.backgroundMinutes30).toBeGreaterThan(300);
    expect(summary.lastUsedAt).toBe(TODAY);
    expect(summary.costPerActiveDay).toBeCloseTo(6, 2);
    expect(summary.costPerActiveMinuteReliable).toBe(true);
  });

  it("refuses conclusions while tracking is too new", () => {
    const summary = summarizeUsage(toIntelSubscription(sub()), [], trackingSince(5), NOW);
    expect(summary.coverage.status).toBe("partial");
    expect(summary.costPerActiveDay).toBeNull();
    expect(summary.coverage.message).toMatch(/14 days/);
  });

  it("marks app-based services as not measurable instead of unused", () => {
    const summary = summarizeUsage(toIntelSubscription(sub({ name: "iCloud+ 200 GB", website_domain: "icloud.com", category: "cloud-storage" })), [], trackingSince(90), NOW);
    expect(summary.coverage.status).toBe("not-measurable");
  });

  it("treats web-only activity of an app-first service as a minimum, not as proof of non-use", () => {
    const adobe = toIntelSubscription(sub({ id: "adobe", name: "Adobe Creative Cloud", amount: 59.99, website_domain: "adobe.com", category: "software" }));
    const summary = summarizeUsage(adobe, rows("adobe", [3], 10), trackingSince(90), NOW);
    expect(summary.coverage.status).toBe("partial");
    expect(summary.coverage.label).toBe("Web use only");
    expect(summary.activeDays30).toBe(1);
    // Once the user logs app use, it is self-reported evidence.
    const logged = summarizeUsage(adobe, [...rows("adobe", [3], 10), { ...rows("adobe", [1], 0)[0], manualSessions: 1 }], trackingSince(90), NOW);
    expect(logged.coverage.status).toBe("manual");
  });

  it("detects a stale extension", () => {
    const summary = summarizeUsage(toIntelSubscription(sub()), [], { extensionFirstSeen: "2026-09-01", extensionLastSeen: "2026-11-20" }, NOW);
    expect(summary.coverage.status).toBe("partial");
    expect(summary.coverage.label).toBe("Tracking paused");
  });

  it("detects declining and stopped usage", () => {
    const declining = summarizeUsage(
      toIntelSubscription(sub()),
      rows("s1", [3, 20, 35, 37, 40, 42, 45, 50, 55]),
      trackingSince(120),
      NOW,
    );
    expect(declining.activeDays30).toBe(2);
    expect(declining.activeDaysPrev30).toBe(7);
    expect(declining.trend).toBe("declining");

    const stopped = summarizeUsage(toIntelSubscription(sub()), rows("s1", [35, 40, 45]), trackingSince(120), NOW);
    expect(stopped.trend).toBe("stopped");
  });

  it("counts manual logs as active days", () => {
    const manual: DailyUsageRow = { subscriptionId: "s1", userId: "u1", date: TODAY, activeSeconds: 0, idleSeconds: 0, backgroundSeconds: 0, sessions: 0, manualSessions: 1 };
    const summary = summarizeUsage(toIntelSubscription(sub({ name: "Gym", website_domain: null, category: "fitness" })), [manual], { extensionFirstSeen: null, extensionLastSeen: null }, NOW);
    expect(summary.coverage.status).toBe("manual");
    expect(summary.activeDays30).toBe(1);
  });
});

describe("price intelligence", () => {
  it("tracks increases from the user's own history and compares with estimated reference prices", () => {
    const intel = toIntelSubscription(sub({ amount: 17.99 }));
    const price = buildPriceIntelligence(intel, [
      { subscriptionId: "s1", eventType: "created", oldAmount: null, newAmount: 15.49, oldCurrency: null, newCurrency: "USD", oldFrequency: null, newFrequency: "monthly", oldStatus: null, newStatus: "active", occurredAt: "2026-01-01T00:00:00Z" },
      { subscriptionId: "s1", eventType: "price_change", oldAmount: 15.49, newAmount: 17.99, oldCurrency: "USD", newCurrency: "USD", oldFrequency: "monthly", newFrequency: "monthly", oldStatus: null, newStatus: null, occurredAt: "2026-11-15T00:00:00Z" },
    ], NOW);
    expect(price.priceSource).toBe("verified");
    expect(price.lastIncrease?.changePct).toBeCloseTo(16.1, 1);
    expect(price.increaseLast12MonthsPct).toBeCloseTo(16.1, 1);
    expect(price.currentPlan).toBe("Standard");
    expect(price.reference.status).toBe("estimated");
    expect(price.reference.comparison).toBe("at-reference");
    expect(price.cheaperPlan?.name).toBe("Standard with ads");
  });

  it("does not compare prices across currencies it has no reference for", () => {
    const price = buildPriceIntelligence(toIntelSubscription(sub({ currency: "SEK", amount: 149 })), [], NOW);
    expect(price.reference.available).toBe(false);
    expect(price.reference.note).toMatch(/SEK/);
  });

  it("offers annual billing when it is cheaper", () => {
    const price = buildPriceIntelligence(toIntelSubscription(sub({ name: "Amazon Prime", website_domain: "amazon.com", amount: 14.99 })), [], NOW);
    expect(price.annualOption?.yearlyPrice).toBe(139);
    expect(price.annualOption?.annualSavings).toBeCloseTo(40.88, 2);
  });
});

describe("intelligence score", () => {
  it("never scores without usage evidence", () => {
    const intel = toIntelSubscription(sub());
    const usage = summarizeUsage(intel, [], { extensionFirstSeen: null, extensionLastSeen: null }, NOW);
    const score = calculateIntelligenceScore(intel, usage, buildPriceIntelligence(intel, [], NOW));
    expect(score.status).toBe("insufficient-data");
    expect(score.score).toBeNull();
    expect(score.missingDataReason).toBeTruthy();
  });

  it("rewards frequent, cheap-per-use subscriptions and explains every factor", () => {
    const intel = toIntelSubscription(sub());
    const usage = summarizeUsage(intel, rows("s1", [0, 1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21]), trackingSince(40), NOW);
    const score = calculateIntelligenceScore(intel, usage, buildPriceIntelligence(intel, [], NOW));
    expect(score.status).toBe("scored");
    expect(score.score).toBeGreaterThanOrEqual(75);
    expect(score.grade).toBe("great");
    for (const factor of score.factors) expect(factor.explanation.length).toBeGreaterThan(5);
  });

  it("gives unused subscriptions a poor score", () => {
    const intel = toIntelSubscription(sub());
    const usage = summarizeUsage(intel, [], trackingSince(40), NOW);
    const score = calculateIntelligenceScore(intel, usage, buildPriceIntelligence(intel, [], NOW));
    expect(score.grade).toBe("poor");
  });
});

describe("portfolio + savings engine", () => {
  const subscriptions = [
    sub({ id: "netflix", name: "Netflix Standard" }),
    sub({ id: "spotify", name: "Spotify", website_domain: "spotify.com", amount: 11.99 }),
    sub({ id: "apple-music", name: "Apple Music", website_domain: "music.apple.com", amount: 10.99 }),
    sub({ id: "canva", name: "Canva Pro", website_domain: "canva.com", amount: 15, category: "software" }),
    sub({ id: "old", name: "Old service", website_domain: "oldservice.com", amount: 9, status: "to-cancel" }),
    sub({ id: "pending", name: "Detected thing", is_detected: true, amount: 50 }),
  ];
  const usageRows = [
    ...rows("netflix", [0, 2, 4, 6, 8, 10, 12, 14]),
    ...rows("spotify", [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]),
    // Apple Music only used once, Canva not at all.
    ...rows("apple-music", [25], 5),
  ];
  const manualApple = { subscriptionId: "apple-music", userId: "u1", date: shiftDateKey(TODAY, -24), activeSeconds: 0, idleSeconds: 0, backgroundSeconds: 0, sessions: 0, manualSessions: 1 };

  const portfolio = buildPortfolioIntelligence({
    subscriptions,
    usageRows: [...usageRows, manualApple],
    history: [],
    actions: [],
    now: NOW,
    tracking: trackingSince(60),
  });

  it("excludes pending detected subscriptions from totals", () => {
    expect(portfolio.subscriptions.map((item) => item.subscription.id)).not.toContain("pending");
    expect(portfolio.totals.monthlyUSD).toBeCloseTo(17.99 + 11.99 + 10.99 + 15 + 9, 2);
  });

  it("finds finish-cancellation, unused and overlap opportunities with reasons", () => {
    const types = portfolio.savings.opportunities.map((opp) => `${opp.type}:${opp.primarySubscriptionId}`);
    expect(types).toContain("finish-cancellation:old");
    expect(types).toContain("unused:canva");
    expect(types.some((type) => type.startsWith("overlap:apple-music"))).toBe(true);
    for (const opp of portfolio.savings.opportunities) {
      expect(opp.reason.length).toBeGreaterThan(20);
      expect(opp.evidence.length).toBeGreaterThan(0);
    }
  });

  it("counts each subscription once in the headline total", () => {
    const counted = new Map<string, number>();
    for (const opp of portfolio.savings.opportunities.filter((item) => item.countsTowardTotal && !item.conditional)) {
      counted.set(opp.primarySubscriptionId, Math.max(counted.get(opp.primarySubscriptionId) ?? 0, opp.monthlySavingsUSD));
    }
    const expected = [...counted.values()].reduce((sum, value) => sum + value, 0);
    expect(portfolio.savings.totals.potentialMonthlyUSD).toBeCloseTo(expected, 2);
    expect(portfolio.savings.totals.potentialAnnualUSD).toBeCloseTo(expected * 12, 1);
  });

  it("orders opportunities by priority", () => {
    const priorities = portfolio.savings.opportunities.map((opp) => opp.priority);
    expect([...priorities].sort((a, b) => b - a)).toEqual(priorities);
  });

  it("hides dismissed and verifies acted recommendations", () => {
    const withActions = buildPortfolioIntelligence({
      subscriptions: subscriptions.map((item) => (item.id === "canva" ? { ...item, status: "canceled" } : item)),
      usageRows,
      history: [],
      actions: [
        { recommendation_key: "finish-cancellation:old", action: "dismissed", created_at: "2026-12-01T00:00:00Z" },
        { recommendation_key: "unused:canva", action: "acted", subscription_id: "canva", baseline_monthly_amount: 15, expected_monthly_savings: 15, currency: "USD", title: "Cancel Canva Pro", created_at: "2026-12-02T00:00:00Z" },
      ],
      now: NOW,
      tracking: trackingSince(60),
    });
    expect(withActions.savings.opportunities.some((opp) => opp.key === "finish-cancellation:old")).toBe(false);
    expect(withActions.savings.dismissed.map((opp) => opp.key)).toContain("finish-cancellation:old");
    const result = withActions.savings.results.find((item) => item.key === "unused:canva");
    expect(result?.status).toBe("achieved");
    expect(result?.achievedMonthlySavings).toBe(15);
    expect(withActions.savings.totals.achievedAnnualUSD).toBe(180);
  });

  it("keeps an acted recommendation in progress until the saving is real", () => {
    const pending = buildPortfolioIntelligence({
      subscriptions,
      usageRows,
      history: [],
      actions: [{ recommendation_key: "unused:canva", action: "acted", subscription_id: "canva", baseline_monthly_amount: 15, expected_monthly_savings: 15, currency: "USD", created_at: "2026-12-02T00:00:00Z" }],
      now: NOW,
      tracking: trackingSince(60),
    });
    const result = pending.savings.results.find((item) => item.key === "unused:canva");
    expect(result?.status).toBe("in-progress");
    expect(pending.savings.opportunities.some((opp) => opp.primarySubscriptionId === "canva")).toBe(false);
  });

  it("lists renewals in the next 30 days and advances stale dates", () => {
    expect(portfolio.renewals.length).toBeGreaterThan(0);
    expect(nextRenewalKey(toIntelSubscription(sub({ next_billing_at: "2026-10-05" })), TODAY)).toBe("2027-01-05");
  });

  it("builds smart alerts with stable dedupe keys", () => {
    const keys = portfolio.alerts.map((alert) => alert.dedupeKey);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain("unused:canva:2026-12");
  });

  it("respects notification preferences", () => {
    const quiet = buildPortfolioIntelligence({
      subscriptions, usageRows, history: [], actions: [], now: NOW, tracking: trackingSince(60),
      preferences: { priceIncreaseAlerts: false, usageDeclineAlerts: false, unusedAlerts: false, renewalReminders: false, savingsAlerts: false, monthlyReport: false, renewalReminderDays: 3, minimumAlertAmount: 1 },
    });
    expect(quiet.alerts).toHaveLength(0);
  });
});

describe("assistant", () => {
  const portfolio = buildPortfolioIntelligence({
    subscriptions: [
      sub({ id: "netflix" }),
      sub({ id: "canva", name: "Canva Pro", website_domain: "canva.com", amount: 15, category: "software" }),
    ],
    usageRows: rows("netflix", [0, 1, 2, 3, 4, 5, 6, 7, 8]),
    history: [
      { subscription_id: "netflix", event_type: "price_change", old_amount: 15.49, new_amount: 17.99, old_currency: "USD", new_currency: "USD", old_frequency: "monthly", new_frequency: "monthly", occurred_at: "2026-11-20T00:00:00Z" },
    ],
    actions: [],
    now: NOW,
    tracking: trackingSince(60),
  });

  it("detects intents from natural questions", () => {
    expect(detectIntent("Which subscriptions do I use the least?").intent).toBe("least-used");
    expect(detectIntent("How much could I save this month?").intent).toBe("savings");
    expect(detectIntent("Which subscriptions have increased in price?").intent).toBe("price-increases");
    expect(detectIntent("What are my most expensive subscriptions relative to usage?").intent).toBe("cost-vs-usage");
    expect(detectIntent("Which subscriptions should I reconsider?").intent).toBe("reconsider");
    expect(detectIntent("Is Netflix worth it?", ["Netflix"]).intent).toBe("subscription-detail");
  });

  it("answers with the user's own data", () => {
    const least = answerQuestion("Which subscriptions do I use the least?", portfolio);
    expect(least.answer).toContain("Canva Pro");
    expect(least.source).toBe("subveris-data");

    const prices = answerQuestion("Which subscriptions have increased in price?", portfolio);
    expect(prices.answer).toContain("Netflix");
    expect(prices.table?.rows[0]).toContain("+16.1%");

    const savings = answerQuestion("How much could I save this month?", portfolio, "EUR");
    expect(savings.answer).toMatch(/€/);
  });
});

describe("family intelligence", () => {
  it("finds duplicates, recommends a family plan and respects privacy", () => {
    const family = buildFamilyIntelligence({
      members: [
        { userId: "owner", label: "Alex", role: "owner" },
        { userId: "kid", label: "Sam", role: "member" },
        { userId: "private", label: "Robin", role: "member" },
      ],
      subscriptions: [
        sub({ id: "a", user_id: "owner", name: "Spotify Premium Individual", website_domain: "spotify.com", amount: 11.99 }),
        sub({ id: "b", user_id: "kid", name: "Spotify", website_domain: "spotify.com", amount: 11.99 }),
        sub({ id: "c", user_id: "private", name: "Spotify", website_domain: "spotify.com", amount: 11.99 }),
        sub({ id: "d", user_id: "owner", name: "Netflix" }),
      ],
      shared: [{ subscriptionId: "d", sharedWithUserId: "kid" }],
      usageRows: [...rows("d", [1, 2], 30, "kid"), ...rows("a", [0], 30, "owner")],
      privacy: new Map([["private", { shareSubscriptions: false, shareUsage: false }]]),
      viewerUserId: "owner",
      now: NOW,
    });

    expect(family.totals.memberCount).toBe(3);
    expect(family.totals.monthlyUSD).toBeCloseTo(11.99 * 3 + 17.99, 2);
    expect(family.hiddenMemberCount).toBe(1);
    expect(family.subscriptions.some((item) => item.ownerUserId === "private")).toBe(false);

    const spotify = family.duplicates.find((item) => item.serviceName === "Spotify");
    expect(spotify?.members).toEqual(["Alex", "Sam"]);
    expect(spotify?.familyPlan?.name).toBe("Premium Duo");
    expect(spotify?.monthlySavingsUSD).toBeCloseTo(11.99 * 2 - 16.99, 2);

    const netflix = family.subscriptions.find((item) => item.id === "d");
    expect(netflix?.sharedWith).toEqual(["Sam"]);
    expect(netflix?.usage.find((entry) => entry.label === "Sam")?.activeDays30).toBe(2);
  });

  it("without a family plan, counts only the cheaper duplicate as a saving", () => {
    const family = buildFamilyIntelligence({
      members: [
        { userId: "owner", label: "Alex", role: "owner" },
        { userId: "kid", label: "Sam", role: "member" },
      ],
      subscriptions: [
        sub({ id: "n1", user_id: "owner", name: "Netflix Standard", website_domain: "netflix.com", amount: 17.99 }),
        sub({ id: "n2", user_id: "kid", name: "Netflix Basic", website_domain: "netflix.com", amount: 11.99 }),
      ],
      shared: [],
      usageRows: [],
      privacy: new Map(),
      viewerUserId: "owner",
      now: NOW,
    });

    const netflix = family.duplicates.find((item) => item.serviceName === "Netflix");
    expect(netflix?.familyPlan).toBeNull();
    // Keep the bigger plan, drop the cheaper one.
    expect(netflix?.monthlySavingsUSD).toBeCloseTo(11.99, 2);
    expect(family.familyPlanSuggestions).toHaveLength(0);
  });

  it("keeps EUR duplicate savings exact after converting back from USD", () => {
    const family = buildFamilyIntelligence({
      members: [
        { userId: "owner", label: "You", role: "owner" },
        { userId: "sam", label: "Sam", role: "member" },
      ],
      subscriptions: [
        sub({ id: "s1", user_id: "owner", name: "Spotify Premium", website_domain: "spotify.com", amount: 11.99, currency: "EUR" }),
        sub({ id: "s2", user_id: "sam", name: "Spotify Premium", website_domain: "spotify.com", amount: 11.99, currency: "EUR" }),
      ],
      shared: [],
      usageRows: [],
      privacy: new Map(),
      viewerUserId: "owner",
      now: NOW,
    });

    const spotify = family.duplicates.find((item) => item.serviceName === "Spotify");
    // Used to come out as EUR 12.00 because the total was rounded in USD first.
    expect(Math.round(fromUSD(spotify!.monthlySavingsUSD, "EUR") * 100) / 100).toBe(11.99);
  });
});
