import { describe, expect, it } from "vitest";
import {
  RESEARCH_CONSENT_VERSION,
  buildResearchExport,
  generateParticipantCode,
  handleResearchRequest,
  parseCandidateReview,
  parseCheckin,
  weekStartOf,
} from "../supabase/functions/api/research";

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });

const SUB_A = "11111111-1111-4111-8111-111111111111";
const SUB_B = "22222222-2222-4222-8222-222222222222";
const SUB_OTHER = "33333333-3333-4333-8333-333333333333";

/** Minimal in-memory stand-in for the Supabase query builder. */
function makeDb(seed: Record<string, any[]> = {}) {
  const tables: Record<string, any[]> = {
    research_participants: [],
    research_candidate_reviews: [],
    research_advice_feedback: [],
    research_weekly_checkins: [],
    subscriptions: [],
    savings_recommendation_actions: [],
    subscription_usage_daily: [],
    ...JSON.parse(JSON.stringify(seed)),
  };
  const keys: Record<string, string[]> = {
    research_participants: ["user_id"],
    research_advice_feedback: ["user_id", "recommendation_key"],
    research_weekly_checkins: ["user_id", "week_start", "subscription_id"],
  };
  function from(table: string) {
    const filters: Array<(row: any) => boolean> = [];
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: any = null;
    const rows = () => (tables[table] ||= []);
    const q: any = {
      select: () => q,
      eq: (col: string, val: any) => { filters.push((r) => r[col] === val); return q; },
      in: (col: string, vals: any[]) => { filters.push((r) => vals.includes(r[col])); return q; },
      gte: (col: string, val: any) => { filters.push((r) => r[col] >= val); return q; },
      insert: (row: any) => { op = "insert"; payload = row; return q; },
      update: (row: any) => { op = "update"; payload = row; return q; },
      upsert: (row: any) => { op = "upsert"; payload = row; return q; },
      delete: () => { op = "delete"; return q; },
      maybeSingle: async () => {
        const match = rows().filter((r) => filters.every((f) => f(r)));
        return { data: match[0] ?? null, error: null };
      },
      then: (resolve: any, reject: any) => Promise.resolve(run()).then(resolve, reject),
    };
    function run() {
      const match = (r: any) => filters.every((f) => f(r));
      if (op === "select") return { data: rows().filter(match), error: null };
      if (op === "insert") {
        const list = Array.isArray(payload) ? payload : [payload];
        for (const row of list) {
          if (table === "research_participants" && rows().some((r) => r.participant_code === row.participant_code || r.user_id === row.user_id)) {
            return { data: null, error: { code: "23505" } };
          }
          rows().push({ withdrawn_at: null, ...row });
        }
        return { data: null, error: null };
      }
      if (op === "update") { rows().filter(match).forEach((r) => Object.assign(r, payload)); return { data: null, error: null }; }
      if (op === "delete") { tables[table] = rows().filter((r) => !match(r)); return { data: null, error: null }; }
      const list = Array.isArray(payload) ? payload : [payload];
      for (const row of list) {
        const key = keys[table] || ["id"];
        const existing = rows().find((r) => key.every((k) => r[k] === row[k]));
        if (existing) Object.assign(existing, row); else rows().push({ ...row });
      }
      return { data: null, error: null };
    }
    return q;
  }
  return { db: { from }, tables };
}

const NOW = new Date("2026-12-19T12:00:00Z"); // a Saturday; its week starts Monday 2026-12-14

function ctx(db: any, userId: string | null = "user-1", extra: Record<string, unknown> = {}) {
  return {
    db,
    userId,
    timeZone: "UTC",
    json,
    isAdmin: (id: string | null) => id === "admin-1",
    resolveRecommendation: async (_userId: string, key: string) => (key === "unused:sub-a" ? { type: "unused", subscriptionId: SUB_A } : null),
    now: () => NOW,
    randomBytes: (n: number) => new Uint8Array(n).fill(0xab),
    ...extra,
  };
}

