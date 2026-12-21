// The weekly digest: what the user pays, what is charged this week, what they
// could stop paying, and what waits for them. Built only from the user's own
// subscriptions; nothing is estimated that the app does not already know.
import { formatMoney, fromUSD, normalizeCurrency, round2, subscriptionMonthlyCost, toUSD } from "../shared/intelligence/money.ts";
import { nextRenewalKey, toIntelSubscription } from "../shared/intelligence/portfolio.ts";
import { isApprovedSubscription } from "../shared/intelligence/savings.ts";
import type { IntelSubscription } from "../shared/intelligence/types.ts";

export const DIGEST_RENEWAL_DAYS = 7;
const TOP_COUNT = 5;

export interface DigestCharge { name: string; date: string; daysUntil: number; amount: number; currency: string }
export interface DigestSaving { name: string; monthly: number; reason: "to-cancel" | "unused" }
export interface DigestTop { name: string; monthly: number; share: number }

export interface WeeklyDigest {
  /** The currency totals are shown in. */
  currency: string;
  /** Some subscriptions are billed in another currency: totals are converted. */
  converted: boolean;
  count: number;
  monthlyTotal: number;
  yearlyTotal: number;
  charges: DigestCharge[];
  /** This week's charges, converted to `currency`. */
  chargesTotal: number;
  savings: DigestSaving[];
  savingsMonthly: number;
  /** Subscriptions found in email or bank data that the user has not confirmed yet. */
  toReview: number;
  top: DigestTop[];
  todayKey: string;
}

function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / 86_400_000);
}

function mostCommonCurrency(subs: IntelSubscription[]): string | null {
  const counts = new Map<string, number>();
  for (const sub of subs) counts.set(sub.currency, (counts.get(sub.currency) ?? 0) + 1);
  let best: string | null = null;
  for (const [currency, count] of counts) if (!best || count > (counts.get(best) ?? 0)) best = currency;
  return best;
}

/**
 * The digest for one user, or null when there is nothing to tell (no confirmed
 * subscriptions and none waiting for review).
 * `preferredCurrency` is the currency the user chose in Settings, if any.
 */
export function buildWeeklyDigest(rows: any[], options: { preferredCurrency?: string | null; todayKey: string }): WeeklyDigest | null {
  const subs = rows.filter((row) => row && !row.deleted_at && !row.deletedAt).map(toIntelSubscription);
  const approved = subs.filter(isApprovedSubscription);
  const toReview = subs.filter((sub) => sub.isDetected && sub.status !== "deleted").length;
  if (!approved.length && !toReview) return null;

  const currency = normalizeCurrency(options.preferredCurrency || mostCommonCurrency(approved) || "USD");
  const inCurrency = (amount: number, from: string) => (from === currency ? amount : fromUSD(toUSD(amount, from), currency));
  const converted = approved.some((sub) => sub.currency !== currency);

  const monthlyOf = new Map<string, number>(approved.map((sub) => [sub.id, inCurrency(subscriptionMonthlyCost(sub), sub.currency)]));
  const monthlyTotal = round2(Array.from(monthlyOf.values()).reduce((sum, value) => sum + value, 0));

  const charges: DigestCharge[] = [];
  for (const sub of approved) {
    // Marked to cancel is still charged until it is cancelled with the provider.
    const key = nextRenewalKey(sub, options.todayKey);
    if (!key || sub.amount <= 0) continue;
    const daysUntil = daysBetween(options.todayKey, key);
    if (daysUntil < 0 || daysUntil >= DIGEST_RENEWAL_DAYS) continue;
    charges.push({ name: sub.name, date: key, daysUntil, amount: round2(sub.amount), currency: sub.currency });
  }
  charges.sort((a, b) => a.daysUntil - b.daysUntil || b.amount - a.amount);
  const chargesTotal = round2(charges.reduce((sum, charge) => sum + inCurrency(charge.amount, charge.currency), 0));

  const savings: DigestSaving[] = approved
    .filter((sub) => sub.status === "to-cancel" || sub.status === "unused")
    .map((sub) => ({ name: sub.name, monthly: round2(monthlyOf.get(sub.id) ?? 0), reason: sub.status as DigestSaving["reason"] }))
    .filter((item) => item.monthly > 0)
    .sort((a, b) => (a.reason === b.reason ? b.monthly - a.monthly : a.reason === "to-cancel" ? -1 : 1));
  const savingsMonthly = round2(savings.reduce((sum, item) => sum + item.monthly, 0));

  const top: DigestTop[] = approved
    .map((sub) => ({ name: sub.name, monthly: round2(monthlyOf.get(sub.id) ?? 0) }))
    .filter((item) => item.monthly > 0)
    .sort((a, b) => b.monthly - a.monthly)
    .slice(0, TOP_COUNT)
    .map((item) => ({ ...item, share: monthlyTotal > 0 ? Math.round((item.monthly / monthlyTotal) * 100) : 0 }));

  return {
    currency,
    converted,
    count: approved.length,
    monthlyTotal,
    yearlyTotal: round2(monthlyTotal * 12),
    charges,
    chargesTotal,
    savings,
    savingsMonthly,
    toReview,
    top,
    todayKey: options.todayKey,
  };
}

