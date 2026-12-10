import { formatMoney, round2, toUSD } from "./money.ts";
import type { SavingsOpportunity } from "./savings.ts";
import type { PriceIntelligence } from "./price.ts";
import type { UsageSummary } from "./usage.ts";
import type { IntelSubscription } from "./types.ts";

export type AlertCategory = "priceIncrease" | "usageDecline" | "unused" | "renewal" | "savings";
export type AlertSeverity = "high" | "medium" | "low";

export interface IntelligenceAlert {
  /** Stable key: the same situation never produces a second notification. */
  dedupeKey: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  body: string;
  subscriptionId: string | null;
  amountUSD: number;
  link: string;
  createdFor: string; // YYYY-MM-DD
}

export interface AlertPreferences {
  priceIncreaseAlerts: boolean;
  usageDeclineAlerts: boolean;
  unusedAlerts: boolean;
  renewalReminders: boolean;
  savingsAlerts: boolean;
  monthlyReport: boolean;
  renewalReminderDays: number;
  /** Ignore alerts worth less than this per month (USD). */
  minimumAlertAmount: number;
}

export const DEFAULT_ALERT_PREFERENCES: AlertPreferences = {
  priceIncreaseAlerts: true,
  usageDeclineAlerts: true,
  unusedAlerts: true,
  renewalReminders: true,
  savingsAlerts: true,
  monthlyReport: true,
  renewalReminderDays: 3,
  minimumAlertAmount: 1,
};

const CATEGORY_PREF: Record<AlertCategory, keyof AlertPreferences> = {
  priceIncrease: "priceIncreaseAlerts",
  usageDecline: "usageDeclineAlerts",
  unused: "unusedAlerts",
  renewal: "renewalReminders",
  savings: "savingsAlerts",
};

const SEVERITY_ORDER: Record<AlertSeverity, number> = { high: 0, medium: 1, low: 2 };

export interface UpcomingRenewal {
  subscriptionId: string;
  name: string;
  date: string;
  daysUntil: number;
  amount: number;
  currency: string;
}

