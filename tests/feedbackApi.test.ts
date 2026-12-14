import { describe, expect, it, vi } from "vitest";
import { FEEDBACK_DAILY_LIMIT, handleFeedbackRequest, parseFeedbackInput } from "../supabase/functions/api/feedback";

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });

function post(body: unknown) {
  return new Request("https://subveris.test/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function makeDb(options: { recentCount?: number; countError?: unknown; insertError?: unknown; latest?: any[]; statusError?: unknown } = {}) {
  const inserted: any[] = [];
  const from = vi.fn(() => {
    const query: any = {};
    let isCount = false;
    let isInsert = false;
    query.select = vi.fn((_cols: string, opts?: { count?: string }) => { if (opts?.count) isCount = true; return query; });
    for (const m of ["eq", "gte", "order", "limit"]) query[m] = vi.fn(() => query);
    query.insert = vi.fn((row: any) => { isInsert = true; inserted.push(row); return query; });
    query.single = vi.fn(async () => (options.insertError
      ? { data: null, error: options.insertError }
      : { data: { id: "fb-1", created_at: "2026-12-15T10:00:00.000Z" }, error: null }));
    query.then = (resolve: any, reject: any) => {
      const result = isCount
        ? { count: options.recentCount ?? 0, error: options.countError ?? null }
        : isInsert
          ? { data: null, error: null }
          : { data: options.latest ?? [], error: options.statusError ?? null };
      return Promise.resolve(result).then(resolve, reject);
    };
    return query;
  });
  return { db: { from }, inserted, from };
}

const ctx = (db: any, userId: string | null = "user-1") => ({
  db,
  userId,
  json,
  getUserEmail: async () => "tester@example.com",
  getPlanType: async () => "premium",
});

describe("parseFeedbackInput", () => {
  it("accepts 1 to 5 stars and trims the text", () => {
    const parsed = parseFeedbackInput({ rating: 4, whatToChange: "  Add dark mode to emails  ", source: "menu", page: "/usage?tab=1" });
    expect(parsed).toEqual({ ok: true, value: { rating: 4, whatToChange: "Add dark mode to emails", source: "menu", page: "/usage" } });
  });

  it("rejects missing, fractional or out-of-range ratings", () => {
    for (const rating of [undefined, 0, 6, 3.5, "five", null]) {
      expect(parseFeedbackInput({ rating }).ok).toBe(false);
    }
  });

  it("rejects text over 2000 characters and stores empty text as null", () => {
    expect(parseFeedbackInput({ rating: 3, whatToChange: "x".repeat(2001) }).ok).toBe(false);
    expect(parseFeedbackInput({ rating: 3, whatToChange: "   " })).toMatchObject({ ok: true, value: { whatToChange: null } });
  });

  it("only keeps relative app paths and falls back to popup as source", () => {
    expect(parseFeedbackInput({ rating: 5, page: "https://evil.test/x", source: "other" })).toMatchObject({ ok: true, value: { page: null, source: "popup" } });
  });
});

describe("handleFeedbackRequest", () => {
  it("ignores other routes", async () => {
    expect(await handleFeedbackRequest(post({}), "/subscriptions", ctx({}))).toBeNull();
  });

  it("requires sign-in", async () => {
    const { db } = makeDb();
    const response = await handleFeedbackRequest(post({ rating: 5 }), "/feedback", ctx(db, null));
    expect(response?.status).toBe(401);
  });

  it("saves the review with the user's email, plan and page", async () => {
    const { db, inserted } = makeDb();
    const response = await handleFeedbackRequest(
      post({ rating: 2, whatToChange: "Detection missed my Disney+ plan", source: "popup", page: "/usage" }),
      "/feedback",
      ctx(db),
    );
    expect(response?.status).toBe(201);
    expect(await response!.json()).toMatchObject({ saved: true, id: "fb-1" });
    expect(inserted).toEqual([{
      user_id: "user-1",
      user_email: "tester@example.com",
      rating: 2,
      what_to_change: "Detection missed my Disney+ plan",
      source: "popup",
      page: "/usage",
      plan_type: "premium",
    }]);
  });

  it("does not save an invalid review", async () => {
    const { db, inserted } = makeDb();
    const response = await handleFeedbackRequest(post({ rating: 9 }), "/feedback", ctx(db));
    expect(response?.status).toBe(400);
    expect(inserted).toHaveLength(0);
    const broken = await handleFeedbackRequest(post("{not json"), "/feedback", ctx(db));
    expect(broken?.status).toBe(400);
  });

  it("limits reviews per user per day", async () => {
    const { db, inserted } = makeDb({ recentCount: FEEDBACK_DAILY_LIMIT });
    const response = await handleFeedbackRequest(post({ rating: 5 }), "/feedback", ctx(db));
    expect(response?.status).toBe(429);
    expect(inserted).toHaveLength(0);
  });

  it("reports a failed save instead of pretending it worked", async () => {
    const { db } = makeDb({ insertError: { message: "relation app_feedback does not exist" } });
    const response = await handleFeedbackRequest(post({ rating: 5 }), "/feedback", ctx(db));
    expect(response?.status).toBe(500);
  });

  it("tells the app whether this user already reviewed", async () => {
    const reviewed = makeDb({ latest: [{ created_at: "2026-12-10T08:00:00.000Z" }], recentCount: 4 });
    const r1 = await handleFeedbackRequest(new Request("https://subveris.test/feedback/status"), "/feedback/status", ctx(reviewed.db));
    expect(await r1!.json()).toEqual({ hasReviewed: true, lastReviewedAt: "2026-12-10T08:00:00.000Z", available: true, subscriptionCount: 4 });
    expect(reviewed.from).toHaveBeenCalledWith("subscriptions");

    const fresh = makeDb();
    const r2 = await handleFeedbackRequest(new Request("https://subveris.test/feedback/status"), "/feedback/status", ctx(fresh.db));
    expect(await r2!.json()).toMatchObject({ hasReviewed: false, subscriptionCount: 0 });

    const unknown = makeDb({ countError: { message: "boom" } });
    const r3 = await handleFeedbackRequest(new Request("https://subveris.test/feedback/status"), "/feedback/status", ctx(unknown.db));
    expect(await r3!.json()).toMatchObject({ hasReviewed: false, subscriptionCount: null });
  });

  it("keeps working before the table exists", async () => {
    const { db } = makeDb({ statusError: { message: "relation app_feedback does not exist" } });
    const response = await handleFeedbackRequest(new Request("https://subveris.test/feedback/status"), "/feedback/status", ctx(db));
    expect(response?.status).toBe(200);
    expect(await response!.json()).toMatchObject({ hasReviewed: false, available: false });
  });
});
