import { describe, expect, it } from "vitest";
import {
  generateRecommendationsFromSubscriptions,
  getRecommendationsWithUsageFallback,
  sortRecommendationsByActionability,
} from "./recommendations";
import { getAccountMonthKey } from "./account-time-zone";

describe("getRecommendationsWithUsageFallback", () => {
  const unusedSubscription = {
    id: "unused-sub",
    name: "Unused Service",
    amount: 12,
    currency: "USD",
    frequency: "monthly",
    status: "unused",
    monthly_usage_count: 0,
    usage_month: getAccountMonthKey(),
    usage_count: 2,
    last_used_at: new Date().toISOString(),
  };

  it("restores usage-based actions when Gemini has no usable recommendation", () => {
    const recommendations = getRecommendationsWithUsageFallback([], [unusedSubscription]);

    expect(recommendations).toEqual([
      expect.objectContaining({
        subscriptionId: "unused-sub",
        source: "usage",
        savings: 12,
        title: "Cancel Unused Service",
      }),
    ]);
  });

  it("keeps valid Gemini recommendations instead of replacing them with rules", () => {
    const geminiRecommendation = {
      ...generateRecommendationsFromSubscriptions([unusedSubscription])[0],
      title: "Review this subscription",
      source: "gemini" as const,
    };

    expect(
      getRecommendationsWithUsageFallback([geminiRecommendation], [unusedSubscription])
    ).toEqual([geminiRecommendation]);
  });

  it("falls back when Gemini references a subscription outside the visible data", () => {
    const unknownRecommendation = {
      ...generateRecommendationsFromSubscriptions([unusedSubscription])[0],
      subscriptionId: "other-user-sub",
      source: "gemini" as const,
    };

    expect(
      getRecommendationsWithUsageFallback([unknownRecommendation], [unusedSubscription])
    ).toEqual([
      expect.objectContaining({
        subscriptionId: "unused-sub",
        source: "usage",
      }),
    ]);
  });

  it("does not create usage-based actions for deleted or unapproved subscriptions", () => {
    expect(
      getRecommendationsWithUsageFallback([], [
        { ...unusedSubscription, status: "deleted" },
        { ...unusedSubscription, id: "pending-sub", is_detected: true },
      ])
    ).toEqual([]);
  });

  it("creates a review action for active subscriptions with unknown current usage", () => {
    const recommendations = getRecommendationsWithUsageFallback([], [{
      id: "unknown-active",
      name: "Unknown Active",
      status: "active",
      amount: 30,
      currency: "USD",
      frequency: "monthly",
      usage_month: "2026-10",
      monthly_usage_count: 0,
      usage_count: 0,
      last_used_at: null,
    }]);

    expect(recommendations).toEqual([
      expect.objectContaining({
        subscriptionId: "unknown-active",
        source: "usage",
        title: "Review usage data for Unknown Active",
        savings: 0,
        savingsEstimateAvailable: false,
      }),
    ]);
    expect(recommendations[0].description).toContain("not evidence that the subscription is unused");
  });

  it("does not recommend cancelling an unused subscription when current usage data is missing", () => {
    const [recommendation] = generateRecommendationsFromSubscriptions([
      { ...unusedSubscription, monthly_usage_count: 0, usage_month: "2026-10" },
    ]);

    expect(recommendation).toMatchObject({
      type: "alternative",
      title: "Review Unused Service",
      savings: 0,
      savingsEstimateAvailable: false,
    });
    expect(recommendation.description).toContain("Recent usage has not been recorded");
  });

  it("does not treat an unused status with stale telemetry as a confirmed cancellation action", () => {
    const sub = {
      ...unusedSubscription,
      usage_month: "2026-10",
    };
    const [fallbackRecommendation] = generateRecommendationsFromSubscriptions([sub]);
    const geminiRecommendation = {
      ...fallbackRecommendation,
      type: "cancel" as const,
      source: "gemini" as const,
    };

    expect(fallbackRecommendation.savingsEstimateAvailable).toBe(false);
    expect(getRecommendationsWithUsageFallback([geminiRecommendation], [sub])[0])
      .toMatchObject({
        source: "usage",
        type: "alternative",
        savingsEstimateAvailable: false,
      });
  });

  it("recommends reviewing an unused subscription when current recorded use conflicts with its status", () => {
    const sub = { ...unusedSubscription, monthly_usage_count: 2 };
    const [recommendation] = generateRecommendationsFromSubscriptions([sub]);
    const geminiRecommendation = {
      ...recommendation,
      type: "cancel" as const,
      source: "gemini" as const,
    };

    expect(recommendation).toMatchObject({
      type: "alternative",
      title: "Review Unused Service",
      savings: 0,
      savingsEstimateAvailable: false,
    });
    expect(recommendation.description).toContain("status may be out of date");
    expect(getRecommendationsWithUsageFallback([geminiRecommendation], [sub])[0])
      .toMatchObject({
        source: "usage",
        type: "alternative",
        savingsEstimateAvailable: false,
      });
  });

  it("ranks to-cancel and evidence-backed unused subscriptions ahead of active ones", () => {
    const subscriptions = [
      {
        id: "active",
        status: "active",
        usage_month: getAccountMonthKey(),
        monthly_usage_count: 5,
        last_used_at: new Date().toISOString(),
      },
      {
        id: "unused",
        status: "unused",
        usage_month: getAccountMonthKey(),
        monthly_usage_count: 0,
        usage_count: 1,
        last_used_at: "2026-09-01T00:00:00.000Z",
      },
      { id: "to-cancel", status: "to-cancel" },
    ];
    const recommendations = subscriptions.map((sub, index) => ({
      id: sub.id,
      type: "cancel" as const,
      title: sub.id,
      description: sub.id,
      currentCost: 10,
      suggestedCost: 0,
      savings: 10,
      currency: "USD",
      subscriptionId: sub.id,
      confidence: [1, 0.6, 0.4][index],
      savingsEstimateAvailable: true,
    }));

    expect(sortRecommendationsByActionability(recommendations, subscriptions).map((item) => item.subscriptionId))
      .toEqual(["to-cancel", "unused", "active"]);
  });

  it("prioritizes the higher monthly cost across recommendation types and statuses", () => {
    const subscriptions = [
      { id: "canva", status: "unused", amount: 5, currency: "USD", frequency: "monthly" },
      { id: "xbox", status: "active", amount: 50, currency: "USD", frequency: "monthly" },
    ];
    const recommendations = subscriptions.map((sub) => ({
      id: sub.id,
      type: "alternative" as const,
      title: sub.id,
      description: sub.id,
      currentCost: sub.amount,
      suggestedCost: sub.amount,
      savings: 0,
      currency: sub.currency,
      subscriptionId: sub.id,
      confidence: 0.8,
      savingsEstimateAvailable: false,
    }));

    expect(sortRecommendationsByActionability(recommendations, subscriptions).map((item) => item.subscriptionId))
      .toEqual(["xbox", "canva"]);
  });

  it("uses the nearest renewal and converted savings to break actionability ties", () => {
    const subscriptions = [
      { id: "later", status: "unused", next_billing_at: "2026-12-10" },
      { id: "sooner", status: "unused", next_billing_at: "2026-11-25" },
    ];
    const recommendations = subscriptions.map((sub) => ({
      id: sub.id,
      type: "cancel" as const,
      title: sub.id,
      description: sub.id,
      currentCost: 10,
      suggestedCost: 0,
      savings: sub.id === "later" ? 20 : 10,
      currency: "USD",
      subscriptionId: sub.id,
      confidence: 0.8,
      savingsEstimateAvailable: true,
    }));

    expect(sortRecommendationsByActionability(
      recommendations,
      subscriptions,
      (amount) => amount,
      new Date("2026-11-21T12:00:00.000Z"),
    ).map((item) => item.subscriptionId)).toEqual(["sooner", "later"]);
  });

  it("uses normalized savings to rank otherwise equivalent actions across currencies", () => {
    const subscriptions = [
      { id: "lower-impact", status: "unused", amount: 10, currency: "USD" },
      { id: "higher-impact", status: "unused", amount: 8, currency: "EUR" },
    ];
    const recommendations = subscriptions.map((sub) => ({
      id: sub.id,
      type: "cancel" as const,
      title: sub.id,
      description: sub.id,
      currentCost: 10,
      suggestedCost: 0,
      savings: sub.id === "lower-impact" ? 10 : 8,
      currency: sub.id === "lower-impact" ? "USD" : "EUR",
      subscriptionId: sub.id,
      confidence: 0.8,
      savingsEstimateAvailable: true,
    }));

    expect(sortRecommendationsByActionability(
      recommendations,
      subscriptions,
      (amount, currency) => amount * (currency === "EUR" ? 2 : 1),
    ).map((item) => item.subscriptionId)).toEqual(["higher-impact", "lower-impact"]);
  });
});
