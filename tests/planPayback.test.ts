import { describe, expect, it } from "vitest";
import {
  billingCycleForPriceId,
  computePlanPayback,
  fromUSD,
  planMonthlyCostEUR,
} from "../shared/intelligence/index.ts";
import { renderMonthlyReport } from "../supabase/functions/api/intelligence.ts";

const eurToUsd = (eur: number) => eur / 0.92;

describe("plan payback", () => {
  it("shows nothing for free users, non-payers or before anything is saved", () => {
    expect(computePlanPayback({ plan: "free", paying: true, achievedMonthlyUSD: 50 })).toBeNull();
    expect(computePlanPayback({ plan: "premium", paying: false, achievedMonthlyUSD: 50 })).toBeNull();
    expect(computePlanPayback({ plan: "family", paying: false, achievedMonthlyUSD: 50 })).toBeNull();
    expect(computePlanPayback({ plan: "premium", paying: true, achievedMonthlyUSD: 0 })).toBeNull();
    expect(computePlanPayback({ plan: "premium", paying: true, achievedMonthlyUSD: Number.NaN })).toBeNull();
    expect(computePlanPayback({ plan: "premium", paying: true, achievedMonthlyUSD: -3 })).toBeNull();
  });

  it("says Premium has paid for itself once confirmed savings reach the plan price", () => {
    const payback = computePlanPayback({ plan: "premium", paying: true, billingCycle: "monthly", achievedMonthlyUSD: eurToUsd(15) })!;
    expect(payback.paidForItself).toBe(true);
    expect(payback.percent).toBe(100);
    expect(payback.planMonthlyEUR).toBe(7.99);
    // Shown in euros it is the list price again.
    expect(Math.round(fromUSD(payback.planMonthlyUSD, "EUR") * 100) / 100).toBe(7.99);
  });

  it("shows progress below the plan price and never rounds up to 100%", () => {
    const payback = computePlanPayback({ plan: "premium", paying: true, billingCycle: "monthly", achievedMonthlyUSD: eurToUsd(4.2) })!;
    expect(payback.paidForItself).toBe(false);
    expect(payback.percent).toBe(52);
    const almost = computePlanPayback({ plan: "premium", paying: true, achievedMonthlyUSD: eurToUsd(7.98) })!;
    expect(almost.paidForItself).toBe(false);
    expect(almost.percent).toBe(99);
    const tiny = computePlanPayback({ plan: "family", paying: true, achievedMonthlyUSD: 0.01 })!;
    expect(tiny.percent).toBe(1);
  });

  it("uses the yearly price per month for yearly plans and the monthly price when unknown", () => {
    expect(planMonthlyCostEUR("premium", "yearly")).toBe(6.67);
    expect(planMonthlyCostEUR("family", "yearly")).toBe(12.5);
    expect(planMonthlyCostEUR("family", "monthly")).toBe(14.99);
    const yearly = computePlanPayback({ plan: "premium", paying: true, billingCycle: "yearly", achievedMonthlyUSD: eurToUsd(7) })!;
    expect(yearly.paidForItself).toBe(true);
    const unknown = computePlanPayback({ plan: "premium", paying: true, billingCycle: null, achievedMonthlyUSD: eurToUsd(7) })!;
    expect(unknown.billingCycle).toBe("monthly");
    expect(unknown.paidForItself).toBe(false);
  });

  it("reads the billing period from the Stripe price ID", () => {
    const ids = { premium: "price_pm", family: "price_fm", premiumYearly: "price_py", familyYearly: "price_fy" };
    expect(billingCycleForPriceId("price_py", ids)).toBe("yearly");
    expect(billingCycleForPriceId("price_fy", ids)).toBe("yearly");
    expect(billingCycleForPriceId("price_pm", ids)).toBe("monthly");
    expect(billingCycleForPriceId("price_other", ids)).toBeNull();
    expect(billingCycleForPriceId("", { premium: "", family: "", premiumYearly: "", familyYearly: "" })).toBeNull();
    expect(billingCycleForPriceId(null, ids)).toBeNull();
  });
});

describe("monthly report", () => {
  const portfolio = {
    today: "2027-01-01",
    totals: { monthlyUSD: 50, annualUSD: 600, activeCount: 4, usedLast30Count: 3 },
    subscriptions: [],
    savings: { opportunities: [], totals: { potentialMonthlyUSD: 10, potentialAnnualUSD: 120, achievedMonthlyUSD: eurToUsd(15) } },
  } as any;

  it("adds the paid-for-itself line when the user pays and saved enough", () => {
    const payback = computePlanPayback({ plan: "premium", paying: true, billingCycle: "monthly", achievedMonthlyUSD: eurToUsd(15) });
    const report = renderMonthlyReport(portfolio, "https://subveris.com", "EUR", payback);
    expect(report.html).toContain("Subveris has paid for itself.");
    expect(report.html).toContain("Premium costs");
    expect(report.html).toMatch(/7[.,]99/);
  });

  it("shows progress, and nothing without a payback", () => {
    const progress = computePlanPayback({ plan: "family", paying: true, billingCycle: "monthly", achievedMonthlyUSD: eurToUsd(3) });
    expect(renderMonthlyReport(portfolio, "https://subveris.com", "EUR", progress).html).toContain("20% of the way to paying for itself");
    const none = renderMonthlyReport(portfolio, "https://subveris.com", "EUR");
    expect(none.html).not.toContain("paying for itself");
    expect(none.html).not.toContain("paid for itself");
  });
});
