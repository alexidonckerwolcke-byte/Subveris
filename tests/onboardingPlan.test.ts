import { describe, expect, it } from "vitest";
import { buildPortfolioIntelligence } from "../shared/intelligence/index";
import { ADD_STEP, buildTourSteps, pickTourSubscription, tourStepIds } from "../client/src/lib/guided-tour-steps";

const now = new Date("2026-12-12T12:00:00Z");
const day = (offset: number) => new Date(now.getTime() + offset * 86400000).toISOString().slice(0, 10);
const money = (amount: number, currency: string) => `${currency} ${amount.toFixed(2)}`;
const sub = (id: string, name: string, category: string, amount: number, extra: Record<string, unknown> = {}) => ({
  id, user_id: "u1", name, amount, currency: "EUR", frequency: "monthly", category,
  status: "active", is_detected: false, next_billing_at: day(10), created_at: day(-90), website_domain: `${id}.com`, ...extra,
});

function overviewFor(plan: "free" | "premium" | "family", subscriptions: any[], usageRows: any[] = [], extension = true) {
  const portfolio = buildPortfolioIntelligence({
    subscriptions, usageRows, history: [], actions: [], now, timeZone: "UTC",
    tracking: extension ? { extensionFirstSeen: day(-60), extensionLastSeen: day(0) } : { extensionFirstSeen: null, extensionLastSeen: null },
  });
  return { ...portfolio, plan };
}

function steps(plan: "free" | "premium" | "family", subscriptions: any[], usageRows: any[] = [], focusId?: string) {
  const overview = overviewFor(plan, subscriptions, usageRows);
  const id = focusId ?? pickTourSubscription(overview)!;
  const focus = overview.subscriptions.find((item) => item.subscription.id === id)!;
  return buildTourSteps({ tier: plan, overview, focus, money });
}

describe("guided tour", () => {
  it("starts by adding a real subscription and waits for it to be saved", () => {
    expect(ADD_STEP.route).toBe("/subscriptions?onboarding=add");
    expect(ADD_STEP.waitFor).toBe("subscription-added");
  });

  it("walks every plan through pay, use and change, ending on the dashboard", () => {
    for (const plan of ["free", "premium", "family"] as const) {
      const ids = tourStepIds(plan);
      expect(ids.slice(0, 3)).toEqual(["subscription", "calendar", "usage"]);
      expect(ids).toContain("savings");
      expect(ids.at(-1)).toBe("finish");
      const built = steps(plan, [sub("netflix", "Netflix", "streaming", 13.99)]);
      expect(built.map((step) => step.id)).toEqual(ids);
      expect(built.every((step) => step.title && step.body && step.route.startsWith("/"))).toBe(true);
    }
  });

  it("shows Free users the paid pages locked, with the plan that unlocks each one", () => {
    const built = steps("free", [sub("netflix", "Netflix", "streaming", 13.99)]);
    const locked = built.filter((step) => step.locked);
    expect(locked.map((step) => [step.id, step.locked])).toEqual([
      ["extension", "premium"], ["score", "premium"], ["price", "premium"], ["assistant", "premium"], ["family", "family"],
    ]);
    for (const step of locked) {
      expect(step.targets).toEqual(['[data-tour="plan-gate"]']);
      expect(step.instruction).toMatch(/^Upgrade to (Premium|Family) to unlock it/);
      expect(step.waitFor).toBeUndefined();
    }
    expect(locked.find((step) => step.id === "score")!.body).toContain("Netflix");
    expect(built.filter((step) => !step.locked).map((step) => step.id)).toEqual(["subscription", "calendar", "usage", "savings", "savings-focus", "finish"]);
  });

  it("locks only Family Sharing for Premium, and nothing for Family", () => {
    const subs = [sub("netflix", "Netflix", "streaming", 13.99)];
    expect(steps("premium", subs).filter((step) => step.locked).map((step) => step.id)).toEqual(["family"]);
    expect(steps("premium", subs).find((step) => step.id === "family")!.title).toBe("Family Sharing is part of the Family plan");
    expect(steps("family", subs).some((step) => step.locked)).toBe(false);
  });

  it("talks about the user's own subscription and highlights it on each page", () => {
    const built = steps("premium", [sub("netflix", "Netflix", "streaming", 13.99)]);
    const byId = Object.fromEntries(built.map((step) => [step.id, step]));

    expect(byId.subscription.title).toBe("Netflix is on your list");
    expect(byId.subscription.body).toContain("EUR 13.99 per month");
    expect(byId.subscription.body).toContain("December 22, 2026");
    expect(byId.subscription.targets).toEqual(['[data-testid="subscription-card-netflix"]']);
    expect(byId.calendar.body).toContain("Netflix renews on December 22, 2026");
    expect(byId.usage.targets).toEqual(['[data-testid="usage-row-netflix"]']);
    expect(byId.usage.waitFor).toBe("usage-logged");
    expect(byId.price.targets).toEqual(['[data-testid="price-netflix"]']);
    expect(byId.score.targets[0]).toBe('[data-testid="score-netflix"]');
    expect(byId.assistant.waitFor).toBe("assistant-asked");
  });

  it("explains why a just-added subscription has no saving yet", () => {
    const overview = overviewFor("free", [sub("netflix", "Netflix", "streaming", 13.99, { created_at: day(0) })], [], false);
    const built = buildTourSteps({ tier: "free", overview, focus: overview.subscriptions[0], money });
    const focus = built.find((step) => step.id === "savings-focus")!;
    expect(focus.title).toBe("No suggestion for Netflix yet");
    expect(focus.targets[0]).toBe('[data-tour="no-suggestion-netflix"]');
    expect(focus.body.length).toBeGreaterThan(10);
  });

  it("points at the user's saving when there is one", () => {
    const rows: any[] = [];
    for (let i = 0; i < 40; i++) rows.push({ subscription_id: "spotify", user_id: "u1", usage_date: day(-i), active_seconds: 2400, sessions: 1 });
    const subs = [sub("spotify", "Spotify", "music", 10.99), sub("disney", "Disney+", "gaming", 9.99)];
    const overview = overviewFor("premium", subs, rows);
    const picked = pickTourSubscription(overview);
    const opportunity = overview.savings.opportunities.find((item) => item.primarySubscriptionId === picked);
    expect(opportunity).toBeTruthy();

    const focusStep = steps("premium", subs, rows).find((step) => step.id === "savings-focus")!;
    expect(focusStep.title).toBe(`A suggestion for ${opportunity!.primarySubscriptionId === "disney" ? "Disney+" : "Spotify"}`);
    expect(focusStep.targets[0]).toBe(`[data-testid="opportunity-${opportunity!.key}"]`);
    expect(focusStep.instruction).toContain("I did this");
  });

  it("shows the monthly cost for subscriptions not billed monthly", () => {
    const built = steps("free", [sub("adobe", "Adobe", "productivity", 120, { frequency: "yearly" })]);
    expect(built[0].body).toContain("EUR 120.00 per year, which is EUR 10.00 a month.");
  });
});
