import { matchCatalogService } from "./catalog.ts";
import { round2, subscriptionMonthlyCost, toUSD } from "./money.ts";
import type { DailyUsageRow, IntelSubscription, TrackingContext } from "./types.ts";

/** A day counts as an "active day" after one minute of real foreground use, or any manual log. */
export const ACTIVE_DAY_MIN_SECONDS = 60;
/** Browser tracking must run this long before missing activity is treated as evidence of non-use. */
export const MIN_TRACKING_DAYS = 14;
/** If the extension has not reported anything for this long, its data is considered stale. */
export const STALE_EXTENSION_DAYS = 7;
/** Cost per active minute is only shown above this much measured time (otherwise too noisy). */
export const MIN_MINUTES_FOR_PER_MINUTE_COST = 60;

const DAY_MS = 86_400_000;

export type CoverageStatus = "measured" | "partial" | "not-measurable" | "manual" | "no-data";

export interface UsageCoverage {
  status: CoverageStatus;
  label: string;
  message: string;
  daysObserved: number;
}

export type UsageTrend = "rising" | "stable" | "declining" | "stopped" | "unknown";

export interface MonthlyUsagePoint {
  month: string; // YYYY-MM
  activeDays: number;
  activeMinutes: number;
  idleMinutes: number;
  backgroundMinutes: number;
  sessions: number;
  /** Fraction of the month that has elapsed (1 for past months). */
  elapsedRatio: number;
}

export interface UsageSummary {
  subscriptionId: string;
  monthlyCost: number;
  currency: string;
  coverage: UsageCoverage;
  lastUsedAt: string | null;
  daysSinceLastUse: number | null;
  activeDays7: number;
  activeDays30: number;
  activeDaysPrev30: number;
  activeDays90: number;
  activeMinutes30: number;
  idleMinutes30: number;
  backgroundMinutes30: number;
  sessions30: number;
  monthly: MonthlyUsagePoint[];
  /** Change of the current month (pro-rated) vs. the previous month, in %. */
  monthOverMonthPct: number | null;
  trend: UsageTrend;
  trendExplanation: string;
  /** Monthly cost divided by active days in the last 30 days. Null when unknown. */
  costPerActiveDay: number | null;
  costPerActiveDayUSD: number | null;
  /** Only when enough foreground time was measured by the extension. */
  costPerActiveMinute: number | null;
  costPerActiveMinuteReliable: boolean;
  webTrackable: boolean;
}

export function dateKey(date: Date, timeZone = "UTC"): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/** Whole days between two YYYY-MM-DD keys (b - a). */
export function daysBetweenKeys(a: string, b: string): number {
  const toUtc = (key: string) => {
    const [year, month, day] = key.split("-").map(Number);
    return Date.UTC(year, (month || 1) - 1, day || 1);
  };
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

export function shiftDateKey(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * DAY_MS);
  return shifted.toISOString().slice(0, 10);
}

export function isActiveDay(row: Pick<DailyUsageRow, "activeSeconds" | "manualSessions">): boolean {
  return Number(row.activeSeconds) >= ACTIVE_DAY_MIN_SECONDS || Number(row.manualSessions) > 0;
}

function monthKeyOf(key: string): string {
  return key.slice(0, 7);
}

function daysInMonth(monthKey: string): number {
  const [year, month] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function previousMonthKeys(currentMonth: string, count: number): string[] {
  const [year, month] = currentMonth.split("-").map(Number);
  const keys: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1 - offset, 1));
    keys.push(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}

