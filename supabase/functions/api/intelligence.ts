/**
 * Subscription Intelligence API.
 *
 *   GET    /intelligence/overview                    portfolio: usage, scores, prices, savings, alerts
 *   POST   /intelligence/recommendations/action      dismiss / snooze / act on / restore a savings recommendation
 *   GET    /intelligence/family?familyGroupId=…      household intelligence (members of the group only)
 *   GET    /subscriptions/:id/history                timeline of one subscription
 *   POST   /assistant/ask                            question → answer computed from the user's data
 *   GET    /account/smart-notifications              smart notification preferences
 *   PATCH  /account/smart-notifications
 *   GET    /account/family-privacy                   what this user shares with their family
 *   PATCH  /account/family-privacy
 *   POST   /admin/intelligence-alerts                (cron) smart alert + monthly report emails, data retention
 *
 * All computation lives in shared/intelligence (pure, unit-tested). This file only loads data.
 */
import {
  answerQuestion,
  buildAssistantContext,
  buildFamilyIntelligence,
  buildPortfolioIntelligence,
  dateKey,
  DEFAULT_ALERT_PREFERENCES,
  formatMoney,
  fromUSD,
  normalizeAlertPreferences,
  shiftDateKey,
  subscriptionMonthlyCost,
  SUGGESTED_QUESTIONS,
  toIntelSubscription,
  computePlanPayback,
  billingCycleForPriceId,
  type PlanPayback,
  type AlertPreferences,
  type IntelligenceAlert,
  type PortfolioIntelligence,
} from "../../../shared/intelligence/index.ts";
import { getStripePlanPriceIds } from "./stripe-price.ts";

export interface IntelligenceContext {
  db: any;
  userId: string | null;
  timeZone: string;
  json: (body: unknown, init?: ResponseInit) => Response;
  isAdmin: boolean;
  geminiApiKey: string;
  getUserEmail: (userId: string) => Promise<string | null>;
  sendEmail: (input: { userId: string; to: string; subject: string; html: string }) => Promise<{ success: boolean; error?: string }>;
  askGemini?: (prompt: string) => Promise<string | null>;
}

const USAGE_LOOKBACK_DAYS = 190;
const HISTORY_LOOKBACK_DAYS = 400;
const PREMIUM_PLANS = new Set(["premium", "family"]);
const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205"]);

function isMissingSchema(error: any): boolean {
  return Boolean(error && (MISSING_TABLE_CODES.has(String(error.code)) || /relation .* does not exist|could not find the table/i.test(String(error.message || ""))));
}

/** Runs a query; a missing table (migration not applied yet) yields [] instead of an error. */
async function safeRows(query: PromiseLike<{ data: any; error: any }>, label: string, flags: { schemaReady: boolean }): Promise<any[]> {
  const { data, error } = await query;
  if (error) {
    if (isMissingSchema(error)) {
      flags.schemaReady = false;
      return [];
    }
    console.error(`[Intelligence] Failed to load ${label}:`, error.code || error.message || error);
    throw new Error(`Failed to load ${label}`);
  }
  return Array.isArray(data) ? data : data ? [data] : [];
}

export async function getPlanType(db: any, userId: string): Promise<"free" | "premium" | "family"> {
  const { data } = await db.from("user_subscriptions").select("plan_type, status, cancel_at_period_end, current_period_end").eq("user_id", userId).maybeSingle();
  if (!data) return "free";
  const plan = String(data.plan_type || "free").toLowerCase();
  const status = String(data.status || "").toLowerCase();
  const expired = data.cancel_at_period_end && data.current_period_end && new Date(data.current_period_end) <= new Date();
  if ((status === "active" || status === "trialing") && !expired && PREMIUM_PLANS.has(plan)) return plan as "premium" | "family";
  return "free";
}

export async function loadPreferences(db: any, userId: string): Promise<{ preferences: AlertPreferences; emailEnabled: boolean }> {
  const { data, error } = await db.from("notification_preferences").select("*").eq("user_id", userId).maybeSingle();
  if (error || !data) return { preferences: DEFAULT_ALERT_PREFERENCES, emailEnabled: true };
  return { preferences: normalizeAlertPreferences(data), emailEnabled: data.email_notifications !== false };
}

