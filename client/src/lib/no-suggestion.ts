import { MIN_TRACKING_DAYS, canJudgeLowUse, hasReliableNonUseEvidence, shiftDateKey } from "@shared/intelligence/usage";
import type { IntelligenceOverview, SubscriptionIntelligence } from "@/lib/intelligence";

/** Same limit as the Savings Engine's "low usage" suggestion (2 or fewer active days in 30). */
const LOW_USE_MAX_ACTIVE_DAYS = 2;

export interface NoSuggestionReason {
  subscriptionId: string;
  name: string;
  /** "waiting": not enough data to judge yet; "fine": judged and nothing to change. */
  kind: "waiting" | "fine";
  reason: string;
  /** Date key from which usage-based savings can appear, when waiting for history. */
  judgeFrom: string | null;
}

/** Ids of subscriptions that already appear in a tab (to do, locked, in progress, saved, later). */
function subscriptionsWithSuggestion(savings: IntelligenceOverview["savings"]): Set<string> {
  const ids = new Set<string>();
  for (const item of [...savings.opportunities, ...savings.snoozed, ...savings.dismissed]) {
    ids.add(item.primarySubscriptionId);
    for (const id of item.subscriptionIds ?? []) ids.add(id);
  }
  for (const result of savings.results) {
    if (result.subscriptionId) ids.add(result.subscriptionId);
  }
  return ids;
}

function explain(item: SubscriptionIntelligence, paid: boolean, today: string, money: (amount: number, currency: string) => string): NoSuggestionReason {
  const { subscription, usage } = item;
  const base = { subscriptionId: subscription.id, name: subscription.name };
  const days = usage.coverage.daysObserved || 0;
  const status = usage.coverage.status;
  const hasAnyUse = usage.activeDays30 > 0 || usage.lastUsedAt !== null;

  if (status === "not-measurable" && !hasAnyUse) {
    return {
      ...base,
      kind: "waiting",
      reason: "Used in an app the browser extension can't see. Log a use on Usage each day you use it, and Subveris can judge it after 14 days. Price and overlaps are already checked.",
      judgeFrom: null,
    };
  }
  if (!hasAnyUse && (status === "no-data" || days === 0)) {
    return {
      ...base,
      kind: "waiting",
      reason: paid
        ? "No usage recorded yet. The browser extension measures it on the service's website, or log a use on Usage. Price and overlaps are already checked."
        : "No usage logged yet. Press “Log a use” on Usage each day you use it. Price and overlaps are already checked.",
      judgeFrom: null,
    };
  }
  if (!hasReliableNonUseEvidence(usage) && usage.activeDays30 > LOW_USE_MAX_ACTIVE_DAYS) {
    // Partial data can't prove non-use, but it does prove use: the website alone
    // already shows more use than the Savings Engine's "little used" threshold.
    return {
      ...base,
      kind: "fine",
      reason: `Used on ${usage.activeDays30} of the last 30 days on the website alone (app use comes on top). No overlap, price increase or cheaper plan found — nothing to change.`,
      judgeFrom: null,
    };
  }
  if (!hasReliableNonUseEvidence(usage)) {
    return {
      ...base,
      kind: "waiting",
      reason: `Only partly measured: the extension sees the website (${usage.activeDays30} active day${usage.activeDays30 === 1 ? "" : "s"} in 30) but not the app, so Subveris can't tell if it's little used. Log a use on Usage for days you use the app. Price and overlaps are already checked.`,
      judgeFrom: null,
    };
  }
  if (!canJudgeLowUse(usage)) {
    const judgeFrom = shiftDateKey(today, Math.max(1, MIN_TRACKING_DAYS - days));
    return {
      ...base,
      kind: "waiting",
      reason: `Collecting usage: ${days} of ${MIN_TRACKING_DAYS} days so far (${usage.activeDays30} active day${usage.activeDays30 === 1 ? "" : "s"}). Subveris waits for ${MIN_TRACKING_DAYS} days before calling anything unused or little used. Price and overlaps are already checked.`,
      judgeFrom,
    };
  }
  const perDay = usage.costPerActiveDay;
  return {
    ...base,
    kind: "fine",
    reason: `Used on ${usage.activeDays30} of the last 30 days${perDay !== null ? `, about ${money(perDay, subscription.currency)} per day of use` : ""}. No overlap, price increase or cheaper plan found — nothing to change.`,
    judgeFrom: null,
  };
}

/** Every tracked subscription that has no card in any Savings Engine tab, with the reason why. */
export function explainSubscriptionsWithoutSuggestion(
  overview: Pick<IntelligenceOverview, "subscriptions" | "savings" | "plan" | "today">,
  money: (amount: number, currency: string) => string,
): NoSuggestionReason[] {
  const covered = subscriptionsWithSuggestion(overview.savings);
  const paid = overview.plan === "premium" || overview.plan === "family";
  return overview.subscriptions
    .filter((item) => !covered.has(item.subscription.id))
    .map((item) => explain(item, paid, overview.today, money))
    .sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "waiting" ? -1 : 1));
}
