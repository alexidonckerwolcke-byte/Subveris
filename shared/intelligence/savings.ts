import { matchCatalogService, type OverlapGroup } from "./catalog.ts";
import { planMonthlyForFrequency, type PriceIntelligence } from "./price.ts";
import { formatMoney as money, round2, subscriptionMonthlyCost, toUSD } from "./money.ts";
import { canJudgeLowUse, type UsageSummary } from "./usage.ts";
import type { Confidence, IntelSubscription, RecommendationAction } from "./types.ts";

export type OpportunityType =
  | "finish-cancellation"
  | "unused"
  | "low-usage"
  | "declining"
  | "duplicate"
  | "overlap"
  | "cheaper-plan"
  | "annual-billing"
  | "student-discount"
  | "price-increase"
  | "family-plan";

export const OPPORTUNITY_TYPE_LABELS: Record<OpportunityType, string> = {
  "finish-cancellation": "Finish cancellation",
  unused: "Not used",
  "low-usage": "Low usage",
  declining: "Usage dropping",
  duplicate: "Duplicate",
  overlap: "Overlapping services",
  "cheaper-plan": "Cheaper plan",
  "annual-billing": "Annual billing",
  "student-discount": "Student discount",
  "price-increase": "Price went up",
  "family-plan": "Family plan",
};

export type OpportunityActionKind = "cancel" | "finish-cancel" | "downgrade" | "switch-billing" | "review" | "merge" | "check-eligibility";

export type OpportunityStatus = "open" | "dismissed" | "snoozed" | "in-progress" | "achieved";

export interface SavingsOpportunity {
  key: string;
  type: OpportunityType;
  typeLabel: string;
  primarySubscriptionId: string;
  subscriptionIds: string[];
  title: string;
  reason: string;
  evidence: string[];
  action: { kind: OpportunityActionKind; label: string; url: string | null; guidePath: string | null };
  currency: string;
  monthlySavings: number;
  annualSavings: number;
  monthlySavingsUSD: number;
  confidence: Confidence;
  /** Set when the saving depends on something we cannot verify (e.g. student status). */
  conditional: string | null;
  /** Counted in the headline "potential savings" total. */
  countsTowardTotal: boolean;
  priority: number;
  status: OpportunityStatus;
  actedAt: string | null;
  snoozedUntil: string | null;
}

export interface SavingsResult {
  key: string;
  title: string;
  subscriptionId: string | null;
  currency: string;
  expectedMonthlySavings: number;
  achievedMonthlySavings: number;
  achievedMonthlySavingsUSD: number;
  status: "achieved" | "in-progress";
  actedAt: string;
  explanation: string;
}

export interface SavingsReport {
  opportunities: SavingsOpportunity[];
  dismissed: SavingsOpportunity[];
  snoozed: SavingsOpportunity[];
  results: SavingsResult[];
  totals: {
    potentialMonthlyUSD: number;
    potentialAnnualUSD: number;
    reviewMonthlyUSD: number;
    conditionalMonthlyUSD: number;
    achievedMonthlyUSD: number;
    achievedAnnualUSD: number;
    inProgressMonthlyUSD: number;
    openCount: number;
  };
}

const CONFIDENCE_WEIGHT: Record<Confidence, number> = { high: 1, medium: 0.7, low: 0.4 };
const APPROVED_STATUSES = new Set(["active", "unused", "to-cancel"]);

export function isApprovedSubscription(sub: IntelSubscription): boolean {
  return !sub.isDetected && APPROVED_STATUSES.has(sub.status);
}

function normalizeName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function cancelAction(sub: IntelSubscription, label = "Cancel subscription"): SavingsOpportunity["action"] {
  const service = matchCatalogService(sub.name, sub.websiteDomain);
  return {
    kind: "cancel",
    label,
    url: sub.cancellationUrl || service?.cancellationUrl || null,
    guidePath: service?.guidePath ?? null,
  };
}


interface Draft extends Omit<SavingsOpportunity, "typeLabel" | "annualSavings" | "monthlySavingsUSD" | "priority" | "status" | "actedAt" | "snoozedUntil"> {}

