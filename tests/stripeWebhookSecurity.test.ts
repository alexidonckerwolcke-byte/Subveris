import { describe, expect, it, vi } from "vitest";
import {
  rejectMissingWebhookSecret,
  rejectUnsignedWebhookRequest,
} from "../supabase/functions/stripe-webhook/webhook-security.ts";

describe("Stripe webhook security", () => {
  it("rejects requests when the webhook secret is undefined", async () => {
    const logError = vi.fn();
    const response = rejectMissingWebhookSecret(undefined, logError);

    expect(response?.status).toBe(500);
    await expect(response?.text()).resolves.toBe("Stripe webhook is not configured");
    expect(logError).toHaveBeenCalledWith("STRIPE_WEBHOOK_SECRET is not configured.");
  });

  it("rejects requests when the webhook secret is empty", () => {
    const logError = vi.fn();
    const response = rejectMissingWebhookSecret("  ", logError);

    expect(response?.status).toBe(500);
    expect(logError).toHaveBeenCalledOnce();
  });

  it("rejects an unsigned request when the secret is configured", () => {
    expect(rejectMissingWebhookSecret("whsec_configured")).toBeNull();
    const req = new Request("https://subveris.com/functions/v1/stripe-webhook", {
      method: "POST",
      body: JSON.stringify({ id: "evt_unsigned", type: "checkout.session.completed" }),
    });

    const response = rejectUnsignedWebhookRequest(req);

    expect(response?.status).toBe(400);
    expect(response?.status).not.toBe(500);
  });

  it("allows the signature gate to continue when a signature is present", () => {
    const req = new Request("https://subveris.com/functions/v1/stripe-webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=invalid" },
      body: "{}",
    });

    expect(rejectUnsignedWebhookRequest(req)).toBeNull();
  });
});
