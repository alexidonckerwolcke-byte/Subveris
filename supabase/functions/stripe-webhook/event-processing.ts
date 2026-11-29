export interface StripeWebhookEventIdentity {
  id: string;
  type: string;
}

export function canReclaimStripeWebhookEvent(
  status: "processing" | "processed" | "failed",
  processingStartedAt: Date,
  now: Date = new Date(),
): boolean {
  return status === "failed" ||
    (status === "processing" &&
      now.getTime() - processingStartedAt.getTime() > 5 * 60 * 1000);
}

export interface StripeWebhookEventProcessingDependencies {
  claim: (eventId: string, eventType: string) => Promise<boolean>;
  process: () => Promise<void>;
  markProcessed: (eventId: string) => Promise<void>;
  markFailed: (eventId: string, error: string) => Promise<void>;
  logError: (message: string, error: unknown) => void;
}

export async function processStripeWebhookEvent(
  event: StripeWebhookEventIdentity,
  dependencies: StripeWebhookEventProcessingDependencies,
): Promise<Response> {
  let claimed: boolean;
  try {
    claimed = await dependencies.claim(event.id, event.type);
  } catch (error) {
    dependencies.logError("Could not claim Stripe webhook event.", error);
    return new Response(JSON.stringify({ error: "Webhook event could not be claimed" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!claimed) {
    return new Response(JSON.stringify({ received: true, duplicate: true }), {
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    await dependencies.process();
    await dependencies.markProcessed(event.id);
    return new Response(JSON.stringify({ received: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (error) {
    dependencies.logError("Stripe webhook event processing failed.", error);
    try {
      await dependencies.markFailed(event.id, "Webhook event processing failed");
    } catch (markError) {
      dependencies.logError("Could not mark Stripe webhook event as failed.", markError);
    }

    return new Response(JSON.stringify({ error: "Webhook event processing failed" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}