function finalize(draft: Draft): SavingsOpportunity {
  const monthlySavings = round2(Math.max(0, draft.monthlySavings));
  const monthlySavingsUSD = round2(toUSD(monthlySavings, draft.currency));
  const typeBonus = draft.type === "finish-cancellation" ? 5 : 0;
  return {
    ...draft,
    typeLabel: OPPORTUNITY_TYPE_LABELS[draft.type],
    monthlySavings,
    annualSavings: round2(monthlySavings * 12),
    monthlySavingsUSD,
    priority: round2(monthlySavingsUSD * CONFIDENCE_WEIGHT[draft.confidence] * (draft.conditional ? 0.5 : 1) + typeBonus),
    status: "open",
    actedAt: null,
    snoozedUntil: null,
  };
}

export function generateOpportunities(
  subscriptions: IntelSubscription[],
  usageById: Map<string, UsageSummary>,
  priceById: Map<string, PriceIntelligence>,
  now: Date,
): SavingsOpportunity[] {
  const approved = subscriptions.filter(isApprovedSubscription);
  const drafts: Draft[] = [];

  for (const sub of approved) {
    const usage = usageById.get(sub.id);
    const price = priceById.get(sub.id);
    const monthly = subscriptionMonthlyCost(sub);
    if (!usage || !price || monthly <= 0) continue;
    const evidence = usage.coverage.status === "measured" || usage.coverage.status === "manual";
    // "Not used" and "low use" need enough history, not just one logged day.
    const judge = canJudgeLowUse(usage);

    if (sub.status === "to-cancel") {
      drafts.push({
        key: `finish-cancellation:${sub.id}`, type: "finish-cancellation", primarySubscriptionId: sub.id, subscriptionIds: [sub.id],
        title: `Finish cancelling ${sub.name}`,
        reason: `You marked ${sub.name} to cancel, but it is still billed. Until you cancel with the provider you keep paying ${money(monthly, sub.currency)} a month.`,
        evidence: [
          "Status: marked to cancel",
          ...(sub.nextBillingAt ? [`Next charge: ${sub.nextBillingAt.slice(0, 10)}`] : []),
        ],
        action: { ...cancelAction(sub, "Cancel with provider"), kind: "finish-cancel" },
        currency: sub.currency, monthlySavings: monthly, confidence: "high", conditional: null, countsTowardTotal: true,
      });
      continue;
    }

    const userMarkedUnused = sub.status === "unused";
    const notUsedMeasured = judge && usage.activeDays30 === 0 && (usage.daysSinceLastUse === null || usage.daysSinceLastUse >= 30);
    if (userMarkedUnused || notUsedMeasured) {
      const evidenceLines: string[] = [];
      if (userMarkedUnused) evidenceLines.push("You marked it as unused");
      if (judge) evidenceLines.push(`0 active days in the last 30 days (${usage.coverage.label.toLowerCase()})`);
      evidenceLines.push(usage.daysSinceLastUse === null ? "No recorded use at all" : `Last used ${usage.daysSinceLastUse} days ago`);
      drafts.push({
        key: `unused:${sub.id}`, type: "unused", primarySubscriptionId: sub.id, subscriptionIds: [sub.id],
        title: `Cancel ${sub.name}: not used`,
        reason: usage.daysSinceLastUse === null
          ? `Subveris has not recorded a single use of ${sub.name}, yet it costs ${money(monthly, sub.currency)} a month.`
          : `You haven't used ${sub.name} for ${usage.daysSinceLastUse} days, yet it costs ${money(monthly, sub.currency)} a month.`,
        evidence: evidenceLines,
        action: cancelAction(sub),
        currency: sub.currency, monthlySavings: monthly,
        confidence: userMarkedUnused || (usage.coverage.status === "measured" && usage.coverage.daysObserved >= 30) ? "high" : "medium",
        conditional: null, countsTowardTotal: true,
      });
    } else if (judge && usage.activeDays30 > 0 && usage.activeDays30 <= 2 && (usage.costPerActiveDayUSD ?? 0) >= 4) {
      drafts.push({
        key: `low-usage:${sub.id}`, type: "low-usage", primarySubscriptionId: sub.id, subscriptionIds: [sub.id],
        title: `${sub.name} costs ${money(usage.costPerActiveDay ?? monthly, sub.currency)} per use`,
        reason: `You used ${sub.name} on only ${usage.activeDays30} day${usage.activeDays30 === 1 ? "" : "s"} in the last 30 days, which works out to ${money(usage.costPerActiveDay ?? monthly, sub.currency)} each time. Cancelling and re-subscribing when you need it is usually cheaper.`,
        evidence: [
          `${usage.activeDays30} active day${usage.activeDays30 === 1 ? "" : "s"} in the last 30 days`,
          `Cost per active day: ${money(usage.costPerActiveDay ?? monthly, sub.currency)}`,
          ...(usage.daysSinceLastUse !== null ? [`Last used ${usage.daysSinceLastUse} days ago`] : []),
        ],
        action: cancelAction(sub, "Cancel or pause"),
        currency: sub.currency, monthlySavings: monthly, confidence: "medium", conditional: null, countsTowardTotal: true,
      });
    } else if (usage.trend === "declining" || usage.trend === "stopped") {
      drafts.push({
        key: `declining:${sub.id}`, type: "declining", primarySubscriptionId: sub.id, subscriptionIds: [sub.id],
        title: `Your use of ${sub.name} is dropping`,
        reason: `${usage.trendExplanation} If this continues, ${sub.name} may no longer be worth ${money(monthly, sub.currency)} a month.`,
        evidence: [usage.trendExplanation, `Monthly cost: ${money(monthly, sub.currency)}`],
        action: { kind: "review", label: "Review subscription", url: null, guidePath: null },
        currency: sub.currency, monthlySavings: monthly, confidence: "low", conditional: null, countsTowardTotal: false,
      });
    }

    if (price.cheaperPlan) {
      const cheaperMonthly = planMonthlyForFrequency(price.cheaperPlan, price.frequency);
      if (cheaperMonthly !== null && monthly - cheaperMonthly > 0.5) {
        const service = matchCatalogService(sub.name, sub.websiteDomain);
        const seatsNote = price.plans.find((plan) => plan.isCurrent)?.seats !== price.cheaperPlan.seats
          ? ` Note: it covers ${price.cheaperPlan.seats} ${price.cheaperPlan.seats === 1 ? "person/screen" : "people/screens"} instead of ${price.plans.find((plan) => plan.isCurrent)?.seats}.`
          : "";
        drafts.push({
          key: `cheaper-plan:${sub.id}:${price.cheaperPlan.planId}`, type: "cheaper-plan", primarySubscriptionId: sub.id, subscriptionIds: [sub.id],
          title: `Switch ${sub.name} to ${price.cheaperPlan.name}`,
          reason: `You're on ${price.currentPlan}. ${service?.name ?? sub.name} ${price.cheaperPlan.name} costs about ${money(cheaperMonthly, sub.currency)} a month.${seatsNote}`,
          evidence: [
            `Your price: ${money(monthly, sub.currency)}/mo (your records)`,
            `${price.cheaperPlan.name}: ~${money(cheaperMonthly, sub.currency)}/mo (estimated list price${price.reference.checkedAt ? `, checked ${price.reference.checkedAt}` : ""})`,
            ...(evidence ? [`${usage.activeDays30} active days in the last 30 days`] : []),
          ],
          action: { kind: "downgrade", label: "Change plan", url: matchCatalogService(sub.name, sub.websiteDomain)?.cancellationUrl ?? null, guidePath: null },
          currency: sub.currency, monthlySavings: monthly - cheaperMonthly, confidence: "medium", conditional: null, countsTowardTotal: true,
        });
      }
    }

    // Annual billing only makes sense when the subscription is actually used.
    const wellUsed = evidence && usage.activeDays30 >= 4 && usage.trend !== "declining" && usage.trend !== "stopped";
    if (price.annualOption && wellUsed) {
      drafts.push({
        key: `annual-billing:${sub.id}`, type: "annual-billing", primarySubscriptionId: sub.id, subscriptionIds: [sub.id],
        title: `Pay ${sub.name} yearly and save ${money(price.annualOption.annualSavings, sub.currency)}/yr`,
        reason: `You use ${sub.name} regularly (${usage.activeDays30} active days in the last 30). The yearly plan costs ~${money(price.annualOption.yearlyPrice, sub.currency)} instead of ${money(monthly * 12, sub.currency)} paid monthly.`,
        evidence: [
          `Monthly billing: ${money(monthly * 12, sub.currency)}/yr`,
          `Yearly plan: ~${money(price.annualOption.yearlyPrice, sub.currency)}/yr (estimated list price)`,
          "You commit for 12 months — only worth it if you keep using it",
        ],
        action: { kind: "switch-billing", label: "Switch to yearly", url: null, guidePath: null },
        currency: sub.currency, monthlySavings: price.annualOption.annualSavings / 12, confidence: "medium", conditional: null, countsTowardTotal: true,
      });
    }

    // Compare on the same billing period so a monthly payer isn't shown a yearly-only price.
    const studentPlan = price.plans
      .filter((plan) => plan.kind === "student")
      .map((plan) => ({ plan, samePeriod: planMonthlyForFrequency(plan, price.frequency) }))
      .find((entry) => entry.samePeriod !== null && entry.samePeriod < monthly * 0.9);
    const currentIsMultiSeat = (price.plans.find((plan) => plan.isCurrent)?.seats ?? 1) > 1;
    if (studentPlan && studentPlan.samePeriod !== null && !currentIsMultiSeat && price.currentPlan) {
      const studentMonthly = studentPlan.samePeriod;
      drafts.push({
        key: `student-discount:${sub.id}`, type: "student-discount", primarySubscriptionId: sub.id, subscriptionIds: [sub.id],
        title: `${sub.name} student price: ~${money(studentMonthly, sub.currency)}/mo`,
        reason: `If you're a student, ${studentPlan.plan.name} costs about ${money(studentMonthly, sub.currency)} a month instead of ${money(monthly, sub.currency)}.`,
        evidence: [`Eligibility: ${studentPlan.plan.eligibility ?? "proof of student status"}`, "Estimated list price; the provider verifies eligibility"],
        action: { kind: "check-eligibility", label: "Check eligibility", url: matchCatalogService(sub.name, sub.websiteDomain)?.cancellationUrl ?? null, guidePath: null },
        currency: sub.currency, monthlySavings: monthly - studentMonthly, confidence: "low",
        conditional: `Only if you're eligible: ${studentPlan.plan.eligibility ?? "student status required"}`, countsTowardTotal: false,
      });
    }

    if (price.lastIncrease && price.lastIncrease.changePct >= 5) {
      const ageDays = (now.getTime() - new Date(price.lastIncrease.occurredAt).getTime()) / 86_400_000;
      if (ageDays <= 90) {
        const increaseMonthly = price.lastIncrease.newMonthly - price.lastIncrease.oldMonthly;
        drafts.push({
          key: `price-increase:${sub.id}:${price.lastIncrease.newAmount}`, type: "price-increase", primarySubscriptionId: sub.id, subscriptionIds: [sub.id],
          title: `${sub.name} went up ${price.lastIncrease.changePct}%`,
          reason: `${sub.name} now costs ${money(price.lastIncrease.newAmount, sub.currency)} instead of ${money(price.lastIncrease.oldAmount, sub.currency)}. ${price.cheaperPlan ? `A cheaper plan (${price.cheaperPlan.name}) is available.` : "Ask the provider for a retention offer, or decide if it is still worth it."}`,
          evidence: [`Changed on ${price.lastIncrease.occurredAt.slice(0, 10)}`, `+${money(increaseMonthly, sub.currency)} per month`],
          action: { kind: "review", label: "Review price", url: null, guidePath: null },
          currency: sub.currency, monthlySavings: increaseMonthly, confidence: "low", conditional: null, countsTowardTotal: false,
        });
      }
    }
  }

  // Duplicates: the same service tracked twice for the same person.
  const byService = new Map<string, IntelSubscription[]>();
  for (const sub of approved) {
    const service = matchCatalogService(sub.name, sub.websiteDomain);
    const key = `${sub.userId}:${service?.id ?? normalizeName(sub.name)}`;
    byService.set(key, [...(byService.get(key) ?? []), sub]);
  }
  for (const group of byService.values()) {
    if (group.length < 2) continue;
    const sorted = [...group].sort((a, b) => (usageById.get(b.id)?.activeDays30 ?? 0) - (usageById.get(a.id)?.activeDays30 ?? 0) || subscriptionMonthlyCost(a) - subscriptionMonthlyCost(b));
    const keep = sorted[0];
    for (const extra of sorted.slice(1)) {
      const sameAmount = Math.abs(extra.amount - keep.amount) < 0.01 && extra.currency === keep.currency;
      drafts.push({
        key: `duplicate:${extra.id}`, type: "duplicate", primarySubscriptionId: extra.id, subscriptionIds: [keep.id, extra.id],
        title: `${extra.name} appears twice`,
        reason: sameAmount
          ? `You have two ${keep.name} entries with the same price. If you're really billed twice, cancel one. If it's a duplicate entry, delete it so your totals are correct.`
          : `You track ${keep.name} twice with different prices. Check if you're paying for two accounts.`,
        evidence: [`"${keep.name}" ${money(keep.amount, keep.currency)}`, `"${extra.name}" ${money(extra.amount, extra.currency)}`],
        action: { kind: "merge", label: "Review duplicate", url: null, guidePath: null },
        currency: extra.currency, monthlySavings: subscriptionMonthlyCost(extra), confidence: sameAmount ? "medium" : "low",
        conditional: null, countsTowardTotal: sameAmount,
      });
    }
  }

  // Overlapping services (e.g. two music services).
  const byGroup = new Map<OverlapGroup, IntelSubscription[]>();
  const seenService = new Set<string>();
  for (const sub of approved.filter((item) => item.status === "active")) {
    const service = matchCatalogService(sub.name, sub.websiteDomain);
    if (!service?.overlapGroup) continue;
    const serviceKey = `${sub.userId}:${service.id}`;
    if (seenService.has(serviceKey)) continue; // duplicates are handled above
    seenService.add(serviceKey);
    byGroup.set(service.overlapGroup, [...(byGroup.get(service.overlapGroup) ?? []), sub]);
  }
  const groupLabels: Record<OverlapGroup, string> = {
    "music-streaming": "music services", "video-streaming": "video streaming services", "cloud-storage": "cloud storage plans",
    "ai-assistant": "AI assistants", vpn: "VPNs", audiobooks: "audiobook services", "office-suite": "office suites", news: "news subscriptions",
  };
  for (const [group, subs] of byGroup) {
    const minimum = group === "video-streaming" || group === "news" ? 3 : 2;
    if (subs.length < minimum) continue;
    const ranked = [...subs].sort((a, b) => {
      const usageDiff = (usageById.get(b.id)?.activeDays30 ?? 0) - (usageById.get(a.id)?.activeDays30 ?? 0);
      return usageDiff || toUSD(subscriptionMonthlyCost(a), a.currency) - toUSD(subscriptionMonthlyCost(b), b.currency);
    });
    const leastUsed = ranked[ranked.length - 1];
    const allMeasured = subs.every((sub) => {
      const usage = usageById.get(sub.id);
      return usage ? canJudgeLowUse(usage) : false;
    });
    const keepNames = ranked.slice(0, ranked.length - 1).map((sub) => sub.name);
    drafts.push({
      key: `overlap:${group}:${leastUsed.id}`, type: "overlap", primarySubscriptionId: leastUsed.id, subscriptionIds: subs.map((sub) => sub.id),
      // Without enough usage data for every one of them, Subveris can't say which to drop:
      // "least recorded use" would just pick the one nobody measured.
      title: allMeasured
        ? `${subs.length} ${groupLabels[group]}: drop ${leastUsed.name}?`
        : `${subs.length} ${groupLabels[group]}: do you need ${subs.length === 2 ? "both" : "all of them"}?`,
      reason: allMeasured
        ? `${subs.map((sub) => sub.name).join(", ")} largely do the same job. ${leastUsed.name} is the one you use least. Keeping ${keepNames.join(" and ")} covers the same need.`
        : `${subs.map((sub) => sub.name).join(", ")} largely do the same job. There isn't enough usage data for all of them yet to tell which one you use least. Log uses or use the browser extension for a couple of weeks and Subveris will compare them.`,
      evidence: subs.map((sub) => {
        const usage = usageById.get(sub.id);
        const days = usage && (usage.coverage.status === "measured" || usage.coverage.status === "manual") ? `${usage.activeDays30} active days` : "usage unknown";
        return `${sub.name}: ${money(subscriptionMonthlyCost(sub), sub.currency)}/mo, ${days}`;
      }),
      action: allMeasured ? cancelAction(leastUsed, `Cancel ${leastUsed.name}`) : { kind: "review", label: "Compare them", url: null, guidePath: null },
      // Without a clear least-used one, quote the smallest possible saving (dropping the cheapest).
      currency: leastUsed.currency,
      monthlySavings: allMeasured ? subscriptionMonthlyCost(leastUsed) : Math.min(...subs.map((sub) => subscriptionMonthlyCost(sub))),
      confidence: allMeasured && group !== "video-streaming" ? "medium" : "low",
      conditional: null, countsTowardTotal: allMeasured && group !== "video-streaming",
    });
  }

  return drafts.map(finalize);
}

