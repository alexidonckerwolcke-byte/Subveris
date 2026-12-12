import { describe, expect, it } from "vitest";
import { buildPortfolioIntelligence } from "../shared/intelligence/index";
import { buildGettingStartedSteps } from "../client/src/components/intelligence/getting-started";

const now = new Date("2026-12-12T12:00:00Z");
const day = (offset: number) => new Date(now.getTime() + offset * 86400000).toISOString().slice(0, 10);
const money = (usd: number) => `$${usd.toFixed(2)}`;

function overview(plan: "free" | "premium", subscriptions: any[], usageRows: any[], extension: { first: string; last: string } | null = null) {
  const portfolio = buildPortfolioIntelligence({
    subscriptions,
    usageRows,
    history: [],
    actions: [],
    now,
    timeZone: "UTC",
    tracking: extension ? { extensionFirstSeen: extension.first, extensionLastSeen: extension.last } : { extensionFirstSeen: null, extensionLastSeen: null },
  });
  return { ...portfolio, plan };
}

const sub = (id: string) => ({
  id, user_id: "u1", name: id, amount: 10, currency: "USD", frequency: "monthly", category: "streaming",
  status: "active", is_detected: false, next_billing_at: day(10), created_at: day(-60), website_domain: `${id}.com`,
});

describe("dashboard get started checklist", () => {
  it("starts with nothing done and points a new user at adding subscriptions", () => {
    const steps = buildGettingStartedSteps(overview("premium", [], []), money);
    expect(steps.map((step) => step.id)).toEqual(["add", "track", "history", "act"]);
    expect(steps.every((step) => !step.done)).toBe(true);
    expect(steps[0].action?.href).toBe("/subscriptions?onboarding=add");
    expect(steps[1].title).toBe("Install the browser extension");
  });

  it("asks Free users to log uses and ticks that off once they did", () => {
    const before = buildGettingStartedSteps(overview("free", [sub("netflix")], []), money);
    expect(before[0].done).toBe(true);
    expect(before[1].title).toBe("Log a use when you use a service");
    expect(before[1].done).toBe(false);

    const rows = [{ subscription_id: "netflix", user_id: "u1", usage_date: day(-1), active_seconds: 0, manual_sessions: 1, sessions: 1 }];
    const after = buildGettingStartedSteps(overview("free", [sub("netflix")], rows), money);
    expect(after[1].done).toBe(true);
    expect(after[2].done).toBe(false);
    expect(after[2].detail).toMatch(/start around/);
  });

  it("marks the usage history step done after 14 days of extension data", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({ subscription_id: "netflix", user_id: "u1", usage_date: day(-i), active_seconds: 1800, sessions: 1 }));
    const steps = buildGettingStartedSteps(overview("premium", [sub("netflix")], rows, { first: day(-20), last: day(0) }), money);
    expect(steps[1].done).toBe(true);
    expect(steps[2].done).toBe(true);
  });
});
