import { handleNotificationUnsubscribeRequest } from "../api/notification-preferences.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

interface UnsubscribeHandlerDependencies {
  getEnv: (name: string) => string | undefined;
  createClient: (
    url: string,
    key: string,
  ) => Parameters<typeof handleNotificationUnsubscribeRequest>[2];
  now?: () => number;
  limit?: number;
  windowMs?: number;
}

function htmlResponse(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function createEmailUnsubscribeHandler({
  getEnv,
  createClient,
  now = Date.now,
  limit = 60,
  windowMs = 60_000,
}: UnsubscribeHandlerDependencies): (req: Request) => Promise<Response> {
  const requestCounts = new Map<string, { count: number; resetAt: number }>();

  return async (req) => {
    const supabaseUrl = getEnv("SUPABASE_URL")?.trim();
    const serviceRoleKey = getEnv("SUPABASE_SERVICE_ROLE_KEY")?.trim();
    const tokenSecret = getEnv("UNSUBSCRIBE_TOKEN_SECRET") ?? "";
    if (
      !supabaseUrl ||
      !serviceRoleKey ||
      new TextEncoder().encode(tokenSecret).length < 32
    ) {
      console.error("[Email unsubscribe] Supabase service or token-signing configuration is missing.");
      return htmlResponse("<h1>Unsubscribe is temporarily unavailable.</h1>", 500);
    }

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const forwardedFor = req.headers.get("cf-connecting-ip") ??
      req.headers.get("x-real-ip") ??
      req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    const clientKey = forwardedFor || "unknown";
    const timestamp = now();
    let bucket = requestCounts.get(clientKey);
    if (!bucket || timestamp >= bucket.resetAt) {
      bucket = { count: 0, resetAt: timestamp + windowMs };
    }
    if (bucket.count >= limit) {
      requestCounts.set(clientKey, bucket);
      return htmlResponse("<h1>Too many requests. Please try again later.</h1>", 429);
    }
    bucket.count++;
    requestCounts.set(clientKey, bucket);

    if (requestCounts.size > 10_000) {
      for (const [key, value] of requestCounts) {
        if (timestamp >= value.resetAt) requestCounts.delete(key);
      }
    }

    try {
      const supabase = createClient(supabaseUrl, serviceRoleKey);
      const response = await handleNotificationUnsubscribeRequest(
        req,
        null,
        supabase,
        tokenSecret,
      );
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(corsHeaders)) headers.set(name, value);
      return new Response(response.body, {
        status: response.status,
        headers,
      });
    } catch (error) {
      console.error("[Email unsubscribe] Failed to update notification preference.", error);
      return htmlResponse("<h1>Failed to update email preference.</h1>", 500);
    }
  };
}
