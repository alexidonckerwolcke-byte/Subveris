import { describe, expect, it } from "vitest";
import { buildPortfolioIntelligence } from "../shared/intelligence/index";
import { explainSubscriptionsWithoutSuggestion } from "../client/src/lib/no-suggestion";

const now = new Date("2026-12-12T12:00:00Z");
const day = (offset: number) => new Date(now.getTime() + offset * 86400000).toISOString().slice(0, 10);
const money = (amount: number) => `€${amount.toFixed(2)}`;
const sub = (id: string, category: string, amount = 10) => ({
  id, user_id: "u1", name: id, amount, currency: "EUR", frequency: "monthly", category,
  status: "active", is_detected: false, next_billing_at: day(10), created_at: day(-90), website_domain: `${id}.com`,
});

function run(plan: "free" | "premium", subscriptions: any[], usageRows: any[], extension: [string, string] | null = null) {
  const portfolio = buildPortfolioIntelligence({
    subscriptions, usageRows, history: [], actions: [], now, timeZone: "UTC",
    tracking: { extensionFirstSeen: extension?.[0] ?? null, extensionLastSeen: extension?.[1] ?? null },
  });
  return { portfolio, reasons: explainSubscriptionsWithoutSuggestion({ ...portfolio, plan }, money) };
}

describe("Savings Engine: subscriptions without a suggestion", () => {
  it("asks for app logs when partial web data shows little use", () => {
    const rows = [{ subscription_id: "spotify", user_id: "u1", usage_date: day(-3), active_seconds: 600, sessions: 1 }];
    const { reasons } = run("premium", [sub("spotify", "music")], rows, [day(-40), day(0)]);
    expect(reasons[0]).toMatchObject({ kind: "waiting", judgeFrom: null });
    expect(reasons[0].reason).toMatch(/Only partly measured/);
  });

  it("explains a subscription with one logged use that it is still collecting usage", () => {
    const rows = [{ subscription_id: "claude", user_id: "u1", usage_date: day(-1), active_seconds: 0, manual_sessions: 1, sessions: 1 }];
    const { portfolio, reasons } = run("premium", [sub("claude", "productivity", 21.78)], rows);
    expect(portfolio.savings.opportunities.filter((o) => o.subscriptionIds.includes("claude"))).toHaveLength(0);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatchObject({ subscriptionId: "claude", kind: "waiting" });
    expect(reasons[0].reason).toMatch(/Collecting usage/);
    expect(reasons[0].judgeFrom && reasons[0].judgeFrom > portfolio.today).toBe(true);
  });

  it("asks for usage when there is none, worded for the plan", () => {
    expect(run("premium", [sub("netflix", "streaming")], []).reasons[0].reason).toMatch(/extension/);
    expect(run("free", [sub("netflix", "streaming")], []).reasons[0].reason).toMatch(/Log a use/);
  });

  it("calls a well-used subscription good value and leaves out ones that have a suggestion", () => {
    const rows: any[] = [];
    for (let i = 0; i < 40; i++) {
      rows.push({ subscription_id: "spotify", user_id: "u1", usage_date: day(-i), active_seconds: 2400, sessions: 1 });
      rows.push({ subscription_id: "other", user_id: "u1", usage_date: day(-i), active_seconds: 600, sessions: 1 });
    }
    const subs = [sub("spotify", "music"), sub("disney", "gaming", 9.99), sub("other", "news")];
    const { portfolio, reasons } = run("premium", subs, rows, [day(-40), day(0)]);
    const withSuggestion = new Set(portfolio.savings.opportunities.flatMap((o) => o.subscriptionIds));
    expect(withSuggestion.has("disney")).toBe(true);
    expect(reasons.map((r) => r.subscriptionId)).not.toContain("disney");
    // Spotify is mostly used in its apps: web data can't prove low use, but daily web use proves use.
    const spotify = reasons.find((r) => r.subscriptionId === "spotify");
    expect(spotify?.kind).toBe("fine");
    expect(spotify?.reason).toMatch(/website alone/);
    const other = reasons.find((r) => r.subscriptionId === "other");
    expect(other?.kind).toBe("fine");
    expect(other?.reason).toMatch(/Used on 30 of the last 30 days.*nothing to change/);
  });
});