// ---------- The email ----------

const BRAND = "#0068B3";
const INK = "#111827";
const MUTED = "#6B7280";
const LINE = "#E5E7EB";
const SOFT = "#F3F6FA";
const WARN_BG = "#FFF7E6";
const WARN_INK = "#8A5300";

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function dayLabel(key: string, daysUntil: number): string {
  if (daysUntil === 0) return "Today";
  if (daysUntil === 1) return "Tomorrow";
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${key}T00:00:00Z`));
}

function rangeLabel(todayKey: string): string {
  const start = new Date(`${todayKey}T00:00:00Z`);
  const end = new Date(start.getTime() + (DIGEST_RENEWAL_DAYS - 1) * 86_400_000);
  const day = (date: Date) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(date);
  return `${day(start)} – ${day(end)}`;
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function digestSubject(digest: WeeklyDigest): string {
  const money = (amount: number) => formatMoney(amount, digest.currency);
  if (digest.charges.length) return `${plural(digest.charges.length, "charge")} this week (${money(digest.chargesTotal)}) – your Subveris digest`;
  if (digest.savingsMonthly > 0) return `You could save ${money(digest.savingsMonthly)} a month – your Subveris digest`;
  if (!digest.count) return `${plural(digest.toReview, "subscription")} to review – your Subveris digest`;
  return `${money(digest.monthlyTotal)} a month on subscriptions – your Subveris digest`;
}

function button(href: string, label: string, primary = true): string {
  const style = primary
    ? `background:${BRAND};color:#ffffff;border:1px solid ${BRAND};`
    : `background:#ffffff;color:${BRAND};border:1px solid ${BRAND};`;
  return `<a href="${escapeHtml(href)}" style="${style}display:inline-block;padding:11px 20px;border-radius:8px;font-weight:600;font-size:14px;text-decoration:none;">${escapeHtml(label)}</a>`;
}

function section(title: string, body: string, note = ""): string {
  return `
  <tr><td style="padding:28px 32px 0 32px;">
    <h2 style="margin:0 0 4px 0;font-size:17px;line-height:24px;color:${INK};font-weight:700;">${escapeHtml(title)}</h2>
    ${note ? `<p style="margin:0 0 12px 0;font-size:13px;line-height:19px;color:${MUTED};">${note}</p>` : ""}
    ${body}
  </td></tr>`;
}

function rowTable(rows: string[]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid ${LINE};border-radius:10px;">${rows.join("")}</table>`;
}

function row(left: string, right: string, sub = "", last = false): string {
  return `<tr>
    <td style="padding:12px 14px;${last ? "" : `border-bottom:1px solid ${LINE};`}font-size:14px;line-height:20px;color:${INK};">${left}${sub ? `<div style="font-size:12px;line-height:17px;color:${MUTED};">${sub}</div>` : ""}</td>
    <td style="padding:12px 14px;${last ? "" : `border-bottom:1px solid ${LINE};`}font-size:14px;line-height:20px;color:${INK};text-align:right;white-space:nowrap;font-weight:600;">${right}</td>
  </tr>`;
}

