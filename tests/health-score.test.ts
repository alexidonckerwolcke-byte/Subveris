import { describe, expect, it, vi } from "vitest";
import {
  calculateHealthScore,
  calculatePotentialSavings,
  getCurrentMonthUsageCount,
  getSubscriptionUsageCount,
  getSubscriptionActivitySignal,
  getSubscriptionPriorityScore,
  getSubscriptionsForPotentialSavings,
  sortSubscriptionsByActionability,
} from "../client/src/lib/health-score";

describe("usage-based subscription health", () => {
  const now = new Date("2026-11-21T12:00:00.000Z");

  it("does not mistake missing usage telemetry for confirmed zero use", () => {
    const score = calculateHealthScore({
      id: "canva",
      usage_month: "2026-11",
      monthly_usage_count: 0,
      last_used_at: null,
    }, now, "UTC");

    expect(score.score).toBe(0);
    expect(score.category).toBe("unknown");
    expect(score.usageFrequency).toBeNull();
    expect(score.dataQuality).toBe("missing");
  });

  it("shows a stronger activity signal for recorded recent use than for no recorded use", () => {
    const usedScore = calculateHealthScore({
      id: "ps-plus",
      usage_month: "2026-11",
      monthly_usage_count: 3,
      last_used_at: "2026-11-20T12:00:00.000Z",
      amount: 20,
      frequency: "monthly",
    }, now, "UTC");
    const noRecentUseScore = calculateHealthScore({
      id: "canva",
      usage_month: "2026-11",
      monthly_usage_count: 0,
      last_used_at: "2026-10-01T12:00:00.000Z",
      amount: 10,
      frequency: "monthly",
    }, now, "UTC");

    expect(usedScore.score).toBeGreaterThan(noRecentUseScore.score ?? -1);
    expect(usedScore.category).not.toBe("critical");
    expect(noRecentUseScore.category).toBe("critical");
  });

  it("reduces the score for weak usage when monthly spend has greater account impact", () => {
    const commonUsage = {
      usage_month: "2026-11",
      monthly_usage_count: 0,
      last_used_at: "2026-10-01T12:00:00.000Z",
    };

    const lowSpendImpact = calculateHealthScore(commonUsage, now, "UTC", 0.1);
    const highSpendImpact = calculateHealthScore(commonUsage, now, "UTC", 1);

    expect(highSpendImpact.score).toBeLessThan(lowSpendImpact.score);
    expect(highSpendImpact.category).toBe("critical");
  });

  it("treats a stale monthly usage count as unavailable rather than a measured zero", () => {
    expect(getCurrentMonthUsageCount({
      usage_month: "2026-10",
      monthly_usage_count: 4,
      usage_count: 27,
    }, now, "UTC")).toBeNull();
  });

  it("treats unknown usage as zero for the displayed usage count", () => {
    expect(getSubscriptionUsageCount({
      usage_month: "2026-10",
      monthly_usage_count: 0,
    }, now)).toBe(0);
  });

    it("reports unknown activity as missing data, not a low-activity signal", () => {
      const subscription = {
        status: "active",
        usage_month: "2026-10",
        monthly_usage_count: 0,
        usage_count: 0,
        last_used_at: null,
      };

      expect(getSubscriptionActivitySignal(subscription, now, "UTC")).toBe("missing-data");
    });

    it("reports low activity only when current-month zero usage has activity evidence", () => {
      expect(getSubscriptionActivitySignal({
        status: "active",
        usage_month: "2026-11",
        monthly_usage_count: 0,
        usage_count: 5,
        last_used_at: "2026-11-01T12:00:00.000Z",
    }, now, "UTC")).toBe("unused");
    });

    it("combines current use, recency, spend, renewal, and status in the shared priority", () => {
      const now = new Date("2026-11-21T12:00:00.000Z");
      const expensiveHealthy = {
        id: "expensive-healthy",
        status: "active",
        amount: 50,
        usage_month: "2026-11",
        monthly_usage_count: 12,
        last_used_at: "2026-11-20T12:00:00.000Z",
        next_billing_at: "2026-12-20",
      };
      const cheapUnused = {
        id: "cheap-unused",
        status: "unused",
        amount: 5,
        usage_month: "2026-11",
        monthly_usage_count: 0,
        usage_count: 10,
        last_used_at: "2026-08-01T12:00:00.000Z",
        next_billing_at: "2026-11-25",
      };

      expect(getSubscriptionPriorityScore(cheapUnused, 0.1, now, "UTC"))
        .toBeGreaterThan(getSubscriptionPriorityScore(expensiveHealthy, 1, now, "UTC"));
      expect(getSubscriptionPriorityScore({
        ...expensiveHealthy,
        next_billing_at: "2026-11-22",
      }, 1, now, "UTC")).toBeGreaterThan(
        getSubscriptionPriorityScore(expensiveHealthy, 1, now, "UTC"),
      );
      expect(getSubscriptionPriorityScore({
        ...cheapUnused,
        status: "to-cancel",
      }, 0.1, now, "UTC")).toBe(100);
    });

    it("ranks pending cancellations first, then combines price with usage risk", () => {
      const rows = [
        {
        id: "low-cost-unused",
        status: "unused",
        amount: 14,
        usage_month: "2026-11",
        monthly_usage_count: 0,
        usage_count: 10,
        last_used_at: "2026-11-18T12:00:00.000Z",
      },
      {
        id: "high-cost-active",
        status: "active",
        amount: 50,
        last_used_at: "2026-11-18T12:00:00.000Z",
        usage_month: "2026-11",
        monthly_usage_count: 10,
      },
      {
        id: "small-cost",
        status: "active",
        amount: 5,
        usage_month: "2026-11",
        monthly_usage_count: 1,
        last_used_at: "2026-11-20T12:00:00.000Z",
      },
      { id: "cancel-pending", status: "to-cancel", amount: 1 },
    ];

    expect(sortSubscriptionsByActionability(rows, now).map((sub) => sub.id))
      .toEqual(["cancel-pending", "low-cost-unused", "small-cost", "high-cost-active"]);
  });

  it("prioritizes higher monthly cost when two subscriptions have equivalent evidence", () => {
    const rows = [
      {
        id: "five-dollar",
        status: "active",
        amount: 5,
        usage_month: "2026-11",
        monthly_usage_count: 1,
        last_used_at: "2026-11-20T12:00:00.000Z",
      },
      {
        id: "fifty-dollar",
        status: "active",
        amount: 50,
        usage_month: "2026-11",
        monthly_usage_count: 1,
        last_used_at: "2026-11-20T12:00:00.000Z",
      },
    ];

    expect(sortSubscriptionsByActionability(rows, now).map((sub) => sub.id))
      .toEqual(["fifty-dollar", "five-dollar"]);
  });
});