function actionMap(actions: RecommendationAction[]): Map<string, RecommendationAction> {
  const map = new Map<string, RecommendationAction>();
  for (const action of [...actions].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    map.set(action.recommendationKey, action);
  }
  return map;
}

/** Verify whether an acted-on recommendation actually lowered what the user pays. */
export function evaluateResult(
  action: RecommendationAction,
  allSubscriptions: IntelSubscription[],
  title: string,
): SavingsResult {
  const sub = action.subscriptionId ? allSubscriptions.find((item) => item.id === action.subscriptionId) : undefined;
  const currency = action.currency || sub?.currency || "USD";
  const baseline = Number(action.baselineMonthlyAmount ?? 0);
  const expected = Number(action.expectedMonthlySavings ?? 0);
  let achieved = 0;
  let explanation: string;

  const stopped = !sub || ["canceled", "cancelled", "deleted", "cancelling"].includes(sub.status);
  if (stopped) {
    achieved = baseline;
    explanation = sub ? `Confirmed: ${sub.name} is ${sub.status}. You no longer pay ${money(baseline, currency)} a month.` : `Confirmed: the subscription was removed. You no longer pay ${money(baseline, currency)} a month.`;
  } else {
    const current = subscriptionMonthlyCost(sub);
    if (baseline > 0 && current < baseline - 0.01) {
      achieved = baseline - current;
      explanation = `Confirmed: ${sub.name} now costs ${money(current, currency)} instead of ${money(baseline, currency)} a month.`;
    } else {
      explanation = `Waiting for confirmation: ${sub.name} still costs ${money(current, currency)} a month. It will count as saved once it is cancelled or its price drops.`;
    }
  }

  return {
    key: action.recommendationKey,
    title,
    subscriptionId: action.subscriptionId,
    currency,
    expectedMonthlySavings: round2(expected),
    achievedMonthlySavings: round2(achieved),
    achievedMonthlySavingsUSD: round2(toUSD(achieved, currency)),
    status: achieved > 0 ? "achieved" : "in-progress",
    actedAt: action.createdAt,
    explanation,
  };
}

