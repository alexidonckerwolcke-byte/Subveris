import { describe, expect, it, vi } from "vitest";
import {
  canReclaimStripeWebhookEvent,
  processStripeWebhookEvent,
} from "../supabase/functions/stripe-webhook/event-processing.ts";
import {
  getStripeWebhookPlanPrices,
  resolveStripeWebhookPlan,
  runWithConfiguredStripePlan,
  type StripeWebhookPlanPrices,
} from "../supabase/functions/stripe-webhook/plan-resolution.ts";

const event = { id: "evt_123", type: "customer.subscription.updated" };
const configuredPrices: StripeWebhookPlanPrices = {
  premium: ["price_premium_live", "price_premium_test"],
  family: ["price_family_live", "price_family_test"],
};

function createInMemoryEventStore() {
  const statuses = new Map<string, "processing" | "processed" | "failed">();
  return {
    statuses,
    claim: async (eventId: string) => {
      const currentStatus = statuses.get(eventId);
      if (currentStatus === "processing" || currentStatus === "processed") return false;
      statuses.set(eventId, "processing");
      return true;
    },
    markProcessed: async (eventId: string) => {
      statuses.set(eventId, "processed");
    },
    markFailed: async (eventId: string) => {
      statuses.set(eventId, "failed");
    },
  };
}

describe("Stripe webhook event processing", () => {
  it("applies the same event only once, including concurrent deliveries", async () => {
    const store = createInMemoryEventStore();
    const applyEvent = vi.fn(async () => new Promise<void>((resolve) => setTimeout(resolve, 5)));
    const dependencies = {
      claim: store.claim,
      process: applyEvent,
      markProcessed: store.markProcessed,
      markFailed: store.markFailed,
      logError: vi.fn(),
    };

    const responses = await Promise.all([
      processStripeWebhookEvent(event, dependencies),
      processStripeWebhookEvent(event, dependencies),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(applyEvent).toHaveBeenCalledOnce();
    expect(store.statuses.get(event.id)).toBe("processed");
  });

  it("allows a failed event to be claimed and processed on retry", async () => {
    const store = createInMemoryEventStore();
    const applyEvent = vi.fn()
      .mockRejectedValueOnce(new Error("transient processing error"))
      .mockResolvedValueOnce(undefined);
    const dependencies = {
      claim: store.claim,
      process: applyEvent,
      markProcessed: store.markProcessed,
      markFailed: store.markFailed,
      logError: vi.fn(),
    };

    const firstResponse = await processStripeWebhookEvent(event, dependencies);
    expect(firstResponse.status).toBe(500);
    expect(store.statuses.get(event.id)).toBe("failed");

    const retryResponse = await processStripeWebhookEvent(event, dependencies);
    expect(retryResponse.status).toBe(200);
    expect(applyEvent).toHaveBeenCalledTimes(2);
    expect(store.statuses.get(event.id)).toBe("processed");
  });

  it("reclaims a processing event after ten minutes but not after one minute", () => {
    const now = new Date("2026-11-28T22:00:00.000Z");
    expect(
      canReclaimStripeWebhookEvent(
        "processing",
        new Date(now.getTime() - 10 * 60 * 1000),
        now,
      ),
    ).toBe(true);
    expect(
      canReclaimStripeWebhookEvent(
        "processing",
        new Date(now.getTime() - 1 * 60 * 1000),
        now,
      ),
    ).toBe(false);
  });

  it("does not apply a plan update for an unconfigured Stripe price", async () => {
    const applyPlan = vi.fn(async () => undefined);

    await expect(resolveStripeWebhookPlan("price_unknown", configuredPrices)).toBeNull();
    await expect(
      runWithConfiguredStripePlan("price_unknown", configuredPrices, applyPlan),
    ).resolves.toBe(false);
    expect(applyPlan).not.toHaveBeenCalled();
  });

  it("resolves only the configured live and test price IDs", () => {
    expect(resolveStripeWebhookPlan("price_premium_live", configuredPrices)).toBe("premium");
    expect(resolveStripeWebhookPlan("price_family_test", configuredPrices)).toBe("family");
    expect(resolveStripeWebhookPlan("price_1TM9r1JSf7SJ8WWRiocez8wo", configuredPrices)).toBeNull();
    expect(resolveStripeWebhookPlan(undefined, configuredPrices)).toBeNull();
  });

  it("recognizes configured monthly and yearly plan prices", () => {
    const env: Record<string, string> = {
      STRIPE_PREMIUM_PRICE_ID: "price_live_premium",
      STRIPE_FAMILY_PRICE_ID: "price_live_family",
      STRIPE_PREMIUM_YEARLY_PRICE_ID: "price_live_premium_yearly",
      STRIPE_FAMILY_YEARLY_PRICE_ID: "price_live_family_yearly",
      STRIPE_TEST_PREMIUM_PRICE_ID: "price_test_premium",
      STRIPE_TEST_FAMILY_PRICE_ID: "price_test_family",
      VITE_STRIPE_PREMIUM_PRICE_ID: "price_client_premium",
      VITE_STRIPE_FAMILY_PRICE_ID: "price_client_family",
    };

    expect(getStripeWebhookPlanPrices((name) => env[name])).toEqual({
      premium: ["price_live_premium", "price_live_premium_yearly", "price_test_premium"],
      family: ["price_live_family", "price_live_family_yearly", "price_test_family"],
    });
  });
});
