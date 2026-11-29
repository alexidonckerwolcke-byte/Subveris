export function rejectMissingWebhookSecret(
  secret: string | undefined,
  logError: (message: string) => void = (message) => console.error(message),
): Response | null {
  if (secret?.trim()) return null;

  logError("STRIPE_WEBHOOK_SECRET is not configured.");
  return new Response("Stripe webhook is not configured", { status: 500 });
}

export function rejectUnsignedWebhookRequest(req: Request): Response | null {
  if (!req.headers.get("stripe-signature")) {
    return new Response("No signature", { status: 400 });
  }
  return null;
}
