import { costPerUseScore } from "@shared/intelligence/score";
import type { SubscriptionIntelligence } from "@/lib/intelligence";

export type CostPerUseRating = "great" | "good" | "fair" | "poor" | "unused" | "unknown";

export interface CostPerUseRow {
  item: SubscriptionIntelligence;
  rating: CostPerUseRating;
  /** 0-100, the same "cost per use" factor the Value Score uses. Null without usage data. */
  value: number | null;
  /** What one use cost, in the subscription's currency: per use this month, or else per active day in the last 30 days. */
  costPerUse: number | null;
  /** Uses this month when the cost is per use; null when it is per active day. */
  uses: number | null;
}

/** Uses this month, the same counter as the subscription card. */
export function usesThisMonth(item: SubscriptionIntelligence): number {
  const fromCard = (item.subscription as { usesThisMonth?: number }).usesThisMonth;
  if (typeof fromCard === "number") return fromCard;
  const monthly = item.usage.monthly;
  return monthly?.length ? monthly[monthly.length - 1].sessions : 0;
}

export const COST_PER_USE_LABEL: Record<CostPerUseRating, string> = {
  great: "Great value",
  good: "Good value",
  fair: "Fair value",
  poor: "Poor value",
  unused: "Not used",
  unknown: "No usage data",
};

function ratingFor(value: number): CostPerUseRating {
  if (value >= 75) return "great";
  if (value >= 50) return "good";
  if (value >= 25) return "fair";
  return "poor";
}

function hasUsageEvidence(item: SubscriptionIntelligence) {
  return item.usage.coverage.status === "measured" || item.usage.coverage.status === "manual";
}

const ORDER: Record<CostPerUseRating, number> = { unused: 0, poor: 1, fair: 1, good: 1, great: 1, unknown: 2 };

/**
 * One row per subscription: worst value first (paid but unused, then the most
 * expensive per use), subscriptions without usage data last.
 */
export function costPerUseRows(items: SubscriptionIntelligence[]): CostPerUseRow[] {
  return items
    .map((item): CostPerUseRow => {
      const { usage, subscription } = item;
      // Per use this month, exactly as the subscription card shows it.
      const uses = usesThisMonth(item);
      if (uses > 0) {
        const value = costPerUseScore(subscription.monthlyCostUSD / uses);
        return { item, rating: ratingFor(value), value, costPerUse: subscription.monthlyCost / uses, uses };
      }
      // No use yet this month (e.g. on the 1st): per active day over the last 30 days.
      if (usage.activeDays30 > 0 && usage.costPerActiveDayUSD !== null && usage.costPerActiveDay !== null) {
        const value = costPerUseScore(usage.costPerActiveDayUSD);
        return { item, rating: ratingFor(value), value, costPerUse: usage.costPerActiveDay, uses: null };
      }
      if (hasUsageEvidence(item) && usage.activeDays30 === 0) {
        return { item, rating: "unused", value: 0, costPerUse: null, uses: null };
      }
      return { item, rating: "unknown", value: null, costPerUse: null, uses: null };
    })
    .sort((a, b) => {
      if (ORDER[a.rating] !== ORDER[b.rating]) return ORDER[a.rating] - ORDER[b.rating];
      if (a.rating === "unused" || a.rating === "unknown") {
        return b.item.subscription.monthlyCostUSD - a.item.subscription.monthlyCostUSD;
      }
      return (a.value ?? 0) - (b.value ?? 0) || b.item.subscription.monthlyCostUSD - a.item.subscription.monthlyCostUSD;
    });
}
