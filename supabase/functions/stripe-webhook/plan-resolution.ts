export interface StripeWebhookPlanPrices {
  premium: string[];
  family: string[];
}

export type StripeWebhookPlan = "premium" | "family";

export function getStripeWebhookPlanPrices(
  getEnv: (name: string) => string | undefined,
): StripeWebhookPlanPrices {
  return {
    premium: [
      getEnv("STRIPE_PREMIUM_PRICE_ID") ?? "",
      getEnv("STRIPE_PREMIUM_YEARLY_PRICE_ID") ?? "",
      getEnv("STRIPE_TEST_PREMIUM_PRICE_ID") ?? "",
    ].filter(Boolean),
    family: [
      getEnv("STRIPE_FAMILY_PRICE_ID") ?? "",
      getEnv("STRIPE_FAMILY_YEARLY_PRICE_ID") ?? "",
      getEnv("STRIPE_TEST_FAMILY_PRICE_ID") ?? "",
    ].filter(Boolean),
  };
}

export function resolveStripeWebhookPlan(
  priceId: string | null | undefined,
  configuredPrices: StripeWebhookPlanPrices,
): StripeWebhookPlan | null {
  if (!priceId) return null;
  if (configuredPrices.premium.includes(priceId)) return "premium";
  if (configuredPrices.family.includes(priceId)) return "family";
  return null;
}

export async function runWithConfiguredStripePlan(
  priceId: string | null | undefined,
  configuredPrices: StripeWebhookPlanPrices,
  applyPlan: (plan: StripeWebhookPlan) => Promise<void>,
): Promise<boolean> {
  const plan = resolveStripeWebhookPlan(priceId, configuredPrices);
  if (!plan) return false;
  await applyPlan(plan);
  return true;
}