export function buildCoverage(
  sub: IntelSubscription,
  rows: DailyUsageRow[],
  tracking: TrackingContext,
  todayKey: string,
  /** First day this person logged any use by hand (across all their subscriptions). */
  manualFirstSeen: string | null = null,
): UsageCoverage {
  const service = matchCatalogService(sub.name, sub.websiteDomain);
  const webTrackable = service ? service.webTrackable : Boolean(sub.websiteDomain);
  const hasManual = rows.some((row) => row.manualSessions > 0);
  const hasExtensionRows = rows.some((row) => row.activeSeconds + row.idleSeconds + row.backgroundSeconds > 0);
  const daysObserved = tracking.extensionFirstSeen ? Math.max(0, daysBetweenKeys(tracking.extensionFirstSeen, todayKey) + 1) : 0;
  const extensionStale = !tracking.extensionLastSeen || daysBetweenKeys(tracking.extensionLastSeen, todayKey) > STALE_EXTENSION_DAYS;
  // How long manual logging has been going on. Logged uses only say something about the days
  // since logging started, so this counts as observed time just like extension tracking does.
  const manualDaysObserved = manualFirstSeen ? Math.max(0, daysBetweenKeys(manualFirstSeen, todayKey) + 1) : 0;
  const loggingNote = manualDaysObserved > 0 && manualDaysObserved < MIN_TRACKING_DAYS
    ? ` You started logging ${manualDaysObserved} day${manualDaysObserved === 1 ? "" : "s"} ago; Subveris judges low use after ${MIN_TRACKING_DAYS} days.`
    : "";

  if (!webTrackable) {
    if (hasManual) {
      return {
        status: "manual",
        label: "Self-reported",
        message: `${service?.name ?? sub.name} is mostly used outside the browser, so Subveris relies on the uses you log yourself${hasExtensionRows ? " plus any web activity it saw" : ""}.${loggingNote}`,
        daysObserved: manualDaysObserved,
      };
    }
    if (hasExtensionRows) {
      // Web use was seen, but the app (where most use happens) is invisible:
      // the numbers are a minimum, never proof that it is not used.
      return {
        status: "partial",
        label: "Web use only",
        message: `Only use on the ${service?.name ?? sub.name} website was measured; use in its apps is not visible, so real use may be higher. Log app uses to complete the picture.`,
        daysObserved,
      };
    }
    return {
      status: "not-measurable",
      label: "Not measurable",
      message: `${service?.name ?? sub.name} is mostly used in apps or devices the browser extension cannot see. Log uses manually to get usage insights.`,
      daysObserved,
    };
  }

  if (!tracking.extensionFirstSeen) {
    if (hasManual) {
      return { status: "manual", label: "Self-reported", message: `Only manually logged uses are available. Install the browser extension for automatic tracking.${loggingNote}`, daysObserved: manualDaysObserved };
    }
    return { status: "no-data", label: "No data", message: "No usage data yet. Install the browser extension or log uses manually.", daysObserved: 0 };
  }

  // Until the extension's data can be relied on (it is new or has stopped reporting), the uses
  // the person logged themselves are the evidence. Ignoring them made a logged use count for
  // nothing as soon as the extension had been installed.
  if (hasManual && (extensionStale || daysObserved < MIN_TRACKING_DAYS)) {
    return {
      status: "manual",
      label: "Self-reported",
      message: extensionStale
        ? `The browser extension has not reported since ${tracking.extensionLastSeen}, so Subveris uses the uses you logged yourself.`
        : `The browser extension started tracking ${daysObserved} day${daysObserved === 1 ? "" : "s"} ago. Until it has ${MIN_TRACKING_DAYS} days of data, Subveris uses the uses you log yourself plus what it has seen.`,
      daysObserved: Math.max(manualDaysObserved, extensionStale ? 0 : daysObserved),
    };
  }

  if (extensionStale) {
    return {
      status: "partial",
      label: "Tracking paused",
      message: `The browser extension has not reported activity since ${tracking.extensionLastSeen}. Usage after that date is missing, so low numbers may not mean low use.`,
      daysObserved,
    };
  }

  if (daysObserved < MIN_TRACKING_DAYS) {
    return {
      status: "partial",
      label: "Collecting data",
      message: `Tracking started ${daysObserved} day${daysObserved === 1 ? "" : "s"} ago. Usage conclusions need at least ${MIN_TRACKING_DAYS} days.`,
      daysObserved,
    };
  }

  return {
    status: "measured",
    label: "Measured",
    message: `Measured automatically by the browser extension over the last ${daysObserved} days (foreground, active time only).`,
    daysObserved,
  };
}

