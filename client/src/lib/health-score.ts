import { calculateMonthlyCost, parseSubscriptionRenewalDate } from "./utils";
import { getAccountMonthKey, getAccountTimeZone } from "./account-time-zone";

export function getCurrentMonthUsageCount(
  sub: any,
  now = new Date(),
  timeZone = getAccountTimeZone(),
): number | null {
  const usageMonth = (sub?.usage_month ?? sub?.usageMonth) as string | null;
  const monthlyUsageCount = (sub?.monthly_usage_count ?? sub?.monthlyUsageCount) as number | undefined;

  if (monthlyUsageCount !== undefined && usageMonth === getAccountMonthKey(now, timeZone)) {
    const count = Number(monthlyUsageCount);
    return Number.isFinite(count) && count >= 0 ? count : null;
  }

  const legacyMonthlyCount = sub?.sessionsPerMonth ?? sub?.sessionCount;
  if (legacyMonthlyCount !== undefined) {
    const count = Number(legacyMonthlyCount);
    return Number.isFinite(count) && count >= 0 ? count : null;
  }
  return null;
}

export function getSubscriptionUsageCount(sub: any, now = new Date()): number {
  return getCurrentMonthUsageCount(sub, now) ?? 0;
}

export function getSubscriptionLastUsedDate(sub: any): Date | null {
  const lastUsedCandidate = sub?.lastUsedDate || sub?.last_used_at || sub?.lastUsed || sub?.last_used || sub?.lastUsedAt || sub?.last_used_date;
  if (!lastUsedCandidate) return null;

  const parsed = new Date(lastUsedCandidate);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function hasSubscriptionActivityEvidence(
  sub: any,
  now = new Date(),
  timeZone = getAccountTimeZone(),
): boolean {
  const currentMonthUsage = getCurrentMonthUsageCount(sub, now, timeZone);
  if (currentMonthUsage !== null && currentMonthUsage > 0) return true;

  const lifetimeUsage = Number(sub?.usage_count ?? sub?.usageCount ?? 0);
  const activeSeconds = Number(sub?.total_active_seconds ?? sub?.totalActiveSeconds ?? 0);
  return Boolean(
    getSubscriptionLastUsedDate(sub) ||
    (Number.isFinite(lifetimeUsage) && lifetimeUsage > 0) ||
    (Number.isFinite(activeSeconds) && activeSeconds > 0)
  );
}

export type SubscriptionActivitySignal =
  | "missing-data"
  | "status-mismatch"
  | "unused"
  | "inactive"
  | "underused";

export function getSubscriptionActivitySignal(
  sub: any,
  now = new Date(),
  timeZone = getAccountTimeZone(),
): SubscriptionActivitySignal | null {
  const status = String(sub?.status || "").toLowerCase();
  if (status !== "active" && status !== "unused") return null;

  const usageCount = getCurrentMonthUsageCount(sub, now, timeZone);
  const lastUsed = getSubscriptionLastUsedDate(sub);
  if (usageCount === null) {
    return lastUsed && now.getTime() - lastUsed.getTime() > 60 * 86_400_000
      ? "inactive"
      : "missing-data";
  }
  if (status === "unused" && usageCount > 0) return "status-mismatch";
  const hasActivityEvidence = hasSubscriptionActivityEvidence(sub, now, timeZone);
  if (usageCount === 0 && !hasActivityEvidence) {
    return "missing-data";
  }
  if (status === "active" && usageCount > 0 && usageCount <= 2) return "underused";

  if (usageCount === 0) {
    if (lastUsed && now.getTime() - lastUsed.getTime() > 60 * 86_400_000) {
      return "inactive";
    }
    return "unused";
  }

  return null;
}

function getDaysUntilRenewal(sub: any, now: Date): number | null {
  const rawDate = sub?.nextBillingDate || sub?.next_billing_date || sub?.next_billing_at || sub?.next_billing;
  const date = parseSubscriptionRenewalDate(rawDate);
  if (!date) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const renewal = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.max(0, Math.ceil((renewal - today) / 86_400_000));
}

export function getSubscriptionPriorityScore(
  sub: any,
  monthlySpendImpact = 0,
  now = new Date(),
  timeZone = getAccountTimeZone(),
): number {
  const status = String(sub?.status || "").toLowerCase();
  if (status === "to-cancel") return 100;

  const usageCount = getCurrentMonthUsageCount(sub, now, timeZone);
  const lastUsed = getSubscriptionLastUsedDate(sub);
  const daysSinceUse = lastUsed
    ? Math.max(0, Math.floor((now.getTime() - lastUsed.getTime()) / 86_400_000))
    : null;
  const hasEvidence = hasSubscriptionActivityEvidence(sub, now, timeZone);
  const usageRisk = usageCount === null
    ? null
    : usageCount === 0
      ? hasEvidence ? 100 : null
      : Math.max(0, 100 - usageCount * 15);
  const recencyRisk = daysSinceUse === null
    ? null
    : Math.min(100, Math.round((daysSinceUse / 90) * 100));
  const evidenceRisks = [
    ...(usageRisk === null ? [] : [{ value: usageRisk, weight: 0.65 }]),
    ...(recencyRisk === null ? [] : [{ value: recencyRisk, weight: 0.35 }]),
  ];
  const riskWeight = evidenceRisks.reduce((sum, item) => sum + item.weight, 0);
  let activityRisk = riskWeight > 0
    ? evidenceRisks.reduce((sum, item) => sum + item.value * item.weight, 0) / riskWeight
    : 50;

  if (status === "unused" && hasEvidence) activityRisk = Math.min(100, activityRisk + 10);

  const spendImpact = Number.isFinite(monthlySpendImpact)
    ? Math.max(0, Math.min(1, monthlySpendImpact))
    : 0;
  const renewalDays = getDaysUntilRenewal(sub, now);
  const renewalUrgency = renewalDays === null
    ? 0
    : renewalDays <= 7
      ? 100
      : renewalDays <= 30
        ? 70
        : renewalDays <= 60
          ? 35
          : 0;
  const statusRisk = status === "unused" ? 100 : 0;

  return Math.round(
    activityRisk * 0.6 +
    spendImpact * 100 * 0.25 +
    renewalUrgency * 0.1 +
    statusRisk * 0.05
  );
}

export function getSubscriptionSpendImpactById(
  subscriptions: any[],
  convertToComparisonCurrency?: (amount: number, currency: string) => number,
): Map<string, number> {
  const monthlyCosts = (subscriptions || []).map((sub) => {
    const amount = calculateMonthlyCost(Number(sub?.amount) || 0, sub?.frequency || "monthly");
    const currency = String(sub?.currency || "USD").toUpperCase();
    return {
      sub,
      cost: convertToComparisonCurrency
        ? convertToComparisonCurrency(amount, currency)
        : amount,
      currency,
    };
  });
  const highestCostByCurrency = new Map<string, number>();
  for (const { cost, currency } of monthlyCosts) {
    highestCostByCurrency.set(currency, Math.max(highestCostByCurrency.get(currency) || 0, cost));
  }
  const highestCost = Math.max(0, ...monthlyCosts.map(({ cost }) => cost));
  return new Map(monthlyCosts.map(({ sub, cost, currency }) => [
    String(sub?.id),
    convertToComparisonCurrency
      ? (highestCost > 0 ? cost / highestCost : 0)
      : ((highestCostByCurrency.get(currency) || 0) > 0
        ? cost / (highestCostByCurrency.get(currency) || 1)
        : 0),
  ]));
}

export function sortSubscriptionsByActionability(
  subscriptions: any[],
  now = new Date(),
  convertToComparisonCurrency?: (amount: number, currency: string) => number,
): any[] {
  const impactById = getSubscriptionSpendImpactById(subscriptions, convertToComparisonCurrency);

  return [...(subscriptions || [])].sort((a, b) => {
    const aPriority = getSubscriptionPriorityScore(a, impactById.get(String(a?.id)) || 0, now);
    const bPriority = getSubscriptionPriorityScore(b, impactById.get(String(b?.id)) || 0, now);
    if (aPriority !== bPriority) return bPriority - aPriority;
    return String(a?.name || "").localeCompare(String(b?.name || ""));
  });
}

export interface HealthScore {
  subscriptionId: string;
  score: number;
  category: "excellent" | "healthy" | "review" | "critical" | "unknown";
  usageFrequency: number | null;
  recency: number | null;
  dataQuality: "complete" | "limited" | "missing";
}

/**
 * Score recorded activity and recency, then apply a relative spend penalty
 * when usage is weak so high-cost subscriptions receive more review priority.
 */
export function calculateHealthScore(
  sub: any,
  now = new Date(),
  timeZone = getAccountTimeZone(),
  monthlySpendImpact = 0,
): HealthScore {
  const sessionsPerMonth = getCurrentMonthUsageCount(sub, now, timeZone);
  const lastUsedDate = getSubscriptionLastUsedDate(sub);
  const hasMonthlyUsage = sessionsPerMonth !== null;
  const hasLastUsedDate = lastUsedDate !== null;
  const hasEvidence = hasSubscriptionActivityEvidence(sub, now, timeZone);
  const usageScore = hasEvidence && hasMonthlyUsage
    ? Math.min(100, sessionsPerMonth * 25)
    : null;

  const daysSinceUse = lastUsedDate
    ? Math.max(0, Math.floor((now.getTime() - lastUsedDate.getTime()) / 86_400_000))
    : null;
  const recencyScore = daysSinceUse === null
    ? null
    : Math.max(0, Math.round(100 - (daysSinceUse / 90) * 100));

  const availableScores = [
    ...(usageScore === null ? [] : [{ score: usageScore, weight: 0.65 }]),
    ...(recencyScore === null ? [] : [{ score: recencyScore, weight: 0.35 }]),
  ];
  const totalWeight = availableScores.reduce((sum, item) => sum + item.weight, 0);
  const activityScore = hasEvidence && totalWeight > 0
    ? Math.round(availableScores.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight)
    : null;
  const spendImpact = Number.isFinite(monthlySpendImpact)
    ? Math.max(0, Math.min(1, monthlySpendImpact))
    : 0;
  const priorityScore = getSubscriptionPriorityScore(sub, spendImpact, now, timeZone);
  const finalScore = activityScore === null
    ? null
    : Math.round((activityScore * 0.7) + ((100 - priorityScore) * 0.3));

  // Determine category
  let category: HealthScore["category"] = "unknown";
  if (finalScore !== null) {
    if (finalScore >= 80) category = "excellent";
    else if (finalScore >= 60) category = "healthy";
    else if (finalScore >= 35) category = "review";
    else category = "critical";
  }

  return {
    subscriptionId: sub.id,
    score: finalScore ?? 0,
    category,
    usageFrequency: usageScore,
    recency: recencyScore,
    dataQuality: hasMonthlyUsage && hasLastUsedDate
      ? "complete"
      : hasEvidence
        ? "limited"
        : "missing",
  };
}

const POTENTIAL_SAVINGS_INACTIVITY_DAYS = 30;

/**
 * Potential savings include marked-unused subscriptions, pending cancellations,
 * and active subscriptions with recorded inactivity beyond the review threshold.
 */
export function getSubscriptionsForPotentialSavings(subscriptions: any[], now = new Date()): any[] {
  return subscriptions.filter((sub) => {
    const isDetected = sub?.isDetected === true || sub?.is_detected === true ||
      sub?.isDetected === "true" || sub?.is_detected === "true";
    if (!sub || isDetected || sub.deleted_at || sub.deletedAt) return false;
    const status = String(sub.status || "").toLowerCase();
    if (status === "deleted") return false;
    if (status === "to-cancel") return true;
    if (status === "unused") return true;

    const currentMonthUsage = getCurrentMonthUsageCount(sub, now);
    if (status !== "active" || currentMonthUsage !== null && currentMonthUsage > 0) return false;
    const lastUsed = getSubscriptionLastUsedDate(sub);
    return Boolean(
      lastUsed &&
      now.getTime() - lastUsed.getTime() > POTENTIAL_SAVINGS_INACTIVITY_DAYS * 86_400_000
    );
  });
}

/**
 * Calculate total potential savings from subscriptions
 * Includes subscriptions marked unused or to cancel, and active subscriptions
 * with more than 30 days of recorded inactivity.
 */
export function calculatePotentialSavings(
  subscriptions: any[],
  convertAmountFn?: (amount: number, from?: string, to?: string) => number,
  now = new Date(),
): number {
  const savingsSubs = getSubscriptionsForPotentialSavings(subscriptions, now);
  
  return savingsSubs.reduce((sum, sub) => {
    const monthlyCost = calculateMonthlyCost(Number(sub.amount) || 0, sub.frequency || "monthly");
    const convertedCost = convertAmountFn
      ? convertAmountFn(monthlyCost, (sub.currency as string) || "USD", "USD")
      : monthlyCost;
    return sum + convertedCost;
  }, 0);
}
