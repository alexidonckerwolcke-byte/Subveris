import { buildAlerts, DEFAULT_ALERT_PREFERENCES, type AlertPreferences, type IntelligenceAlert, type UpcomingRenewal } from "./alerts.ts";
import { matchCatalogService } from "./catalog.ts";
import { normalizeCurrency, normalizeFrequency, round2, subscriptionMonthlyCost, toUSD } from "./money.ts";
import { buildPriceIntelligence, type PriceIntelligence } from "./price.ts";
import { buildSavingsReport, isApprovedSubscription, type SavingsOpportunity, type SavingsReport } from "./savings.ts";
import { calculateIntelligenceScore, type IntelligenceScore } from "./score.ts";
import {
  buildTrackingContext,
  dateKey,
  daysBetweenKeys,
  STALE_EXTENSION_DAYS,
  summarizeUsage,
  type UsageSummary,
} from "./usage.ts";
import type {
  DailyUsageRow,
  IntelSubscription,
  RecommendationAction,
  SubscriptionHistoryEvent,
  TrackingContext,
} from "./types.ts";

// ---------- Row normalisers (accept snake_case DB rows or camelCase API rows) ----------

export function toIntelSubscription(row: any): IntelSubscription {
  return {
    id: String(row?.id ?? ""),
    userId: String(row?.user_id ?? row?.userId ?? ""),
    name: String(row?.name ?? "Subscription"),
    category: String(row?.category ?? "other").toLowerCase(),
    amount: Number(row?.amount) || 0,
    currency: normalizeCurrency(row?.currency),
    frequency: normalizeFrequency(row?.frequency, row?.billing_cycle ?? row?.billingCycle),
    status: String(row?.status ?? "active").trim().toLowerCase(),
    nextBillingAt: row?.next_billing_at ?? row?.nextBillingDate ?? row?.next_renewal_date ?? null,
    lastUsedAt: row?.last_used_at ?? row?.lastUsedDate ?? null,
    createdAt: row?.created_at ?? row?.createdAt ?? null,
    websiteDomain: row?.website_domain ?? row?.websiteDomain ?? null,
    isDetected: row?.is_detected === true || row?.isDetected === true || row?.is_detected === "true",
    monthlyUsageCount: Number(row?.monthly_usage_count ?? row?.monthlyUsageCount ?? 0) || 0,
    usageMonth: row?.usage_month ?? row?.usageMonth ?? null,
    usageCount: Number(row?.usage_count ?? row?.usageCount ?? 0) || 0,
    cancellationUrl: row?.cancellation_url ?? row?.cancellationUrl ?? null,
  };
}

export function toDailyUsageRow(row: any): DailyUsageRow {
  return {
    subscriptionId: String(row?.subscription_id ?? row?.subscriptionId ?? ""),
    userId: String(row?.user_id ?? row?.userId ?? ""),
    date: String(row?.usage_date ?? row?.date ?? "").slice(0, 10),
    activeSeconds: Math.max(0, Number(row?.active_seconds ?? row?.activeSeconds ?? 0) || 0),
    idleSeconds: Math.max(0, Number(row?.idle_seconds ?? row?.idleSeconds ?? 0) || 0),
    backgroundSeconds: Math.max(0, Number(row?.background_seconds ?? row?.backgroundSeconds ?? 0) || 0),
    sessions: Math.max(0, Number(row?.sessions ?? 0) || 0),
    manualSessions: Math.max(0, Number(row?.manual_sessions ?? row?.manualSessions ?? 0) || 0),
  };
}

export function toHistoryEvent(row: any): SubscriptionHistoryEvent {
  const num = (value: unknown) => (value === null || value === undefined || value === "" ? null : Number(value));
  return {
    subscriptionId: String(row?.subscription_id ?? row?.subscriptionId ?? ""),
    eventType: row?.event_type ?? row?.eventType ?? "price_change",
    oldAmount: num(row?.old_amount ?? row?.oldAmount),
    newAmount: num(row?.new_amount ?? row?.newAmount),
    oldCurrency: row?.old_currency ?? row?.oldCurrency ?? null,
    newCurrency: row?.new_currency ?? row?.newCurrency ?? null,
    oldFrequency: row?.old_frequency ?? row?.oldFrequency ?? null,
    newFrequency: row?.new_frequency ?? row?.newFrequency ?? null,
    oldStatus: row?.old_status ?? row?.oldStatus ?? null,
    newStatus: row?.new_status ?? row?.newStatus ?? null,
    occurredAt: String(row?.occurred_at ?? row?.occurredAt ?? new Date(0).toISOString()),
  };
}