describe("potential savings deletion filtering", () => {
  it("excludes a soft-deleted row even when its status is still active", () => {
    const savings = calculatePotentialSavings([
      {
        id: "deleted-active",
        name: "Netflix",
        status: "active",
        deleted_at: "2026-04-05T00:00:00.000Z",
        amount: 15.99,
        frequency: "monthly",
      },
    ]);

    expect(savings).toBe(0);
  });

  it("excludes detected candidates even when they would otherwise qualify as savings", () => {
    const savings = calculatePotentialSavings([
      {
        id: "detected-camel-case",
        name: "Netflix candidate",
        status: "active",
        isDetected: true,
        amount: 20,
        frequency: "monthly",
      },
      {
        id: "detected-snake-case",
        name: "Spotify candidate",
        status: "active",
        is_detected: "true",
        amount: 10,
        frequency: "monthly",
      },
    ]);

    expect(savings).toBe(0);
  });

  it("includes explicitly unused subscriptions even when they have never been used", () => {
    const subscriptions = [{
      id: "never-used",
      amount: 12,
      frequency: "monthly",
      status: "unused",
      usage_count: 0,
      monthly_usage_count: 0,
      last_used_at: null,
    }];

    expect(getSubscriptionsForPotentialSavings(subscriptions)).toEqual(subscriptions);
    expect(calculatePotentialSavings(subscriptions)).toBe(12);
  });

  it("includes subscriptions marked to cancel", () => {
    const subscriptions = [{
      id: "cancel-subscription",
      amount: 8,
      frequency: "monthly",
      status: "to-cancel",
      usage_count: 0,
      last_used_at: null,
    }];

    expect(getSubscriptionsForPotentialSavings(subscriptions)).toEqual(subscriptions);
    expect(calculatePotentialSavings(subscriptions)).toBe(8);
  });

  it("converts each subscription to USD before the display layer formats the total", () => {
    const convertAmount = vi.fn((amount: number) => amount * 1.1);
    const savings = calculatePotentialSavings(
      [{
        amount: 20,
        currency: "EUR",
        frequency: "monthly",
        status: "unused",
        usage_month: "2026-11",
        monthly_usage_count: 0,
        usage_count: 1,
        last_used_at: "2026-10-01T00:00:00.000Z",
      }],
      convertAmount,
      new Date("2026-11-21T12:00:00.000Z")
    );

    expect(savings).toBe(22);
    expect(convertAmount).toHaveBeenCalledWith(20, "EUR", "USD");
  });

  it("includes active subscriptions unused for more than 30 days", () => {
    expect(calculatePotentialSavings([
      {
        id: "used-subscription",
        amount: 20,
        frequency: "monthly",
        status: "active",
        usage_month: "2026-11",
        monthly_usage_count: 0,
        last_used_at: "2026-10-01T00:00:00.000Z",
      },
    ], undefined, new Date("2026-11-21T12:00:00.000Z"))).toBe(20);
  });

  it("does not include active subscriptions used within the last 30 days", () => {
    expect(calculatePotentialSavings([
      {
        id: "recently-used",
        amount: 20,
        frequency: "monthly",
        status: "active",
        usage_month: "2026-11",
        monthly_usage_count: 0,
        last_used_at: "2026-11-01T12:00:00.000Z",
      },
    ], undefined, new Date("2026-11-21T12:00:00.000Z"))).toBe(0);
  });

  it("does not include stale active subscriptions when current-month usage is recorded", () => {
    const subscriptions = [{
      id: "used-this-month",
      amount: 20,
      frequency: "monthly",
      status: "active",
      usage_month: "2026-11",
      monthly_usage_count: 1,
      last_used_at: "2026-10-01T00:00:00.000Z",
    }];

    expect(getSubscriptionsForPotentialSavings(subscriptions, new Date("2026-11-21T12:00:00.000Z"))).toEqual([]);
    expect(calculatePotentialSavings(subscriptions, undefined, new Date("2026-11-21T12:00:00.000Z"))).toBe(0);
  });
});