export async function loadPortfolio(db: any, userId: string, timeZone: string, now = new Date()): Promise<{ portfolio: PortfolioIntelligence; schemaReady: boolean }> {
  const flags = { schemaReady: true };
  const today = dateKey(now, timeZone);

  const subscriptions = await safeRows(
    db.from("subscriptions")
      .select("*")
      .eq("user_id", userId),
    "subscriptions",
    flags,
  );
  const subscriptionIds = subscriptions.map((sub: any) => sub.id);

  const [usageRows, history, actions, trackingRows, prefsResult] = await Promise.all([
    subscriptionIds.length
      ? safeRows(
          db.from("subscription_usage_daily")
            .select("subscription_id,user_id,usage_date,active_seconds,idle_seconds,background_seconds,sessions,manual_sessions")
            .in("subscription_id", subscriptionIds)
            .gte("usage_date", shiftDateKey(today, -USAGE_LOOKBACK_DAYS)),
          "usage history",
          flags,
        )
      : Promise.resolve([]),
    safeRows(
      db.from("subscription_history")
        .select("subscription_id,event_type,old_amount,new_amount,old_currency,new_currency,old_frequency,new_frequency,old_status,new_status,occurred_at")
        .eq("user_id", userId)
        .gte("occurred_at", new Date(now.getTime() - HISTORY_LOOKBACK_DAYS * 86_400_000).toISOString())
        .order("occurred_at", { ascending: true }),
      "subscription history",
      flags,
    ),
    safeRows(db.from("savings_recommendation_actions").select("*").eq("user_id", userId), "recommendation actions", flags),
    safeRows(db.from("usage_tracking_status").select("first_seen_date,last_seen_date").eq("user_id", userId), "tracking status", flags),
    loadPreferences(db, userId),
  ]);

  const tracking = trackingRows[0]
    ? { extensionFirstSeen: String(trackingRows[0].first_seen_date).slice(0, 10), extensionLastSeen: String(trackingRows[0].last_seen_date).slice(0, 10) }
    : null;

  const portfolio = buildPortfolioIntelligence({
    subscriptions: subscriptions.map((sub: any) => (sub.deleted_at && sub.status !== "deleted" ? { ...sub, status: "deleted" } : sub)),
    usageRows,
    history,
    actions,
    now,
    timeZone,
    tracking,
    preferences: prefsResult.preferences,
  });
  return { portfolio, schemaReady: flags.schemaReady };
}

function findOpportunity(portfolio: PortfolioIntelligence, key: string) {
  return [...portfolio.savings.opportunities, ...portfolio.savings.dismissed, ...portfolio.savings.snoozed].find((item) => item.key === key) ?? null;
}

function sanitizeQuestion(value: unknown): string {
  return String(value ?? "").replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 300);
}

// Simple per-isolate rate limit for LLM fallbacks (deterministic answers are unlimited).
const llmUsage = new Map<string, { count: number; resetAt: number }>();
function allowLlmCall(userId: string): boolean {
  const now = Date.now();
  const entry = llmUsage.get(userId);
  if (!entry || entry.resetAt < now) {
    llmUsage.set(userId, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 15) return false;
  entry.count += 1;
  return true;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] as string));
}

