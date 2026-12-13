function isValidTimeZone(value) {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(0);
    return true;
  } catch {
    return false;
  }
}

function getZonedDateString(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function parseDateKey(value, timeZone) {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : getZonedDateString(value, timeZone);
  }

  // Renewal dates are calendar days. The database stores them as midnight
  // UTC timestamps (2026-12-13T00:00:00+00:00); converting that to a time
  // zone behind UTC would read it as the previous day and make the date slip
  // back one day every cycle, so the stored day is used as written.
  const dateOnly = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?=$|[T ])/);
  if (dateOnly) {
    const [, year, month, day] = dateOnly;
    const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    if (
      parsed.getUTCFullYear() !== Number(year) ||
      parsed.getUTCMonth() !== Number(month) - 1 ||
      parsed.getUTCDate() !== Number(day)
    ) {
      return null;
    }
    return dateOnly[0];
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : getZonedDateString(parsed, timeZone);
}

function dateFromKey(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatDateKey(date) {
  return [
    String(date.getUTCFullYear()).padStart(4, "0"),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

export function getZonedDateKey(date, timeZone = "UTC") {
  const validTimeZone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  return getZonedDateString(date, validTimeZone);
}

function monthsPerPeriod(frequency) {
  const normalized = String(frequency || "monthly").toLowerCase().trim();
  if (normalized === "weekly") return 0;
  if (normalized === "quarterly") return 3;
  if (normalized === "yearly" || normalized === "annual") return 12;
  return 1;
}

function isDateKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

/**
 * The charge date `period` billing periods away from the anchor date
 * (negative periods go back in time). Each date is computed from the
 * anchor itself, never from the previous result, so month-end dates do not
 * drift: Jan 31 gives Feb 28, then Mar 31 (not Mar 28).
 */
export function renewalOccurrenceKey(anchorKey, frequency, period) {
  if (!isDateKey(anchorKey)) return null;
  const anchor = dateFromKey(anchorKey);
  const months = monthsPerPeriod(frequency);
  if (months === 0) {
    anchor.setUTCDate(anchor.getUTCDate() + period * 7);
    return formatDateKey(anchor);
  }
  const anchorDay = anchor.getUTCDate();
  const anchorMonthEnd = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0)).getUTCDate();
  const isEndOfMonth = anchorDay === anchorMonthEnd;
  const monthStart = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + period * months, 1));
  const lastDay = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0)).getUTCDate();
  const day = isEndOfMonth ? lastDay : Math.min(anchorDay, lastDay);
  return formatDateKey(new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), day)));
}

/** First charge date on or after `targetKey`, following the anchor's schedule. */
export function renewalKeyOnOrAfter(anchorKey, frequency, targetKey) {
  if (!isDateKey(anchorKey) || !isDateKey(targetKey)) return null;
  if (anchorKey >= targetKey) return anchorKey;
  const anchor = dateFromKey(anchorKey);
  const target = dateFromKey(targetKey);
  const months = monthsPerPeriod(frequency);
  let period;
  if (months === 0) {
    period = Math.max(1, Math.floor((target.getTime() - anchor.getTime()) / (7 * 86_400_000)));
  } else {
    const elapsedMonths =
      (target.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + target.getUTCMonth() - anchor.getUTCMonth();
    period = Math.max(1, Math.floor(elapsedMonths / months));
  }
  let key = renewalOccurrenceKey(anchorKey, frequency, period);
  let guard = 0;
  while (key < targetKey && guard++ < 1000) {
    period += 1;
    key = renewalOccurrenceKey(anchorKey, frequency, period);
  }
  return key;
}

/**
 * Every charge date between fromKey and toKey (inclusive) on the anchor's
 * schedule, going both forward and back from the anchor. `notBeforeKey`
 * (e.g. the day the subscription was added) hides charges before it.
 */
export function listRenewalOccurrenceKeys(anchorKey, frequency, fromKey, toKey, notBeforeKey) {
  if (!isDateKey(anchorKey) || !isDateKey(fromKey) || !isDateKey(toKey) || fromKey > toKey) return [];
  const lowerKey = isDateKey(notBeforeKey) && notBeforeKey > fromKey ? notBeforeKey : fromKey;
  if (lowerKey > toKey) return [];
  const keys = [];
  if (anchorKey >= lowerKey) {
    // Walk back from the anchor to the first charge inside the range.
    let period = 0;
    let guard = 0;
    while (guard++ < 1000) {
      const previous = renewalOccurrenceKey(anchorKey, frequency, period - 1);
      if (!previous || previous < lowerKey) break;
      period -= 1;
    }
    let key = renewalOccurrenceKey(anchorKey, frequency, period);
    guard = 0;
    while (key && key <= toKey && guard++ < 1000) {
      keys.push(key);
      period += 1;
      key = renewalOccurrenceKey(anchorKey, frequency, period);
    }
    return keys;
  }
  let key = renewalKeyOnOrAfter(anchorKey, frequency, lowerKey);
  let guard = 0;
  while (key && key <= toKey && guard++ < 1000) {
    keys.push(key);
    key = renewalKeyOnOrAfter(anchorKey, frequency, formatDateKey(new Date(dateFromKey(key).getTime() + 86_400_000)));
  }
  return keys;
}

export function getAdvancedRenewalDateKey(value, frequency, now = new Date(), timeZone = "UTC") {
  const validTimeZone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const renewalKey = parseDateKey(value, validTimeZone);
  if (!renewalKey) return null;

  const todayKey = getZonedDateString(now, validTimeZone);
  if (renewalKey >= todayKey) return null;

  return renewalKeyOnOrAfter(renewalKey, frequency, todayKey);
}
