import {
  formatCheckedAt,
  getPlanMonthlyPrice,
  getPlanPrice,
  identifyPlan,
  matchCatalogService,
  type CatalogPlan,
} from "./catalog.ts";
import { monthlyCost, normalizeCurrency, normalizeFrequency, round2 } from "./money.ts";
import type { IntelSubscription, SubscriptionHistoryEvent } from "./types.ts";

const DAY_MS = 86_400_000;

export interface PriceChange {
  occurredAt: string;
  oldAmount: number;
  newAmount: number;
  currency: string;
  frequency: string;
  oldMonthly: number;
  newMonthly: number;
  changePct: number;
  direction: "increase" | "decrease";
}

export interface PlanOption {
  planId: string;
  name: string;
  kind: string;
  seats: number;
  eligibility: string | null;
  monthlyPrice: number | null;
  yearlyPrice: number | null;
  /** Monthly-normalised price using the cheapest available billing period. */
  effectiveMonthly: number | null;
  isCurrent: boolean;
}

export type ReferenceComparison = "above-reference" | "at-reference" | "below-reference" | "unknown";

export interface PriceIntelligence {
  subscriptionId: string;
  currency: string;
  frequency: string;
  currentAmount: number;
  currentMonthly: number;
  /** The user's own price comes from their records: always "verified". */
  priceSource: "verified";
  firstRecordedAmount: number | null;
  firstRecordedAt: string | null;
  changes: PriceChange[];
  lastIncrease: PriceChange | null;
  increaseLast12MonthsPct: number | null;
  serviceName: string | null;
  currentPlan: string | null;
  reference: {
    available: boolean;
    status: "estimated";
    checkedAt: string | null;
    monthlyPrice: number | null;
    comparison: ReferenceComparison;
    differenceMonthly: number | null;
    note: string;
  };
  plans: PlanOption[];
  cheaperPlan: PlanOption | null;
  annualOption: { yearlyPrice: number; monthlyEquivalent: number; annualSavings: number } | null;
}

/** Monthly-normalised price of a plan on the given billing period (null when not offered). */
export function planMonthlyForFrequency(plan: PlanOption, frequency: string): number | null {
  if (frequency === "yearly") return plan.yearlyPrice === null ? null : round2(plan.yearlyPrice / 12);
  return plan.monthlyPrice;
}

function priceEvents(subId: string, history: SubscriptionHistoryEvent[]): SubscriptionHistoryEvent[] {
  return history
    .filter((event) => event.subscriptionId === subId && (event.eventType === "price_change" || event.eventType === "billing_change" || event.eventType === "created"))
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
}