export function summarizeUsage(
  sub: IntelSubscription,
  allRows: DailyUsageRow[],
  tracking: TrackingContext,
  now: Date,
  timeZone = "UTC",
): UsageSummary {
  const rows = allRows.filter((row) => row.subscriptionId === sub.id);
  const todayKey = dateKey(now, timeZone);
  let manualFirstSeen: string | null = null;
  for (const row of allRows) {
    if (row.manualSessions <= 0) continue;
    if (row.userId !== sub.userId && row.subscriptionId !== sub.id) continue;
    if (!manualFirstSeen || row.date < manualFirstSeen) manualFirstSeen = row.date;
  }
  const coverage = buildCoverage(sub, rows, tracking, todayKey, manualFirstSeen);
  const service = matchCatalogService(sub.name, sub.websiteDomain);
  const webTrackable = service ? service.webTrackable : Boolean(sub.websiteDomain);

  // Merge rows of the same day (several family members can use the same subscription).
  const byDay = new Map<string, DailyUsageRow>();
  for (const row of rows) {
    const existing = byDay.get(row.date);
    if (existing) {
      existing.activeSeconds += row.activeSeconds;
      existing.idleSeconds += row.idleSeconds;
      existing.backgroundSeconds += row.backgroundSeconds;
      existing.sessions += row.sessions;
      existing.manualSessions += row.manualSessions;
    } else {
      byDay.set(row.date, { ...row });
    }
  }
  const days = [...byDay.values()];

  const windowStats = (fromOffset: number, toOffset: number) => {
    // Days in (today - fromOffset, today - toOffset]
    let activeDays = 0;
    let activeSeconds = 0;
    let idleSeconds = 0;
    let backgroundSeconds = 0;
    let sessions = 0;
    for (const day of days) {
      const age = daysBetweenKeys(day.date, todayKey);
      if (age < toOffset || age >= fromOffset) continue;
      if (isActiveDay(day)) activeDays += 1;
      activeSeconds += day.activeSeconds;
      idleSeconds += day.idleSeconds;
      backgroundSeconds += day.backgroundSeconds;
      sessions += day.sessions + day.manualSessions;
    }
    return { activeDays, activeSeconds, idleSeconds, backgroundSeconds, sessions };
  };

  const last7 = windowStats(7, 0);
  const last30 = windowStats(30, 0);
  const prev30 = windowStats(60, 30);
  const last90 = windowStats(90, 0);

  // Last use: newest active day, or the legacy last_used_at column.
  const activeDayKeys = days.filter(isActiveDay).map((day) => day.date).sort();
  const lastActiveKey = activeDayKeys[activeDayKeys.length - 1] ?? null;
  let lastUsedAt: string | null = lastActiveKey;
  const legacyLastUsed = sub.lastUsedAt ? new Date(sub.lastUsedAt) : null;
  if (legacyLastUsed && !Number.isNaN(legacyLastUsed.getTime())) {
    const legacyKey = dateKey(legacyLastUsed, timeZone);
    if (!lastUsedAt || legacyKey > lastUsedAt) lastUsedAt = legacyKey;
  }
  const daysSinceLastUse = lastUsedAt ? Math.max(0, daysBetweenKeys(lastUsedAt, todayKey)) : null;

  // Monthly series (6 months including the current one).
  const currentMonth = monthKeyOf(todayKey);
  const monthKeys = previousMonthKeys(currentMonth, 6);
  const monthly: MonthlyUsagePoint[] = monthKeys.map((month) => {
    const inMonth = days.filter((day) => monthKeyOf(day.date) === month);
    const dayOfMonth = Number(todayKey.slice(8, 10));
    return {
      month,
      activeDays: inMonth.filter(isActiveDay).length,
      activeMinutes: Math.round(inMonth.reduce((sum, day) => sum + day.activeSeconds, 0) / 60),
      idleMinutes: Math.round(inMonth.reduce((sum, day) => sum + day.idleSeconds, 0) / 60),
      backgroundMinutes: Math.round(inMonth.reduce((sum, day) => sum + day.backgroundSeconds, 0) / 60),
      sessions: inMonth.reduce((sum, day) => sum + day.sessions + day.manualSessions, 0),
      elapsedRatio: month === currentMonth ? dayOfMonth / daysInMonth(month) : 1,
    };
  });

  // Legacy fallback: before daily rows existed the app only kept a counter for the current month.
  const current = monthly[monthly.length - 1];
  if (current && current.sessions === 0 && sub.usageMonth === currentMonth && sub.monthlyUsageCount > 0) {
    current.sessions = sub.monthlyUsageCount;
  }

  let monthOverMonthPct: number | null = null;
  const previous = monthly[monthly.length - 2];
  // Small bases (e.g. 2 -> 4 days) give meaningless percentages, so require a few days of use.
  if (current && previous && previous.activeDays >= 4 && current.elapsedRatio >= 0.25) {
    const projected = current.activeDays / current.elapsedRatio;
    monthOverMonthPct = Math.round(((projected - previous.activeDays) / previous.activeDays) * 100);
  }

  // Trend: compare the last 30 days with the 30 days before. Needs 60 days of measurement.
  let trend: UsageTrend = "unknown";
  let trendExplanation = "Not enough history yet to compare periods.";
  const canCompare = (coverage.status === "manual" || coverage.status === "measured") && coverage.daysObserved >= 60;
  if (canCompare) {
    const before = prev30.activeDays;
    const after = last30.activeDays;
    if (before >= 2 && after === 0) {
      trend = "stopped";
      trendExplanation = `Used on ${before} days in the previous 30 days, but not at all in the last 30 days.`;
    } else if (before >= 4 && after <= before * 0.5) {
      trend = "declining";
      trendExplanation = `Active days dropped from ${before} to ${after} (−${Math.round((1 - after / before) * 100)}%) compared with the previous 30 days.`;
    } else if (after >= Math.max(4, before * 1.5)) {
      trend = "rising";
      trendExplanation = `Active days rose from ${before} to ${after} compared with the previous 30 days.`;
    } else if (before === 0 && after === 0) {
      trend = "stopped";
      trendExplanation = "No recorded use in the last 60 days.";
    } else {
      trend = "stable";
      trendExplanation = `${after} active days in the last 30 days vs ${before} in the 30 days before.`;
    }
  } else if (coverage.status === "measured" || coverage.status === "manual") {
    trendExplanation = `Trends need 60 days of ${coverage.status === "manual" ? "logging" : "tracking"} (currently ${coverage.daysObserved}).`;
  }

  const monthlyAmount = subscriptionMonthlyCost(sub);
  const hasUsageEvidence = coverage.status === "measured" || coverage.status === "manual";
  const costPerActiveDay = hasUsageEvidence && last30.activeDays > 0
    ? round2(monthlyAmount / last30.activeDays)
    : null;
  const activeMinutes30 = Math.round(last30.activeSeconds / 60);
  const perMinuteReliable = coverage.status === "measured" && activeMinutes30 >= MIN_MINUTES_FOR_PER_MINUTE_COST;
  const costPerActiveMinute = perMinuteReliable ? Math.round((monthlyAmount / activeMinutes30) * 1000) / 1000 : null;

  return {
    subscriptionId: sub.id,
    monthlyCost: round2(monthlyAmount),
    currency: sub.currency,
    coverage,
    lastUsedAt,
    daysSinceLastUse,
    activeDays7: last7.activeDays,
    activeDays30: last30.activeDays,
    activeDaysPrev30: prev30.activeDays,
    activeDays90: last90.activeDays,
    activeMinutes30,
    idleMinutes30: Math.round(last30.idleSeconds / 60),
    backgroundMinutes30: Math.round(last30.backgroundSeconds / 60),
    sessions30: last30.sessions,
    monthly,
    monthOverMonthPct,
    trend,
    trendExplanation,
    costPerActiveDay,
    costPerActiveDayUSD: costPerActiveDay === null ? null : round2(toUSD(costPerActiveDay, sub.currency)),
    costPerActiveMinute,
    costPerActiveMinuteReliable: perMinuteReliable,
    webTrackable,
  };
}

/** True when the data supports the statement "this subscription was not used". */
export function hasReliableNonUseEvidence(summary: UsageSummary): boolean {
  return summary.coverage.status === "measured" || summary.coverage.status === "manual";
}

/**
 * True when there is enough history to call a subscription unused or little used: reliable
 * data that covers at least MIN_TRACKING_DAYS. One use logged yesterday is a fact worth
 * showing, but not proof of low use over the last 30 days.
 */
export function canJudgeLowUse(summary: UsageSummary): boolean {
  return hasReliableNonUseEvidence(summary) && summary.coverage.daysObserved >= MIN_TRACKING_DAYS;
}

export function buildTrackingContext(rows: DailyUsageRow[]): TrackingContext {
  let first: string | null = null;
  let last: string | null = null;
  for (const row of rows) {
    if (row.activeSeconds + row.idleSeconds + row.backgroundSeconds <= 0) continue;
    if (!first || row.date < first) first = row.date;
    if (!last || row.date > last) last = row.date;
  }
  return { extensionFirstSeen: first, extensionLastSeen: last };
}
