import { describe, expect, it } from "vitest";
import { buildWeeklyDigest, digestSubject, renderWeeklyDigestEmail } from "../script/weekly-digest-email.ts";

const TODAY = "2026-12-21"; // a Monday

function row(overrides: Record<string, unknown>) {
  return {
    id: String(overrides.name ?? Math.random()),
    user_id: "u1",
    name: "Service",
    category: "entertainment",
    amount: 10,
    currency: "EUR",
    frequency: "monthly",
    status: "active",
    is_detected: false,
    next_billing_at: null,
    ...overrides,
  };
}

const links = { appOrigin: "https://subveris.com", unsubscribeUrl: "https://example.test/unsub?token=abc" };

describe("buildWeeklyDigest", () => {
  it("returns null when there is nothing confirmed and nothing to review", () => {
    expect(buildWeeklyDigest([], { todayKey: TODAY })).toBeNull();
    expect(buildWeeklyDigest([row({ deleted_at: "2026-12-01" })], { todayKey: TODAY })).toBeNull();
  });

  it("totals confirmed subscriptions per month and per year, yearly plans divided by 12", () => {
    const digest = buildWeeklyDigest([
      row({ name: "Netflix", amount: 15 }),
      row({ name: "Cloud", amount: 120, frequency: "yearly" }),
      row({ name: "Found in email", amount: 50, is_detected: true }),
    ], { todayKey: TODAY })!;
    expect(digest.currency).toBe("EUR");
    expect(digest.count).toBe(2);
    expect(digest.monthlyTotal).toBe(25);
    expect(digest.yearlyTotal).toBe(300);
    expect(digest.toReview).toBe(1);
    expect(digest.converted).toBe(false);
  });

  it("uses the chosen currency and converts the others", () => {
    const digest = buildWeeklyDigest([
      row({ name: "A", amount: 10, currency: "USD" }),
      row({ name: "B", amount: 9.2, currency: "EUR" }),
    ], { preferredCurrency: "EUR", todayKey: TODAY })!;
    expect(digest.currency).toBe("EUR");
    expect(digest.converted).toBe(true);
    expect(digest.monthlyTotal).toBeCloseTo(18.4, 2);
  });

  it("falls back to the currency most subscriptions use when none was chosen", () => {
    const digest = buildWeeklyDigest([
      row({ name: "A", currency: "GBP" }),
      row({ name: "B", currency: "GBP" }),
      row({ name: "C", currency: "USD" }),
    ], { preferredCurrency: null, todayKey: TODAY })!;
    expect(digest.currency).toBe("GBP");
  });

  it("lists charges in the next 7 days, moving past dates forward to the next renewal", () => {
    const digest = buildWeeklyDigest([
      row({ name: "Today", amount: 5, next_billing_at: "2026-12-21" }),
      row({ name: "In six days", amount: 7, next_billing_at: "2026-12-27T10:00:00Z" }),
      row({ name: "In seven days", amount: 9, next_billing_at: "2026-12-28" }),
      row({ name: "Old date", amount: 11, next_billing_at: "2026-11-23" }), // monthly → 2026-12-23
      row({ name: "No date", amount: 13 }),
      row({ name: "Detected", amount: 99, is_detected: true, next_billing_at: "2026-12-22" }),
    ], { todayKey: TODAY })!;
    expect(digest.charges.map((c) => [c.name, c.daysUntil])).toEqual([
      ["Today", 0],
      ["Old date", 2],
      ["In six days", 6],
    ]);
    expect(digest.chargesTotal).toBe(23);
  });

  it("lists money that could be saved: marked to cancel first, then unused", () => {
    const digest = buildWeeklyDigest([
      row({ name: "Gym", amount: 30, status: "unused" }),
      row({ name: "Old app", amount: 120, frequency: "yearly", status: "to-cancel" }),
      row({ name: "Kept", amount: 10 }),
    ], { todayKey: TODAY })!;
    expect(digest.savings).toEqual([
      { name: "Old app", monthly: 10, reason: "to-cancel" },
      { name: "Gym", monthly: 30, reason: "unused" },
    ]);
    expect(digest.savingsMonthly).toBe(40);
  });

  it("keeps the five biggest costs with their share of the total", () => {
    const rows = [50, 20, 10, 8, 7, 5].map((amount, i) => row({ name: `S${i}`, amount }));
    const digest = buildWeeklyDigest(rows, { todayKey: TODAY })!;
    expect(digest.top).toHaveLength(5);
    expect(digest.top[0]).toEqual({ name: "S0", monthly: 50, share: 50 });
  });
});

describe("digestSubject", () => {
  it("leads with this week's charges, then savings, then review, then the monthly total", () => {
    const base = [row({ name: "A", amount: 10 })];
    expect(digestSubject(buildWeeklyDigest([...base, row({ name: "B", amount: 5, next_billing_at: TODAY })], { todayKey: TODAY })!))
      .toMatch(/^1 charge this week/);
    expect(digestSubject(buildWeeklyDigest([...base, row({ name: "B", amount: 5, status: "unused" })], { todayKey: TODAY })!))
      .toMatch(/^You could save/);
    expect(digestSubject(buildWeeklyDigest([row({ name: "D", is_detected: true })], { todayKey: TODAY })!))
      .toMatch(/^1 subscription to review/);
    expect(digestSubject(buildWeeklyDigest(base, { todayKey: TODAY })!)).toMatch(/a month on subscriptions/);
  });
});

describe("renderWeeklyDigestEmail", () => {
  const digest = buildWeeklyDigest([
    row({ name: "<script>alert(1)</script>", amount: 12, next_billing_at: "2026-12-22" }),
    row({ name: "Gym", amount: 30, status: "unused" }),
    row({ name: "Found", is_detected: true }),
  ], { todayKey: TODAY })!;
  const email = renderWeeklyDigestEmail(digest, links);

  it("escapes subscription names", () => {
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("shows every section with links to the right pages and the unsubscribe link", () => {
    expect(email.html).toContain("Charged in the next 7 days");
    expect(email.html).toContain("Tomorrow");
    expect(email.html).toContain("Money you could stop paying");
    expect(email.html).toContain("subscription to review");
    expect(email.html).toContain("Your biggest costs");
    expect(email.html).toContain("https://subveris.com/dashboard");
    expect(email.html).toContain("https://subveris.com/savings");
    expect(email.html).toContain("https://subveris.com/detected-subscriptions");
    expect(email.html).toContain(links.unsubscribeUrl);
  });

  it("has a plain-text version with the same facts", () => {
    expect(email.text).toContain("Gym");
    expect(email.text).toContain("<script>alert(1)</script>");
    expect(email.text).toContain(links.unsubscribeUrl);
    expect(email.text).not.toMatch(/<td|<table/);
    expect(email.subject).toBe(digestSubject(digest));
  });
});