function renderAlertEmail(alerts: IntelligenceAlert[], appUrl: string): { subject: string; html: string } {
  const top = alerts[0];
  const subject = alerts.length === 1 ? top.title : `${top.title} (+${alerts.length - 1} more)`;
  const items = alerts.map((alert) => `
    <tr><td style="padding:12px 0;border-bottom:1px solid #e2e8f0">
      <strong style="color:#0f172a">${escapeHtml(alert.title)}</strong><br/>
      <span style="color:#475569">${escapeHtml(alert.body)}</span><br/>
      <a href="${appUrl}${alert.link}" style="color:#2563eb">Open in Subveris</a>
    </td></tr>`).join("");
  return {
    subject,
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px">
      <h2 style="color:#0f172a">What changed in your subscriptions</h2>
      <table style="width:100%;border-collapse:collapse">${items}</table>
      <p style="color:#64748b;font-size:13px">You get these alerts because smart notifications are on. Change which alerts you receive in Settings → Notifications.</p>
    </div>`,
  };
}

function paybackLine(payback: PlanPayback | null, money: (usd: number) => string): string {
  if (!payback) return "";
  const planName = payback.plan === "family" ? "Family" : "Premium";
  const cost = `${money(payback.planMonthlyUSD)}/month`;
  return payback.paidForItself
    ? `<p><strong>Subveris has paid for itself.</strong> You saved ${money(payback.achievedMonthlyUSD)}/month, and ${planName} costs ${cost}.</p>`
    : `<p>Subveris is ${payback.percent}% of the way to paying for itself: you saved ${money(payback.achievedMonthlyUSD)}/month, and ${planName} costs ${cost}.</p>`;
}

export function renderMonthlyReport(portfolio: PortfolioIntelligence, appUrl: string, currency: string, payback: PlanPayback | null = null): { subject: string; html: string } {
  const money = (usd: number) => formatMoney(fromUSD(usd, currency), currency);
  const month = new Date(`${portfolio.today.slice(0, 7)}-01T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const top = portfolio.savings.opportunities.filter((opp) => opp.countsTowardTotal).slice(0, 3);
  const unused = portfolio.subscriptions.filter((item) => (item.usage.coverage.status === "measured" || item.usage.coverage.status === "manual") && item.usage.activeDays30 === 0);
  return {
    subject: `Your subscription report for ${month}: ${money(portfolio.totals.monthlyUSD)}/month`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px">
      <h2 style="color:#0f172a">Your subscription report — ${escapeHtml(month)}</h2>
      <p><strong>${money(portfolio.totals.monthlyUSD)}</strong> per month · <strong>${money(portfolio.totals.annualUSD)}</strong> per year · ${portfolio.totals.activeCount} subscriptions</p>
      <p>Used in the last 30 days: <strong>${portfolio.totals.usedLast30Count}</strong> of ${portfolio.totals.activeCount}.
      ${unused.length ? `Not used: ${unused.map((item) => escapeHtml(item.subscription.name)).join(", ")}.` : ""}</p>
      <p>Potential savings: <strong>${money(portfolio.savings.totals.potentialMonthlyUSD)}/month</strong> (${money(portfolio.savings.totals.potentialAnnualUSD)}/year).
      ${portfolio.savings.totals.achievedMonthlyUSD > 0 ? `Already saved with Subveris: <strong>${money(portfolio.savings.totals.achievedMonthlyUSD)}/month</strong>.` : ""}</p>
      ${paybackLine(payback, money)}
      ${top.length ? `<ol>${top.map((opp) => `<li><strong>${escapeHtml(opp.title)}</strong> — ${escapeHtml(opp.reason)}</li>`).join("")}</ol>` : ""}
      <p><a href="${appUrl}/" style="color:#2563eb">Open your dashboard</a></p>
      <p style="color:#64748b;font-size:13px">Turn off monthly reports in Settings → Notifications.</p>
    </div>`,
  };
}

export async function handleIntelligenceRequest(req: Request, pathname: string, url: URL, ctx: IntelligenceContext): Promise<Response | null> {
  const { db, json } = ctx;
  const method = req.method.toUpperCase();
  const isOurs =
    pathname.startsWith("/intelligence/") ||
    pathname === "/assistant/ask" ||
    pathname === "/account/smart-notifications" ||
    pathname === "/account/family-privacy" ||
    pathname === "/admin/intelligence-alerts" ||
    /^\/subscriptions\/[^/]+\/history$/.test(pathname);
  if (!isOurs) return null;
  if (!db) return json({ error: "Database unavailable" }, { status: 503 });

  // ---------------- Cron: smart alerts, monthly reports, retention ----------------
  if (pathname === "/admin/intelligence-alerts" && method === "POST") {
    if (!ctx.isAdmin) return json({ error: "Unauthorized" }, { status: 401 });
    const appUrl = "https://subveris.com";
    const forceMonthly = url.searchParams.get("report") === "monthly";
    const dryRun = url.searchParams.get("dryRun") === "true";
    const stats = { users: 0, alertEmails: 0, reports: 0, skipped: 0, failures: 0, retention: null as unknown };

    try {
      const { data: retention } = await db.rpc("purge_expired_intelligence_data");
      stats.retention = retention ?? null;
    } catch (error) {
      console.warn("[Intelligence] Retention purge failed:", error);
    }

    const { data: plans, error: plansError } = await db.from("user_subscriptions").select("user_id, plan_type, status, stripe_subscription_id, stripe_price_id").in("plan_type", ["premium", "family"]);
    if (plansError) return json({ error: "Failed to load users" }, { status: 500 });
    const userIds: string[] = [...new Set<string>((plans || []).filter((row: any) => ["active", "trialing"].includes(String(row.status))).map((row: any) => String(row.user_id)))];
    const planByUser = new Map<string, any>((plans || []).map((row: any) => [String(row.user_id), row]));
    const priceIds = getStripePlanPriceIds((name) => (globalThis as any).Deno?.env?.get(name));

    for (const userId of userIds) {
      stats.users += 1;
      try {
        const { preferences, emailEnabled } = await loadPreferences(db, userId);
        if (!emailEnabled) { stats.skipped += 1; continue; }
        const { data: userRow } = await db.from("users").select("currency").eq("id", userId).maybeSingle();
        const currency = String(userRow?.currency || "USD").toUpperCase();
        const { portfolio, schemaReady } = await loadPortfolio(db, userId, "UTC");
        if (!schemaReady || portfolio.subscriptions.length === 0) { stats.skipped += 1; continue; }
        const email = await ctx.getUserEmail(userId);
        if (!email) { stats.skipped += 1; continue; }

        // Never send the same alert twice.
        const keys = portfolio.alerts.map((alert) => alert.dedupeKey);
        const { data: sentRows } = keys.length
          ? await db.from("notification_log").select("dedupe_key").eq("user_id", userId).in("dedupe_key", keys)
          : { data: [] };
        const sent = new Set((sentRows || []).map((row: any) => row.dedupe_key));
        // Renewal reminders already have their own 5-day email job; only send short-notice ones here.
        const fresh = portfolio.alerts.filter((alert) => !sent.has(alert.dedupeKey)).slice(0, 5);

        if (fresh.length > 0 && !dryRun) {
          const message = renderAlertEmail(fresh, appUrl);
          const result = await ctx.sendEmail({ userId, to: email, ...message });
          if (result.success) {
            stats.alertEmails += 1;
            await db.from("notification_log").upsert(
              fresh.map((alert) => ({ user_id: userId, dedupe_key: alert.dedupeKey, category: alert.category, channel: "email" })),
              { onConflict: "user_id,dedupe_key", ignoreDuplicates: true },
            );
          } else {
            stats.failures += 1;
          }
        }

        const isFirstOfMonth = portfolio.today.endsWith("-01");
        if (preferences.monthlyReport && (isFirstOfMonth || forceMonthly)) {
          const reportKey = `monthly-report:${portfolio.today.slice(0, 7)}`;
          const { data: reportSent } = await db.from("notification_log").select("dedupe_key").eq("user_id", userId).eq("dedupe_key", reportKey).maybeSingle();
          if (!reportSent && !dryRun) {
            const planRow = planByUser.get(userId);
            const payback = computePlanPayback({
              plan: planRow?.plan_type,
              // Only someone with their own Stripe subscription pays for Subveris.
              paying: Boolean(planRow?.stripe_subscription_id),
              billingCycle: billingCycleForPriceId(planRow?.stripe_price_id, priceIds),
              achievedMonthlyUSD: portfolio.savings.totals.achievedMonthlyUSD,
            });
            const report = renderMonthlyReport(portfolio, appUrl, currency, payback);
            const result = await ctx.sendEmail({ userId, to: email, ...report });
            if (result.success) {
              stats.reports += 1;
              await db.from("notification_log").insert({ user_id: userId, dedupe_key: reportKey, category: "monthlyReport", channel: "email" });
            } else {
              stats.failures += 1;
            }
          }
        }
      } catch (error) {
        stats.failures += 1;
        console.error("[Intelligence] Alert run failed for a user:", error instanceof Error ? error.message : error);
      }
    }
    return json({ success: stats.failures === 0, ...stats });
  }

  const userId = ctx.userId;
  if (!userId) return json({ error: "Unauthorized" }, { status: 401 });

  // ---------------- Portfolio overview ----------------
  if (pathname === "/intelligence/overview" && method === "GET") {
    try {
      const [{ portfolio, schemaReady }, plan] = await Promise.all([loadPortfolio(db, userId, ctx.timeZone), getPlanType(db, userId)]);
      return json({ ...portfolio, schemaReady, plan, suggestedQuestions: SUGGESTED_QUESTIONS });
    } catch (error) {
      console.error("[Intelligence] Overview failed:", error instanceof Error ? error.message : error);
      return json({ error: "Failed to build subscription intelligence" }, { status: 500 });
    }
  }

  // ---------------- Recommendation actions ----------------
  if (pathname === "/intelligence/recommendations/action" && method === "POST") {
    const body = await req.json().catch(() => null);
    const key = typeof body?.key === "string" ? body.key.trim().slice(0, 200) : "";
    const action = String(body?.action || "");
    if (!key || !["dismissed", "acted", "snoozed", "restore"].includes(action)) {
      return json({ error: "A recommendation key and a valid action are required" }, { status: 400 });
    }

    if (action === "restore") {
      const { error } = await db.from("savings_recommendation_actions").delete().eq("user_id", userId).eq("recommendation_key", key);
      if (error) return json({ error: isMissingSchema(error) ? "Savings tracking is not available yet" : "Failed to restore recommendation" }, { status: isMissingSchema(error) ? 503 : 500 });
      return json({ success: true, key, action });
    }

    // The server re-derives the recommendation so the client can't invent savings.
    const { portfolio } = await loadPortfolio(db, userId, ctx.timeZone);
    const opportunity = findOpportunity(portfolio, key);
    if (!opportunity) return json({ error: "This recommendation no longer applies" }, { status: 404 });

    const sub = portfolio.subscriptions.find((item) => item.subscription.id === opportunity.primarySubscriptionId);
    const snoozeDays = Math.min(90, Math.max(1, Number(body?.snoozeDays) || 30));
    const row = {
      user_id: userId,
      recommendation_key: key,
      action,
      title: opportunity.title.slice(0, 200),
      subscription_id: opportunity.primarySubscriptionId,
      baseline_monthly_amount: sub ? sub.subscription.monthlyCost : null,
      expected_monthly_savings: opportunity.monthlySavings,
      currency: opportunity.currency,
      snoozed_until: action === "snoozed" ? new Date(Date.now() + snoozeDays * 86_400_000).toISOString() : null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await db.from("savings_recommendation_actions").upsert(row, { onConflict: "user_id,recommendation_key" });
    if (error) {
      console.error("[Intelligence] Failed to save recommendation action:", error.code || error.message);
      return json({ error: isMissingSchema(error) ? "Savings tracking is not available yet" : "Failed to save" }, { status: isMissingSchema(error) ? 503 : 500 });
    }
    return json({ success: true, key, action, snoozedUntil: row.snoozed_until });
  }

  // ---------------- Subscription history ----------------
  const historyMatch = pathname.match(/^\/subscriptions\/([^/]+)\/history$/);
  if (historyMatch && method === "GET") {
    const subscriptionId = historyMatch[1];
    const { data: sub } = await db.from("subscriptions").select("id,user_id,name,amount,currency,frequency,created_at").eq("id", subscriptionId).eq("user_id", userId).maybeSingle();
    if (!sub) return json({ error: "Subscription not found" }, { status: 404 });
    const { data, error } = await db.from("subscription_history")
      .select("event_type,old_amount,new_amount,old_currency,new_currency,old_frequency,new_frequency,old_status,new_status,old_name,new_name,occurred_at")
      .eq("subscription_id", subscriptionId)
      .order("occurred_at", { ascending: false })
      .limit(100);
    if (error && !isMissingSchema(error)) return json({ error: "Failed to load history" }, { status: 500 });
    const { data: usage } = await db.from("subscription_usage_daily")
      .select("usage_date,active_seconds,manual_sessions")
      .eq("subscription_id", subscriptionId)
      .order("usage_date", { ascending: false })
      .limit(1);
    return json({
      subscription: { id: sub.id, name: sub.name, monthlyCost: subscriptionMonthlyCost(toIntelSubscription(sub)), currency: sub.currency },
      events: data || [],
      lastUsageDate: usage?.[0]?.usage_date ?? null,
      schemaReady: !error,
    });
  }

  // ---------------- Assistant ----------------
  if (pathname === "/assistant/ask" && method === "POST") {
    const plan = await getPlanType(db, userId);
    if (plan === "free") return json({ error: "The AI assistant is included in Premium and Family.", upgradeRequired: true }, { status: 402 });
    const body = await req.json().catch(() => null);
    const question = sanitizeQuestion(body?.question);
    const currency = /^[A-Z]{3}$/.test(String(body?.currency || "")) ? String(body.currency) : "USD";
    if (question.length < 3) return json({ error: "Please ask a question" }, { status: 400 });

    const { portfolio } = await loadPortfolio(db, userId, ctx.timeZone);
    const answer = answerQuestion(question, portfolio, currency);
    if (answer.intent !== "unknown" || !ctx.askGemini || !ctx.geminiApiKey || !allowLlmCall(userId)) {
      return json(answer);
    }

    const context = buildAssistantContext(portfolio);
    const prompt = [
      "You are the Subveris subscription assistant. Answer the user's question using ONLY the JSON data below.",
      "If the data cannot answer it, say so plainly and suggest what data is missing. Never invent prices, services or numbers.",
      "Keep it under 120 words. Mention specific subscription names and amounts from the data. Amounts are in each subscription's own currency; totals are USD.",
      `DATA: ${JSON.stringify(context)}`,
      `QUESTION: ${question}`,
    ].join("\n");
    try {
      const text = await ctx.askGemini(prompt);
      if (text && text.trim()) {
        return json({
          ...answer,
          answer: text.trim().slice(0, 1500),
          source: "ai",
          dataNotes: ["Generated by AI from your Subveris data. Double-check important decisions."],
          followUps: SUGGESTED_QUESTIONS.slice(0, 3),
        });
      }
    } catch (error) {
      console.warn("[Assistant] LLM fallback failed:", error instanceof Error ? error.message : error);
    }
    return json(answer);
  }

  // ---------------- Smart notification preferences ----------------
  if (pathname === "/account/smart-notifications") {
    if (method === "GET") {
      const { preferences, emailEnabled } = await loadPreferences(db, userId);
      return json({ ...preferences, emailNotifications: emailEnabled });
    }
    if (method === "PATCH") {
      const body = await req.json().catch(() => ({}));
      const current = (await loadPreferences(db, userId)).preferences;
      const merged = normalizeAlertPreferences({ ...current, ...body });
      const row: Record<string, unknown> = {
        price_increase_alerts: merged.priceIncreaseAlerts,
        usage_decline_alerts: merged.usageDeclineAlerts,
        unused_alerts: merged.unusedAlerts,
        renewal_reminders: merged.renewalReminders,
        savings_alerts: merged.savingsAlerts,
        monthly_report: merged.monthlyReport,
        renewal_reminder_days: merged.renewalReminderDays,
        minimum_alert_amount: merged.minimumAlertAmount,
        updated_at: new Date().toISOString(),
      };
      const { data: existing } = await db.from("notification_preferences").select("id").eq("user_id", userId).maybeSingle();
      const { error } = existing
        ? await db.from("notification_preferences").update(row).eq("user_id", userId)
        : await db.from("notification_preferences").insert({ id: crypto.randomUUID(), user_id: userId, ...row });
      if (error) {
        console.error("[Intelligence] Failed to save smart notification preferences:", error.code || error.message);
        return json({ error: isMissingSchema(error) ? "Smart notifications are not available yet" : "Failed to save preferences" }, { status: isMissingSchema(error) ? 503 : 500 });
      }
      return json(merged);
    }
  }

  // ---------------- Family privacy ----------------
  if (pathname === "/account/family-privacy") {
    if (method === "GET") {
      const { data } = await db.from("family_member_privacy").select("share_subscriptions,share_usage").eq("user_id", userId).maybeSingle();
      return json({ shareSubscriptions: data?.share_subscriptions ?? true, shareUsage: data?.share_usage ?? true });
    }
    if (method === "PATCH") {
      const body = await req.json().catch(() => ({}));
      const row = {
        user_id: userId,
        share_subscriptions: body?.shareSubscriptions !== false,
        share_usage: body?.shareUsage !== false,
        updated_at: new Date().toISOString(),
      };
      const { error } = await db.from("family_member_privacy").upsert(row, { onConflict: "user_id" });
      if (error) return json({ error: isMissingSchema(error) ? "Privacy settings are not available yet" : "Failed to save" }, { status: isMissingSchema(error) ? 503 : 500 });
      return json({ shareSubscriptions: row.share_subscriptions, shareUsage: row.share_usage });
    }
  }

  // ---------------- Family intelligence ----------------
  if (pathname === "/intelligence/family" && method === "GET") {
    const familyGroupId = url.searchParams.get("familyGroupId") || "";
    if (!familyGroupId) return json({ error: "familyGroupId is required" }, { status: 400 });

    const [{ data: group }, { data: memberRows, error: membersError }] = await Promise.all([
      db.from("family_groups").select("id,name,owner_id").eq("id", familyGroupId).maybeSingle(),
      db.from("family_group_members").select("user_id,role,email").eq("family_group_id", familyGroupId),
    ]);
    if (!group || membersError) return json({ error: "Family group not found" }, { status: 404 });
    const members = new Map<string, { userId: string; role: "owner" | "member"; email: string | null }>();
    members.set(String(group.owner_id), { userId: String(group.owner_id), role: "owner", email: null });
    for (const row of memberRows || []) {
      const id = String(row.user_id);
      if (!members.has(id)) members.set(id, { userId: id, role: row.role === "owner" ? "owner" : "member", email: row.email ?? null });
      else if (row.email) members.get(id)!.email = row.email;
    }
    if (!members.has(userId)) return json({ error: "You are not a member of this family group" }, { status: 403 });

    const memberIds = [...members.keys()];
    for (const member of members.values()) {
      if (!member.email) member.email = await ctx.getUserEmail(member.userId);
    }
    const today = dateKey(new Date(), ctx.timeZone);
    const flags = { schemaReady: true };
    const subscriptions = await safeRows(
      db.from("subscriptions")
        .select("*")
        .in("user_id", memberIds)
        .is("deleted_at", null),
      "family subscriptions",
      flags,
    );
    const subIds = subscriptions.map((sub: any) => sub.id);
    const [shared, usageRows, privacyRows] = await Promise.all([
      safeRows(db.from("shared_subscriptions").select("subscription_id,shared_with_user_id").eq("family_group_id", familyGroupId), "shared subscriptions", flags),
      subIds.length
        ? safeRows(db.from("subscription_usage_daily").select("subscription_id,user_id,usage_date,active_seconds,idle_seconds,background_seconds,sessions,manual_sessions").in("subscription_id", subIds).gte("usage_date", shiftDateKey(today, -60)), "family usage", flags)
        : Promise.resolve([]),
      safeRows(db.from("family_member_privacy").select("user_id,share_subscriptions,share_usage").in("user_id", memberIds), "family privacy", flags),
    ]);

    const labelFor = (member: { email: string | null; role: string }, index: number) =>
      member.email ? member.email.split("@")[0] : member.role === "owner" ? "Family owner" : `Member ${index + 1}`;
    const intelligence = buildFamilyIntelligence({
      members: [...members.values()].map((member, index) => ({ userId: member.userId, label: member.userId === userId ? "You" : labelFor(member, index), role: member.role })),
      subscriptions,
      shared: shared.map((row: any) => ({ subscriptionId: String(row.subscription_id), sharedWithUserId: row.shared_with_user_id ? String(row.shared_with_user_id) : null })),
      usageRows,
      privacy: new Map(privacyRows.map((row: any) => [String(row.user_id), { shareSubscriptions: row.share_subscriptions !== false, shareUsage: row.share_usage !== false }])),
      viewerUserId: userId,
      now: new Date(),
      timeZone: ctx.timeZone,
    });
    return json({ ...intelligence, groupName: group.name, isOwner: String(group.owner_id) === userId, schemaReady: flags.schemaReady });
  }

  return null;
}