export function toRecommendationAction(row: any): RecommendationAction {
  const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));
  return {
    recommendationKey: String(row?.recommendation_key ?? row?.recommendationKey ?? ""),
    title: row?.title ?? null,
    action: row?.action,
    subscriptionId: row?.subscription_id ?? row?.subscriptionId ?? null,
    baselineMonthlyAmount: num(row?.baseline_monthly_amount ?? row?.baselineMonthlyAmount),
    expectedMonthlySavings: num(row?.expected_monthly_savings ?? row?.expectedMonthlySavings),
    currency: row?.currency ?? null,
    snoozedUntil: row?.snoozed_until ?? row?.snoozedUntil ?? null,
    createdAt: String(row?.updated_at ?? row?.created_at ?? row?.createdAt ?? new Date().toISOString()),
  };
}

// ---------- Renewals ----------

function addPeriod(date: Date, frequency: string): Date {
  const next = new Date(date.getTime());
  switch (frequency) {
    case "weekly":
      next.setUTCDate(next.getUTCDate() + 7);
      break;
    case "quarterly":
      next.setUTCMonth(next.getUTCMonth() + 3);
      break;
    case "yearly":
      next.setUTCFullYear(next.getUTCFullYear() + 1);
      break;
    default:
      next.setUTCMonth(next.getUTCMonth() + 1);
  }
  return next;
}

/** Next charge date on or after today (advancing stale dates by the billing period). */
export function nextRenewalKey(sub: IntelSubscription, todayKey: string): string | null {
  if (!sub.nextBillingAt) return null;
  const match = String(sub.nextBillingAt).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  let date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  let guard = 0;
  while (date.toISOString().slice(0, 10) < todayKey && guard < 600) {
    date = addPeriod(date, sub.frequency);
    guard += 1;
  }
  return date.toISOString().slice(0, 10);
}

export function upcomingRenewals(subs: IntelSubscription[], todayKey: string, withinDays = 30): UpcomingRenewal[] {
  return subs
    .filter(isApprovedSubscription)
    .map((sub) => {
      const key = nextRenewalKey(sub, todayKey);
      if (!key) return null;
      const daysUntil = daysBetweenKeys(todayKey, key);
      if (daysUntil < 0 || daysUntil > withinDays) return null;
      return { subscriptionId: sub.id, name: sub.name, date: key, daysUntil, amount: sub.amount, currency: sub.currency };
    })
    .filter((item): item is UpcomingRenewal => item !== null)
    .sort((a, b) => a.daysUntil - b.daysUntil);
}

// ---------- Portfolio ----------

export interface SubscriptionIntelligence {
  subscription: {
    id: string;
    userId: string;
    name: string;
    category: string;
    status: string;
    amount: number;
    currency: string;
    frequency: string;
    monthlyCost: number;
    monthlyCostUSD: number;
    nextRenewal: string | null;
    websiteDomain: string | null;
    serviceName: string | null;
    cancellationUrl: string | null;
    guidePath: string | null;
  };
  usage: UsageSummary;
  score: IntelligenceScore;
  price: PriceIntelligence;
}

export interface TrackingStatus extends TrackingContext {
  status: "active" | "stale" | "never";
  message: string;
}

export interface RecentChanges {
  windowDays: number;
  added: Array<{ subscriptionId: string; name: string; monthlyUSD: number; occurredAt: string }>;
  removed: Array<{ subscriptionId: string; name: string; monthlyUSD: number; occurredAt: string }>;
  priceChanges: Array<{ subscriptionId: string; name: string; deltaMonthlyUSD: number; changePct: number; occurredAt: string }>;
  netMonthlyChangeUSD: number;
}

export interface PortfolioIntelligence {
  generatedAt: string;
  today: string;
  timeZone: string;
  tracking: TrackingStatus;
  subscriptions: SubscriptionIntelligence[];
  totals: {
    monthlyUSD: number;
    annualUSD: number;
    activeCount: number;
    measuredCount: number;
    selfReportedCount: number;
    partialCount: number;
    notMeasurableCount: number;
    noDataCount: number;
    scoredCount: number;
    averageScore: number | null;
    usedLast30Count: number;
    wastedMonthlyUSD: number;
  };
  usageHistory: Array<{ month: string; activeDays: number; activeMinutes: number; servicesUsed: number }>;
  declining: string[];
  renewals: UpcomingRenewal[];
  savings: SavingsReport;
  alerts: IntelligenceAlert[];
  changes: RecentChanges;
}

export interface PortfolioInput {
  subscriptions: any[];
  usageRows: any[];
  history: any[];
  actions: any[];
  now: Date;
  timeZone?: string;
  tracking?: TrackingContext | null;
  preferences?: AlertPreferences;
  extraOpportunities?: SavingsOpportunity[];
}

