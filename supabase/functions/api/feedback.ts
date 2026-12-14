// In-app reviews: GET /feedback/status and POST /feedback.
// Kept free of Deno-only APIs so it can be unit tested with vitest.

export const FEEDBACK_MESSAGE_MAX = 2000;
export const FEEDBACK_DAILY_LIMIT = 5;

type Json = (body: unknown, init?: ResponseInit) => Response;

export interface FeedbackContext {
  db: any;
  userId: string | null;
  json: Json;
  getUserEmail?: (userId: string) => Promise<string | null>;
  getPlanType?: (userId: string) => Promise<string>;
  now?: () => Date;
}

export interface FeedbackInput {
  rating: number;
  whatToChange: string | null;
  source: "popup" | "menu";
  page: string | null;
}

export function parseFeedbackInput(body: unknown): { ok: true; value: FeedbackInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid request body" };
  const input = body as Record<string, unknown>;
  const rating = Number(input.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, error: "Choose a rating from 1 to 5 stars" };
  }
  let whatToChange: string | null = null;
  if (input.whatToChange !== undefined && input.whatToChange !== null) {
    if (typeof input.whatToChange !== "string") return { ok: false, error: "Invalid feedback text" };
    const trimmed = input.whatToChange.replace(/\u0000/g, "").trim();
    if (trimmed.length > FEEDBACK_MESSAGE_MAX) {
      return { ok: false, error: `Feedback can be at most ${FEEDBACK_MESSAGE_MAX} characters` };
    }
    whatToChange = trimmed || null;
  }
  const source = input.source === "menu" ? "menu" : "popup";
  let page: string | null = null;
  if (typeof input.page === "string" && input.page.startsWith("/")) {
    page = input.page.split(/[?#]/)[0].slice(0, 200) || null;
  }
  return { ok: true, value: { rating, whatToChange, source, page } };
}

export async function handleFeedbackRequest(req: Request, pathname: string, ctx: FeedbackContext): Promise<Response | null> {
  if (pathname !== "/feedback" && pathname !== "/feedback/status") return null;
  const { db, userId, json } = ctx;
  const method = req.method.toUpperCase();
  if (!userId) return json({ error: "Login required" }, { status: 401 });
  if (!db) return json({ error: "Database unavailable" }, { status: 503 });

  if (pathname === "/feedback/status" && method === "GET") {
    const { data, error } = await db
      .from("app_feedback")
      .select("created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1);
    if (error) {
      // Table not created yet: answer as "not reviewed" so the app keeps working.
      console.warn("[Feedback] Status lookup failed:", error.message || error);
      return json({ hasReviewed: false, lastReviewedAt: null, available: false });
    }
    const last = Array.isArray(data) && data[0] ? String(data[0].created_at) : null;
    // The app only asks people who already track at least one subscription.
    const { count, error: countError } = await db
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId);
    const subscriptionCount = countError ? null : Number(count || 0);
    return json({ hasReviewed: Boolean(last), lastReviewedAt: last, available: true, subscriptionCount });
  }

  if (pathname === "/feedback" && method === "POST") {
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json({ error: "Invalid request body" }, { status: 400 });
    }
    const parsed = parseFeedbackInput(body);
    if (!parsed.ok) return json({ error: parsed.error }, { status: 400 });

    const now = ctx.now ? ctx.now() : new Date();
    const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const { count, error: countError } = await db
      .from("app_feedback")
      .select("id", { count: "exact", head: true })
      .eq("user_id", userId)
      .gte("created_at", since);
    if (countError) {
      console.error("[Feedback] Could not check recent reviews:", countError.message || countError);
      return json({ error: "Feedback could not be saved. Please try again later." }, { status: 503 });
    }
    if ((count || 0) >= FEEDBACK_DAILY_LIMIT) {
      return json({ error: "Thanks! You've already sent several reviews today." }, { status: 429 });
    }

    const [email, planType] = await Promise.all([
      ctx.getUserEmail ? ctx.getUserEmail(userId).catch(() => null) : Promise.resolve(null),
      ctx.getPlanType ? ctx.getPlanType(userId).catch(() => null) : Promise.resolve(null),
    ]);

    const { data, error } = await db
      .from("app_feedback")
      .insert({
        user_id: userId,
        user_email: email || null,
        rating: parsed.value.rating,
        what_to_change: parsed.value.whatToChange,
        source: parsed.value.source,
        page: parsed.value.page,
        plan_type: planType || null,
      })
      .select("id, created_at")
      .single();
    if (error) {
      console.error("[Feedback] Insert failed:", error.message || error);
      return json({ error: "Feedback could not be saved. Please try again later." }, { status: 500 });
    }
    return json({ saved: true, id: data?.id ?? null, createdAt: data?.created_at ?? now.toISOString() }, { status: 201 });
  }

  return json({ error: "Method not allowed" }, { status: 405 });
}