function req(path: string, method = "GET", body?: unknown) {
  return new Request(`https://subveris.test${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function call(c: any, path: string, method = "GET", body?: unknown) {
  const res = await handleResearchRequest(req(path, method, body), path, c);
  if (!res) throw new Error("not handled");
  return { status: res.status, body: await res.json() };
}

const subs = [
  { id: SUB_A, user_id: "user-1", name: "Netflix", status: "active", is_detected: false },
  { id: SUB_B, user_id: "user-1", name: "Canva", status: "active", is_detected: false },
  { id: SUB_OTHER, user_id: "user-2", name: "Spotify", status: "active", is_detected: false },
];

describe("research helpers", () => {
  it("makes P- codes with 8 hex digits", () => {
    expect(generateParticipantCode(() => new Uint8Array([1, 2, 254, 255]))).toBe("P-0102FEFF");
    expect(generateParticipantCode()).toMatch(/^P-[0-9A-F]{8}$/);
  });

  it("finds the Monday of a week", () => {
    expect(weekStartOf("2026-12-19")).toBe("2026-12-14");
    expect(weekStartOf("2026-12-14")).toBe("2026-12-14");
    expect(weekStartOf("2026-12-20")).toBe("2026-12-14");
    expect(weekStartOf("2027-01-01")).toBe("2026-12-28");
  });

  it("cleans candidate reviews and keeps only detected fields", () => {
    const parsed = parseCandidateReview({
      decision: "approved", serviceName: "  Netflix\n", source: "gmail-metadata-candidate",
      detected: { amount: "13.494", currency: "eur", currencyDetected: true, frequency: "monthly", renewalDate: "2027-01-04", messageAgeDays: 3.4, body: "ignored" },
    });
    expect(parsed).toEqual({ ok: true, value: {
      decision: "approved", channel: "extension", serviceName: "Netflix", source: "gmail-metadata-candidate", subscriptionId: null,
      detectedAmount: 13.49, detectedCurrency: "EUR", currencyDetected: true, detectedFrequency: "monthly", detectedRenewalDate: "2027-01-04", messageAgeDays: 3,
    } });
    const bad = parseCandidateReview({ decision: "approved", serviceName: "X", detected: { amount: -1, currency: "€", frequency: "daily", renewalDate: "2027-02-31" } });
    expect(bad.ok && bad.value).toMatchObject({ detectedAmount: null, detectedCurrency: null, detectedFrequency: null, detectedRenewalDate: null });
    expect(parseCandidateReview({ decision: "maybe", serviceName: "X" }).ok).toBe(false);
    expect(parseCandidateReview({ decision: "approved", serviceName: "   " }).ok).toBe(false);
  });

  it("accepts check-ins for this week or last week only", () => {
    const ok = parseCheckin({ weekStart: "2026-12-07", items: [{ subscriptionId: SUB_A, used: true, devices: ["tv", "tv", "phone"] }, { subscriptionId: SUB_B, used: false, devices: ["tv"] }] }, "2026-12-19");
    expect(ok).toEqual({ ok: true, value: { weekStart: "2026-12-07", items: [
      { subscriptionId: SUB_A, used: true, devices: ["tv", "phone"] },
      { subscriptionId: SUB_B, used: false, devices: [] },
    ] } });
    expect(parseCheckin({ weekStart: "2026-11-30", items: [{ subscriptionId: SUB_A, used: false }] }, "2026-12-19").ok).toBe(false);
    expect(parseCheckin({ weekStart: "2026-12-15", items: [{ subscriptionId: SUB_A, used: false }] }, "2026-12-19").ok).toBe(false);
    expect(parseCheckin({ weekStart: "2026-12-14", items: [{ subscriptionId: SUB_A, used: true, devices: [] }] }, "2026-12-19").ok).toBe(false);
    expect(parseCheckin({ weekStart: "2026-12-14", items: [{ subscriptionId: SUB_A, used: true, devices: ["fridge"] }] }, "2026-12-19").ok).toBe(false);
    expect(parseCheckin({ weekStart: "2026-12-14", items: [{ subscriptionId: SUB_A, used: false }, { subscriptionId: SUB_A, used: false }] }, "2026-12-19").ok).toBe(false);
  });
});

describe("handleResearchRequest", () => {
  it("ignores other paths and requires login", async () => {
    const { db } = makeDb();
    expect(await handleResearchRequest(req("/subscriptions"), "/subscriptions", ctx(db))).toBeNull();
    expect((await call(ctx(db, null), "/research/status")).status).toBe(401);
  });

  it("records nothing for people who have not joined", async () => {
    const { db, tables } = makeDb({ subscriptions: subs });
    const status = await call(ctx(db), "/research/status");
    expect(status.body).toMatchObject({ available: true, participant: false, consentVersion: RESEARCH_CONSENT_VERSION });
    const review = await call(ctx(db), "/research/candidate-review", "POST", { decision: "approved", serviceName: "Netflix" });
    expect(review.body).toEqual({ recorded: false });
    expect(tables.research_candidate_reviews).toHaveLength(0);
    expect((await call(ctx(db), "/research/advice-feedback", "POST", { key: "unused:sub-a", verdict: "right" })).status).toBe(403);
    expect((await call(ctx(db), "/research/checkin", "POST", { weekStart: "2026-12-14", items: [] })).status).toBe(403);
  });

  it("needs explicit consent with the current version to join", async () => {
    const { db, tables } = makeDb();
    expect((await call(ctx(db), "/research/enroll", "POST", { consent: false, consentVersion: RESEARCH_CONSENT_VERSION })).status).toBe(400);
    expect((await call(ctx(db), "/research/enroll", "POST", { consent: true, consentVersion: "old" })).status).toBe(400);
    const joined = await call(ctx(db), "/research/enroll", "POST", { consent: true, consentVersion: RESEARCH_CONSENT_VERSION });
    expect(joined.body).toEqual({ success: true, participantCode: "P-ABABABAB" });
    expect(tables.research_participants).toHaveLength(1);
  });

  it("logs reviews, advice feedback and check-ins for participants", async () => {
    const { db, tables } = makeDb({ subscriptions: subs });
    await call(ctx(db), "/research/enroll", "POST", { consent: true, consentVersion: RESEARCH_CONSENT_VERSION });

    const review = await call(ctx(db), "/research/candidate-review", "POST", {
      decision: "dismissed", channel: "web", serviceName: "Hulu", subscriptionId: SUB_OTHER, detected: { amount: 7.99, currency: "USD" },
    });
    expect(review.body).toEqual({ recorded: true });
    // Someone else's subscription id is dropped.
    expect(tables.research_candidate_reviews[0]).toMatchObject({ user_id: "user-1", decision: "dismissed", channel: "web", service_name: "Hulu", subscription_id: null, detected_amount: 7.99 });

    expect((await call(ctx(db), "/research/advice-feedback", "POST", { key: "gone", verdict: "right" })).status).toBe(404);
    expect((await call(ctx(db), "/research/advice-feedback", "POST", { key: "unused:sub-a", verdict: "maybe" })).status).toBe(400);
    const feedback = await call(ctx(db), "/research/advice-feedback", "POST", { key: "unused:sub-a", verdict: "wrong", willAct: "no" });
    expect(feedback.body).toEqual({ success: true, key: "unused:sub-a", verdict: "wrong", willAct: "no" });
    await call(ctx(db), "/research/advice-feedback", "POST", { key: "unused:sub-a", verdict: "partly", willAct: "unsure" });
    expect(tables.research_advice_feedback).toHaveLength(1);
    expect(tables.research_advice_feedback[0]).toMatchObject({ opportunity_type: "unused", subscription_id: SUB_A, verdict: "partly", will_act: "unsure" });

    const notMine = await call(ctx(db), "/research/checkin", "POST", { weekStart: "2026-12-14", items: [{ subscriptionId: SUB_OTHER, used: false }] });
    expect(notMine.status).toBe(400);
    const checkin = await call(ctx(db), "/research/checkin", "POST", { weekStart: "2026-12-14", items: [
      { subscriptionId: SUB_A, used: true, devices: ["tv"] },
      { subscriptionId: SUB_B, used: false },
    ] });
    expect(checkin.body).toEqual({ success: true, weekStart: "2026-12-14", saved: 2 });

    const status = await call(ctx(db), "/research/status");
    expect(status.body).toMatchObject({
      participant: true, participantCode: "P-ABABABAB", weekStart: "2026-12-14", previousWeekStart: "2026-12-07",
      subscriptions: [{ id: SUB_B, name: "Canva" }, { id: SUB_A, name: "Netflix" }],
      adviceFeedback: { "unused:sub-a": { verdict: "partly", willAct: "unsure" } },
    });
    expect(status.body.checkins).toHaveLength(2);
  });

  it("stops recording after withdrawal and deletes data on request", async () => {
    const { db, tables } = makeDb({ subscriptions: subs });
    await call(ctx(db), "/research/enroll", "POST", { consent: true, consentVersion: RESEARCH_CONSENT_VERSION });
    await call(ctx(db), "/research/candidate-review", "POST", { decision: "approved", serviceName: "Netflix" });
    await call(ctx(db), "/research/withdraw", "POST", { deleteData: false });
    expect((await call(ctx(db), "/research/candidate-review", "POST", { decision: "approved", serviceName: "Canva" })).body).toEqual({ recorded: false });
    expect(tables.research_candidate_reviews).toHaveLength(1);
    expect((await call(ctx(db), "/research/status")).body).toMatchObject({ participant: false, withdrawn: true });

    // Re-joining keeps the same code.
    expect((await call(ctx(db), "/research/enroll", "POST", { consent: true, consentVersion: RESEARCH_CONSENT_VERSION })).body.participantCode).toBe("P-ABABABAB");
    const gone = await call(ctx(db), "/research/withdraw", "POST", { deleteData: true });
    expect(gone.body).toEqual({ success: true, deleted: true });
    expect(tables.research_candidate_reviews).toHaveLength(0);
    expect(tables.research_participants).toHaveLength(0);
  });

  it("exports only for administrators, without user ids, emails or withdrawn people", async () => {
    const { db } = makeDb({
      subscriptions: subs,
      research_participants: [
        { user_id: "user-1", participant_code: "P-00000001", consent_version: RESEARCH_CONSENT_VERSION, consented_at: "2026-12-01T00:00:00Z", withdrawn_at: null },
        { user_id: "user-2", participant_code: "P-00000002", consent_version: RESEARCH_CONSENT_VERSION, consented_at: "2026-12-01T00:00:00Z", withdrawn_at: "2026-12-10T00:00:00Z" },
      ],
      research_candidate_reviews: [{ user_id: "user-1", decision: "approved", channel: "extension", service_name: "Netflix", detected_amount: "13.49" }],
      subscription_usage_daily: [
        { user_id: "user-1", subscription_id: SUB_A, usage_date: "2026-12-18", active_seconds: 1200, idle_seconds: 0, sessions: 1, manual_sessions: 0 },
        { user_id: "user-1", subscription_id: SUB_A, usage_date: "2026-01-01", active_seconds: 99, idle_seconds: 0, sessions: 1, manual_sessions: 0 },
      ],
    });
    expect((await call(ctx(db, "user-1"), "/admin/research/export")).status).toBe(403);
    const exported = await call(ctx(db, "admin-1"), "/admin/research/export");
    expect(exported.status).toBe(200);
    expect(exported.body.participants).toEqual([{ participant: "P-00000001", consentVersion: RESEARCH_CONSENT_VERSION, consentedAt: "2026-12-01T00:00:00Z" }]);
    expect(exported.body.candidateReviews).toEqual([expect.objectContaining({ participant: "P-00000001", serviceName: "Netflix", detectedAmount: 13.49 })]);
    expect(exported.body.subscriptions.map((row: any) => row.name)).toEqual(["Netflix", "Canva"]);
    expect(exported.body.usageDaily).toHaveLength(1); // older than 120 days is left out
    const text = JSON.stringify(exported.body);
    expect(text).not.toContain("user-1");
    expect(text).not.toContain("user-2");
    expect(text).not.toContain("Spotify");
  });

  it("drops rows of withdrawn participants in the export builder", () => {
    const out = buildResearchExport({
      generatedAt: "x",
      participants: [{ user_id: "a", participant_code: "P-0000000A", withdrawn_at: "2026-12-01" }],
      candidateReviews: [{ user_id: "a" }], adviceFeedback: [{ user_id: "a" }], checkins: [{ user_id: "a" }],
      recommendationActions: [{ user_id: "a" }], subscriptions: [{ user_id: "a" }], usageDaily: [{ user_id: "a" }],
    });
    expect(out.participants).toEqual([]);
    expect([out.candidateReviews, out.adviceFeedback, out.weeklyCheckins, out.recommendationActions, out.subscriptions, out.usageDaily].every((list) => list.length === 0)).toBe(true);
  });
});