const STOPPED_STATUSES = new Set(["canceled", "cancelled", "deleted"]);

export function buildRecentChanges(
  allSubs: IntelSubscription[],
  history: SubscriptionHistoryEvent[],
  now: Date,
  windowDays = 30,
): RecentChanges {
  const since = now.getTime() - windowDays * 86_400_000;
  const byId = new Map(allSubs.map((sub) => [sub.id, sub]));
  const recent = history.filter((event) => new Date(event.occurredAt).getTime() >= since);
  const added: RecentChanges["added"] = [];
  const removed: RecentChanges["removed"] = [];
  const priceChanges: RecentChanges["priceChanges"] = [];

  for (const event of recent) {
    const sub = byId.get(event.subscriptionId);
    if (!sub || sub.isDetected) continue;
    if (event.eventType === "created") {
      added.push({ subscriptionId: sub.id, name: sub.name, monthlyUSD: round2(toUSD(subscriptionMonthlyCost(sub), sub.currency)), occurredAt: event.occurredAt });
    } else if (event.eventType === "status_change" && event.newStatus && STOPPED_STATUSES.has(event.newStatus) && !STOPPED_STATUSES.has(String(event.oldStatus))) {
      removed.push({ subscriptionId: sub.id, name: sub.name, monthlyUSD: round2(toUSD(subscriptionMonthlyCost(sub), sub.currency)), occurredAt: event.occurredAt });
    } else if (event.eventType === "price_change" && event.oldAmount && event.newAmount) {
      const oldMonthly = subscriptionMonthlyCost({ amount: event.oldAmount, frequency: normalizeFrequency(event.oldFrequency ?? sub.frequency) });
      const newMonthly = subscriptionMonthlyCost({ amount: event.newAmount, frequency: normalizeFrequency(event.newFrequency ?? sub.frequency) });
      if (oldMonthly > 0 && Math.abs(newMonthly - oldMonthly) >= 0.01) {
        priceChanges.push({
          subscriptionId: sub.id,
          name: sub.name,
          deltaMonthlyUSD: round2(toUSD(newMonthly - oldMonthly, event.newCurrency ?? sub.currency)),
          changePct: Math.round(((newMonthly - oldMonthly) / oldMonthly) * 1000) / 10,
          occurredAt: event.occurredAt,
        });
      }
    }
  }

  const net = added.reduce((sum, item) => sum + item.monthlyUSD, 0)
    - removed.reduce((sum, item) => sum + item.monthlyUSD, 0)
    + priceChanges.reduce((sum, item) => sum + item.deltaMonthlyUSD, 0);
  return { windowDays, added, removed, priceChanges, netMonthlyChangeUSD: round2(net) };
}