export function buildAlerts(input: {
  subscriptions: IntelSubscription[];
  usageById: Map<string, UsageSummary>;
  priceById: Map<string, PriceIntelligence>;
  opportunities: SavingsOpportunity[];
  renewals: UpcomingRenewal[];
  preferences: AlertPreferences;
  todayKey: string;
  now: Date;
}): IntelligenceAlert[] {
  const { subscriptions, usageById, priceById, opportunities, renewals, preferences, todayKey, now } = input;
  const month = todayKey.slice(0, 7);
  const alerts: IntelligenceAlert[] = [];

  for (const sub of subscriptions) {
    if (sub.isDetected || !["active", "unused", "to-cancel"].includes(sub.status)) continue;
    const price = priceById.get(sub.id);
    const usage = usageById.get(sub.id);

    if (price?.lastIncrease) {
      const ageDays = (now.getTime() - new Date(price.lastIncrease.occurredAt).getTime()) / 86_400_000;
      const increase = price.lastIncrease.newMonthly - price.lastIncrease.oldMonthly;
      if (ageDays <= 60 && price.lastIncrease.changePct >= 3) {
        alerts.push({
          dedupeKey: `price:${sub.id}:${price.lastIncrease.newAmount}`,
          category: "priceIncrease",
          severity: price.lastIncrease.changePct >= 15 ? "high" : "medium",
          title: `${sub.name} is ${price.lastIncrease.changePct}% more expensive`,
          body: `${sub.name} went from ${formatMoney(price.lastIncrease.oldAmount, sub.currency)} to ${formatMoney(price.lastIncrease.newAmount, sub.currency)}. That's ${formatMoney(increase * 12, sub.currency)} more per year.`,
          subscriptionId: sub.id,
          amountUSD: round2(toUSD(increase, sub.currency)),
          link: "/price-watch",
          createdFor: todayKey,
        });
      }
    }

    if (usage && (usage.coverage.status === "measured" || usage.coverage.status === "manual")) {
      if (sub.status === "active" && usage.activeDays30 === 0 && (usage.daysSinceLastUse === null || usage.daysSinceLastUse >= 30)) {
        alerts.push({
          dedupeKey: `unused:${sub.id}:${month}`,
          category: "unused",
          severity: "high",
          title: `You haven't used ${sub.name} in ${usage.daysSinceLastUse ?? 30}+ days`,
          body: `You're still paying ${formatMoney(usage.monthlyCost, sub.currency)} a month for it.`,
          subscriptionId: sub.id,
          amountUSD: round2(toUSD(usage.monthlyCost, sub.currency)),
          link: "/usage",
          createdFor: todayKey,
        });
      } else if (usage.trend === "declining" || usage.trend === "stopped") {
        alerts.push({
          dedupeKey: `decline:${sub.id}:${month}`,
          category: "usageDecline",
          severity: "medium",
          title: `Your use of ${sub.name} is dropping`,
          body: usage.trendExplanation,
          subscriptionId: sub.id,
          amountUSD: round2(toUSD(usage.monthlyCost, sub.currency)),
          link: "/usage",
          createdFor: todayKey,
        });
      }
    }
  }

  for (const renewal of renewals) {
    if (renewal.daysUntil > preferences.renewalReminderDays) continue;
    const usage = usageById.get(renewal.subscriptionId);
    const lowUse = usage && (usage.coverage.status === "measured" || usage.coverage.status === "manual") && usage.activeDays30 <= 2;
    alerts.push({
      dedupeKey: `renewal:${renewal.subscriptionId}:${renewal.date}`,
      category: "renewal",
      severity: lowUse ? "high" : "low",
      title: `${renewal.name} renews ${renewal.daysUntil === 0 ? "today" : renewal.daysUntil === 1 ? "tomorrow" : `in ${renewal.daysUntil} days`}`,
      body: `${formatMoney(renewal.amount, renewal.currency)} will be charged on ${renewal.date}.${lowUse ? ` You used it on only ${usage?.activeDays30} days last month — cancel before it renews if you don't need it.` : ""}`,
      subscriptionId: renewal.subscriptionId,
      amountUSD: round2(toUSD(renewal.amount, renewal.currency)),
      link: "/calendar",
      createdFor: todayKey,
    });
  }

  // At most one savings alert per subscription (the biggest), and only when it matters.
  const savingsAlertSubs = new Set<string>(alerts.filter((alert) => alert.category === "unused").map((alert) => String(alert.subscriptionId)));
  const sortedOpportunities = [...opportunities].sort((a, b) => b.monthlySavingsUSD - a.monthlySavingsUSD);
  for (const opportunity of sortedOpportunities) {
    if (!opportunity.countsTowardTotal || opportunity.confidence === "low" || opportunity.conditional) continue;
    if (savingsAlertSubs.has(opportunity.primarySubscriptionId)) continue;
    if (opportunity.monthlySavingsUSD < Math.max(3, preferences.minimumAlertAmount)) continue;
    savingsAlertSubs.add(opportunity.primarySubscriptionId);
    alerts.push({
      dedupeKey: `savings:${opportunity.key}`,
      category: "savings",
      severity: opportunity.confidence === "high" ? "high" : "medium",
      title: `Save ${formatMoney(opportunity.monthlySavings, opportunity.currency)}/mo: ${opportunity.title}`,
      body: opportunity.reason,
      subscriptionId: opportunity.primarySubscriptionId,
      amountUSD: opportunity.monthlySavingsUSD,
      link: "/savings-engine",
      createdFor: todayKey,
    });
  }

  return alerts
    .filter((alert) => preferences[CATEGORY_PREF[alert.category]] !== false)
    .filter((alert) => alert.category === "renewal" || alert.amountUSD >= preferences.minimumAlertAmount)
    .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || b.amountUSD - a.amountUSD);
}

export function normalizeAlertPreferences(row: any): AlertPreferences {
  const bool = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  const days = Number(row?.renewal_reminder_days ?? row?.renewalReminderDays);
  const minimum = Number(row?.minimum_alert_amount ?? row?.minimumAlertAmount);
  return {
    priceIncreaseAlerts: bool(row?.price_increase_alerts ?? row?.priceIncreaseAlerts, true),
    usageDeclineAlerts: bool(row?.usage_decline_alerts ?? row?.usageDeclineAlerts, true),
    unusedAlerts: bool(row?.unused_alerts ?? row?.unusedAlerts, true),
    renewalReminders: bool(row?.renewal_reminders ?? row?.renewalReminders, true),
    savingsAlerts: bool(row?.savings_alerts ?? row?.savingsAlerts, true),
    monthlyReport: bool(row?.monthly_report ?? row?.monthlyReport, true),
    renewalReminderDays: Number.isFinite(days) && days >= 1 && days <= 14 ? Math.round(days) : 3,
    minimumAlertAmount: Number.isFinite(minimum) && minimum >= 0 && minimum <= 100 ? minimum : 1,
  };
}