export function buildSavingsReport(
  allSubscriptions: IntelSubscription[],
  usageById: Map<string, UsageSummary>,
  priceById: Map<string, PriceIntelligence>,
  actions: RecommendationAction[],
  now: Date,
  extraOpportunities: SavingsOpportunity[] = [],
): SavingsReport {
  const generated = [...generateOpportunities(allSubscriptions, usageById, priceById, now), ...extraOpportunities];
  const actionsByKey = actionMap(actions);

  const opportunities: SavingsOpportunity[] = [];
  const dismissed: SavingsOpportunity[] = [];
  const snoozed: SavingsOpportunity[] = [];
  const actedKeys = new Set<string>();

  for (const opportunity of generated) {
    const action = actionsByKey.get(opportunity.key);
    if (!action) {
      opportunities.push(opportunity);
    } else if (action.action === "dismissed") {
      dismissed.push({ ...opportunity, status: "dismissed", actedAt: action.createdAt });
    } else if (action.action === "snoozed" && action.snoozedUntil && new Date(action.snoozedUntil) > now) {
      snoozed.push({ ...opportunity, status: "snoozed", snoozedUntil: action.snoozedUntil });
    } else if (action.action === "snoozed") {
      opportunities.push(opportunity); // snooze expired
    } else {
      actedKeys.add(opportunity.key);
    }
  }

  const titles = new Map(generated.map((item) => [item.key, item.title]));
  const results = [...actionsByKey.values()]
    .filter((action) => action.action === "acted")
    .map((action) => {
      const sub = allSubscriptions.find((item) => item.id === action.subscriptionId);
      return evaluateResult(action, allSubscriptions, action.title || titles.get(action.recommendationKey) || (sub ? `Savings on ${sub.name}` : "Saved subscription"));
    })
    .sort((a, b) => b.actedAt.localeCompare(a.actedAt));

  // Subscriptions with a recommendation in progress shouldn't be recommended again.
  const inProgressSubs = new Set(results.filter((result) => result.status === "in-progress").map((result) => result.subscriptionId));
  const openOpportunities = opportunities
    .filter((opportunity) => !actedKeys.has(opportunity.key) && !inProgressSubs.has(opportunity.primarySubscriptionId))
    .sort((a, b) => b.priority - a.priority);

  // Headline total: per subscription only the single best counted saving
  // (you can't both cancel and downgrade the same subscription).
  const bestBySub = new Map<string, number>();
  let reviewMonthlyUSD = 0;
  let conditionalMonthlyUSD = 0;
  for (const opportunity of openOpportunities) {
    if (opportunity.conditional) {
      conditionalMonthlyUSD += opportunity.monthlySavingsUSD;
      continue;
    }
    if (!opportunity.countsTowardTotal) {
      reviewMonthlyUSD += opportunity.monthlySavingsUSD;
      continue;
    }
    const current = bestBySub.get(opportunity.primarySubscriptionId) ?? 0;
    bestBySub.set(opportunity.primarySubscriptionId, Math.max(current, opportunity.monthlySavingsUSD));
  }
  const potentialMonthlyUSD = [...bestBySub.values()].reduce((sum, value) => sum + value, 0);
  const achievedMonthlyUSD = results.reduce((sum, result) => sum + result.achievedMonthlySavingsUSD, 0);
  const inProgressMonthlyUSD = results
    .filter((result) => result.status === "in-progress")
    .reduce((sum, result) => sum + toUSD(result.expectedMonthlySavings, result.currency), 0);

  return {
    opportunities: openOpportunities,
    dismissed,
    snoozed,
    results,
    totals: {
      potentialMonthlyUSD: round2(potentialMonthlyUSD),
      potentialAnnualUSD: round2(potentialMonthlyUSD * 12),
      reviewMonthlyUSD: round2(reviewMonthlyUSD),
      conditionalMonthlyUSD: round2(conditionalMonthlyUSD),
      achievedMonthlyUSD: round2(achievedMonthlyUSD),
      achievedAnnualUSD: round2(achievedMonthlyUSD * 12),
      inProgressMonthlyUSD: round2(inProgressMonthlyUSD),
      openCount: openOpportunities.length,
    },
  };
}