export function buildPortfolioIntelligence(input: PortfolioInput): PortfolioIntelligence {
  const timeZone = input.timeZone || "UTC";
  const now = input.now;
  const today = dateKey(now, timeZone);
  const allSubs = input.subscriptions.map(toIntelSubscription).filter((sub) => sub.id);
  const usageRows = input.usageRows.map(toDailyUsageRow).filter((row) => row.subscriptionId && row.date);
  const history = input.history.map(toHistoryEvent).filter((event) => event.subscriptionId);
  const actions = input.actions.map(toRecommendationAction).filter((action) => action.recommendationKey && action.action);
  const preferences = input.preferences ?? DEFAULT_ALERT_PREFERENCES;

  const derivedTracking = buildTrackingContext(usageRows);
  const tracking: TrackingContext = {
    extensionFirstSeen: [input.tracking?.extensionFirstSeen, derivedTracking.extensionFirstSeen].filter(Boolean).sort()[0] ?? null,
    extensionLastSeen: [input.tracking?.extensionLastSeen, derivedTracking.extensionLastSeen].filter(Boolean).sort().reverse()[0] ?? null,
  };
  const trackingStatus: TrackingStatus = !tracking.extensionLastSeen
    ? { ...tracking, status: "never", message: "The browser extension hasn't sent usage data yet. Install it to measure real usage automatically." }
    : daysBetweenKeys(tracking.extensionLastSeen, today) > STALE_EXTENSION_DAYS
      ? { ...tracking, status: "stale", message: `No data from the browser extension since ${tracking.extensionLastSeen}. Check that it's installed and signed in.` }
      : { ...tracking, status: "active", message: `Extension active since ${tracking.extensionFirstSeen}.` };

  const approved = allSubs.filter(isApprovedSubscription);
  const usageById = new Map<string, UsageSummary>();
  const priceById = new Map<string, PriceIntelligence>();
  for (const sub of allSubs) {
    usageById.set(sub.id, summarizeUsage(sub, usageRows, tracking, now, timeZone));
    priceById.set(sub.id, buildPriceIntelligence(sub, history, now));
  }

  const renewals = upcomingRenewals(approved, today, 30);
  const renewalById = new Map(renewals.map((renewal) => [renewal.subscriptionId, renewal.date]));

  const subscriptions: SubscriptionIntelligence[] = approved.map((sub) => {
    const usage = usageById.get(sub.id) as UsageSummary;
    const price = priceById.get(sub.id) as PriceIntelligence;
    const service = matchCatalogService(sub.name, sub.websiteDomain);
    const monthly = subscriptionMonthlyCost(sub);
    return {
      subscription: {
        id: sub.id,
        userId: sub.userId,
        name: sub.name,
        category: sub.category,
        status: sub.status,
        amount: sub.amount,
        currency: sub.currency,
        frequency: sub.frequency,
        monthlyCost: round2(monthly),
        monthlyCostUSD: round2(toUSD(monthly, sub.currency)),
        nextRenewal: renewalById.get(sub.id) ?? nextRenewalKey(sub, today),
        websiteDomain: sub.websiteDomain,
        serviceName: service?.name ?? null,
        cancellationUrl: sub.cancellationUrl || service?.cancellationUrl || null,
        guidePath: service?.guidePath ?? null,
      },
      usage,
      score: calculateIntelligenceScore(sub, usage, price),
      price,
    };
  });

  const savings = buildSavingsReport(allSubs, usageById, priceById, actions, now, input.extraOpportunities ?? []);

  // Portfolio usage history: sum of active days / minutes across subscriptions per month.
  const months = lastMonthKeys(today.slice(0, 7), 6);
  const usageHistory = months.map((month, index) => {
    let activeDays = 0;
    let activeMinutes = 0;
    let servicesUsed = 0;
    for (const item of subscriptions) {
      const point = item.usage.monthly[index];
      if (!point) continue;
      activeDays += point.activeDays;
      activeMinutes += point.activeMinutes;
      if (point.activeDays > 0) servicesUsed += 1;
    }
    return { month, activeDays, activeMinutes, servicesUsed };
  });

  const evidence = (item: SubscriptionIntelligence) => item.usage.coverage.status === "measured" || item.usage.coverage.status === "manual";
  // Subscriptions marked "to cancel" are still billed until cancelled, so they count.
  const monthlyUSD = subscriptions.reduce((sum, item) => sum + item.subscription.monthlyCostUSD, 0);
  const scored = subscriptions.filter((item) => item.score.status === "scored");
  const wastedMonthlyUSD = subscriptions
    .filter((item) => evidence(item) && item.usage.activeDays30 === 0)
    .reduce((sum, item) => sum + item.subscription.monthlyCostUSD, 0);

  const alerts = buildAlerts({
    subscriptions: approved,
    usageById,
    priceById,
    opportunities: savings.opportunities,
    renewals,
    preferences,
    todayKey: today,
    now,
  });

  return {
    generatedAt: now.toISOString(),
    today,
    timeZone,
    tracking: trackingStatus,
    subscriptions: subscriptions.sort((a, b) => b.subscription.monthlyCostUSD - a.subscription.monthlyCostUSD),
    totals: {
      monthlyUSD: round2(monthlyUSD),
      annualUSD: round2(monthlyUSD * 12),
      activeCount: subscriptions.length,
      measuredCount: subscriptions.filter((item) => item.usage.coverage.status === "measured").length,
      selfReportedCount: subscriptions.filter((item) => item.usage.coverage.status === "manual").length,
      partialCount: subscriptions.filter((item) => item.usage.coverage.status === "partial").length,
      notMeasurableCount: subscriptions.filter((item) => item.usage.coverage.status === "not-measurable").length,
      noDataCount: subscriptions.filter((item) => item.usage.coverage.status === "no-data").length,
      scoredCount: scored.length,
      averageScore: scored.length ? Math.round(scored.reduce((sum, item) => sum + (item.score.score ?? 0), 0) / scored.length) : null,
      usedLast30Count: subscriptions.filter((item) => item.usage.activeDays30 > 0).length,
      wastedMonthlyUSD: round2(wastedMonthlyUSD),
    },
    usageHistory,
    declining: subscriptions.filter((item) => item.usage.trend === "declining" || item.usage.trend === "stopped").map((item) => item.subscription.id),
    renewals,
    savings,
    alerts,
    changes: buildRecentChanges(allSubs, history, now, 30),
  };
}

function lastMonthKeys(currentMonth: string, count: number): string[] {
  const [year, month] = currentMonth.split("-").map(Number);
  const keys: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - offset, 1));
    keys.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}
