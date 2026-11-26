import type { AIRecommendation } from "@shared/schema";
import {
  getCurrentMonthUsageCount,
  getSubscriptionActivitySignal,
  hasSubscriptionActivityEvidence,
  sortSubscriptionsByActionability,
} from "./health-score";
import { calculateMonthlyCost, parseSubscriptionRenewalDate } from "./utils";

function normalizeText(value: unknown): string {
  return String(value || "").trim().toLowerCase();
}

function getUsageValue(sub: any): number | null {
  return getCurrentMonthUsageCount(sub);
}

function getRenewalText(sub: any): string {
  const nextBilling = sub.nextBillingDate || sub.next_billing_date || sub.next_billing_at || sub.next_billing;
  if (!nextBilling) return "";

  const date = parseSubscriptionRenewalDate(nextBilling);
  if (!date) return "";

  return ` Next payment is due ${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}.`;
}

function monthlyAmountFor(sub: any): number {
  return calculateMonthlyCost(Number(sub.amount) || 0, normalizeText(sub.frequency) || "monthly");
}

function createRecommendation(rec: AIRecommendation): AIRecommendation {
  return {
    ...rec,
    title: rec.title.trim(),
    description: rec.description.trim(),
    confidence: Math.min(Math.max(rec.confidence, 0), 1),
  };
}

export function isPendingDetectedSubscription(sub: any): boolean {
  return Boolean(
    sub?.isDetected === true ||
    sub?.is_detected === true ||
    sub?.isDetected === "true" ||
    sub?.is_detected === "true"
  );
}

export function generateRecommendationsFromSubscriptions(subs: any[] | undefined): AIRecommendation[] {
  if (!subs || subs.length === 0) return [];

  // Pending detected rows are not approved subscriptions and should not be
  // treated as active spend for AI optimization recommendations.
  const cleaned = subs
    .filter(Boolean)
    .filter((sub) => sub.status !== "deleted")
    .filter((sub) => !isPendingDetectedSubscription(sub));
  if (cleaned.length === 0) return [];

  const targetSubs = cleaned.filter(
    (sub) => {
      const status = normalizeText(sub.status);
      return status === "unused" ||
        status === "to-cancel" ||
        (status === "active" && getSubscriptionActivitySignal(sub) !== null);
    }
  );
  if (targetSubs.length === 0) return [];

  const recommendations: AIRecommendation[] = [];

  for (const sub of targetSubs) {
    const monthlyCost = monthlyAmountFor(sub);
    const usage = getUsageValue(sub);
    const nextBillingText = getRenewalText(sub);
    const name = String(sub.name || "Unknown service");
    const currency = sub.currency || "USD";
    const subId = sub.id || `sub-${Math.random().toString(36).slice(2)}`;

    if (normalizeText(sub.status) === "to-cancel") {
      const titleOptions = [
        `Finalize cancellation for ${name}`,
        `Complete the cancellation for ${name}`,
        `Stop ${name} before the next renewal`,
      ];
      const title = titleOptions[name.length % titleOptions.length];
      const description = `${name} is already marked to stop. Finish the cancellation process${nextBillingText ? ` before the next payment (${nextBillingText.trim()})` : ""} to avoid another charge.`;

      recommendations.push(
        createRecommendation({
          id: `rec-${subId}-complete-cancel`,
          type: "cancel",
          title,
          description,
          currentCost: monthlyCost,
          suggestedCost: 0,
          savings: monthlyCost,
          subscriptionId: subId,
          confidence: 0.98,
          currency,
        })
      );
      continue;
    }

    if (normalizeText(sub.status) === "active") {
      const activitySignal = getSubscriptionActivitySignal(sub);
      const isMissingUsage = activitySignal === "missing-data";
      const usageText = usage === null
        ? "Current-month usage data is unavailable."
        : usage === 0
          ? "No use is recorded this month."
          : `It has ${usage} recorded ${usage === 1 ? "use" : "uses"} this month.`;
      const title = isMissingUsage
        ? `Review usage data for ${name}`
        : `Review activity for ${name}`;
      const reason = isMissingUsage
        ? "The tracker has no current-month usage data, so this is not evidence that the subscription is unused."
        : activitySignal === "inactive"
          ? "No use has been recorded recently; confirm whether the subscription is still needed."
          : "Recorded use is low; compare it with the plan's cost before deciding whether to keep it.";

      recommendations.push(
        createRecommendation({
          id: `rec-${subId}-review-activity`,
          type: "alternative",
          title,
          description: `${usageText} ${reason}${nextBillingText}`,
          currentCost: monthlyCost,
          suggestedCost: monthlyCost,
          savings: 0,
          subscriptionId: subId,
          confidence: isMissingUsage ? 0.4 : 0.6,
          savingsEstimateAvailable: false,
          currency,
        })
      );
      continue;
    }

    if (normalizeText(sub.status) === "unused") {
      const usageMessage =
        usage === null
          ? "There isn't enough recent usage data to assess activity."
          : usage === 0
          ? "There has been no activity this month."
          : usage === 1
          ? "It was used only once this month."
          : `It was used only ${usage} times this month.`;

      const hasActivityEvidence = hasSubscriptionActivityEvidence(sub);
      const shouldRecommendCancellation = usage === 0 && hasActivityEvidence;
      const reviewReason = usage === null
        ? "Recent usage has not been recorded."
        : usage > 0
          ? `It was used ${usage} ${usage === 1 ? "time" : "times"} this month, so its status may be out of date.`
          : "There is not enough historical usage data to confirm it is unused.";
      const title =
        !shouldRecommendCancellation
          ? `Review ${name}`
          : `Cancel ${name}`;

      const detail =
        !shouldRecommendCancellation
          ? `${name} has recurring cost. ${reviewReason} Check its usage and status before deciding.`
          : `${name} has recurring cost and no recorded use this month. Review whether you still need it before cancelling.`;

      recommendations.push(
        createRecommendation({
          id: `rec-${subId}-cancel-unused`,
          type: shouldRecommendCancellation ? "cancel" : "alternative",
          title,
          description: `${usageMessage} ${detail}${shouldRecommendCancellation ? ` If you decide to cancel, do so before the next renewal.${nextBillingText}` : ""}`,
          currentCost: monthlyCost,
          suggestedCost: shouldRecommendCancellation ? 0 : monthlyCost,
          savings: shouldRecommendCancellation ? monthlyCost : 0,
          subscriptionId: subId,
          confidence: shouldRecommendCancellation ? 0.8 : 0.55,
          savingsEstimateAvailable: shouldRecommendCancellation,
          currency,
        })
      );
      continue;
    }
  }

  return recommendations.sort((a, b) => b.confidence - a.confidence);
}

