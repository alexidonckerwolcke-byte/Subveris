import { describe, expect, it, vi } from "vitest";
import {
  checkoutCompletionError,
  validateCheckoutSession,
  type CheckoutSessionValidationInput,
} from "../supabase/functions/api/checkout-session-validation.ts";

const baseInput: CheckoutSessionValidationInput = {
  userId: "user-a",
  session: {
    id: "cs_a",
    status: "complete",
    payment_status: "paid",
    client_reference_id: "user-a",
    customer: "cus_a",
    subscription: "sub_a",
  },
  subscription: {
    id: "sub_a",
    customer: "cus_a",
    status: "active",
    items: {
      data: [{
        price: {
          id: "price_premium",
          unit_amount: 999,
          currency: "usd",
          recurring: { interval: "month", interval_count: 1 },
        },
      }],
    },
  },
  customerLinkedUserIds: [],
  subscriptionLinkedUserIds: [],
  planPriceIds: {
    premium: "price_premium",
    family: "price_family",
    premiumYearly: "price_premium_yearly",
    familyYearly: "price_family_yearly",
  },
};

describe("Stripe checkout session validation", () => {
  it("rejects user B completing user A's session", () => {
    const result = validateCheckoutSession({
      ...baseInput,
      userId: "user-b",
    });

    expect(result).toEqual({
      error: "Checkout session does not belong to this user",
      status: 403,
    });
  });

  it.each([
    { status: "complete", payment_status: "unpaid" },
    { status: "open", payment_status: "paid" },
  ])("rejects a session unless it is complete and paid", (sessionState) => {
    expect(validateCheckoutSession({
      ...baseInput,
      session: { ...baseInput.session, ...sessionState },
    })).toEqual({ error: "Payment not completed", status: 400 });
  });

  it.each([
    {
      label: "customer",
      links: { customerLinkedUserIds: ["user-a", "user-b"] },
    },
    {
      label: "subscription",
      links: { subscriptionLinkedUserIds: ["user-b"] },
    },
  ])("rejects a session whose $label is linked to another user", ({ links }) => {
    expect(validateCheckoutSession({
      ...baseInput,
      ...links,
    })).toEqual({
      error: "Checkout session billing details are linked to another account",
      status: 409,
    });
  });

  it("accepts a paid session whose user, customer, subscription, and server price match", () => {
    expect(validateCheckoutSession(baseInput)).toEqual({
      customerId: "cus_a",
      subscriptionId: "sub_a",
      priceId: "price_premium",
      tier: "premium",
    });
  });

  it("accepts a yearly price as its configured plan tier", () => {
    expect(validateCheckoutSession({
      ...baseInput,
      subscription: {
        ...baseInput.subscription,
        items: { data: [{ price: { id: "price_family_yearly" } }] },
      },
    })).toMatchObject({
      priceId: "price_family_yearly",
      tier: "family",
    });
  });

  it("returns a generic error response while logging exception details server-side", () => {
    const logError = vi.fn();
    const response = checkoutCompletionError(new Error("sensitive Stripe detail"), logError);

    expect(JSON.stringify(response)).not.toContain("sensitive Stripe detail");
    expect(response).toEqual({ error: "Failed to complete checkout session" });
    expect(logError).toHaveBeenCalledWith(
      "Exception completing checkout session:",
      expect.objectContaining({ message: "sensitive Stripe detail" }),
    );
  });
});
