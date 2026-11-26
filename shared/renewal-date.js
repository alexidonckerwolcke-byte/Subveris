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

  const dateOnly = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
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

export function getAdvancedRenewalDateKey(value, frequency, now = new Date(), timeZone = "UTC") {
  const validTimeZone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const renewalKey = parseDateKey(value, validTimeZone);
  if (!renewalKey) return null;

  const todayKey = getZonedDateString(now, validTimeZone);
  if (renewalKey >= todayKey) return null;

  const renewalDate = dateFromKey(renewalKey);
  const today = dateFromKey(todayKey);
  const normalizedFrequency = String(frequency || "monthly").toLowerCase().trim();

  if (normalizedFrequency === "weekly") {
    const elapsedDays = Math.floor((today.getTime() - renewalDate.getTime()) / 86_400_000);
    const periods = Math.max(1, Math.ceil(elapsedDays / 7));
    renewalDate.setUTCDate(renewalDate.getUTCDate() + periods * 7);
    return formatDateKey(renewalDate);
  }

  const monthsPerPeriod =
    normalizedFrequency === "quarterly" ? 3 :
    normalizedFrequency === "yearly" || normalizedFrequency === "annual" ? 12 : 1;
  const elapsedMonths =
    (today.getUTCFullYear() - renewalDate.getUTCFullYear()) * 12 +
    today.getUTCMonth() - renewalDate.getUTCMonth();
  let periods = Math.max(1, Math.ceil(elapsedMonths / monthsPerPeriod));
  const renewalDay = renewalDate.getUTCDate();
  const monthEnd = new Date(Date.UTC(
    renewalDate.getUTCFullYear(),
    renewalDate.getUTCMonth() + 1,
    0,
  )).getUTCDate();
  const isEndOfMonth = renewalDay === monthEnd;

  const dateAtPeriod = (period) => {
    const monthStart = new Date(Date.UTC(
      renewalDate.getUTCFullYear(),
      renewalDate.getUTCMonth() + period * monthsPerPeriod,
      1,
    ));
    const lastDay = new Date(Date.UTC(
      monthStart.getUTCFullYear(),
      monthStart.getUTCMonth() + 1,
      0,
    )).getUTCDate();
    const day = isEndOfMonth ? lastDay : Math.min(renewalDay, lastDay);
    return new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth(), day));
  };

  let nextDate = dateAtPeriod(periods);
  while (nextDate < today) {
    periods += 1;
    nextDate = dateAtPeriod(periods);
  }

  return formatDateKey(nextDate);
}
