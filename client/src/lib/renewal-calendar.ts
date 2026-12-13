import type { CalendarEvent, Subscription } from "@shared/schema";
import { listRenewalOccurrenceKeys, renewalKeyOnOrAfter } from "@shared/renewal-date.js";
import { getZonedDateString } from "@shared/month-boundary";
import { getAccountTimeZone } from "@/lib/account-time-zone";

const RENEWING_STATUSES = new Set(["active", "unused", "to-cancel"]);

function dateKeyOf(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return String(value).trim().match(/^(\d{4}-\d{2}-\d{2})/)?.[1] ?? null;
}

/** Today's date (YYYY-MM-DD) in the account's time zone, the same day the server uses. */
export function accountTodayKey(now = new Date()): string {
  return getZonedDateString(now, getAccountTimeZone());
}

export function addDaysToKey(key: string, days: number): string {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return date.toISOString().slice(0, 10);
}

/** The stored next-charge date of a subscription, whichever field the API used. */
export function storedRenewalKey(sub: any): string | null {
  return dateKeyOf(sub?.nextBillingDate ?? sub?.next_billing_at ?? sub?.next_billing_date ?? sub?.next_billing ?? null);
}

export function isRenewingSubscription(sub: any): boolean {
  if (!sub) return false;
  if (sub.deletedAt || sub.deleted_at) return false;
  if (sub.isDetected === true || sub.is_detected === true) return false;
  return RENEWING_STATUSES.has(String(sub.status || "").toLowerCase());
}

/** The next charge on or after today, even if the stored date has not been moved forward yet. */
export function nextRenewalKeyFor(sub: any, todayKey = accountTodayKey()): string | null {
  const stored = storedRenewalKey(sub);
  if (!stored) return null;
  return renewalKeyOnOrAfter(stored, String(sub?.frequency || "monthly"), todayKey);
}

/**
 * One calendar event for every charge of every renewing subscription between
 * fromKey and toKey. Charges repeat on the subscription's own schedule, so
 * every month shows every charge. Past charges are counted back from the
 * stored date; no charge appears before the subscription was added, between
 * today and a stored future date, or on/after a scheduled cancellation.
 */
export function buildRenewalEvents(
  subscriptions: Subscription[],
  fromKey: string,
  toKey: string,
  todayKey = accountTodayKey(),
): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const seen = new Set<string>();
  for (const sub of subscriptions as any[]) {
    if (!isRenewingSubscription(sub)) continue;
    const anchor = storedRenewalKey(sub);
    if (!anchor) continue;
    const id = String(sub.id);
    const notBefore = dateKeyOf(sub.createdAt ?? sub.created_at);
    const cancelKey = dateKeyOf(sub.scheduledCancellationDate ?? sub.scheduled_cancellation_date);
    const lastKey = cancelKey && cancelKey <= toKey ? addDaysToKey(cancelKey, -1) : toKey;
    // Never hide the stored next charge itself, even if it is before the
    // day the subscription was added (a renewal entered as already due).
    const lowerBound = notBefore && notBefore > anchor ? anchor : notBefore;
    for (const key of listRenewalOccurrenceKeys(anchor, String(sub.frequency || "monthly"), fromKey, lastKey, lowerBound)) {
      // A stored date in the future is the next charge: there is no charge
      // between today and it, even if counting back on the schedule says so.
      if (key >= todayKey && key < anchor) continue;
      const eventId = `renewal-${id}-${key}`;
      if (seen.has(eventId)) continue;
      seen.add(eventId);
      events.push({
        id: eventId,
        subscriptionId: id,
        userId: String(sub.userId ?? sub.user_id ?? ""),
        eventDate: key,
        eventType: "renewal",
        title: `${sub.name} Renewal`,
        amount: Number(sub.amount) || 0,
        createdAt: "",
        updatedAt: "",
      });
    }
  }
  return events.sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.title.localeCompare(b.title));
}