export function renderWeeklyDigestEmail(digest: WeeklyDigest, links: { appOrigin: string; unsubscribeUrl: string }): { subject: string; html: string; text: string } {
  const origin = links.appOrigin.replace(/\/+$/, "");
  const url = (path: string) => `${origin}${path}`;
  const money = (amount: number, currency = digest.currency) => escapeHtml(formatMoney(amount, currency));
  const subject = digestSubject(digest);

  const preheader = digest.charges.length
    ? `${plural(digest.charges.length, "charge")} in the next 7 days. ${formatMoney(digest.monthlyTotal, digest.currency)} a month in total.`
    : `No charges in the next 7 days. ${formatMoney(digest.monthlyTotal, digest.currency)} a month in total.`;

  const stat = (label: string, value: string, sub: string) => `
    <td class="stat" width="33%" valign="top" style="padding:14px 12px;background:${SOFT};border-radius:10px;">
      <div style="font-size:12px;line-height:16px;color:${MUTED};text-transform:uppercase;letter-spacing:.04em;">${label}</div>
      <div style="font-size:22px;line-height:30px;color:${INK};font-weight:700;">${value}</div>
      <div style="font-size:12px;line-height:16px;color:${MUTED};">${sub}</div>
    </td>`;

  const parts: string[] = [];

  if (digest.count) {
    parts.push(`
  <tr><td style="padding:24px 32px 0 32px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      ${stat("Per month", money(digest.monthlyTotal), "on average")}
      <td class="stat-gap" width="8" style="font-size:0;">&nbsp;</td>
      ${stat("Per year", money(digest.yearlyTotal), "at this rate")}
      <td class="stat-gap" width="8" style="font-size:0;">&nbsp;</td>
      ${stat("Subscriptions", String(digest.count), "you track")}
    </tr></table>
    ${digest.converted ? `<p style="margin:10px 0 0 0;font-size:12px;line-height:17px;color:${MUTED};">Totals are in ${escapeHtml(digest.currency)}, converted at Subveris rates. Charges below are in the currency you are billed in.</p>` : ""}
  </td></tr>`);
  }

  if (digest.count) {
    const body = digest.charges.length
      ? rowTable(digest.charges.map((charge, index) => row(escapeHtml(charge.name), money(charge.amount, charge.currency), escapeHtml(dayLabel(charge.date, charge.daysUntil)), index === digest.charges.length - 1)))
        + `<p style="margin:10px 0 0 0;font-size:13px;line-height:19px;color:${MUTED};">Together ${money(digest.chargesTotal)}. Want to stop one? Cancel before the charge date.</p>`
      : `<p style="margin:0;font-size:14px;line-height:20px;color:${INK};">Nothing is charged in the next 7 days.</p>`;
    parts.push(section("Charged in the next 7 days", body, escapeHtml(rangeLabel(digest.todayKey))));
  }

  if (digest.savings.length) {
    const reasonText = (reason: DigestSaving["reason"]) => (reason === "to-cancel" ? "You marked it to cancel, but it is still billed" : "You marked it as unused");
    const body = `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${WARN_BG};border-radius:10px;"><tr><td style="padding:14px 16px;">
        <div style="font-size:15px;line-height:22px;color:${WARN_INK};font-weight:700;">Save up to ${money(digest.savingsMonthly)} a month (${money(round2(digest.savingsMonthly * 12))} a year)</div>
      </td></tr></table>
      <div style="height:10px;line-height:10px;font-size:0;">&nbsp;</div>
      ${rowTable(digest.savings.map((item, index) => row(escapeHtml(item.name), `${money(item.monthly)}<span style="font-weight:400;color:${MUTED};">/mo</span>`, reasonText(item.reason), index === digest.savings.length - 1)))}
      <div style="height:14px;line-height:14px;font-size:0;">&nbsp;</div>
      ${button(url("/savings"), "See how to cancel")}`;
    parts.push(section("Money you could stop paying", body));
  }

  if (digest.toReview) {
    const body = `
      <p style="margin:0 0 14px 0;font-size:14px;line-height:20px;color:${INK};">Subveris found ${plural(digest.toReview, "possible subscription")} you have not confirmed yet. Confirm the ones you pay for so your totals and reminders are complete.</p>
      ${button(url("/detected-subscriptions"), "Review them", false)}`;
    parts.push(section(`${plural(digest.toReview, "subscription")} to review`, body));
  }

  if (digest.top.length > 1) {
    parts.push(section(
      "Your biggest costs",
      rowTable(digest.top.map((item, index) => row(escapeHtml(item.name), `${money(item.monthly)}<span style="font-weight:400;color:${MUTED};">/mo</span>`, `${item.share}% of your monthly total`, index === digest.top.length - 1))),
    ));
  }

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(subject)}</title><style>@media only screen and (max-width:520px){.stat{display:block!important;width:auto!important;margin-bottom:8px!important}.stat-gap{display:none!important}}</style></head>
<body style="margin:0;padding:0;background:#EEF2F7;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF2F7;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <tr><td style="padding:24px 32px 0 32px;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="vertical-align:middle;"><img src="${escapeHtml(url("/assets/logo-icon.png"))}" width="32" height="32" alt="" style="display:block;border:0;"></td>
      <td style="vertical-align:middle;padding-left:10px;font-size:18px;font-weight:700;color:${INK};">Subveris</td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:20px 32px 0 32px;">
    <h1 style="margin:0;font-size:24px;line-height:32px;color:${INK};font-weight:700;">Your week in subscriptions</h1>
    <p style="margin:6px 0 0 0;font-size:14px;line-height:20px;color:${MUTED};">${escapeHtml(preheader)}</p>
  </td></tr>
  ${parts.join("")}
  <tr><td style="padding:28px 32px 0 32px;">${button(url("/dashboard"), "Open your dashboard")}</td></tr>
  <tr><td style="padding:28px 32px 28px 32px;">
    <div style="border-top:1px solid ${LINE};padding-top:16px;font-size:12px;line-height:18px;color:${MUTED};">
      You get this email every Monday because the weekly digest is on in your Subveris settings.<br>
      <a href="${escapeHtml(links.unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline;">Stop the weekly digest</a> &middot;
      <a href="${escapeHtml(url("/settings"))}" style="color:${MUTED};text-decoration:underline;">Email settings</a>
    </div>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  const t = (amount: number, currency = digest.currency) => formatMoney(amount, currency);
  const lines: string[] = ["Your week in subscriptions", preheader, ""];
  if (digest.count) {
    lines.push(`Per month (average): ${t(digest.monthlyTotal)}`, `Per year: ${t(digest.yearlyTotal)}`, `Subscriptions: ${digest.count}`);
    if (digest.converted) lines.push(`Totals are in ${digest.currency}, converted at Subveris rates.`);
    lines.push("", `Charged in the next 7 days (${rangeLabel(digest.todayKey)}):`);
    if (digest.charges.length) {
      for (const charge of digest.charges) lines.push(`- ${dayLabel(charge.date, charge.daysUntil)}: ${charge.name}, ${t(charge.amount, charge.currency)}`);
      lines.push(`Together ${t(digest.chargesTotal)}.`);
    } else lines.push("Nothing is charged in the next 7 days.");
  }
  if (digest.savings.length) {
    lines.push("", `Money you could stop paying: up to ${t(digest.savingsMonthly)} a month`);
    for (const item of digest.savings) lines.push(`- ${item.name}: ${t(item.monthly)}/mo (${item.reason === "to-cancel" ? "marked to cancel, still billed" : "marked as unused"})`);
    lines.push(`How to cancel: ${url("/savings")}`);
  }
  if (digest.toReview) lines.push("", `${plural(digest.toReview, "subscription")} to review: ${url("/detected-subscriptions")}`);
  if (digest.top.length > 1) {
    lines.push("", "Your biggest costs:");
    for (const item of digest.top) lines.push(`- ${item.name}: ${t(item.monthly)}/mo (${item.share}%)`);
  }
  lines.push("", `Dashboard: ${url("/dashboard")}`, "", `Stop the weekly digest: ${links.unsubscribeUrl}`);

  return { subject, html, text: lines.join("\n") };
}
