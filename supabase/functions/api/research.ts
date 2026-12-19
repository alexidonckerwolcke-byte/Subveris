// Research pilot API (docs/grant-evidence/pilot-protocol.md, section 7).
//
//   GET  /research/status              the signed-in person's pilot state and this week's check-in
//   POST /research/enroll              join with explicit consent
//   POST /research/withdraw            stop taking part; optionally delete all pilot data
//   POST /research/candidate-review    log an approved or dismissed email suggestion (participants only)
//   POST /research/advice-feedback     "is this advice right?" (participants only)
//   POST /research/checkin             weekly "used it? on which device?" (participants only)
//   GET  /admin/research/export        pseudonymous export for analysis (administrators only)
//
// Nothing is stored for people who have not joined. No email text, sender addresses,
// names, email addresses or browsing history are stored or exported.
// Kept free of Deno-only APIs so it can be unit tested with vitest.

import { dateKey, shiftDateKey } from "../../../shared/intelligence/usage.ts";

export const RESEARCH_CONSENT_VERSION = "2026-12-pilot-v1";
export const RESEARCH_DEVICES = ["computer", "phone", "tv", "tablet", "other"] as const;
export type ResearchDevice = typeof RESEARCH_DEVICES[number];
const FREQUENCIES = new Set(["weekly", "monthly", "quarterly", "yearly"]);
const ACTIVE_STATUSES = new Set(["active", "unused", "to-cancel"]);
const EXPORT_USAGE_DAYS = 120;
const MAX_CHECKIN_ITEMS = 100;

type Json = (body: unknown, init?: ResponseInit) => Response;