export function buildPriceIntelligence(
  sub: IntelSubscription,
  history: SubscriptionHistoryEvent[],
  now: Date,
): PriceIntelligence {
  const currency = normalizeCurrency(sub.currency);
  const frequency = normalizeFrequency(sub.frequency);
  const currentMonthly = monthlyCost(sub.amount, frequency);
  const events = priceEvents(sub.id, history);

  const changes: PriceChange[] = [];
  for (const event of events) {
    if (event.eventType !== "price_change") continue;
    const oldAmount = Number(event.oldAmount);
    const newAmount = Number(event.newAmount);
    if (!Number.isFinite(oldAmount) || !Number.isFinite(newAmount) || oldAmount <= 0 || newAmount <= 0) continue;
    const eventCurrency = normalizeCurrency(event.newCurrency || event.oldCurrency || currency);
    if (event.oldCurrency && event.newCurrency && normalizeCurrency(event.oldCurrency) !== normalizeCurrency(event.newCurrency)) {
      continue; // currency switch is not a price change
    }
    const oldFrequency = normalizeFrequency(event.oldFrequency || event.newFrequency || frequency);
    const newFrequency = normalizeFrequency(event.newFrequency || frequency);
    const oldMonthly = monthlyCost(oldAmount, oldFrequency);
    const newMonthly = monthlyCost(newAmount, newFrequency);
    if (Math.abs(newMonthly - oldMonthly) < 0.005) continue;
    changes.push({
      occurredAt: event.occurredAt,
      oldAmount,
      newAmount,
      currency: eventCurrency,
      frequency: newFrequency,
      oldMonthly: round2(oldMonthly),
      newMonthly: round2(newMonthly),
      changePct: Math.round(((newMonthly - oldMonthly) / oldMonthly) * 1000) / 10,
      direction: newMonthly > oldMonthly ? "increase" : "decrease",
    });
  }

  const increases = changes.filter((change) => change.direction === "increase");
  const lastIncrease = increases[increases.length - 1] ?? null;
  const yearAgo = now.getTime() - 365 * DAY_MS;
  const recent = changes.filter((change) => new Date(change.occurredAt).getTime() >= yearAgo);
  let increaseLast12MonthsPct: number | null = null;
  if (recent.length > 0) {
    const baseline = recent[0].oldMonthly;
    if (baseline > 0) {
      const pct = ((currentMonthly - baseline) / baseline) * 100;
      increaseLast12MonthsPct = pct > 0.5 ? Math.round(pct * 10) / 10 : 0;
    }
  }

  const created = events.find((event) => event.eventType === "created");
  const firstRecordedAmount = created?.newAmount ?? changes[0]?.oldAmount ?? null;

  // Catalog / reference pricing (always estimated).
  const service = matchCatalogService(sub.name, sub.websiteDomain);
  const currentPlan = service ? identifyPlan(service, sub.name, currentMonthly, currency) : null;
  const plans: PlanOption[] = (service?.plans ?? []).map((plan: CatalogPlan) => {
    const monthlyPrice = getPlanPrice(plan, currency, "monthly");
    const yearlyPrice = getPlanPrice(plan, currency, "yearly");
    const candidates = [monthlyPrice, yearlyPrice === null ? null : yearlyPrice / 12].filter((value): value is number => value !== null);
    return {
      planId: plan.id,
      name: plan.name,
      kind: plan.kind,
      seats: plan.seats,
      eligibility: plan.eligibility ?? null,
      monthlyPrice,
      yearlyPrice,
      effectiveMonthly: candidates.length ? round2(Math.min(...candidates)) : null,
      isCurrent: currentPlan?.id === plan.id,
    };
  });

  let referenceMonthly: number | null = null;
  if (currentPlan) {
    referenceMonthly = getPlanMonthlyPrice(currentPlan, currency, frequency === "yearly" ? "yearly" : "monthly");
  }
  let comparison: ReferenceComparison = "unknown";
  let differenceMonthly: number | null = null;
  if (referenceMonthly !== null && referenceMonthly > 0) {
    differenceMonthly = round2(currentMonthly - referenceMonthly);
    const ratio = currentMonthly / referenceMonthly;
    comparison = ratio > 1.05 ? "above-reference" : ratio < 0.95 ? "below-reference" : "at-reference";
  }
  const checkedAt = formatCheckedAt(service?.checkedAt);
  const hasRegionalPrices = plans.some((plan) => plan.monthlyPrice !== null || plan.yearlyPrice !== null);
  let note: string;
  if (!service) note = "No reference pricing for this service yet.";
  else if (!service.plans?.length) note = `${service.name} is recognised, but no reference prices are published in Subveris yet.`;
  else if (!hasRegionalPrices) note = `No ${currency} reference prices for ${service.name}. Prices differ by country, so no comparison is made.`;
  else if (!currentPlan) note = `Couldn't match your price to a known ${service.name} plan in ${currency}. Add the plan name to the subscription to enable comparison.`;
  else note = `Estimated list price for ${service.name} ${currentPlan.name} in ${currency}${checkedAt ? `, checked ${checkedAt}` : ""}. Local taxes and promotions can differ.`;

  // Closest cheaper tier on the same billing period. Student plans are handled
  // separately because they need eligibility; seat changes are explained in the UI.
  const samePeriodPrice = (plan: PlanOption) => planMonthlyForFrequency(plan, frequency);
  const cheaperPlan = currentPlan
    ? plans
        .filter((plan) => {
          const price = samePeriodPrice(plan);
          return !plan.isCurrent && plan.kind !== "student" && price !== null && price < currentMonthly * 0.97;
        })
        .sort((a, b) => (samePeriodPrice(b) ?? 0) - (samePeriodPrice(a) ?? 0))[0] ?? null
    : null;

  let annualOption: PriceIntelligence["annualOption"] = null;
  if (currentPlan && frequency !== "yearly") {
    const yearlyPrice = getPlanPrice(currentPlan, currency, "yearly");
    if (yearlyPrice !== null) {
      const annualSavings = round2(currentMonthly * 12 - yearlyPrice);
      if (annualSavings > 1) {
        annualOption = { yearlyPrice, monthlyEquivalent: round2(yearlyPrice / 12), annualSavings };
      }
    }
  }

  return {
    subscriptionId: sub.id,
    currency,
    frequency,
    currentAmount: sub.amount,
    currentMonthly: round2(currentMonthly),
    priceSource: "verified",
    firstRecordedAmount: firstRecordedAmount === null ? null : Number(firstRecordedAmount),
    firstRecordedAt: created?.occurredAt ?? sub.createdAt ?? null,
    changes,
    lastIncrease,
    increaseLast12MonthsPct,
    serviceName: service?.name ?? null,
    currentPlan: currentPlan?.name ?? null,
    reference: {
      available: referenceMonthly !== null,
      status: "estimated",
      checkedAt,
      monthlyPrice: referenceMonthly === null ? null : round2(referenceMonthly),
      comparison,
      differenceMonthly,
      note,
    },
    plans,
    cheaperPlan,
    annualOption,
  };
}
