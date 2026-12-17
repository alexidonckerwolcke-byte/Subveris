import { toUSD } from "./money.ts";

/**
 * "Has Subveris paid for itself?" Compares the savings a user confirmed
 * (achieved savings, never estimates) with what their Subveris plan costs.
 *
 * Prices are the list prices on the pricing page. A discount code can make
 * the real price lower, so using the list price never overstates the claim.
 * When the billing period is unknown the monthly price (the higher monthly
 * cost) is used for the same reason.
 */
export const SUBVERIS_PLAN_PRICES_EUR = {
  premium: { monthly: 7.99, yearly: 79.99 },
  family: { monthly: 14.99, yearly: 149.99 },
} as const;

export type PaidPlan = keyof typeof SUBVERIS_PLAN_PRICES_EUR;
export type PlanBillingCycle = "monthly" | "yearly";

export interface PlanPayback {
  plan: PaidPlan;
  billingCycle: PlanBillingCycle;
  /** What the plan costs per month, in EUR (yearly plans divided by 12). */
  planMonthlyEUR: number;
  planMonthlyUSD: number;
  achievedMonthlyUSD: number;
  paidForItself: boolean;
  /** 0-100: how much of the plan cost the confirmed savings cover. */
  percent: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function planMonthlyCostEUR(plan: PaidPlan, billingCycle: PlanBillingCycle): number {
  const prices = SUBVERIS_PLAN_PRICES_EUR[plan];
  return billingCycle === "yearly" ? round2(prices.yearly / 12) : prices.monthly;
}

/** Billing period of a Stripe price ID, or null when it matches no configured price. */
export function billingCycleForPriceId(
  priceId: unknown,
  ids: { premium?: string; family?: string; premiumYearly?: string; familyYearly?: string },
): PlanBillingCycle | null {
  const id = typeof priceId === "string" ? priceId.trim() : "";
  if (!id) return null;
  if (id === ids.premiumYearly || id === ids.familyYearly) return "yearly";
  if (id === ids.premium || id === ids.family) return "monthly";
  return null;
}

/**
 * Returns null when there is nothing honest to show: a free plan, a plan the
 * user does not pay for themselves, or no confirmed savings yet.
 */
export function computePlanPayback(input: {
  plan: unknown;
  paying: boolean;
  billingCycle?: unknown;
  achievedMonthlyUSD: unknown;
}): PlanPayback | null {
  if (!input.paying) return null;
  if (input.plan !== "premium" && input.plan !== "family") return null;
  const achieved = Number(input.achievedMonthlyUSD);
  if (!Number.isFinite(achieved) || achieved <= 0) return null;
  const billingCycle: PlanBillingCycle = input.billingCycle === "yearly" ? "yearly" : "monthly";
  const planMonthlyEUR = planMonthlyCostEUR(input.plan, billingCycle);
  const planMonthlyUSD = round2(toUSD(planMonthlyEUR, "EUR"));
  const paidForItself = achieved >= planMonthlyUSD;
  return {
    plan: input.plan,
    billingCycle,
    planMonthlyEUR,
    planMonthlyUSD,
    achievedMonthlyUSD: round2(achieved),
    paidForItself,
    percent: paidForItself ? 100 : Math.max(1, Math.min(99, Math.floor((achieved / planMonthlyUSD) * 100))),
  };
}