export interface ResearchContext {
  db: any;
  userId: string | null;
  timeZone: string;
  json: Json;
  isAdmin: (userId: string | null) => boolean;
  /** Looks up a savings recommendation the person can see now; null when it does not apply. */
  resolveRecommendation: (userId: string, key: string) => Promise<{ type: string; subscriptionId: string | null } | null>;
  now?: () => Date;
  randomBytes?: (length: number) => Uint8Array;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

export function generateParticipantCode(randomBytes: (length: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = randomBytes(4);
  return `P-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** Monday (ISO week start) of the week that contains the date key. */
export function weekStartOf(key: string): string {
  const day = new Date(`${key}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return shiftDateKey(key, -((day + 6) % 7));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function isValidDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_KEY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

export interface CandidateReviewInput {
  decision: "approved" | "dismissed";
  channel: "extension" | "web";
  serviceName: string;
  source: string | null;
  subscriptionId: string | null;
  detectedAmount: number | null;
  detectedCurrency: string | null;
  currencyDetected: boolean | null;
  detectedFrequency: string | null;
  detectedRenewalDate: string | null;
  messageAgeDays: number | null;
}

export function parseCandidateReview(body: unknown): { ok: true; value: CandidateReviewInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid request body" };
  const input = body as Record<string, unknown>;
  if (input.decision !== "approved" && input.decision !== "dismissed") return { ok: false, error: "decision must be approved or dismissed" };
  const serviceName = cleanText(input.serviceName, 120);
  if (!serviceName) return { ok: false, error: "serviceName is required" };
  const detected = (input.detected && typeof input.detected === "object" ? input.detected : {}) as Record<string, unknown>;
  const amount = detected.amount === null || detected.amount === undefined ? null : Number(detected.amount);
  const currency = typeof detected.currency === "string" && /^[A-Za-z]{3}$/.test(detected.currency.trim()) ? detected.currency.trim().toUpperCase() : null;
  const frequency = typeof detected.frequency === "string" && FREQUENCIES.has(detected.frequency) ? detected.frequency : null;
  const age = detected.messageAgeDays === null || detected.messageAgeDays === undefined ? null : Math.round(Number(detected.messageAgeDays));
  return {
    ok: true,
    value: {
      decision: input.decision,
      channel: input.channel === "web" ? "web" : "extension",
      serviceName,
      source: cleanText(input.source, 60),
      subscriptionId: typeof input.subscriptionId === "string" && UUID.test(input.subscriptionId) ? input.subscriptionId : null,
      detectedAmount: amount !== null && Number.isFinite(amount) && amount >= 0 && amount < 1e9 ? Math.round(amount * 100) / 100 : null,
      detectedCurrency: currency,
      currencyDetected: typeof detected.currencyDetected === "boolean" ? detected.currencyDetected : null,
      detectedFrequency: frequency,
      detectedRenewalDate: isValidDateKey(detected.renewalDate) ? detected.renewalDate : null,
      messageAgeDays: age !== null && Number.isFinite(age) && age >= 0 && age <= 4000 ? age : null,
    },
  };
}

export interface CheckinInput {
  weekStart: string;
  items: Array<{ subscriptionId: string; used: boolean; devices: ResearchDevice[] }>;
}

/** The current or the previous week only: a check-in is about recent memory. */
export function parseCheckin(body: unknown, todayKey: string): { ok: true; value: CheckinInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Invalid request body" };
  const input = body as Record<string, unknown>;
  const thisWeek = weekStartOf(todayKey);
  const allowed = new Set([thisWeek, shiftDateKey(thisWeek, -7)]);
  if (!isValidDateKey(input.weekStart) || !allowed.has(input.weekStart)) {
    return { ok: false, error: "weekStart must be the Monday of this week or last week" };
  }
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > MAX_CHECKIN_ITEMS) {
    return { ok: false, error: `Answer for 1 to ${MAX_CHECKIN_ITEMS} subscriptions` };
  }
  const seen = new Set<string>();
  const items: CheckinInput["items"] = [];
  for (const raw of input.items) {
    const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    if (typeof item.subscriptionId !== "string" || !UUID.test(item.subscriptionId)) return { ok: false, error: "Invalid subscription" };
    if (seen.has(item.subscriptionId)) return { ok: false, error: "Each subscription can be answered once" };
    if (typeof item.used !== "boolean") return { ok: false, error: "Say whether you used each subscription" };
    const devices = Array.isArray(item.devices) ? item.devices : [];
    if (devices.some((device) => !RESEARCH_DEVICES.includes(device as ResearchDevice))) return { ok: false, error: "Invalid device" };
    const uniqueDevices = Array.from(new Set(devices as ResearchDevice[]));
    if (item.used && uniqueDevices.length === 0) return { ok: false, error: "Choose at least one device for each subscription you used" };
    seen.add(item.subscriptionId);
    items.push({ subscriptionId: item.subscriptionId, used: item.used, devices: item.used ? uniqueDevices : [] });
  }
  return { ok: true, value: { weekStart: input.weekStart, items } };
}

/** Replaces user ids with participant codes; drops anything that could identify a person. */
export function buildResearchExport(input: {
  generatedAt: string;
  participants: any[];
  candidateReviews: any[];
  adviceFeedback: any[];
  checkins: any[];
  recommendationActions: any[];
  subscriptions: any[];
  usageDaily: any[];
}) {
  const codeByUser = new Map<string, string>();
  for (const row of input.participants) {
    if (!row.withdrawn_at) codeByUser.set(row.user_id, row.participant_code);
  }
  const code = (userId: string) => codeByUser.get(userId);
  const keep = (row: any) => codeByUser.has(row.user_id);
  return {
    generatedAt: input.generatedAt,
    consentVersion: RESEARCH_CONSENT_VERSION,
    note: "Pseudonymous pilot data. Participants who withdrew are left out. Keep under the pilot's consent terms.",
    participants: input.participants
      .filter((row) => !row.withdrawn_at)
      .map((row) => ({ participant: row.participant_code, consentVersion: row.consent_version, consentedAt: row.consented_at })),
    candidateReviews: input.candidateReviews.filter(keep).map((row) => ({
      participant: code(row.user_id),
      decision: row.decision,
      channel: row.channel,
      serviceName: row.service_name,
      source: row.source,
      subscriptionId: row.subscription_id,
      detectedAmount: row.detected_amount === null ? null : Number(row.detected_amount),
      detectedCurrency: row.detected_currency,
      currencyDetected: row.currency_detected,
      detectedFrequency: row.detected_frequency,
      detectedRenewalDate: row.detected_renewal_date,
      messageAgeDays: row.message_age_days,
      reviewedAt: row.reviewed_at,
    })),
    adviceFeedback: input.adviceFeedback.filter(keep).map((row) => ({
      participant: code(row.user_id),
      recommendationKey: row.recommendation_key,
      opportunityType: row.opportunity_type,
      subscriptionId: row.subscription_id,
      verdict: row.verdict,
      willAct: row.will_act,
      answeredAt: row.updated_at,
    })),
    weeklyCheckins: input.checkins.filter(keep).map((row) => ({
      participant: code(row.user_id),
      weekStart: row.week_start,
      subscriptionId: row.subscription_id,
      used: row.used,
      devices: row.devices || [],
    })),
    recommendationActions: input.recommendationActions.filter(keep).map((row) => ({
      participant: code(row.user_id),
      recommendationKey: row.recommendation_key,
      action: row.action,
      subscriptionId: row.subscription_id,
      baselineMonthlyAmount: row.baseline_monthly_amount === null ? null : Number(row.baseline_monthly_amount),
      expectedMonthlySavings: row.expected_monthly_savings === null ? null : Number(row.expected_monthly_savings),
      currency: row.currency,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    subscriptions: input.subscriptions.filter(keep).map((row) => ({
      participant: code(row.user_id),
      subscriptionId: row.id,
      name: row.name,
      category: row.category,
      amount: row.amount === null ? null : Number(row.amount),
      currency: row.currency,
      frequency: row.frequency,
      status: row.status,
      isDetected: row.is_detected === true,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    usageDaily: input.usageDaily.filter(keep).map((row) => ({
      participant: code(row.user_id),
      subscriptionId: row.subscription_id,
      date: row.usage_date,
      activeSeconds: row.active_seconds,
      idleSeconds: row.idle_seconds,
      sessions: row.sessions,
      manualSessions: row.manual_sessions,
    })),
  };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

const RESEARCH_TABLES = ["research_candidate_reviews", "research_advice_feedback", "research_weekly_checkins"] as const;

function isMissingSchema(error: any): boolean {
  return Boolean(error) && (error.code === "42P01" || error.code === "PGRST205");
}

async function activeParticipant(db: any, userId: string) {
  const { data, error } = await db.from("research_participants")
    .select("user_id,participant_code,consent_version,consented_at,withdrawn_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return { row: null, any: null, error };
  return { row: data && !data.withdrawn_at ? data : null, any: data ?? null, error: null };
}

async function ownActiveSubscriptions(db: any, userId: string) {
  const { data, error } = await db.from("subscriptions")
    .select("id,name,status,is_detected")
    .eq("user_id", userId);
  if (error) return { rows: [] as any[], error };
  const rows = (data || []).filter((row: any) => row.is_detected !== true && ACTIVE_STATUSES.has(String(row.status || "").toLowerCase()));
  rows.sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
  return { rows, error: null };
}

export async function handleResearchRequest(req: Request, pathname: string, ctx: ResearchContext): Promise<Response | null> {
  const isOurs = pathname.startsWith("/research/") || pathname === "/admin/research/export";
  if (!isOurs) return null;
  const { db, userId, json } = ctx;
  const method = req.method.toUpperCase();
  if (!userId) return json({ error: "Login required" }, { status: 401 });
  if (!db) return json({ error: "Database unavailable" }, { status: 503 });
  const now = ctx.now ? ctx.now() : new Date();
  const todayKey = dateKey(now, ctx.timeZone || "UTC");
  const schemaMissing = () => json({ error: "The research pilot is not set up yet" }, { status: 503 });

  // ---------------- Admin export ----------------
  if (pathname === "/admin/research/export" && method === "GET") {
    if (!ctx.isAdmin(userId)) return json({ error: "Forbidden" }, { status: 403 });
    const { data: participants, error } = await db.from("research_participants")
      .select("user_id,participant_code,consent_version,consented_at,withdrawn_at");
    if (error) return isMissingSchema(error) ? schemaMissing() : json({ error: "Failed to load participants" }, { status: 500 });
    const userIds = (participants || []).filter((row: any) => !row.withdrawn_at).map((row: any) => row.user_id);
    const empty = { data: [] as any[], error: null };
    const since = shiftDateKey(todayKey, -EXPORT_USAGE_DAYS);
    const [reviews, feedback, checkins, actions, subscriptions, usage] = userIds.length === 0
      ? [empty, empty, empty, empty, empty, empty]
      : await Promise.all([
        db.from("research_candidate_reviews").select("*").in("user_id", userIds),
        db.from("research_advice_feedback").select("*").in("user_id", userIds),
        db.from("research_weekly_checkins").select("*").in("user_id", userIds),
        db.from("savings_recommendation_actions").select("user_id,recommendation_key,action,subscription_id,baseline_monthly_amount,expected_monthly_savings,currency,created_at,updated_at").in("user_id", userIds),
        db.from("subscriptions").select("id,user_id,name,category,amount,currency,frequency,status,is_detected,created_at,updated_at").in("user_id", userIds),
        db.from("subscription_usage_daily").select("user_id,subscription_id,usage_date,active_seconds,idle_seconds,sessions,manual_sessions").in("user_id", userIds).gte("usage_date", since),
      ]);
    const failed = [reviews, feedback, checkins, actions, subscriptions, usage].find((result: any) => result.error);
    if (failed) {
      console.error("[Research] Export query failed:", failed.error?.code || "database error");
      return json({ error: "Failed to build the export" }, { status: 500 });
    }
    return json(buildResearchExport({
      generatedAt: now.toISOString(),
      participants: participants || [],
      candidateReviews: reviews.data || [],
      adviceFeedback: feedback.data || [],
      checkins: checkins.data || [],
      recommendationActions: actions.data || [],
      subscriptions: subscriptions.data || [],
      usageDaily: usage.data || [],
    }));
  }

  // ---------------- Status ----------------
  if (pathname === "/research/status" && method === "GET") {
    const participant = await activeParticipant(db, userId);
    if (participant.error) {
      if (isMissingSchema(participant.error)) return json({ available: false, participant: false, consentVersion: RESEARCH_CONSENT_VERSION });
      return json({ error: "Failed to load the pilot status" }, { status: 500 });
    }
    if (!participant.row) {
      return json({ available: true, participant: false, withdrawn: Boolean(participant.any?.withdrawn_at), consentVersion: RESEARCH_CONSENT_VERSION });
    }
    const weekStart = weekStartOf(todayKey);
    const [{ rows: subscriptions }, checkinResult, feedbackResult] = await Promise.all([
      ownActiveSubscriptions(db, userId),
      db.from("research_weekly_checkins").select("week_start,subscription_id,used,devices").eq("user_id", userId).gte("week_start", shiftDateKey(weekStart, -7)),
      db.from("research_advice_feedback").select("recommendation_key,verdict,will_act").eq("user_id", userId),
    ]);
    const checkins = checkinResult.data || [];
    return json({
      available: true,
      participant: true,
      participantCode: participant.row.participant_code,
      consentVersion: participant.row.consent_version,
      consentedAt: participant.row.consented_at,
      weekStart,
      previousWeekStart: shiftDateKey(weekStart, -7),
      checkins: checkins.map((row: any) => ({ weekStart: row.week_start, subscriptionId: row.subscription_id, used: row.used, devices: row.devices || [] })),
      subscriptions: subscriptions.map((row: any) => ({ id: row.id, name: row.name })),
      adviceFeedback: Object.fromEntries((feedbackResult.data || []).map((row: any) => [row.recommendation_key, { verdict: row.verdict, willAct: row.will_act }])),
    });
  }

  if (method !== "POST") return json({ error: "Method not allowed" }, { status: 405 });
  const body = await req.json().catch(() => null);

  // ---------------- Enroll ----------------
  if (pathname === "/research/enroll") {
    if (body?.consent !== true || body?.consentVersion !== RESEARCH_CONSENT_VERSION) {
      return json({ error: "Read the information and tick the consent box to join" }, { status: 400 });
    }
    const existing = await activeParticipant(db, userId);
    if (existing.error) return isMissingSchema(existing.error) ? schemaMissing() : json({ error: "Failed to join the pilot" }, { status: 500 });
    const nowIso = now.toISOString();
    if (existing.any) {
      const { error } = await db.from("research_participants")
        .update({ consent_version: RESEARCH_CONSENT_VERSION, consented_at: nowIso, withdrawn_at: null, updated_at: nowIso })
        .eq("user_id", userId);
      if (error) return json({ error: "Failed to join the pilot" }, { status: 500 });
      return json({ success: true, participantCode: existing.any.participant_code });
    }
    // A clash of the random code is extremely unlikely; try again a few times if it happens.
    for (let attempt = 0; attempt < 3; attempt++) {
      const participantCode = generateParticipantCode(ctx.randomBytes);
      const { error } = await db.from("research_participants").insert({
        user_id: userId,
        participant_code: participantCode,
        consent_version: RESEARCH_CONSENT_VERSION,
        consented_at: nowIso,
        updated_at: nowIso,
      });
      if (!error) return json({ success: true, participantCode });
      if (error.code !== "23505") return json({ error: "Failed to join the pilot" }, { status: 500 });
      const again = await activeParticipant(db, userId);
      if (again.row) return json({ success: true, participantCode: again.row.participant_code });
    }
    return json({ error: "Failed to join the pilot" }, { status: 500 });
  }

  // ---------------- Withdraw ----------------
  if (pathname === "/research/withdraw") {
    const deleteData = body?.deleteData === true;
    const existing = await activeParticipant(db, userId);
    if (existing.error) return isMissingSchema(existing.error) ? schemaMissing() : json({ error: "Failed to leave the pilot" }, { status: 500 });
    if (!existing.any) return json({ success: true, deleted: false });
    if (deleteData) {
      for (const table of RESEARCH_TABLES) {
        const { error } = await db.from(table).delete().eq("user_id", userId);
        if (error) return json({ error: "Failed to delete pilot data" }, { status: 500 });
      }
      const { error } = await db.from("research_participants").delete().eq("user_id", userId);
      if (error) return json({ error: "Failed to delete pilot data" }, { status: 500 });
      return json({ success: true, deleted: true });
    }
    const { error } = await db.from("research_participants")
      .update({ withdrawn_at: now.toISOString(), updated_at: now.toISOString() })
      .eq("user_id", userId);
    if (error) return json({ error: "Failed to leave the pilot" }, { status: 500 });
    return json({ success: true, deleted: false });
  }

  // Everything below records data, so only for people who joined.
  const participant = await activeParticipant(db, userId);
  if (participant.error && !isMissingSchema(participant.error)) return json({ error: "Failed to load the pilot status" }, { status: 500 });

  // ---------------- Candidate review (called for everyone; stored for participants only) ----------------
  if (pathname === "/research/candidate-review") {
    if (!participant.row) return json({ recorded: false });
    const parsed = parseCandidateReview(body);
    if (!parsed.ok) return json({ error: parsed.error }, { status: 400 });
    const value = parsed.value;
    let subscriptionId = value.subscriptionId;
    if (subscriptionId) {
      const { data: own } = await db.from("subscriptions").select("id").eq("id", subscriptionId).eq("user_id", userId).maybeSingle();
      if (!own) subscriptionId = null;
    }
    const { error } = await db.from("research_candidate_reviews").insert({
      user_id: userId,
      decision: value.decision,
      channel: value.channel,
      service_name: value.serviceName,
      source: value.source,
      subscription_id: subscriptionId,
      detected_amount: value.detectedAmount,
      detected_currency: value.detectedCurrency,
      currency_detected: value.currencyDetected,
      detected_frequency: value.detectedFrequency,
      detected_renewal_date: value.detectedRenewalDate,
      message_age_days: value.messageAgeDays,
    });
    if (error) {
      console.error("[Research] Candidate review insert failed:", error.code || "database error");
      return json({ error: "Failed to record the review" }, { status: 500 });
    }
    return json({ recorded: true });
  }

  if (!participant.row) return json({ error: "Join the pilot first" }, { status: 403 });

  // ---------------- Advice feedback ----------------
  if (pathname === "/research/advice-feedback") {
    const key = cleanText(body?.key, 200);
    const verdict = body?.verdict;
    const willAct = body?.willAct ?? null;
    if (!key || key.length < 3) return json({ error: "A recommendation key is required" }, { status: 400 });
    if (!["right", "wrong", "partly"].includes(verdict)) return json({ error: "verdict must be right, wrong or partly" }, { status: 400 });
    if (willAct !== null && !["yes", "no", "unsure"].includes(willAct)) return json({ error: "willAct must be yes, no or unsure" }, { status: 400 });
    // The server re-derives the advice, so feedback is always about advice the person really saw.
    const recommendation = await ctx.resolveRecommendation(userId, key);
    if (!recommendation) return json({ error: "This recommendation no longer applies" }, { status: 404 });
    const { error } = await db.from("research_advice_feedback").upsert({
      user_id: userId,
      recommendation_key: key,
      opportunity_type: recommendation.type.slice(0, 40),
      subscription_id: recommendation.subscriptionId,
      verdict,
      will_act: willAct,
      updated_at: now.toISOString(),
    }, { onConflict: "user_id,recommendation_key" });
    if (error) {
      console.error("[Research] Advice feedback failed:", error.code || "database error");
      return json({ error: "Failed to save your answer" }, { status: 500 });
    }
    return json({ success: true, key, verdict, willAct });
  }

  // ---------------- Weekly check-in ----------------
  if (pathname === "/research/checkin") {
    const parsed = parseCheckin(body, todayKey);
    if (!parsed.ok) return json({ error: parsed.error }, { status: 400 });
    const { rows } = await ownActiveSubscriptions(db, userId);
    const ownIds = new Set(rows.map((row: any) => row.id));
    if (parsed.value.items.some((item) => !ownIds.has(item.subscriptionId))) {
      return json({ error: "One of these subscriptions is not yours or is no longer active" }, { status: 400 });
    }
    const nowIso = now.toISOString();
    const { error } = await db.from("research_weekly_checkins").upsert(
      parsed.value.items.map((item) => ({
        user_id: userId,
        week_start: parsed.value.weekStart,
        subscription_id: item.subscriptionId,
        used: item.used,
        devices: item.devices,
        updated_at: nowIso,
      })),
      { onConflict: "user_id,week_start,subscription_id" },
    );
    if (error) {
      console.error("[Research] Check-in failed:", error.code || "database error");
      return json({ error: "Failed to save your check-in" }, { status: 500 });
    }
    return json({ success: true, weekStart: parsed.value.weekStart, saved: parsed.value.items.length });
  }

  return json({ error: "Not found" }, { status: 404 });
}