export function getRecommendationsWithUsageFallback(
  recommendations: AIRecommendation[] | undefined,
  subscriptions: any[] | undefined,
): AIRecommendation[] {
  const eligibleIds = new Set(
    (subscriptions || [])
      .filter((sub) => sub?.id && sub.status !== "deleted" && !isPendingDetectedSubscription(sub))
      .map((sub) => String(sub.id))
  );
  const validGeminiRecommendations = (recommendations || []).filter((recommendation) => {
    const sub = (subscriptions || []).find(
      (item) => String(item?.id) === String(recommendation?.subscriptionId),
    );
    if (
      recommendation?.source !== "gemini" ||
      !eligibleIds.has(String(recommendation.subscriptionId))
    ) {
      return false;
    }

    const status = normalizeText(sub?.status);
    if (status === "unused") {
      return getCurrentMonthUsageCount(sub) === 0 && hasSubscriptionActivityEvidence(sub);
    }
    return status !== "active" || hasSubscriptionActivityEvidence(sub);
  });

  const fallbackRecommendations: AIRecommendation[] = generateRecommendationsFromSubscriptions(subscriptions).map((recommendation) => ({
    ...recommendation,
    source: "usage" as const,
  }));
  const geminiBySubscription = new Map<string, AIRecommendation>(
    validGeminiRecommendations.map((recommendation) => [
      String(recommendation.subscriptionId),
      recommendation,
    ]),
  );
  const fallbackBySubscription = new Map<string, AIRecommendation>(
    fallbackRecommendations.map((recommendation) => [
      String(recommendation.subscriptionId),
      recommendation,
    ]),
  );
  for (const [subscriptionId, recommendation] of geminiBySubscription) {
    fallbackBySubscription.set(subscriptionId, recommendation);
  }
  return [...fallbackBySubscription.values()];
}

export function sortRecommendationsByActionability(
  recommendations: AIRecommendation[],
  subscriptions: any[],
  convertToComparisonCurrency?: (amount: number, currency: string) => number,
  now = new Date(),
): AIRecommendation[] {
  const sortedSubscriptions = sortSubscriptionsByActionability(
    subscriptions || [],
    now,
    convertToComparisonCurrency,
  );
  const subscriptionOrder = new Map(
    sortedSubscriptions.map((sub, index) => [String(sub?.id), index]),
  );

  return [...recommendations].sort((a, b) => {
    const aOrder = subscriptionOrder.get(String(a.subscriptionId)) ?? Number.POSITIVE_INFINITY;
    const bOrder = subscriptionOrder.get(String(b.subscriptionId)) ?? Number.POSITIVE_INFINITY;
    if (aOrder !== bOrder) return aOrder - bOrder;
    return b.confidence - a.confidence;
  });
}
