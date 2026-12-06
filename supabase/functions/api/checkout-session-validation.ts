import type { StripePlanPriceIds } from "./stripe-price.ts";

type StripeIdValue = string | { id?: unknown } | null | undefined;

export interface CheckoutSessionValidationInput {
  userId: string;
  session: {
    status?: unknown;
    payment_status?: unknown;
    client_reference_id?: unknown;
    customer?: StripeIdValue;
    subscription?: StripeIdValue;
    metadata?: Record<string, unknown> | null;
  };
  subscription: {
    id?: unknown;
    customer?: StripeIdValue;
    metadata?: Record<string, unknown> | null;
    items?: {
      data?: Array<{
        price?: {
          id?: unknown;
          unit_amount?: unknown;
          currency?: unknown;
          recurring?: {
            interval?: unknown;
            interval_count?: unknown;
          } | null;
        };
      }>;
    };
  };
  customerLinkedUserIds: string[];
  subscriptionLinkedUserIds: string[];
  planPriceIds: StripePlanPriceIds;
}

export type CheckoutSessionValidationResult =
  | {
      customerId: string;
      subscriptionId: string;
      priceId: string;
      tier: "premium" | "family";
    }
  | { error: string; status: 400 | 403 | 409 };

export function getStripeResourceId(value: StripeIdValue): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  if (value && typeof value === "object" && typeof value.id === "string" && value.id.length > 0) {
    return value.id;
  }
  return null;
}

export function validateCheckoutSessionOwner(
  userId: string,
  session: CheckoutSessionValidationInput["session"],
): { error: string; status: 400 | 403 } | null {
  if (session.status !== "complete" || session.payment_status !== "paid") {
    return { error: "Payment not completed", status: 400 };
  }
  if (
    session.client_reference_id !== userId &&
    session.metadata?.user_id !== userId
  ) {
    return { error: "Checkout session does not belong to this user", status: 403 };
  }
  return null;
}

export function validateCheckoutSession(
  input: CheckoutSessionValidationInput,
): CheckoutSessionValidationResult {
  const { userId, session, subscription } = input;
  const ownerValidation = validateCheckoutSessionOwner(userId, session);
  if (ownerValidation) return ownerValidation;
  if (
    typeof subscription.metadata?.user_id === "string" &&
    subscription.metadata.user_id !== userId
  ) {
    return { error: "Checkout session does not belong to this user", status: 403 };
  }

  const customerId = getStripeResourceId(session.customer);
  const sessionSubscriptionId = getStripeResourceId(session.subscription);
  if (
    !customerId ||
    !sessionSubscriptionId ||
    subscription.id !== sessionSubscriptionId ||
    getStripeResourceId(subscription.customer) !== customerId
  ) {
    return { error: "Checkout session billing details could not be verified", status: 409 };
  }

  if (
    input.customerLinkedUserIds.some((linkedUserId) => linkedUserId !== userId) ||
    input.subscriptionLinkedUserIds.some((linkedUserId) => linkedUserId !== userId)
  ) {
    return { error: "Checkout session billing details are linked to another account", status: 409 };
  }

  const priceId = subscription.items?.data?.[0]?.price?.id;
  const tier = [input.planPriceIds.premium, input.planPriceIds.premiumYearly].includes(priceId)
    ? "premium"
    : [input.planPriceIds.family, input.planPriceIds.familyYearly].includes(priceId)
      ? "family"
      : null;
  if (typeof priceId !== "string" || !tier) {
    return { error: "Checkout session plan could not be verified", status: 400 };
  }

  return { customerId, subscriptionId: sessionSubscriptionId, priceId, tier };
}

export function checkoutCompletionError(
  error: unknown,
  logError: (message: string, error: unknown) => void,
): { error: string } {
  logError("Exception completing checkout session:", error);
  return { error: "Failed to complete checkout session" };
}
