import { createClient } from "@supabase/supabase-js";
import { GoogleGenAI } from "npm:@google/genai@3.3.0";
import {
  getZonedDateParts,
  getZonedDateString,
  getZonedLocalDateTime,
  getZonedMonthKey,
  getZonedMonthBounds,
  isValidTimeZone,
} from "../../../shared/month-boundary.ts";
import { getAdvancedRenewalDateKey, getZonedDateKey, renewalKeyOnOrAfter } from "../../../shared/renewal-date.js";
import { handleAffiliateApiRequest, resolveCheckoutReferral } from "./affiliate.ts";
import { isAdminRequest } from "./admin-auth.ts";
import { getStripePlanPriceIds, resolveStripeCheckoutPrice } from "./stripe-price.ts";
import { billingCycleForPriceId } from "../../../shared/intelligence/plan-value.ts";
import {
  checkoutCompletionError,
  getStripeResourceId,
  validateCheckoutSession,
  validateCheckoutSessionOwner,
} from "./checkout-session-validation.ts";
import {
  isStripeCustomerCurrencyConflict,
  resolveStripeCustomerCurrencyTransition,
} from "./stripe-currency-transition.ts";
import {
  persistNotificationUnsubscribe,
  resolveUnsubscribePreference,
  shouldSendRenewalReminder,
} from "./notification-preferences.ts";
import {
  createExtensionSessionToken,
  isExtensionSessionToken,
  verifyExtensionSessionToken,
} from "./extension-session.ts";
import { createEmailUnsubscribeDetails } from "../../../shared/unsubscribe-token.js";
import { generateGeminiRecommendations, GEMINI_RECOMMENDATION_MODEL } from "../../../server/gemini-recommendations.js";
import { getPlanType, handleIntelligenceRequest, loadPortfolio } from "./intelligence.ts";
import { handleFeedbackRequest } from "./feedback.ts";
import { handleResearchRequest } from "./research.ts";
import { handleMarketingRequest, INTEGRATIONS as MARKETING_INTEGRATIONS, isMarketingAdmin, parseAdminIds } from "./marketing.ts";
import { geminiUsage } from "./marketing-reports.ts";
import { canJudgeLowUse, hasReliableNonUseEvidence } from "../../../shared/intelligence/index.ts";
import { extractVerifiedBearerUserId } from "./auth.ts";
import { openGmailToken, sealGmailToken } from "./gmail-token-store.ts";
import { isReelVoice } from "./marketing-reels.ts";
import { DEFAULT_GEMINI_FALLBACK_MODEL, withGeminiFallback } from "./gemini-fallback.ts";
import { tavilySearch, webResearch } from "./tavily.ts";
import { DEFAULT_GROQ_FALLBACK_MODEL, DEFAULT_GROQ_MODEL, DEFAULT_GROQ_TTS_MODEL, GROQ_VOICES, groqGenerate, groqInteractions, groqSpeak, groqVoiceFor } from "./groq.ts";

// A marketing AI call that takes longer is given up (the run then reports it as
// failed), so one slow answer cannot push a job past Supabase's time limit.
const GEMINI_CALL_TIMEOUT_MS = 40_000;

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} s.`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve?: (handler: (req: Request) => Promise<Response>) => void;
  readFile?: (path: string | URL) => Promise<Uint8Array>;
} | undefined;
const runtimeDeno = typeof globalThis !== "undefined" ? (globalThis as any).Deno : undefined;
const SUPABASE_URL = runtimeDeno?.env?.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = runtimeDeno?.env?.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const SUPABASE_ANON_KEY = runtimeDeno?.env?.get("SUPABASE_ANON_KEY") ?? "";
const GEMINI_API_KEY = runtimeDeno?.env?.get("GEMINI_API_KEY")?.trim() ?? "";
// Optional: overrides the Gemini model without a code change (Supabase secret GEMINI_MODEL).
const GEMINI_MODEL = runtimeDeno?.env?.get("GEMINI_MODEL")?.trim() || GEMINI_RECOMMENDATION_MODEL;
// Optional: the model for answers with Google Search (new SEO pages, AI visibility check).
const GEMINI_SEARCH_MODEL = runtimeDeno?.env?.get("GEMINI_SEARCH_MODEL")?.trim() || GEMINI_MODEL;
// Optional: Groq (free plan) writes the texts: marketing and the app's AI advice. Gemini stays
// for Google Search answers, reel voice-overs and watching videos. AI_TEXT_PROVIDER=gemini
// keeps Gemini for texts even with a Groq key.
const GROQ_API_KEY = runtimeDeno?.env?.get("GROQ_API_KEY")?.trim() ?? "";
const GROQ_MODEL = runtimeDeno?.env?.get("GROQ_MODEL")?.trim() || DEFAULT_GROQ_MODEL;
const GROQ_FALLBACK_MODEL = runtimeDeno?.env?.get("GROQ_FALLBACK_MODEL")?.trim() || DEFAULT_GROQ_FALLBACK_MODEL;
const USE_GROQ = Boolean(GROQ_API_KEY) && runtimeDeno?.env?.get("AI_TEXT_PROVIDER")?.trim().toLowerCase() !== "gemini";
const AI_TEXT_READY = USE_GROQ || Boolean(GEMINI_API_KEY);
// Optional: Tavily searches the web for research (free plan), and Groq writes from the results.
const TAVILY_API_KEY = runtimeDeno?.env?.get("TAVILY_API_KEY")?.trim() ?? "";
const GROQ_TTS_MODEL = runtimeDeno?.env?.get("GROQ_TTS_MODEL")?.trim() || DEFAULT_GROQ_TTS_MODEL;
const GROQ_TTS_VOICE_SETTING = runtimeDeno?.env?.get("GROQ_TTS_VOICE")?.trim().toLowerCase() ?? "";
const GROQ_TTS_VOICE = (GROQ_VOICES as readonly string[]).includes(GROQ_TTS_VOICE_SETTING) ? GROQ_TTS_VOICE_SETTING : GROQ_VOICES[0];
// Optional: the model asked when the main one is overloaded or out of quota ("off" turns it off).
const GEMINI_FALLBACK_MODEL = runtimeDeno?.env?.get("GEMINI_FALLBACK_MODEL")?.trim() || DEFAULT_GEMINI_FALLBACK_MODEL;
// Optional: the speech model and voice for reel voice-overs.
const GEMINI_TTS_MODEL = runtimeDeno?.env?.get("GEMINI_TTS_MODEL")?.trim() || "gemini-3.1-flash-tts-preview";
const GEMINI_TTS_VOICE = runtimeDeno?.env?.get("GEMINI_TTS_VOICE")?.trim() || "Kore";
// Key that encrypts Gmail OAuth tokens in public.users (32 bytes, base64). Falls back to the
// marketing token key; without either, tokens are stored as before (plain).
const GMAIL_TOKEN_KEY = runtimeDeno?.env?.get("GMAIL_TOKEN_KEY")?.trim() || runtimeDeno?.env?.get("MARKETING_TOKEN_KEY")?.trim() || null;

// Google OAuth credentials
const GOOGLE_CLIENT_ID = (runtimeDeno?.env?.get("GOOGLE_CLIENT_ID") || runtimeDeno?.env?.get("GOOGLE_OAUTH_CLIENT_ID") || "").trim();
const GOOGLE_OAUTH_CLIENT_ID = (runtimeDeno?.env?.get("GOOGLE_OAUTH_CLIENT_ID") || "").trim();
const GOOGLE_CLIENT_SECRET = (runtimeDeno?.env?.get("GOOGLE_CLIENT_SECRET") || runtimeDeno?.env?.get("GOOGLE_OAUTH_CLIENT_SECRET") || "").trim();
const GOOGLE_REDIRECT_URI = (runtimeDeno?.env?.get("GOOGLE_REDIRECT_URI") || runtimeDeno?.env?.get("GOOGLE_OAUTH_REDIRECT_URI") || "https://subveris.com/auth/callback").trim();

// Client for auth verification
let supabaseAuth: any = null;
if (SUPABASE_URL && SUPABASE_ANON_KEY) {
  supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
}

// Client for database operations (service role bypasses RLS)
let supabase: any = null;
if (SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY) {
  supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });
}

const ALLOWED_ORIGINS = [
  "https://subveris.com",
  "https://subveris.com",
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:3000",
];

const LOCAL_ORIGIN_PATTERN = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i;
const CSRF_SESSION_TTL_MS = 30 * 60 * 1000;
const csrfSessions = new Map<string, { userId: string | null; csrfToken: string; createdAt: number }>();
// Extension sessions are signed, not stored, so any instance can verify them.
// Without a configured secret (local tests) a per-instance key is used, which
// behaves like the old in-memory sessions.
const EXTENSION_SESSION_SECRET =
  runtimeDeno?.env?.get("EXTENSION_SESSION_SECRET") || SUPABASE_SERVICE_ROLE_KEY || crypto.randomUUID();

function createCsrfSession(userId: string | null): { sessionId: string; csrfToken: string } {
  const sessionId = crypto.randomUUID();
  const csrfToken = crypto.randomUUID();
  csrfSessions.set(sessionId, { userId, csrfToken, createdAt: Date.now() });
  return { sessionId, csrfToken };
}

async function resolveExtensionSessionUserId(sessionToken: string | null): Promise<string | null> {
  const claims = await verifyExtensionSessionToken(EXTENSION_SESSION_SECRET, sessionToken);
  return claims?.userId ?? null;
}

function validateCsrfSession(req: Request, userId: string | null): boolean {
  // Bearer tokens are not attached automatically by browsers, so cross-site
  // requests cannot forge the authenticated mutation. Do not depend on the
  // instance-local CSRF map for these requests in the Edge Function runtime.
  if (req.headers.get("authorization")?.startsWith("Bearer ")) {
    return true;
  }

  const sessionId = req.headers.get("x-session-id");
  const csrfToken = req.headers.get("x-csrf-token");
  if (!sessionId || !csrfToken) return false;

  const session = csrfSessions.get(sessionId);
  if (!session || Date.now() - session.createdAt > CSRF_SESSION_TTL_MS) {
    csrfSessions.delete(sessionId);
    return false;
  }

  if (userId && session.userId && session.userId !== userId) {
    return false;
  }

  if (session.userId !== userId && !session.userId && userId) {
    const updated = { ...session, userId, createdAt: Date.now() };
    csrfSessions.set(sessionId, updated);
  }

  return session.csrfToken === csrfToken;
}

function chooseCorsOrigin(origin: string | null | undefined): string {
  if (!origin) return ALLOWED_ORIGINS[0];
  const trimmed = String(origin).trim();
  if (!trimmed) return ALLOWED_ORIGINS[0];
  if (ALLOWED_ORIGINS.includes(trimmed) || LOCAL_ORIGIN_PATTERN.test(trimmed)) return trimmed;
  return ALLOWED_ORIGINS[0];
}

function buildCorsHeaders(origin: string | null | undefined): Record<string, string> {
  const allowedOrigin = chooseCorsOrigin(origin);
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,X-Session-Id,X-CSRF-Token",
    "Access-Control-Expose-Headers": "x-total-count",
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}

const EXCHANGE_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  CAD: 1.35,
  AUD: 1.52,
  JPY: 152.0,
  CHF: 0.88,
  SEK: 10.85,
  NOK: 10.75,
  DKK: 6.95,
  PLN: 4.05,
  CZK: 23.5,
  HUF: 365.0,
  BRL: 5.25,
  MXN: 18.5,
  ARS: 950.0,
  TRY: 34.0,
  ZAR: 18.5,
  INR: 84.0,
  CNY: 7.25,
  KRW: 1350.0,
  SGD: 1.35,
  HKD: 7.8,
  NZD: 1.65,
};

function getExchangeRate(currency: string | undefined) {
  return EXCHANGE_RATES[(currency || "USD").trim().toUpperCase()] ?? 1;
}

function convertToUSD(amount: number, currency: string | undefined) {
  return amount / getExchangeRate(currency);
}

// Validate subscription data input
function validateSubscription(data: any): string[] {
  const errors: string[] = [];
  if (data.name && (typeof data.name !== 'string' || data.name.trim().length === 0 || data.name.length > 255)) {
    errors.push('Invalid name');
  }
  if (data.amount !== undefined) {
    const amount = Number(data.amount);
    if (isNaN(amount) || amount < 0 || amount > 99999) {
      errors.push('Invalid amount');
    }
  }
  if (data.currency && (typeof data.currency !== 'string' || data.currency.length !== 3 || !/^[A-Z]{3}$/.test(data.currency))) {
    errors.push('Invalid currency');
  }
  if (data.frequency && !['monthly', 'yearly', 'weekly', 'quarterly'].includes(data.frequency)) {
    errors.push('Invalid frequency');
  }
  if (data.category && (typeof data.category !== 'string' || data.category.length > 50)) {
    errors.push('Invalid category');
  }
  if (data.status && !['active', 'unused', 'to-cancel', 'canceled', 'deleted', 'cancelling'].includes(data.status)) {
    errors.push('Invalid status');
  }
  return errors;
}

function normalizeBillingCycle(value: unknown): "monthly" | "yearly" | null {
  const normalizedValue = String(value ?? "").trim().toLowerCase();
  if (!normalizedValue) return null;
  if (["yearly", "annual", "annually", "yr", "per year"].includes(normalizedValue)) return "yearly";
  if (["monthly", "month", "mo", "per month"].includes(normalizedValue)) return "monthly";
  return null;
}

function normalizeRenewalDate(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  const input = String(value).trim();
  if (!input) return null;

  const parsedDate = new Date(input);
  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.toISOString();
  }

  return input;
}

function calculateMonthlyCost(amount: number, frequency: string | undefined, billingCycle?: string | null) {
  const normalizedBillingCycle = normalizeBillingCycle(billingCycle);
  const normalizedFrequency = (frequency || "monthly").toLowerCase();
  if (normalizedBillingCycle === "yearly" || normalizedFrequency === "yearly") return amount / 12;
  if (normalizedFrequency === "quarterly") return amount / 3;
  if (normalizedFrequency === "weekly") return amount * 4;
  return amount;
}

function addCorsHeaders(response: Response, origin?: string | null): Response {
  const newHeaders = new Headers(response.headers);
  Object.entries(buildCorsHeaders(origin ?? null)).forEach(([key, value]) => {
    newHeaders.set(key, value);
  });
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders,
  });
}

function jsonResponse(body: unknown, initOrOrigin?: ResponseInit | string | null, maybeInit?: ResponseInit): Response {
  // Handle overloaded signature for backwards compatibility
  let actualOrigin: string | null = null;
  let actualInit: ResponseInit = {};
  
  if (typeof initOrOrigin === 'string' || initOrOrigin === null) {
    actualOrigin = initOrOrigin as string | null;
    actualInit = maybeInit || {};
  } else if (typeof initOrOrigin === 'object' && initOrOrigin !== null) {
    actualInit = initOrOrigin;
  }
  
    const headers = {
    "Content-Type": "application/json",
    ...buildCorsHeaders(actualOrigin),
    ...actualInit.headers,
  };
  return new Response(JSON.stringify(body), {
    headers,
    ...actualInit,
  });
}

function generateId() {
  return crypto.randomUUID();
}

function normalizeDomain(input: string | null | undefined): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return null;
  return trimmed.replace(/^https?:\/\//i, "").replace(/^www\./i, "").split("/")[0].replace(/:\d+$/, "");
}

function isPublicHttpUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname.endsWith(".local")) return null;
    if (/^(10|127)\./.test(hostname) || /^192\.168\./.test(hostname) || /^172\.(1[6-9]|2\d|3[0-1])\./.test(hostname)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function extractPublicLinks(html: string, pageUrl: URL) {
  const links: Array<{ url: string; label: string; score: number }> = [];
  const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const keywordPattern = /(cancel|billing|account|membership|subscription|manage|plan|renew|help|support)/i;
  let match: RegExpExecArray | null;
  while ((match = anchorPattern.exec(html)) && links.length < 100) {
    const label = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
    const rawHref = match[1].trim();
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("javascript:")) continue;
    try {
      const url = new URL(rawHref, pageUrl);
      if (url.hostname !== pageUrl.hostname || !isPublicHttpUrl(url.toString())) continue;
      const haystack = `${url.pathname} ${url.search} ${label}`;
      if (!keywordPattern.test(haystack)) continue;
      const score = /(cancel|billing|subscription|membership)/i.test(haystack) ? 3 : /(account|manage|plan)/i.test(haystack) ? 2 : 1;
      if (!links.some((item) => item.url === url.toString())) links.push({ url: url.toString(), label: label || url.pathname, score });
    } catch {
      // Ignore malformed or external links.
    }
  }
  return links.sort((left, right) => right.score - left.score).slice(0, 12);
}

async function scanProviderWebsite(websiteUrl: string) {
  const startUrl = isPublicHttpUrl(websiteUrl);
  if (!startUrl) throw new Error("Provider website must be a public HTTP or HTTPS URL.");

  const maxPages = 25;
  const pages = [startUrl.toString()];
  const visited = new Set<string>();
  const candidates: Array<{ url: string; label: string; score: number; sourcePage: string; pageTitle: string }> = [];
  while (pages.length && visited.size < maxPages) {
    const page = pages.shift()!;
    if (visited.has(page)) continue;
    visited.add(page);
    const response = await fetch(page, {
      headers: { "User-Agent": "Subveris-Cancellation-Guide/1.0" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) continue;
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) continue;
    const html = (await response.text()).slice(0, 750_000);
    const pageTitle = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || "Provider page")
      .replace(/\s+/g, " ").trim().slice(0, 160);
    const links = extractPublicLinks(html, new URL(page)).map((link) => ({ ...link, sourcePage: page, pageTitle }));
    candidates.push(...links);
    links.filter((link) => link.score >= 2).slice(0, 3).forEach((link) => {
      if (!visited.has(link.url) && pages.length < 30) pages.push(link.url);
    });
  }
  const unique = candidates.filter((item, index, all) => all.findIndex((candidate) => candidate.url === item.url) === index);
  const ranked = unique.slice(0, 12);
  const guideSteps = [
    { title: `Open ${startUrl.hostname}`, description: `Start at the official ${startUrl.hostname} website and sign in to the account that owns ${startUrl.hostname}.` },
    ...(ranked.length > 0
      ? [{ title: `Open ${ranked[0].label || "the provider account page"}`, description: `Subveris found this likely account or billing route on the provider site: ${ranked[0].pageTitle}.` }]
      : [{ title: "Find account or billing settings", description: "Look for Account, Billing, Membership, Subscription, Manage plan, or Help on the provider website." }]),
    { title: "Complete the provider's cancellation steps", description: "Follow the provider's own prompts until it shows a confirmation or an end date. Subveris cannot inspect or submit private account forms." },
    { title: "Save the confirmation", description: "Keep the provider confirmation email or final status screen, then return to Subveris and mark the subscription as cancelled." },
  ];
  return { startUrl: startUrl.toString(), scannedPages: [...visited], candidates: ranked, guideSteps };
}

function toIsoDateString(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

function getBillingMonth(value: Date, timeZone = "UTC"): string {
  return getZonedMonthKey(value, timeZone);
}

function getLocalMonthRange(now: Date, timeZone?: string) {
  if (timeZone && isValidTimeZone(timeZone)) {
    const { year, month, day } = getZonedDateParts(now, timeZone);
    const monthStart = getZonedLocalDateTime(year, month - 1, 1, timeZone);
    const nextMonthStart = getZonedLocalDateTime(year, month, 1, timeZone);
    const today = getZonedLocalDateTime(year, month - 1, day, timeZone);
    return { monthStart, monthEnd: new Date(nextMonthStart.getTime() - 1), today };
  }

  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return { monthStart, monthEnd, today };
}

function getRequestTimeZone(url: URL): string | undefined {
  const timeZone = url.searchParams.get("timeZone");
  return isValidTimeZone(timeZone) ? timeZone : undefined;
}

async function sendZeroUsageAlertEmail(userId: string, domain: string): Promise<void> {
  try {
    if (!supabase) {
      console.warn("[Extension Sync] Cannot send zero-usage email because Supabase client is unavailable.");
      return;
    }

    let recipientEmail: string | null = null;
    const { data: authUserData, error: authUserError } = await supabase.auth.admin.getUserById(userId);
    if (!authUserError && authUserData?.user?.email) {
      recipientEmail = authUserData.user.email;
    }

    if (!recipientEmail) {
      const { data: familyMember, error: familyMemberError } = await supabase
        .from("family_group_members")
        .select("family_group_id")
        .eq("user_id", userId)
        .maybeSingle();

      if (!familyMemberError && familyMember?.family_group_id) {
        const { data: familyGroup } = await supabase
          .from("family_groups")
          .select("created_by")
          .eq("id", familyMember.family_group_id)
          .maybeSingle();

        if (familyGroup?.created_by) {
          const { data: ownerUserData } = await supabase.auth.admin.getUserById(familyGroup.created_by);
          recipientEmail = ownerUserData?.user?.email || recipientEmail;
        }
      }
    }

    if (!recipientEmail) {
      console.warn(`[Extension Sync] No recipient email found for zero-usage alert for user ${userId}.`);
      return;
    }

    const RESEND_API_KEY = Deno?.env?.get("RESEND_API_KEY")?.trim();
    const SENDGRID_API_KEY = Deno?.env?.get("SENDGRID_API_KEY")?.trim();
    const subject = `Unused subscription detected for ${domain}`;
    const html = `
      <h2>Unused subscription alert</h2>
      <p>We noticed that your subscription for <strong>${domain}</strong> has not been used recently. This may be wasting money.</p>
      <p>Please review the subscription and cancel it if you no longer need it.</p>
    `;

    if (RESEND_API_KEY) {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "noreply@subveris.com",
          to: recipientEmail,
          subject,
          html,
        }),
      });
      return;
    }

    if (SENDGRID_API_KEY) {
      await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${SENDGRID_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: recipientEmail }], subject }],
          from: { email: "noreply@subveris.com" },
          content: [{ type: "text/html", value: html }],
        }),
      });
      return;
    }

    console.log(`[Extension Sync] Zero-usage alert email hook invoked for ${recipientEmail}.`);
  } catch (error) {
    console.error("[Extension Sync] Failed to send zero-usage alert email:", error);
  }
}

async function sendCancellationNoticeEmail(userEmail: string, subscriptionDetails: Record<string, any> | null | undefined): Promise<void> {
  try {
    const subscriptionName = String(subscriptionDetails?.name || subscriptionDetails?.companyName || "Subscription");
    const companyName = String(subscriptionDetails?.companyName || subscriptionDetails?.name || "Adobe");
    const policyNumber = String(subscriptionDetails?.policyNumber || subscriptionDetails?.contractId || subscriptionDetails?.id || "TBD");
    const customerName = String(subscriptionDetails?.customerName || subscriptionDetails?.userName || "Customer");
    const subject = `Official cancellation notice for ${subscriptionName}`;
    const html = `
      <h2>Official Cancellation Notice</h2>
      <p>This letter serves as formal notice to cancel the subscription for <strong>${subscriptionName}</strong>.</p>
      <p><strong>Customer:</strong> ${customerName}</p>
      <p><strong>Company:</strong> ${companyName}</p>
      <p><strong>Policy / Contract ID:</strong> ${policyNumber}</p>
      <p>Please treat this as an official request to end the recurring service agreement and confirm receipt.</p>
      <p>Regards,<br />Subveris Automation</p>
    `;

    const recipients = Array.from(new Set([userEmail, "support@subveris.com"].filter(Boolean))) as string[];
    const RESEND_API_KEY = Deno?.env?.get("RESEND_API_KEY")?.trim();
    const SENDGRID_API_KEY = Deno?.env?.get("SENDGRID_API_KEY")?.trim();

    if (RESEND_API_KEY) {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "noreply@subveris.com",
          to: recipients,
          subject,
          html,
        }),
      });
      return;
    }

    if (SENDGRID_API_KEY) {
      await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${SENDGRID_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{ to: recipients.map((email) => ({ email })), subject }],
          from: { email: "noreply@subveris.com" },
          content: [{ type: "text/html", value: html }],
        }),
      });
      return;
    }

    console.log(`[Cancel] Simulated cancellation notice email sent to support@subveris.com for ${subscriptionName}.`);
  } catch (error) {
    console.error("[Cancel] Failed to send cancellation notice email:", error);
  }
}

async function sendFamilyInvitationEmail(recipientEmail: string, groupName: string): Promise<void> {
  const subject = `You have been invited to join ${groupName} on Subveris`;
  const html = `
    <h2>Family invitation</h2>
    <p>You have been invited to join <strong>${groupName}</strong> on Subveris.</p>
    <p>Sign in to Subveris to review and accept or decline this invitation. You will not be added to the family group until you accept it.</p>
    <p><a href="https://subveris.com/family-sharing">Review invitation</a></p>
  `;
  const RESEND_API_KEY = Deno?.env?.get("RESEND_API_KEY")?.trim();
  const SENDGRID_API_KEY = Deno?.env?.get("SENDGRID_API_KEY")?.trim();

  if (RESEND_API_KEY) {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "noreply@subveris.com", to: [recipientEmail], subject, html }),
    });
    return;
  }

  if (SENDGRID_API_KEY) {
    await fetch("https://api.sendgrid.com/v3/mail/send", {
      method: "POST",
      headers: { Authorization: `Bearer ${SENDGRID_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: recipientEmail }], subject }],
        from: { email: "noreply@subveris.com" },
        content: [{ type: "text/html", value: html }],
      }),
    });
  }
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  try {
    return JSON.stringify(error);
  } catch {
    return "Unknown error";
  }
}

async function extractUserId(req: Request): Promise<string | null> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    const extensionSessionToken = req.headers.get("x-extension-session-token");
    if (extensionSessionToken) {
      return await resolveExtensionSessionUserId(extensionSessionToken);
    }
    return null;
  }

  const token = authHeader.slice(7);

  if (isExtensionSessionToken(token)) {
    // A signed extension session never falls through to Supabase JWT checks.
    return await resolveExtensionSessionUserId(token);
  }

  if (!supabaseAuth) return null;
  return extractVerifiedBearerUserId(req, supabaseAuth);
}

export function normalizeSubscriptionDate(sub: any): string | null {
  const date = (
    sub.nextBillingDate ||
    sub.next_billing_at ||
    sub.next_billing_date ||
    sub.next_billing ||
    null
  );
  const dateStr = date instanceof Date ? date.toISOString() : (typeof date === 'string' ? date : null);
    return dateStr && dateStr.trim() !== '' ? dateStr.split("T")[0] : null;
}

function normalizeSubscriptionStatus(status: any): string {
  return String(status || '').trim().toLowerCase();
}

function isSubscriptionDeleted(sub: any): boolean {
  return normalizeSubscriptionStatus(sub.status) === 'deleted' || Boolean(sub.deleted_at || sub.deletedAt);
}

function isSubscriptionCanceled(sub: any): boolean {
  return normalizeSubscriptionStatus(sub.status) === 'canceled';
}

function isPendingDetectedSubscription(sub: any): boolean {
  return sub?.is_detected === true || sub?.isDetected === true || sub?.is_detected === "true" || sub?.isDetected === "true";
}

function isSubscriptionVisible(sub: any): boolean {
  if (isSubscriptionDeleted(sub) || isSubscriptionCanceled(sub)) return false;
  if (isPendingDetectedSubscription(sub)) return false;
  const status = normalizeSubscriptionStatus(sub.status);
  return status === 'active' || status === 'unused' || status === 'to-cancel';
}

function getSubscriptionDateKey(value: string | Date | null | undefined, timeZone: string): string | null {
  if (!value) return null;
  const dateOnlyMatch = String(value).match(/^(\d{4}-\d{2}-\d{2})/);
  if (dateOnlyMatch) return dateOnlyMatch[1];
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : getZonedDateString(parsed, timeZone);
}

function isSubscriptionBilledInCurrentMonth(
  sub: any,
  now: Date,
  renewalDate?: Date,
  timeZone = "UTC",
): boolean {
  const monthKey = getZonedMonthKey(now, timeZone);
  const todayKey = getZonedDateString(now, timeZone);
  const renewalDayKey = getSubscriptionDateKey(normalizeSubscriptionDate(sub) || renewalDate, timeZone);
  if (!renewalDayKey) return false;

  const monthStartKey = `${monthKey}-01`;
  const monthParts = getZonedDateParts(now, timeZone);
  const nextMonthKey = getZonedMonthKey(getZonedLocalDateTime(monthParts.year, monthParts.month, 1, timeZone), timeZone);
  const nextMonthStartKey = `${nextMonthKey}-01`;
  const billingMonth = getSubscriptionBillingMonth(sub);

  if (billingMonth === monthKey) {
    return renewalDayKey <= todayKey || renewalDayKey >= nextMonthStartKey;
  }
    return renewalDayKey >= monthStartKey && renewalDayKey < nextMonthStartKey && renewalDayKey <= todayKey.split("T")[0];
}

function calculateTotalMonthlySpending(
  subscriptions: any[],
  monthStart: Date,
  monthEnd: Date,
  now: Date,
  timeZone = "UTC",
): number {
  const renewalRelevantSubs = subscriptions.filter((sub: any) => {
    const status = normalizeSubscriptionStatus(sub.status);
    return (
      status === 'active' ||
      status === 'unused' ||
      status === 'to-cancel'
    );
  });

  return renewalRelevantSubs.reduce((sum: number, sub: any) => {
    const renewalDateStr = normalizeSubscriptionDate(sub);
    if (!renewalDateStr) return sum;

    if (!isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, true, undefined, timeZone)) {
      return sum;
    }

    const monthlyAmount = calculateMonthlyCost(Number(sub.amount) || 0, sub.frequency);
    return sum + convertToUSD(monthlyAmount, sub.currency);
  }, 0);
}

function formatBillingMonth(date: Date, timeZone = "UTC"): string {
  return getZonedMonthKey(date, timeZone);
}

function formatDateLocal(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getSubscriptionBillingMonth(sub: any): string | null {
  const billingMonth = sub?.billing_month || sub?.billingMonth || null;
  if (!billingMonth || typeof billingMonth !== 'string') return null;
  const match = billingMonth.match(/^(\d{4})-(\d{1,2})$/);
  if (!match) return null;
  return `${match[1]}-${String(match[2]).padStart(2, '0')}`;
}

export function getBillingMonthForRenewalUpdate(
  existingBillingMonth: string | null | undefined,
  currentBillingMonth: string,
  existingRenewal: Date | null,
  parsedNewDate: Date | null,
  today: Date | null,
  isAutoAdvance: boolean,
): string | null {
  if (!parsedNewDate || !today) return null;
  if (existingBillingMonth === currentBillingMonth) return currentBillingMonth;
  if (isAutoAdvance && existingRenewal && existingRenewal <= today && parsedNewDate > today) {
    return currentBillingMonth;
  }
  return parsedNewDate <= today ? currentBillingMonth : formatBillingMonth(parsedNewDate);
}

export function isSubscriptionBilledInMonth(
  sub: any,
  monthStart: Date,
  monthEnd: Date,
  now: Date,
  isCurrentMonth: boolean,
  renewalDate?: Date,
  timeZone = "UTC",
): boolean {
  const targetMonth = formatBillingMonth(monthStart, timeZone);
  const billingMonth = getSubscriptionBillingMonth(sub);
  const renewalDayKey = getSubscriptionDateKey(normalizeSubscriptionDate(sub) || renewalDate, timeZone);
  if (!renewalDayKey) return false;
  const monthStartKey = `${targetMonth}-01`;
  const monthParts = getZonedDateParts(monthStart, timeZone);
  const nextMonthKey = getZonedMonthKey(getZonedLocalDateTime(monthParts.year, monthParts.month, 1, timeZone), timeZone);
  const nextMonthStartKey = `${nextMonthKey}-01`;
  const todayKey = getZonedDateString(now, timeZone);
  const rawRenewalDate = sub.nextBillingDate || sub.next_billing_at || sub.next_billing_date || sub.next_billing || renewalDate;
  const renewalTimestamp = rawRenewalDate instanceof Date
    ? rawRenewalDate
    : typeof rawRenewalDate === 'string' && rawRenewalDate.includes('T')
      ? new Date(rawRenewalDate)
      : null;

  if (
    isCurrentMonth &&
    isSubscriptionDeleted(sub) &&
    renewalTimestamp &&
    !Number.isNaN(renewalTimestamp.getTime()) &&
    renewalTimestamp > now &&
    renewalDayKey === todayKey
  ) {
    return false;
  }

  if (billingMonth === targetMonth) {
    if (!isCurrentMonth) return true;
    return renewalDayKey <= todayKey || renewalDayKey >= nextMonthStartKey;
  }

  if (renewalDayKey < monthStartKey || renewalDayKey >= nextMonthStartKey) return false;
  return isCurrentMonth ? renewalDayKey <= todayKey : true;
}

export function isSubscriptionScheduledInMonth(
  sub: any,
  monthStart: Date,
  monthEnd: Date,
  now: Date,
  isCurrentMonth: boolean,
  renewalDate: Date,
  timeZone = "UTC",
): boolean {
  const renewalDayKey = getSubscriptionDateKey(normalizeSubscriptionDate(sub) || renewalDate, timeZone);
  if (!renewalDayKey) return false;
  const monthKey = formatBillingMonth(monthStart, timeZone);
  const monthStartKey = `${monthKey}-01`;
  const monthParts = getZonedDateParts(monthStart, timeZone);
  const nextMonthKey = getZonedMonthKey(getZonedLocalDateTime(monthParts.year, monthParts.month, 1, timeZone), timeZone);
  const nextMonthStartKey = `${nextMonthKey}-01`;
  const monthEndKey = `${monthKey}-${String(new Date(Date.UTC(monthParts.year, monthParts.month, 0)).getUTCDate()).padStart(2, "0")}`;
  if (renewalDayKey > monthEndKey) return false;

  const createdAt = sub.created_at || sub.createdAt;
  if (createdAt) {
    const createdDateKey = getSubscriptionDateKey(createdAt, timeZone);
    if (createdDateKey && createdDateKey >= nextMonthStartKey) return false;
  }

  if (isCurrentMonth && renewalDayKey > getZonedDateString(now, timeZone)) return false;

  const frequency = String(sub.frequency || 'monthly').toLowerCase();
  if (frequency === 'weekly') return true;
  if (frequency === 'monthly') return true;

  const [renewalYear, renewalMonthNumber] = renewalDayKey.slice(0, 7).split("-").map(Number);
  const renewalMonth = renewalYear * 12 + renewalMonthNumber - 1;
  const targetMonth = monthParts.year * 12 + monthParts.month - 1;
  const monthsSinceRenewal = targetMonth - renewalMonth;
  if (frequency === 'quarterly') return monthsSinceRenewal % 3 === 0;
  if (frequency === 'yearly' || frequency === 'annual') return monthsSinceRenewal % 12 === 0;
  return isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, isCurrentMonth, renewalDate, timeZone);
}

function getNestedFamilyGroup(m: any) {
  const nested = m?.family_groups;
  if (Array.isArray(nested)) {
    return nested[0];
  }
  return nested;
}

function parseSubscriptionDate(dateInput: string | Date): Date | null {
  if (!dateInput) return null;
  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (isNaN(parsed.getTime())) return null;
  return parsed;
}

function formatDateForReminder(date: Date): string {
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function formatSubscriptionReminderLine(sub: any): string {
  const amount = Number(sub.amount) || 0;
  const frequency = String(sub.frequency || "monthly").toLowerCase();
  const currency = String(sub.currency || "USD").toUpperCase();
  const amountText = `${amount.toFixed(2)} ${currency}`;
  const frequencyText = frequency === "yearly" ? "yearly" : frequency === "quarterly" ? "quarterly" : frequency === "weekly" ? "weekly" : "monthly";
  const renewalDate = normalizeSubscriptionDate(sub);
  const parsedDate = renewalDate ? toDateOnlyLocal(renewalDate) : null;
  const humanDate = parsedDate ? formatDateForReminder(parsedDate) : renewalDate || "unknown date";
  return `<li><strong>${String(sub.name || "Subscription").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</strong>: ${amountText} (${frequencyText}) - Renews on ${humanDate}</li>`;
}

/**
 * The date a subscription charges next, on or after today, following its own
 * billing schedule. The stored date may still be in the past when the owner
 * has not opened the app since it passed, so reminders must not rely on it.
 */
export function effectiveRenewalKey(sub: any, now = new Date(), timeZone = "UTC"): string | null {
  const stored = normalizeSubscriptionDate(sub);
  const storedKey = stored ? String(stored).match(/^(\d{4}-\d{2}-\d{2})/)?.[1] : null;
  if (!storedKey) return null;
  return renewalKeyOnOrAfter(storedKey, String(sub?.frequency || "monthly"), getZonedDateKey(now, timeZone));
}

// Named apart from the imported shouldSendRenewalReminder (email
// preferences): a local function with the same name used to hide it, so the
// preference check always failed and no reminder emails were sent.
export function isRenewalDueForReminder(sub: any, daysAhead = 5, now = new Date()): boolean {
  if (!sub || isPendingDetectedSubscription(sub) || sub.deleted_at || sub.deletedAt) return false;
  const status = normalizeSubscriptionStatus(sub.status);
  if (!(status === "active" || status === "unused" || status === "to-cancel")) return false;

  const renewalKey = effectiveRenewalKey(sub, now);
  if (!renewalKey) return false;
  const target = new Date(`${getZonedDateKey(now, "UTC")}T00:00:00Z`);
  target.setUTCDate(target.getUTCDate() + daysAhead);
  return renewalKey === target.toISOString().slice(0, 10);
}

async function loadAllSubscriptionsForRenewal(): Promise<any[]> {
  const { data, error } = await supabase
    .from("subscriptions")
    .select("*");

  if (error) {
    throw error;
  }

  return data || [];
}

async function buildRenewalReminderBatches(daysAhead = 5, now = new Date()) {
  const subscriptions = await loadAllSubscriptionsForRenewal();
  const batches: Record<string, any[]> = {};

  (subscriptions || []).forEach((sub: any) => {
    if (!isRenewalDueForReminder(sub, daysAhead, now)) return;
    const userId = sub.user_id;
    if (!userId) return;
    batches[userId] = batches[userId] || [];
    // Show the real upcoming charge date in the email, not a stale stored one.
    batches[userId].push({ ...sub, next_billing_at: effectiveRenewalKey(sub, now) || sub.next_billing_at });
  });

  return batches;
}

async function sendRenewalReminders(daysAhead = 5): Promise<{ success: boolean; sent: number; skipped: number; failures: { userId: string; email: string | null; error: string }[] }> {
  const batches = await buildRenewalReminderBatches(daysAhead);
  const failures: { userId: string; email: string | null; error: string }[] = [];
  let sent = 0;
  const userIds = Object.keys(batches);
  if (userIds.length === 0) {
    return { success: true, sent, skipped: 0, failures };
  }

  const { data: preferences, error: preferencesError } = await supabase
    .from("notification_preferences")
    .select("user_id,email_notifications")
    .in("user_id", userIds);
  if (preferencesError) {
    throw new Error(`Could not load renewal email preferences: ${preferencesError.message}`);
  }
  const preferenceByUserId = new Map<string, { user_id: string; email_notifications: boolean | null }>(
    (preferences ?? []).map((preference: { user_id: string; email_notifications: boolean | null }) => [
      preference.user_id,
      preference,
    ]),
  );

  for (const [userId, subs] of Object.entries(batches)) {
    if (!shouldSendRenewalReminder(preferenceByUserId.get(userId))) {
      continue;
    }

    const email = await getUserEmail(userId);
    if (!email) {
      failures.push({ userId, email: null, error: "Missing user email" });
      continue;
    }

    const result = await sendRenewalReminderEmail(userId, email, subs);
    if (result.success) {
      sent += 1;
    } else {
      failures.push({ userId, email, error: result.error || "Unknown email send failure" });
    }
  }

  return {
    success: failures.length === 0,
    sent,
    skipped: Object.keys(batches).length - sent,
    failures,
  };
}

export function toDateOnlyLocal(dateInput: string | Date): Date | null {
  if (!dateInput) return null;
  if (dateInput instanceof Date) {
    const d = new Date(dateInput);
    d.setHours(0, 0, 0, 0);
    return d;
  }

  // Parse only date-only strings (YYYY-MM-DD) as local dates to avoid UTC shifts
  const dateStr = String(dateInput).trim();
  
  // First try to extract YYYY-MM-DD from ISO datetime strings (e.g. 2026-05-31T00:00:00+00:00)
  const isoMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const mo = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const dt = new Date(y, mo, d);
    dt.setHours(0, 0, 0, 0);
    return dt;
  }
  
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number(match[1]);
  const mo = Number(match[2]) - 1;
  const d = Number(match[3]);
  const dt = new Date(y, mo, d);
  dt.setHours(0, 0, 0, 0);
  return dt;
}

export function toLocalDateTimeInOffset(dateInput: string | Date, offsetMinutes = 0): Date | null {
  if (!dateInput) return null;

  if (!(dateInput instanceof Date)) {
    // Try to parse as ISO datetime or date-only string and extract the date part
    const dateStr = String(dateInput).trim();
    
    // Extract date components from ISO string (e.g., "2026-05-31T00:00:00+00:00" → "2026-05-31")
    const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const y = Number(match[1]);
      const mo = Number(match[2]) - 1;
      const d = Number(match[3]);
      const dt = new Date(y, mo, d);
      dt.setHours(0, 0, 0, 0);
      return dt;
    }
    
    // Fallback: try parsing as full date
    const parsed = new Date(dateInput);
    if (!isNaN(parsed.getTime())) {
      const adjusted = new Date(parsed.getTime() - offsetMinutes * 60 * 1000);
      adjusted.setHours(0, 0, 0, 0);
      return adjusted;
    }
    
    return null;
  }

  const parsed = dateInput instanceof Date ? new Date(dateInput) : new Date(dateInput);
  if (isNaN(parsed.getTime())) return null;
  const adjustedMs = parsed.getTime() - offsetMinutes * 60 * 1000;
  return new Date(adjustedMs);
}

function getRequestOffsetMinutes(url: URL): number {
  const offsetParam = url.searchParams.get("offsetMinutes");
  if (!offsetParam) return 0;
  const offset = Number(offsetParam);
  return Number.isFinite(offset) ? offset : 0;
}

function getMonthlySpendingBuckets(now: Date, monthsBack = 6, timeZone?: string): Array<{ monthStart: Date; monthEnd: Date; monthLabel: string; isCurrentMonth: boolean }> {
  const buckets: Array<{ monthStart: Date; monthEnd: Date; monthLabel: string; isCurrentMonth: boolean }> = [];
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const currentParts = timeZone && isValidTimeZone(timeZone)
    ? getZonedDateParts(now, timeZone)
    : { year: now.getFullYear(), month: now.getMonth() + 1 };

  for (let i = monthsBack; i >= 0; i--) {
    const monthIndex = currentParts.month - 1 - i;
    const bucketYear = currentParts.year + Math.floor(monthIndex / 12);
    const normalizedMonthIndex = ((monthIndex % 12) + 12) % 12;
    const monthStart = timeZone && isValidTimeZone(timeZone)
      ? getZonedLocalDateTime(bucketYear, normalizedMonthIndex, 1, timeZone)
      : new Date(bucketYear, normalizedMonthIndex, 1);
    const nextMonthStart = timeZone && isValidTimeZone(timeZone)
      ? getZonedLocalDateTime(bucketYear, normalizedMonthIndex + 1, 1, timeZone)
      : new Date(bucketYear, normalizedMonthIndex + 1, 1);
    const monthEnd = new Date(nextMonthStart.getTime() - 1);
    buckets.push({
      monthStart,
      monthEnd,
      monthLabel: `${monthNames[normalizedMonthIndex]} ${bucketYear}`,
      isCurrentMonth: i === 0,
    });
  }

  return buckets;
}

function getRequestLocalNow(url: URL): Date {
  if (getRequestTimeZone(url)) {
    return new Date();
  }

  const localDate = url.searchParams.get("localDate");
  if (localDate) {
    const parsedLocalDate = toDateOnlyLocal(localDate);
    if (parsedLocalDate) {
      return parsedLocalDate;
    }
  }

  const offsetMinutes = getRequestOffsetMinutes(url);
  // `offsetMinutes` follows the browser API: UTC - local (minutes).
  // Convert to local time by subtracting the offset (i.e. UTC - offset = local).
  return new Date(Date.now() - offsetMinutes * 60 * 1000);
}

function isRenewalDateInCurrentMonth(date: Date, now = new Date()): boolean {
  const { monthStart, monthEnd } = getLocalMonthRange(now);
  return date >= monthStart && date <= monthEnd;
}

function isRenewalDateToday(date: Date, now = new Date()): boolean {
  const { today } = getLocalMonthRange(now);
  return date.getTime() === today.getTime();
}

/** An OAuth client from two Supabase secrets, or undefined while either is missing. */
function marketingClient(idName: string, secretName: string): { clientId: string; clientSecret: string } | undefined {
  const runtime = (globalThis as any).Deno;
  const clientId = runtime?.env?.get(idName)?.trim();
  const clientSecret = runtime?.env?.get(secretName)?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : undefined;
}

function getAdminApiKey(): string | null {
  return Deno?.env?.get("ADMIN_API_KEY")?.trim() ?? null;
}

function isDateInDaysFromNow(date: Date, days: number, now = new Date()): boolean {
  const today = toDateOnlyLocal(now);
  if (!today) return false;

  const target = new Date(today);
  target.setDate(target.getDate() + days);
  return date.getTime() === target.getTime();
}

async function getUserEmail(userId: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.admin.getUserById(userId);
    if (!error && data?.user?.email) {
      return data.user.email;
    }
  } catch (err) {
    console.warn("[Renewal] Failed to fetch user email from auth:", err);
  }

  try {
    const { data, error } = await supabase.from("users").select("email").eq("id", userId).single();
    if (!error && data?.email) {
      return data.email;
    }
  } catch (err) {
    console.warn("[Renewal] Failed to fetch user email from users table:", err);
  }

  return null;
}

async function sendRenewalReminderEmail(
  userId: string | null,
  to: string,
  subscriptions: any[],
): Promise<{ success: boolean; error?: string }> {
  const RESEND_API_KEY = Deno?.env?.get("RESEND_API_KEY")?.trim();
  const SENDGRID_API_KEY = Deno?.env?.get("SENDGRID_API_KEY")?.trim();
  const from = Deno?.env?.get("EMAIL_FROM")?.trim() || "noreply@subveris.com";
  let unsubscribe: Awaited<ReturnType<typeof createEmailUnsubscribeDetails>> | null = null;
  if (userId) {
    try {
      unsubscribe = await createEmailUnsubscribeDetails({
        userId,
        preference: "email_notifications",
        supabaseUrl: SUPABASE_URL,
        secret: Deno?.env?.get("UNSUBSCRIBE_TOKEN_SECRET") ?? "",
      });
    } catch (error) {
      console.error("[Renewal] Could not create unsubscribe link.", error);
      return { success: false, error: "Could not create email unsubscribe link." };
    }
  }
  const emailPayload = {
    subject: "Upcoming subscription renewal reminder",
    html: `
      <h2>Upcoming Subscription Renewals</h2>
      <p>Your subscription${subscriptions.length === 1 ? "" : "s"} will renew in 5 days. Please review the upcoming charge${subscriptions.length === 1 ? "" : "s"} below:</p>
      <ul>
        ${subscriptions.map(formatSubscriptionReminderLine).join("\n")}
      </ul>
      <p>If you want to make changes, open Subveris and update or cancel the subscription before the renewal date.</p>
      ${unsubscribe ? `<p><a href="${unsubscribe.url}">Unsubscribe from renewal emails</a></p>` : ""}
    `,
  };

  if (RESEND_API_KEY) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to,
          ...emailPayload,
          ...(unsubscribe ? { headers: unsubscribe.headers } : {}),
        }),
      });

      if (response.ok) {
        return { success: true };
      }

      return { success: false, error: `Resend error ${response.status}: ${await response.text()}` };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  if (SENDGRID_API_KEY) {
    try {
      const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${SENDGRID_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{
            to: [{ email: to }],
            subject: emailPayload.subject,
            ...(unsubscribe ? { headers: unsubscribe.headers } : {}),
          }],
          from: { email: from },
          content: [{ type: "text/html", value: emailPayload.html }],
        }),
      });

      if (response.ok) {
        return { success: true };
      }

      return { success: false, error: `SendGrid error ${response.status}: ${await response.text()}` };
    } catch (err) {
      return { success: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  return { success: false, error: "No email provider configured (RESEND_API_KEY or SENDGRID_API_KEY required)." };
}

async function sendIntelligenceEmail(input: {
  userId: string;
  to: string;
  subject: string;
  html: string;
}): Promise<{ success: boolean; error?: string }> {
  const RESEND_API_KEY = Deno?.env?.get("RESEND_API_KEY")?.trim();
  const SENDGRID_API_KEY = Deno?.env?.get("SENDGRID_API_KEY")?.trim();
  const from = Deno?.env?.get("EMAIL_FROM")?.trim() || "noreply@subveris.com";
  let unsubscribe: Awaited<ReturnType<typeof createEmailUnsubscribeDetails>> | null = null;
  try {
    unsubscribe = await createEmailUnsubscribeDetails({
      userId: input.userId,
      preference: "email_notifications",
      supabaseUrl: SUPABASE_URL,
      secret: Deno?.env?.get("UNSUBSCRIBE_TOKEN_SECRET") ?? "",
    });
  } catch (error) {
    console.error("[Intelligence] Could not create unsubscribe link.", error);
    return { success: false, error: "Could not create email unsubscribe link." };
  }
  const html = `${input.html}<p style="font-size:12px"><a href="${unsubscribe.url}">Unsubscribe from Subveris emails</a></p>`;

  try {
    if (RESEND_API_KEY) {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Authorization": `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: input.to, subject: input.subject, html, headers: unsubscribe.headers }),
      });
      return response.ok ? { success: true } : { success: false, error: `Resend error ${response.status}` };
    }
    if (SENDGRID_API_KEY) {
      const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: { "Authorization": `Bearer ${SENDGRID_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: input.to }], subject: input.subject, headers: unsubscribe.headers }],
          from: { email: from },
          content: [{ type: "text/html", value: html }],
        }),
      });
      return response.ok ? { success: true } : { success: false, error: `SendGrid error ${response.status}` };
    }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
  return { success: false, error: "No email provider configured (RESEND_API_KEY or SENDGRID_API_KEY required)." };
}

async function sendSubscriptionOverlapEmail(
  userId: string,
  to: string,
  merchantName: string,
  matches: Array<{ name: string; category: string }>,
): Promise<{ success: boolean; error?: string }> {
  const RESEND_API_KEY = Deno?.env?.get("RESEND_API_KEY")?.trim();
  const SENDGRID_API_KEY = Deno?.env?.get("SENDGRID_API_KEY")?.trim();
  const from = Deno?.env?.get("EMAIL_FROM")?.trim() || "noreply@subveris.com";
  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] || character);

  let unsubscribe: Awaited<ReturnType<typeof createEmailUnsubscribeDetails>>;
  try {
    unsubscribe = await createEmailUnsubscribeDetails({
      userId,
      preference: "email_notifications",
      supabaseUrl: SUPABASE_URL,
      secret: Deno?.env?.get("UNSUBSCRIBE_TOKEN_SECRET") ?? "",
    });
  } catch (error) {
    console.error("[Subscription Overlap] Could not create unsubscribe link.", error);
    return { success: false, error: "Could not create email unsubscribe link." };
  }

  const safeMerchantName = escapeHtml(merchantName);
  const matchList = matches
    .map((subscription) => `<li>${escapeHtml(subscription.name)}</li>`)
    .join("");
  const payload = {
    subject: `Before you subscribe to ${merchantName}`,
    html: `
      <div style="font-family:Arial,sans-serif;color:#172033;line-height:1.55;max-width:600px">
        <h1 style="font-size:22px">You may already have a similar subscription</h1>
        <p>Subveris noticed a subscription checkout for <strong>${safeMerchantName}</strong> and found active subscriptions in the same category:</p>
        <ul>${matchList}</ul>
        <p>Before you continue, consider whether you need both. This is only a reminder; Subveris has not changed or blocked your checkout.</p>
        <p><a href="https://subveris.com/subscriptions">Review your subscriptions</a></p>
        <p><a href="${escapeHtml(unsubscribe.url)}">Unsubscribe from Subveris email alerts</a></p>
      </div>
    `,
  };

  if (RESEND_API_KEY) {
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + RESEND_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to,
          ...payload,
          headers: unsubscribe.headers,
        }),
      });
      return response.ok
        ? { success: true }
        : { success: false, error: `Resend error ${response.status}` };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  if (SENDGRID_API_KEY) {
    try {
      const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + SENDGRID_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{
            to: [{ email: to }],
            subject: payload.subject,
            headers: unsubscribe.headers,
          }],
          from: { email: from },
          content: [{ type: "text/html", value: payload.html }],
        }),
      });
      return response.ok
        ? { success: true }
        : { success: false, error: `SendGrid error ${response.status}` };
    } catch (error) {
      return { success: false, error: error instanceof Error ? error.message : String(error) };
    }
  }

  return { success: false, error: "No email provider configured." };
}

function isRenewalDateTodayOrEarlierInCurrentMonth(date: Date, now = new Date()): boolean {
  const { monthStart, today } = getLocalMonthRange(now);
  return date >= monthStart && date <= today;
}

function buildSubscriptionTotals(subscriptions: any[]) {
  const nonDeletedSubscriptions = subscriptions.filter(sub => sub && sub.status !== 'deleted');
  const activeSubscriptions = nonDeletedSubscriptions.filter(
    (sub: any) => sub.status === "active"
  );
  
  // Only include subscriptions renewing in the current month
  const now = new Date();
  const totalMonthlySpending = nonDeletedSubscriptions.reduce((sum: number, sub: any) => {
    const billingDate = normalizeSubscriptionDate(sub);
    if (!billingDate) return sum;

    const nextBilling = parseSubscriptionDate(billingDate);
    if (!nextBilling) {
      return sum;
    }

    if (isSubscriptionBilledInMonth(sub, new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999), now, true, nextBilling, "UTC")) {
      const amount = Number(sub.amount) || 0;
      const frequency = (sub.frequency || "monthly").toLowerCase();
      const monthlyAmount = frequency === "yearly"
        ? amount / 12
        : frequency === "quarterly"
        ? amount / 3
        : frequency === "weekly"
        ? amount * 4
        : amount;
      return sum + monthlyAmount;
    }
    return sum;
  }, 0);

  return {
    totalSubscriptions: nonDeletedSubscriptions.length,
    activeSubscriptions: activeSubscriptions.length,
    totalMonthlySpending: Math.round(totalMonthlySpending * 100) / 100,
    memberCount: 1,
  };
}

function normalizeSubscriptionRow(sub: any) {
  if (!sub || typeof sub !== 'object') return sub;
  const rawNextBillingDate = sub.next_billing_at || sub.next_billing_date;
  return {
    ...sub,
    status: isPendingDetectedSubscription(sub) ? 'pending' : sub.status,
    userId: sub.user_id,
    billingMonth: sub.billing_month || sub.billingMonth,
    usageCount: sub.usage_count,
    monthlyUsageCount: sub.monthly_usage_count,
    usageMonth: sub.usage_month,
    lastUsedDate: sub.last_used_at,
    logoUrl: sub.logo_url,
    isDetected: sub.is_detected,
    websiteDomain: sub.website_domain,
    websiteUrl: sub.website_url,
    scheduledCancellationDate: sub.scheduled_cancellation_date,
    cancellationUrl: sub.cancellation_url,
    nextBillingDate: (() => {
      const parsed = toDateOnlyLocal(rawNextBillingDate);
      return parsed ? formatDateLocal(parsed) : rawNextBillingDate;
    })(),
  };
}

// Moves every renewal date that has passed to the next charge date on the
// subscription's own schedule. It runs on every endpoint that serves renewal
// dates, so the calendar, dashboard and lists all see the same date no matter
// which page is opened first. It never throws: a failed update is logged and
// retried on the next request instead of failing the page.
async function advanceOverdueRenewalDates(userIds: string | string[], timeZone: string): Promise<void> {
  const ids = Array.from(new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean).map(String)));
  if (!supabase || ids.length === 0) return;
  const validTimeZone = isValidTimeZone(timeZone) ? timeZone : "UTC";

  try {
    const { data: subscriptions, error } = await supabase
      .from("subscriptions")
      .select("id, user_id, frequency, next_billing_at, status")
      .in("user_id", ids)
      .eq("is_detected", false)
      .is("deleted_at", null)
      .in("status", ["active", "unused", "to-cancel"]);

    if (error) {
      console.warn("[Renewals] Could not load subscriptions to advance:", error.message || error);
      return;
    }

    const now = new Date();
    const todayKey = getZonedDateKey(now, validTimeZone);
    const currentBillingMonth = todayKey.slice(0, 7);
    for (const subscription of subscriptions || []) {
      const nextBillingDate = getAdvancedRenewalDateKey(
        subscription.next_billing_at,
        subscription.frequency,
        now,
        validTimeZone,
      );
      if (!nextBillingDate) continue;

      // Only update the row if it still holds the date we read, so two
      // requests at the same time cannot move it forward twice.
      const { error: updateError } = await supabase
        .from("subscriptions")
        .update({
          next_billing_at: nextBillingDate,
          billing_month: currentBillingMonth,
          updated_at: now.toISOString(),
        })
        .eq("id", subscription.id)
        .eq("user_id", subscription.user_id)
        .eq("next_billing_at", subscription.next_billing_at);

      if (updateError) {
        console.warn("[Renewals] Could not advance renewal date", subscription.id, updateError.message || updateError);
      }
    }
  } catch (err) {
    console.warn("[Renewals] Advancing renewal dates failed:", err);
  }
}

async function loadSubscriptions(userId: string, page = 1, perPage = 1000, excludeDetected = true) {
  const rangeStart = (page - 1) * perPage;
  const rangeEnd = page * perPage - 1;
  let query = supabase
    .from("subscriptions")
    .select("*", { count: "exact" })
    .eq("user_id", userId)
    .neq("status", "deleted")
    .order("created_at", { ascending: false });
  if (excludeDetected) {
    query = query.eq("is_detected", false).gt("amount", 0);
  }
  else query = query.or("is_detected.eq.true,amount.gt.0");
  const { data, count, error } = await query.range(rangeStart, rangeEnd);

  if (error) {
    throw error;
  }

  // Transform snake_case to camelCase to match frontend expectations
  const transformedData = ((data as any[]) || []).map(normalizeSubscriptionRow);

  return {
    subscriptions: transformedData,
    count: count ?? 0,
  };
}

async function loadAllSubscriptions(userId: string) {
  const { data, error } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  const transformedData = (data || []).map(normalizeSubscriptionRow);

  return { subscriptions: transformedData, count: data?.length ?? 0 };
}

export async function getFamilyTrackableUserIds(userId: string, client: any = supabase): Promise<string[]> {
  if (!userId) {
    return [];
  }

  if (!client) {
    return [userId];
  }

  const trackableUserIds = new Set<string>([userId]);

  const { data: ownedGroups, error: ownedGroupsError } = await client
    .from("family_groups")
    .select("id")
    .eq("owner_id", userId);

  if (!ownedGroupsError && Array.isArray(ownedGroups) && ownedGroups.length) {
    const ownedGroupIds = ownedGroups
      .map((group: any) => group?.id)
      .filter(Boolean);

    if (ownedGroupIds.length) {
      const { data: groupMembers, error: groupMembersError } = await client
        .from("family_group_members")
        .select("user_id")
        .in("family_group_id", ownedGroupIds);

      if (!groupMembersError && Array.isArray(groupMembers)) {
        for (const member of groupMembers) {
          if (member?.user_id) trackableUserIds.add(String(member.user_id));
        }
      }
    }
  }

  const { data: memberGroups, error: memberGroupsError } = await client
    .from("family_group_members")
    .select("family_group_id")
    .eq("user_id", userId);

  if (!memberGroupsError && Array.isArray(memberGroups) && memberGroups.length) {
    const memberGroupIds = memberGroups
      .map((group: any) => group?.family_group_id)
      .filter(Boolean);

    if (memberGroupIds.length) {
      const { data: groupOwners, error: groupOwnersError } = await client
        .from("family_groups")
        .select("owner_id")
        .in("id", memberGroupIds);

      if (!groupOwnersError && Array.isArray(groupOwners)) {
        for (const group of groupOwners) {
          if (group?.owner_id) trackableUserIds.add(String(group.owner_id));
        }
      }

      const { data: allMembers, error: allMembersError } = await client
        .from("family_group_members")
        .select("user_id")
        .in("family_group_id", memberGroupIds);

      if (!allMembersError && Array.isArray(allMembers)) {
        for (const member of allMembers) {
          if (member?.user_id) trackableUserIds.add(String(member.user_id));
        }
      }
    }
  }

  return Array.from(trackableUserIds).filter(Boolean);
}

export async function loadFamilyGroupMembersWithEmails(members: any[], client: any = supabase) {
  const missingEmailUserIds = Array.from(new Set(
    (members || [])
      .filter((member: any) => !member?.email && member?.user_id)
      .map((member: any) => String(member.user_id)),
  ));
  const emailByUserId = new Map<string, string>();

  if (missingEmailUserIds.length) {
    const { data: users, error } = await client
      .from("users")
      .select("id, email")
      .in("id", missingEmailUserIds);

    if (error) {
      console.error("Error fetching family member emails:", error);
    } else {
      for (const user of users || []) {
        if (user?.id && user?.email) {
          emailByUserId.set(String(user.id), user.email);
        }
      }
    }
  }

  return (members || []).map((member: any) => ({
    id: member.id,
    familyGroupId: member.family_group_id,
    userId: member.user_id,
    role: member.role,
    joinedAt: member.joined_at,
    email: member.email || emailByUserId.get(String(member.user_id)) || null,
  }));
}

async function isUserFamilyGroupOwnerForSubscription(userId: string, memberUserId: string) {
  if (!userId || !memberUserId || userId === memberUserId) {
    return false;
  }

  const { data: ownerGroups, error: ownerGroupsError } = await supabase
    .from('family_groups')
    .select('id')
    .eq('owner_id', userId);

  if (ownerGroupsError || !ownerGroups?.length) {
    return false;
  }

  const groupIds = ownerGroups.map((group: any) => group.id).filter(Boolean);
  if (!groupIds.length) {
    return false;
  }

  const { data: membership, error: membershipError } = await supabase
    .from('family_group_members')
    .select('id')
    .in('family_group_id', groupIds)
    .eq('user_id', memberUserId)
    .limit(1);

  return !membershipError && Array.isArray(membership) && membership.length > 0;
}

async function updateSubscription(userId: string, subscriptionId: string, updates: any, timeZone = "UTC") {
  console.log('[API] updateSubscription owner check', { userId, subscriptionId });
  const subscription = await getSubscriptionById(userId, subscriptionId);
  if (!subscription) {
    console.warn('[API] updateSubscription could not find subscription for owner', { userId, subscriptionId, updates });
    return null;
  }

  // Remove any stored calendar renewal events for this subscription so
  // generated renewal events (from the subscription row) take precedence.
  try {
    await supabase
      .from('subscription_calendar_events')
      .delete()
      .eq('subscription_id', subscriptionId)
      .eq('user_id', subscription.user_id)
      .eq('event_type', 'renewal');
  } catch (err) {
    // non-fatal: log and continue with the update
    console.warn('[API] Failed to delete stored renewal calendar events', { subscriptionId, userId, err });
  }

  const currentMonth = getBillingMonth(new Date(), timeZone);
  const normalizedUpdates = { ...updates };
  if (normalizedUpdates.monthly_usage_count !== undefined || normalizedUpdates.usage_month !== undefined) {
    const currentUsageMonth = normalizedUpdates.usage_month || currentMonth;
    if (normalizedUpdates.usage_month === undefined) {
      normalizedUpdates.usage_month = currentUsageMonth;
    }
    if (normalizedUpdates.monthly_usage_count === undefined && normalizedUpdates.usage_count !== undefined) {
      normalizedUpdates.monthly_usage_count = normalizedUpdates.usage_count;
    }
    if (normalizedUpdates.usage_month !== currentMonth) {
      normalizedUpdates.monthly_usage_count = 0;
      normalizedUpdates.usage_month = currentMonth;
    }
  }

  console.log('[API] updateSubscription calling supabase.update with payload:', normalizedUpdates);
  const { data, error } = await supabase
    .from("subscriptions")
    .update(normalizedUpdates)
    .eq("id", subscriptionId)
    .select()
    .maybeSingle();

  console.log('[API] supabase update response (maybeSingle):', { data, error });

  if (error) {
    const normalizedError = error as any;
    const isNoRowsError = normalizedError?.code === 'PGRST116'
      || String(normalizedError?.message || '').includes('Cannot coerce the result to a single JSON object')
      || String(normalizedError?.details || '').includes('0 rows');

    if (isNoRowsError) {
      console.warn('[API] updateSubscription no rows matched for update', { subscriptionId, userId, normalizedUpdates, error });
      return null;
    }
    throw error;
  }

  if (!data) {
    console.warn('[API] updateSubscription found no matching row', { subscriptionId, userId, normalizedUpdates });
    return null;
  }

  const normalizeSubscription = (sub: any) => ({
    ...sub,
    usageCount: sub.usage_count,
    monthlyUsageCount: sub.monthly_usage_count,
    usageMonth: sub.usage_month,
    lastUsedDate: sub.last_used_at,
    logoUrl: sub.logo_url,
    isDetected: sub.is_detected,
    websiteDomain: sub.website_domain,
    websiteUrl: sub.website_url,
    scheduledCancellationDate: sub.scheduled_cancellation_date,
    cancellationUrl: sub.cancellation_url,
    nextBillingDate: (() => {
      const raw = sub.next_billing_at || sub.next_billing_date;
      const parsed = toDateOnlyLocal(raw);
      return parsed ? formatDateLocal(parsed) : raw;
    })(),
  });

  // When using .single() we get the single updated row in `data`.
  if (data) return normalizeSubscription(data);
  return null;
}

async function getSubscriptionById(userId: string, subscriptionId: string) {
  const { data: subscription, error } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("id", subscriptionId)
    .maybeSingle();

  if (error || !subscription) {
    const { data: found, error: foundError } = await supabase
      .from("subscriptions")
      .select("id, user_id, status")
      .eq("id", subscriptionId)
      .maybeSingle();
    console.warn('[API] getSubscriptionById no match', { userId, subscriptionId, error, found, foundError });
    return null;
  }

  if (subscription.user_id === userId) {
    return subscription;
  }

  if (await isUserFamilyGroupOwnerForSubscription(userId, subscription.user_id)) {
    return subscription;
  }

  const { data: sharedAccess } = await supabase
    .from('shared_subscriptions')
    .select('id')
    .eq('subscription_id', subscriptionId)
    .eq('shared_with_user_id', userId)
    .limit(1)
    .maybeSingle();
  if (sharedAccess) {
    return subscription;
  }

  return null;
}

async function deleteSubscription(userId: string, subscriptionId: string) {
  const subscription = await getSubscriptionById(userId, subscriptionId);
  if (!subscription) {
    return false;
  }

  const { error } = await supabase
    .from("subscriptions")
    .update({ status: "deleted", deleted_at: new Date().toISOString() })
    .eq("id", subscriptionId);

  if (error) {
    throw error;
  }

  return true;
}

async function incrementSubscriptionUsageCount(userId: string, subscriptionId: string, timeZone = "UTC") {
  const subscription = await getSubscriptionById(userId, subscriptionId);
  if (!subscription) {
    return null;
  }

  const { data, error } = await supabase
    .from("subscriptions")
    .select("usage_count, monthly_usage_count, usage_month")
    .eq("id", subscriptionId)
    .single();

  if (error) {
    throw error;
  }

  const currentUsage = Number((data as any)?.usage_count || 0);
  const currentMonthly = Number((data as any)?.monthly_usage_count || 0);
  const currentMonth = getBillingMonth(new Date(), timeZone);

  let nextMonthly = currentMonthly + 1;
  let usageMonth = (data as any)?.usage_month || currentMonth;
  if ((data as any)?.usage_month !== currentMonth) {
    nextMonthly = 1;
    usageMonth = currentMonth;
  }

  const updates: any = {
    usage_count: currentUsage + 1,
    monthly_usage_count: nextMonthly,
    usage_month: usageMonth,
    last_used_at: new Date().toISOString(),
  };

  if (currentUsage + 1 > 0) {
    updates.status = "active";
  }

  return updateSubscription(userId, subscriptionId, updates, timeZone);
}

function buildCostPerUseAnalysis(subscriptions: any[], timeZone = "UTC") {
  const currentMonth = getBillingMonth(new Date(), timeZone);
  return (subscriptions || [])
    .filter(sub => sub && !isSubscriptionDeleted(sub))
    .map((sub: any) => {
    const amount = Number(sub.amount) || 0;
    const frequency = (sub.frequency || "monthly").toLowerCase();
    const monthlyCost = frequency === "yearly"
      ? amount / 12
      : frequency === "quarterly"
      ? amount / 3
      : frequency === "weekly"
      ? amount * 4
      : amount;
    
    // Use monthly usage count if available and current month, otherwise reset to 0 for new month
    const usageMonth = sub.usage_month || sub.usageMonth;
    const monthlyUsageCount = sub.monthly_usage_count ?? sub.monthlyUsageCount;
    const usageCount = usageMonth === currentMonth && monthlyUsageCount !== undefined
      ? monthlyUsageCount
      : 0;
    const costPerUse = usageCount > 0 ? monthlyCost / usageCount : monthlyCost;

    // Calculate value rating based on usage count and cost per use
    let valueRating: "excellent" | "good" | "fair" | "poor" = "good";
    if (usageCount <= 1) {
      // 0 or 1 use is always poor value
      valueRating = "poor";
    } else if (usageCount <= 3) {
      // 2-3 uses: fair if cost per use is reasonable, otherwise poor
      valueRating = costPerUse <= 10 ? "fair" : "poor";
    } else {
      // 4+ uses: apply normal rating thresholds
      valueRating = costPerUse > 20 ? "poor" : costPerUse > 10 ? "fair" : "good";
    }

    return {
      subscriptionId: sub.id,
      name: sub.name,
      monthlyAmount: Math.round(monthlyCost * 100) / 100,
      usageCount: usageCount,
      costPerUse: Math.round(costPerUse * 100) / 100,
      currency: sub.currency || "USD",
      valueRating,
    };
  });
}

function buildHealthScore(subscriptions: any[]) {
  const nonDeletedSubscriptions = subscriptions.filter(sub => sub && sub.status !== 'deleted');
  const total = nonDeletedSubscriptions.length;
  const unused = nonDeletedSubscriptions.filter((sub) => sub.status === "unused" || sub.status === "to-cancel").length;
  const monthlyWaste = nonDeletedSubscriptions
    .filter((sub) => sub.status === "unused" || sub.status === "to-cancel")
    .reduce((sum, sub) => sum + (Number(sub.amount) || 0), 0);

  const base = Math.max(0, 100 - unused * 10 - Math.max(0, total - 3) * 5);
  const score = Math.min(100, Math.max(0, Math.round(base)));
  const status = score >= 80 ? "Excellent" : score >= 60 ? "Good" : score >= 40 ? "Moderate" : "Poor";
  const emoji = score >= 80 ? "🚀" : score >= 60 ? "👍" : score >= 40 ? "⚠️" : "❗";
  const message = score >= 80
    ? "Your subscriptions look healthy. Keep tracking usage and cancel unused plans."
    : score >= 60
    ? "Good job, but some subscriptions could be optimized."
    : score >= 40
    ? "There are a few subscriptions costing you more than they should."
    : "A lot of your subscriptions look unused or expensive. Review them soon.";

  return {
    score,
    status,
    emoji,
    message,
    yearlyWaste: Math.round(monthlyWaste * 12 * 100) / 100,
    estimatedSavings: Math.round(monthlyWaste * 12 * 100) / 100,
    tooManySubscriptions: total > 8,
    maxAnalyzedSubscriptions: 8,
  };
}

function buildCalendarEvents(subscriptions: any[]) {
  return (subscriptions || [])
    .filter(sub => isSubscriptionVisible(sub))
    .map((sub: any) => {
      const rawDate = normalizeSubscriptionDate(sub);
      if (!rawDate) return null;
      const parsed = toDateOnlyLocal(rawDate);
      if (!parsed) return null;
      const dateString = formatDateLocal(parsed);
      return {
        id: `renewal-${sub.id}`,
        subscriptionId: sub.id,
        eventDate: dateString,
        title: `${sub.name} Renewal`,
        eventType: "renewal",
        amount: Number(sub.amount) || 0,
        userId: sub.user_id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    })
    .filter(Boolean) as any[];
}

// Gmail OAuth helpers
function isAllowedGmailRedirectUri(redirectUri: string): boolean {
  return redirectUri === GOOGLE_REDIRECT_URI || /^https:\/\/[a-z0-9]{32}\.chromiumapp\.org\/?$/.test(redirectUri);
}

function generateGmailOAuthUrl(userId: string, redirectUri = GOOGLE_REDIRECT_URI): string {
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "https://www.googleapis.com/auth/gmail.readonly",
    include_granted_scopes: "true",
    state: userId, // Use userId as state for validation
    access_type: "offline",
    prompt: "select_account consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function exchangeGmailCodeForToken(code: string, redirectUri = GOOGLE_REDIRECT_URI): Promise<any> {
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: params.toString(),
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Gmail token exchange failed: ${error}`);
  }

  return response.json();
}

async function refreshGmailAccessToken(refreshToken: string): Promise<any> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }).toString(),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  if (!response.ok) {
    throw new Error(`Gmail token refresh failed: ${await response.text()}`);
  }
  return response.json();
}

runtimeDeno?.serve?.(async (req: Request) => {
    const origin = req.headers.get("origin");
    const sendJson = (body: unknown, initOrOrigin?: ResponseInit | string | null, maybeInit?: ResponseInit) => {
      let actualOrigin: string | null = origin;
      let actualInit: ResponseInit = {};

      if (typeof initOrOrigin === 'string' || initOrOrigin === null) {
        actualOrigin = initOrOrigin as string | null;
        actualInit = maybeInit || {};
      } else if (typeof initOrOrigin === 'object' && initOrOrigin !== null) {
        actualInit = initOrOrigin;
      }

      const headers = {
        "Content-Type": "application/json",
        ...buildCorsHeaders(actualOrigin),
        ...actualInit.headers,
      };
      return new Response(JSON.stringify(body), {
        ...actualInit,
        headers,
      });
    };

    const sendCorsHeaders = (response: Response) => {
      return addCorsHeaders(response, origin);
    };

  try {
    console.log(`[API] ${req.method} ${req.url}`);
    
    // Handle CORS preflight - MUST be first to never fail
    if (req.method === "OPTIONS") {
      console.log("[API] Returning 204 for OPTIONS");
      return sendCorsHeaders(new Response(null, { status: 204 }));
    }

    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    let pathname = url.pathname.replace(/^\/functions\/v1\/api/, "").replace(/^\/api/, "") || "/";
    pathname = pathname.replace(/\/+$/, "") || "/";
    if (pathname === "") {
      pathname = "/";
    }

    const affiliateResponse = await handleAffiliateApiRequest(req, pathname, {
      db: supabase,
      authClient: supabaseAuth,
      stripeSecretKey: runtimeDeno?.env?.get("STRIPE_SECRET_KEY") ?? "",
      adminUserIds: (runtimeDeno?.env?.get("AFFILIATE_ADMIN_USER_IDS") ?? "")
        .split(",")
        .map((id: string) => id.trim().toLowerCase())
        .filter(Boolean),
    });
    if (affiliateResponse) return sendCorsHeaders(affiliateResponse);

    const requestUserId = await extractUserId(req);
    if (requestUserId) {
      let accountTimeZone = "UTC";
      try {
        const { data: authData, error: authError } = await supabase.auth.admin.getUserById(requestUserId);
        if (authError || !authData?.user) {
          return sendJson({ error: "Unauthorized" }, { status: 401 });
        }
        const savedTimeZone = authData?.user?.user_metadata?.timezone;
        if (isValidTimeZone(savedTimeZone)) accountTimeZone = savedTimeZone;
      } catch (error) {
        console.error("[API] Failed to verify authenticated user.", error);
        return sendJson({ error: "Failed to verify authentication" }, { status: 500 });
      }
      url.searchParams.set("timeZone", accountTimeZone);
    }

    if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
      const userId = await extractUserId(req);
      const isPublicSecurityRoute = pathname === "/security/session";
      const isExtensionSessionRoute = pathname === "/security/extension-session";
      // Jobs (x-api-key), unsubscribe links (signed token), Resend webhooks (signed body) and
      // campaign visit counts (no personal data) have no login and no CSRF session;
      // marketing.ts checks each of them.
      const isAdminRenewalRoute = pathname === "/admin/renewal-checks" || pathname === "/admin/intelligence-alerts" ||
        pathname === "/marketing/jobs/publish-due" || pathname === "/marketing/jobs/agents" ||
        pathname === "/marketing/unsubscribe" || pathname === "/marketing/stop" || pathname === "/marketing/webhooks/resend" ||
        pathname === "/marketing/approve" || pathname === "/marketing/approve/preview" ||
        pathname === "/marketing/jobs/weekly-report" || pathname === "/marketing/jobs/autopilot" || pathname === "/marketing/visit" ||
        pathname === "/marketing/jobs/seo-pages/next" || pathname === "/marketing/jobs/seo-pages/report" ||
        // Reels job (x-api-key), Twilio webhooks (signed by Twilio) and the call relay (signed call token).
        pathname === "/marketing/jobs/reels/next" || pathname === "/marketing/jobs/reels/report" ||
        pathname === "/marketing/voice/incoming" || pathname === "/marketing/voice/status" || pathname === "/marketing/voice/turn";
      if (!userId && !isPublicSecurityRoute && !isExtensionSessionRoute && !isAdminRenewalRoute) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }
      if (!isPublicSecurityRoute && !isExtensionSessionRoute && !isAdminRenewalRoute && !validateCsrfSession(req, userId)) {
        return sendJson({ error: "Invalid or missing CSRF session" }, { status: 403 });
      }
    }

    const intelligenceResponse = await handleIntelligenceRequest(req, pathname, url, {
      db: supabase,
      userId: requestUserId,
      timeZone: getRequestTimeZone(url) || "UTC",
      json: (body, init) => sendJson(body, init),
      isAdmin: isAdminRequest(req, getAdminApiKey()),
      geminiApiKey: AI_TEXT_READY ? (GEMINI_API_KEY || "groq") : "",
      getUserEmail,
      sendEmail: sendIntelligenceEmail,
      askGemini: AI_TEXT_READY
        ? async (prompt: string) => {
            if (USE_GROQ) {
              const { result } = await withGeminiFallback(GROQ_MODEL, GROQ_FALLBACK_MODEL, (model) => withTimeout(groqGenerate(fetch, GROQ_API_KEY, model, prompt), GEMINI_CALL_TIMEOUT_MS, "The AI"));
              return result.text;
            }
            const client = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
            const { result: interaction } = await withGeminiFallback<any>(GEMINI_MODEL, GEMINI_FALLBACK_MODEL, (model) => (client as any).interactions.create({
              model,
              input: prompt,
              store: false,
            }));
            return typeof interaction?.output_text === "string" ? interaction.output_text : null;
          }
        : undefined,
    });
    if (intelligenceResponse) return intelligenceResponse;

    const feedbackResponse = await handleFeedbackRequest(req, pathname, {
      db: supabase,
      userId: requestUserId,
      json: (body, init) => sendJson(body, init),
      getUserEmail,
      getPlanType: (userId) => getPlanType(supabase, userId),
    });
    if (feedbackResponse) return feedbackResponse;

    const researchResponse = await handleResearchRequest(req, pathname, {
      db: supabase,
      userId: requestUserId,
      timeZone: getRequestTimeZone(url) || "UTC",
      json: (body, init) => sendJson(body, init),
      isAdmin: (userId) => isMarketingAdmin(userId, parseAdminIds(
        runtimeDeno?.env?.get("MARKETING_ADMIN_USER_IDS"),
        runtimeDeno?.env?.get("AFFILIATE_ADMIN_USER_IDS"),
      )),
      resolveRecommendation: async (userId, key) => {
        const { portfolio } = await loadPortfolio(supabase, userId, getRequestTimeZone(url) || "UTC");
        const savings = portfolio.savings;
        const found = [...savings.opportunities, ...savings.dismissed, ...savings.snoozed].find((item) => item.key === key);
        return found ? { type: found.type, subscriptionId: found.primarySubscriptionId || null } : null;
      },
    });
    if (researchResponse) return researchResponse;

    const marketingResponse = await handleMarketingRequest(req, pathname, url, {
      db: supabase,
      userId: requestUserId,
      adminUserIds: parseAdminIds(
        runtimeDeno?.env?.get("MARKETING_ADMIN_USER_IDS"),
        runtimeDeno?.env?.get("AFFILIATE_ADMIN_USER_IDS"),
      ),
      json: (body, init) => sendJson(body, init),
      configuredSecrets: Array.from(new Set(MARKETING_INTEGRATIONS.flatMap((spec) => spec.secrets)))
        .filter((name) => Boolean(runtimeDeno?.env?.get(name)?.trim())
          || (name === "GOOGLE_OAUTH_CLIENT_ID" && Boolean(GOOGLE_CLIENT_ID))
          || (name === "GOOGLE_OAUTH_CLIENT_SECRET" && Boolean(GOOGLE_CLIENT_SECRET))),
      fetch: (input: string, init?: RequestInit) => fetch(input, init),
      tokenKey: runtimeDeno?.env?.get("MARKETING_TOKEN_KEY")?.trim() || null,
      oauthClients: {
        // The same Google OAuth client as the Gmail import: either secret name works.
        google: GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET ? { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET } : undefined,
        linkedin: runtimeDeno?.env?.get("LINKEDIN_CLIENT_ID")?.trim() && runtimeDeno?.env?.get("LINKEDIN_CLIENT_SECRET")?.trim()
          ? { clientId: runtimeDeno.env.get("LINKEDIN_CLIENT_ID").trim(), clientSecret: runtimeDeno.env.get("LINKEDIN_CLIENT_SECRET").trim() }
          : undefined,
        facebook: marketingClient("FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET"),
        // Instagram (API with Facebook Login) uses the same Meta app.
        instagram: marketingClient("FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET"),
        x: marketingClient("X_CLIENT_ID", "X_CLIENT_SECRET"),
        tiktok: marketingClient("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"),
      },
      facebook: {
        graphVersion: runtimeDeno?.env?.get("FACEBOOK_GRAPH_VERSION")?.trim() || null,
        configId: runtimeDeno?.env?.get("FACEBOOK_LOGIN_CONFIG_ID")?.trim() || null,
        pageId: runtimeDeno?.env?.get("FACEBOOK_PAGE_ID")?.trim() || null,
        instagramConfigId: runtimeDeno?.env?.get("FACEBOOK_INSTAGRAM_CONFIG_ID")?.trim() || null,
      },
      // Rendered reels (public bucket marketing-media, created by the marketing migration).
      storage: supabase
        ? {
            uploadUrl: async (path: string) => {
              const { data, error } = await supabase.storage.from("marketing-media").createSignedUploadUrl(path, { upsert: true });
              if (error || !data?.signedUrl) throw error ?? new Error("No upload link");
              return data.signedUrl;
            },
            publicUrl: (path: string) => supabase.storage.from("marketing-media").getPublicUrl(path).data.publicUrl,
          }
        : null,
      appOrigin: runtimeDeno?.env?.get("MARKETING_APP_ORIGIN")?.trim() || "https://subveris.com",
      isJob: isAdminRequest(req, getAdminApiKey()),
      bing: runtimeDeno?.env?.get("BING_WEBMASTER_API_KEY")?.trim()
        ? { apiKey: runtimeDeno.env.get("BING_WEBMASTER_API_KEY").trim(), siteUrl: runtimeDeno?.env?.get("MARKETING_BING_SITE_URL")?.trim() || "https://subveris.com/" }
        : null,
      searchConsoleSite: runtimeDeno?.env?.get("MARKETING_GSC_SITE")?.trim() || null,
      ga4PropertyId: runtimeDeno?.env?.get("MARKETING_GA4_PROPERTY_ID")?.trim() || null,
      email: runtimeDeno?.env?.get("RESEND_API_KEY")?.trim()
        ? {
            apiKey: runtimeDeno.env.get("RESEND_API_KEY").trim(),
            from: runtimeDeno?.env?.get("MARKETING_EMAIL_FROM")?.trim() || runtimeDeno?.env?.get("EMAIL_FROM")?.trim() || "Subveris <noreply@subveris.com>",
            replyTo: runtimeDeno?.env?.get("MARKETING_REPLY_TO")?.trim() || null,
            senderAddress: runtimeDeno?.env?.get("MARKETING_SENDER_ADDRESS")?.trim() || null,
          }
        : null,
      unsubscribeSecret: runtimeDeno?.env?.get("UNSUBSCRIBE_TOKEN_SECRET") ?? null,
      apiBaseUrl: SUPABASE_URL ? `${String(SUPABASE_URL).replace(/\/+$/, "")}/functions/v1/api` : null,
      getUserEmail,
      getUserCreatedAt: async (userId: string) => {
        const { data, error } = await supabase.auth.admin.getUserById(userId);
        return error ? null : data?.user?.created_at ?? null;
      },
      // Accounts made since a moment, for goal mode's funnel. Every page is read (the
      // order of the list is not guaranteed), up to 20,000 accounts; null on any error.
      listSignups: async (sinceIso: string) => {
        const since = new Date(sinceIso).getTime();
        const found: Array<{ id: string; createdAt: string }> = [];
        for (let page = 1; page <= 20; page++) {
          const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
          if (error) return null;
          const users = data?.users ?? [];
          for (const user of users) {
            const created = new Date(user.created_at ?? "").getTime();
            if (Number.isFinite(created) && created >= since) found.push({ id: user.id, createdAt: user.created_at });
          }
          if (users.length < 1000) return found;
        }
        return found;
      },
      resendWebhookSecret: runtimeDeno?.env?.get("RESEND_WEBHOOK_SECRET")?.trim() || null,
      voice: runtimeDeno?.env?.get("TWILIO_ACCOUNT_SID")?.trim() && runtimeDeno?.env?.get("TWILIO_AUTH_TOKEN")?.trim() && runtimeDeno?.env?.get("TWILIO_PHONE_NUMBER")?.trim()
        ? {
            accountSid: runtimeDeno.env.get("TWILIO_ACCOUNT_SID").trim(),
            authToken: runtimeDeno.env.get("TWILIO_AUTH_TOKEN").trim(),
            fromNumber: runtimeDeno.env.get("TWILIO_PHONE_NUMBER").trim().replace(/[\s().-]/g, ""),
            // The website server relays the call's speech (server.js, /voice/relay).
            relayUrl: runtimeDeno?.env?.get("MARKETING_VOICE_RELAY_URL")?.trim()
              || `${(runtimeDeno?.env?.get("MARKETING_APP_ORIGIN")?.trim() || "https://subveris.com").replace(/^http/, "ws").replace(/\/+$/, "")}/voice/relay`,
          }
        : null,
      searchWeb: TAVILY_API_KEY ? (query: string, options?: { domains?: string[]; max?: number }) => tavilySearch(fetch, TAVILY_API_KEY, query, options?.max ?? 5, options?.domains ?? []) : undefined,
      llm: AI_TEXT_READY
        ? {
            name: USE_GROQ ? "groq" : "gemini",
            generate: async (prompt: string) => {
              if (USE_GROQ) {
                const { result } = await withGeminiFallback(GROQ_MODEL, GROQ_FALLBACK_MODEL, (model) => withTimeout(groqGenerate(fetch, GROQ_API_KEY, model, prompt), GEMINI_CALL_TIMEOUT_MS, "The AI"));
                return result;
              }
              const client = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
              const { result: interaction, model } = await withGeminiFallback<any>(GEMINI_MODEL, GEMINI_FALLBACK_MODEL, (name) => withTimeout<any>((client as any).interactions.create({
                model: name,
                input: prompt,
                store: false,
              }), GEMINI_CALL_TIMEOUT_MS, "The AI"));
              // Token counts feed the AI cost overview (Marketing > Results).
              return {
                text: typeof interaction?.output_text === "string" ? interaction.output_text : null,
                ...geminiUsage(interaction),
                model,
              };
            },
            ...searchAndVoice(),
          }
        : null,
    });
    // English voice-overs go to Groq first, and research to Tavily with Groq (free plans);
    // Gemini is the backup when it has quota, and the only one for Dutch and French voices and videos.
    function searchAndVoice() {
      const gemini = GEMINI_API_KEY ? geminiOnlyAi() : null;
      if (!USE_GROQ) return gemini ?? {};
      return {
        ...(gemini ? { watch: gemini.watch } : {}),
        // Searches: Tavily finds the pages and Groq writes from short pieces of them
        // (a few thousand tokens). Never Groq's own browser search: it read whole pages
        // into one request (over a million tokens), far past the free plan.
        ...(TAVILY_API_KEY
          ? {
            research: async (prompt: string) => {
              const write = async (text: string, options?: { json?: boolean }) => {
                const { result } = await withGeminiFallback(GROQ_MODEL, GROQ_FALLBACK_MODEL, (model) => withTimeout(groqGenerate(fetch, GROQ_API_KEY, model, text, options), GEMINI_CALL_TIMEOUT_MS, "The AI"));
                return result;
              };
              try {
                return await webResearch(fetch, TAVILY_API_KEY, write, prompt);
              } catch (error) {
                if (!gemini) throw error;
                console.warn("[Tavily] Research failed; asking Gemini instead.");
                return await gemini.research(prompt).catch(() => { throw error; });
              }
            },
          }
          : gemini ? { research: gemini.research } : {}),
        speak: async (text: string, language: string, voice?: string) => {
          if (language !== "en") {
            if (gemini) return await gemini.speak(text, language, voice);
            throw new Error("Groq's voice speaks English only. Dutch and French reels need Gemini (GEMINI_API_KEY, with billing), or set the reels to English.");
          }
          try {
            return await withTimeout(groqSpeak(fetch, GROQ_API_KEY, GROQ_TTS_MODEL, text, groqVoiceFor(voice, GROQ_TTS_VOICE)), GEMINI_CALL_TIMEOUT_MS, "The AI voice");
          } catch (error) {
            if (!gemini) throw error;
            console.warn("[Groq] Speech failed; asking Gemini instead.");
            return await gemini.speak(text, language, voice).catch(() => { throw error; });
          }
        },
      };
    }
    function geminiOnlyAi() {
      return {
            // Reel voice-over: Gemini speech returns 16-bit mono PCM (24 kHz).
            speak: async (text: string, _language: string, voice?: string) => {
              const client = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
              const models = Array.from(new Set([GEMINI_TTS_MODEL, "gemini-2.5-flash-preview-tts"]));
              let lastError: unknown = null;
              for (const model of models) {
                try {
                  const response: any = await client.models.generateContent({
                    model,
                    contents: [{ parts: [{ text }] }],
                    config: {
                      responseModalities: ["AUDIO"],
                      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: isReelVoice(voice) ? voice : GEMINI_TTS_VOICE } } },
                    },
                  });
                  const part = response?.candidates?.[0]?.content?.parts?.find((item: any) => item?.inlineData?.data);
                  if (!part) throw new Error("No audio in the response");
                  const rate = Number(/rate=(\d+)/.exec(String(part.inlineData.mimeType ?? ""))?.[1]) || 24000;
                  const binary = atob(part.inlineData.data);
                  const pcm = new Uint8Array(binary.length);
                  for (let i = 0; i < binary.length; i++) pcm[i] = binary.charCodeAt(i);
                  return { pcm, sampleRate: rate, model, ...geminiUsage(response) };
                } catch (error) {
                  lastError = error;
                  // Only an unknown model moves on to the next one.
                  if (!/not found|404|not supported|unknown model/i.test(String((error as any)?.message ?? error))) break;
                }
              }
              throw lastError ?? new Error("Speech failed");
            },
            // Video understanding: Gemini watches public YouTube videos (the viral formats for reels).
            watch: async (prompt: string, videoUrls: string[]) => {
              const client = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
              const { result: response, model } = await withGeminiFallback<any>(GEMINI_MODEL, GEMINI_FALLBACK_MODEL, (name) => withTimeout(client.models.generateContent({
                model: name,
                contents: [{ role: "user", parts: [...videoUrls.map((url) => ({ fileData: { fileUri: url } })), { text: prompt }] }],
              }), GEMINI_CALL_TIMEOUT_MS * 2, "The AI watching videos"));
              return { text: typeof response?.text === "string" ? response.text : null, ...geminiUsage(response), model };
            },
            // Google Search grounding: the answer plus the pages Google returned.
            research: async (prompt: string) => {
              const client = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
              const { result: response, model } = await withGeminiFallback<any>(GEMINI_SEARCH_MODEL, GEMINI_FALLBACK_MODEL, (name) => withTimeout(client.models.generateContent({
                model: name,
                contents: prompt,
                config: { tools: [{ googleSearch: {} }] },
              }), GEMINI_CALL_TIMEOUT_MS, "The AI search"));
              const metadata = response?.candidates?.[0]?.groundingMetadata;
              return {
                text: typeof response?.text === "string" ? response.text : null,
                chunks: (Array.isArray(metadata?.groundingChunks) ? metadata.groundingChunks : [])
                  .map((chunk: any) => ({ uri: chunk?.web?.uri ?? null, title: chunk?.web?.title ?? null })),
                queries: Array.isArray(metadata?.webSearchQueries) ? metadata.webSearchQueries : [],
                ...geminiUsage(response),
                model,
              };
            },
      };
    }
    if (marketingResponse) return marketingResponse;

    // Test route
    if (pathname === "/test" && req.method === "GET") {
      return sendJson({ message: "API is working!" });
    }

    if (pathname === "/security/session" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const session = createCsrfSession(userId);
      return sendJson({ sessionId: session.sessionId, csrfToken: session.csrfToken });
    }

    if (pathname === "/security/extension-session" && (req.method === "POST" || req.method === "GET")) {
      const authHeader = req.headers.get("authorization");
      if (!authHeader?.startsWith("Bearer ")) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const rawToken = authHeader.slice(7).trim();
      const userId = await extractUserId(req);
      if (!userId || !rawToken) {
        // An expired website token is the usual cause: the extension asks the
        // open Subveris tab for a fresh one instead of treating this as a logout.
        return sendJson({ error: "Unauthorized", reason: "token_expired_or_invalid" }, { status: 401 });
      }

      // Renewing with an extension session keeps its original sign-in time,
      // so renewals cannot extend a session past its maximum age.
      const currentClaims = isExtensionSessionToken(rawToken)
        ? await verifyExtensionSessionToken(EXTENSION_SESSION_SECRET, rawToken)
        : null;
      const session = await createExtensionSessionToken(EXTENSION_SESSION_SECRET, userId, {
        signedInAt: currentClaims?.signedInAt,
      });
      return sendJson({
        sessionToken: session.sessionToken,
        expiresAt: session.expiresAt,
        userId,
      });
    }

    // Refresh a stored Gmail grant after a Subveris login.
    if (pathname === "/auth/gmail-refresh" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId || !supabase) return sendJson({ error: "Unauthorized" }, { status: 401 });
      try {
        const { data: userData, error } = await supabase
          .from("users")
          .select("gmail_access_token, gmail_refresh_token, gmail_token_expiry")
          .eq("id", userId)
          .maybeSingle();
        if (error) throw error;

        const accessTokenExpiry = userData?.gmail_token_expiry ? new Date(userData.gmail_token_expiry).getTime() : null;
        const storedAccessToken = await openGmailToken(userData?.gmail_access_token, GMAIL_TOKEN_KEY);
        const storedRefreshToken = await openGmailToken(userData?.gmail_refresh_token, GMAIL_TOKEN_KEY);
        const hasUsableAccessToken = Boolean(storedAccessToken && (!accessTokenExpiry || accessTokenExpiry > Date.now() + 30_000));
        if (hasUsableAccessToken) {
          return sendJson({ access_token: storedAccessToken, expires_in: accessTokenExpiry ? Math.floor((accessTokenExpiry - Date.now()) / 1000) : 3600, success: true });
        }
        if (!storedRefreshToken) return sendJson({ error: "Gmail reauthorization required" }, { status: 401 });

        const tokenData = await refreshGmailAccessToken(storedRefreshToken);
        const { error: updateError } = await supabase.from("users").update({
          gmail_access_token: await sealGmailToken(tokenData.access_token, GMAIL_TOKEN_KEY),
          gmail_token_expiry: new Date(Date.now() + Number(tokenData.expires_in || 3600) * 1000).toISOString(),
          // Encrypts a refresh token that was still stored plain; Google may also return a new one.
          gmail_refresh_token: await sealGmailToken(tokenData.refresh_token || storedRefreshToken, GMAIL_TOKEN_KEY),
        }).eq("id", userId);
        if (updateError) throw updateError;
        return sendJson({ access_token: tokenData.access_token, expires_in: tokenData.expires_in, success: true });
      } catch (error) {
        console.error("[Gmail] Refresh error:", error);
        return sendJson({ error: "Gmail reauthorization required" }, { status: 401 });
      }
    }

    // Gmail connection status
    if (pathname === "/auth/gmail-status" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const { data: userData, error } = await supabase
          .from("users")
          .select("gmail_access_token, gmail_refresh_token, gmail_token_expiry")
          .eq("id", userId)
          .maybeSingle();

        if (error) throw error;

        const accessTokenExpiry = userData?.gmail_token_expiry ? new Date(userData.gmail_token_expiry).getTime() : null;
        const hasUsableAccessToken = Boolean(userData?.gmail_access_token && (!accessTokenExpiry || accessTokenExpiry > Date.now() + 30_000));

        return sendJson({
          connected: Boolean(userData?.gmail_refresh_token || hasUsableAccessToken),
        });
      } catch (err) {
        console.error("[Gmail] Failed to check connection status:", err);
        return sendJson({ error: "Failed to check Gmail status" }, { status: 500 });
      }
    }

    if (pathname === "/auth/gmail-disconnect" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) return sendJson({ error: "Unauthorized" }, { status: 401 });

      try {
        const { data: userData, error: selectError } = await supabase
          .from("users")
          .select("gmail_access_token, gmail_refresh_token")
          .eq("id", userId)
          .maybeSingle();
        if (selectError) throw selectError;

        const token = (await openGmailToken(userData?.gmail_refresh_token, GMAIL_TOKEN_KEY))
          || (await openGmailToken(userData?.gmail_access_token, GMAIL_TOKEN_KEY));
        if (token) {
          try {
            const revokeResponse = await fetch("https://oauth2.googleapis.com/revoke", {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({ token }),
            });
            if (!revokeResponse.ok) {
              console.warn("[Gmail] Google token revocation returned", revokeResponse.status);
            }
          } catch (revokeError) {
            console.warn("[Gmail] Google token revocation failed:", revokeError);
          }
        }

        const { error: updateError } = await supabase
          .from("users")
          .update({ gmail_access_token: null, gmail_refresh_token: null, gmail_token_expiry: null })
          .eq("id", userId);
        if (updateError) throw updateError;

        return sendJson({ success: true });
      } catch (error) {
        console.error("[Gmail] Failed to disconnect Gmail:", error);
        return sendJson({ error: "Failed to disconnect Gmail" }, { status: 500 });
      }
    }

    // Gmail OAuth URL generation
    if (pathname === "/auth/gmail-oauth-url" && (req.method === "GET" || req.method === "POST")) {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson(
          { error: "Unauthorized" },
          { status: 401 }
        );
      }

      if (!GOOGLE_CLIENT_ID) {
        console.error("[Gmail] Google Client ID not configured");
        return sendJson(
          { error: "Gmail OAuth not configured" },
          { status: 500 }
        );
      }
      if (GOOGLE_OAUTH_CLIENT_ID && GOOGLE_CLIENT_ID !== GOOGLE_OAUTH_CLIENT_ID) {
        console.error("[Gmail] GOOGLE_CLIENT_ID and GOOGLE_OAUTH_CLIENT_ID refer to different OAuth clients");
        return sendJson({ error: "Conflicting Google OAuth client ID configuration" }, { status: 500 });
      }

      const { data: userPlan } = await supabase
        .from('user_subscriptions')
        .select('plan_type, status')
        .eq('user_id', userId)
        .maybeSingle();
      if (!userPlan || !['premium', 'family'].includes(String(userPlan.plan_type).toLowerCase()) || !['active', 'trialing'].includes(String(userPlan.status).toLowerCase())) {
        return sendJson({ error: 'Gmail scanning requires an active Premium or Family plan' }, { status: 403 });
      }

      try {
        const requestedRedirectUri = new URL(req.url).searchParams.get("redirect_uri") || GOOGLE_REDIRECT_URI;
        if (!isAllowedGmailRedirectUri(requestedRedirectUri)) {
          return sendJson({ error: "Invalid Gmail OAuth redirect URI" }, { status: 400 });
        }

        const oauthUrl = generateGmailOAuthUrl(userId, requestedRedirectUri);
        return sendJson({ oauthUrl });
      } catch (err) {
        console.error("[Gmail] Error generating OAuth URL:", err);
        return sendJson(
          { error: "Failed to generate OAuth URL" },
          { status: 500 }
        );
      }
    }

    // Gmail OAuth token exchange
    if (pathname === "/auth/gmail-token" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson(
          { error: "Unauthorized" },
          { status: 401 }
        );
      }

      const { data: userPlan } = await supabase
        .from('user_subscriptions')
        .select('plan_type, status')
        .eq('user_id', userId)
        .maybeSingle();
      if (!userPlan || !['premium', 'family'].includes(String(userPlan.plan_type).toLowerCase()) || !['active', 'trialing'].includes(String(userPlan.status).toLowerCase())) {
        return sendJson({ error: 'Gmail scanning requires an active Premium or Family plan' }, { status: 403 });
      }

      try {
        const body = await req.json() as { code: string; redirect_uri?: string };
        const { code } = body;
        const redirectUri = body.redirect_uri || GOOGLE_REDIRECT_URI;

        if (!isAllowedGmailRedirectUri(redirectUri)) {
          return sendJson({ error: "Invalid Gmail OAuth redirect URI" }, { status: 400 });
        }

        if (!code) {
          return sendJson(
            { error: "Authorization code is required" },
            { status: 400 }
          );
        }

        if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
          console.error("[Gmail] Google OAuth credentials not configured");
          return sendJson(
            { error: "Gmail OAuth not configured" },
            { status: 500 }
          );
        }

        const tokenData = await exchangeGmailCodeForToken(code, redirectUri);
        const grantedScopes = typeof tokenData.scope === 'string'
          ? tokenData.scope.split(/\s+/)
          : ["https://www.googleapis.com/auth/gmail.readonly"];
        if (!grantedScopes.includes("https://www.googleapis.com/auth/gmail.readonly")) {
          return sendJson({
            error: "Google did not grant Gmail read-only access. Revoke Subveris in your Google Account and reconnect Gmail.",
            requiresReauthorization: true,
          }, { status: 403 });
        }

        // Optionally store in database (users table or separate table)
        if (supabase) {
          const { data: existingTokens, error: existingTokenError } = await supabase
            .from("users")
            .select("gmail_refresh_token")
            .eq("id", userId)
            .maybeSingle();
          if (existingTokenError) throw existingTokenError;

          await supabase
            .from("users")
            .update({
              gmail_access_token: await sealGmailToken(tokenData.access_token, GMAIL_TOKEN_KEY),
              gmail_token_expiry: new Date(Date.now() + (tokenData.expires_in * 1000)).toISOString(),
              gmail_refresh_token: await sealGmailToken(
                tokenData.refresh_token || (await openGmailToken(existingTokens?.gmail_refresh_token, GMAIL_TOKEN_KEY)),
                GMAIL_TOKEN_KEY,
              ),
            })
            .eq("id", userId)
            .throwOnError();
        }

        return sendJson({
          access_token: tokenData.access_token,
          expires_in: tokenData.expires_in,
          success: true,
        });
      } catch (err) {
        console.error("[Gmail] Token exchange error:", err);
        const errorMessage = err instanceof Error ? err.message : "Unknown error";
        return sendJson(
          { error: "Failed to exchange authorization code", message: errorMessage },
          { status: 500 }
        );
      }
    }

    // Send a user-authorized warning when a checkout overlaps an active subscription category.
    if (pathname === "/extension/checkout-overlap-alert" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) return sendJson({ error: "Unauthorized" }, { status: 401 });
      if (!supabase) return sendJson({ error: "Subscription data is unavailable" }, { status: 503 });

      let bodyValue: unknown;
      try {
        bodyValue = await req.json();
      } catch {
        return sendJson({ error: "Invalid request body" }, { status: 400 });
      }
      if (!bodyValue || typeof bodyValue !== "object" || Array.isArray(bodyValue)) {
        return sendJson({ error: "Invalid request body" }, { status: 400 });
      }
      const body = bodyValue as Record<string, unknown>;

      const merchantName = typeof body.merchantName === "string"
        ? body.merchantName.replace(/[\u0000-\u001f\u007f]/g, "").trim()
        : "";
      const merchantDomain = normalizeDomain(typeof body.merchantDomain === "string" ? body.merchantDomain : null);
      const category = typeof body.category === "string" ? body.category.trim() : "";
      const validCategories = new Set([
        "streaming", "software", "fitness", "cloud-storage", "news",
        "gaming", "productivity", "finance", "education", "other",
      ]);
      if (
        !merchantName ||
        merchantName.length > 80 ||
        !merchantDomain ||
        merchantDomain.length > 253 ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(merchantDomain) ||
        !validCategories.has(category)
      ) {
        return sendJson({ error: "Invalid checkout merchant or category" }, { status: 400 });
      }

      try {
        const { data: userPlan, error: planError } = await supabase
          .from("user_subscriptions")
          .select("plan_type, status")
          .eq("user_id", userId)
          .maybeSingle();
        if (planError) throw planError;
        if (
          !userPlan ||
          !["premium", "family"].includes(String(userPlan.plan_type).toLowerCase()) ||
          !["active", "trialing"].includes(String(userPlan.status).toLowerCase())
        ) {
          return sendJson({ error: "Checkout alerts require an active Premium or Family plan" }, { status: 403 });
        }

        const { data: subscriptions, error: subscriptionsError } = await supabase
          .from("subscriptions")
          .select("name, category")
          .eq("user_id", userId)
          .eq("category", category)
          .in("status", ["active", "unused"])
          .limit(50);
        if (subscriptionsError) throw subscriptionsError;

        const matches = (subscriptions || [])
          .filter((subscription: any) => typeof subscription.name === "string" && subscription.name.trim())
          .map((subscription: any) => ({
            name: subscription.name.trim().slice(0, 100),
            category: String(subscription.category),
          }));
        if (!matches.length) return sendJson({ success: true, alert: false, reason: "no_category_match" });

        const merchantKey = `${merchantDomain}:${merchantName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80)}`;
        const { data: claimToken, error: claimError } = await supabase.rpc(
          "claim_subscription_overlap_alert",
          { p_user_id: userId, p_merchant_key: merchantKey },
        );
        if (claimError) throw claimError;
        if (typeof claimToken !== "string" || !claimToken) {
          return sendJson({ success: true, alert: false, reason: "cooldown" });
        }

        let emailStatus: "sent" | "disabled" | "failed" = "disabled";
        let emailError: string | undefined;
        const { data: preferences, error: preferencesError } = await supabase
          .from("notification_preferences")
          .select("email_notifications")
          .eq("user_id", userId)
          .maybeSingle();
        if (preferencesError) {
          console.error("[Subscription Overlap] Failed to load email preferences.", preferencesError);
          emailError = "Could not read email preferences.";
          emailStatus = "failed";
        } else if (preferences?.email_notifications !== false) {
          const { data: userData, error: userError } = await supabase.auth.admin.getUserById(userId);
          if (userError || !userData?.user?.email) {
            emailError = "Could not find the account email address.";
            emailStatus = "failed";
          } else {
            const result = await sendSubscriptionOverlapEmail(userId, userData.user.email, merchantName, matches);
            emailStatus = result.success ? "sent" : "failed";
            emailError = result.error;
          }
        }

        const { error: completeError } = await supabase.rpc(
          "complete_subscription_overlap_alert",
          { p_claim_token: claimToken },
        );
        if (completeError) {
          console.error("[Subscription Overlap] Failed to complete alert cooldown.", completeError);
        }
        if (emailError) console.warn("[Subscription Overlap] Email was not sent.", emailError);

        return sendJson({
          success: true,
          alert: true,
          emailStatus,
          emailError: emailError ? "The extension warning is available, but its email could not be sent." : undefined,
          matches,
        });
      } catch (error) {
        console.error("[Subscription Overlap] Alert request failed.", error);
        return sendJson({ error: "Could not check for a subscription overlap" }, { status: 500 });
      }
    }

    // Extension detected subscriptions endpoint
    if (pathname === "/extension/detected-subscriptions" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json() as { subscriptions?: any[]; syncedAt?: number };
        const { subscriptions = [], syncedAt = Date.now() } = body;

        if (!Array.isArray(subscriptions)) {
          return sendJson({ error: "Subscriptions must be an array" }, { status: 400 });
        }

        console.log(`[Extension] Received ${subscriptions.length} detected subscriptions from browser`);

        let persisted = 0;
        let skipped = 0;
        const errors: string[] = [];
        for (const detected of subscriptions) {
          const isApprovedForSync = detected?.approvedForSync === true || detected?.source === "gmail-metadata-approved" || detected?.requiresReview === false;

          const domain = normalizeDomain(typeof detected?.domain === "string" ? detected.domain : null);
          const serviceName = typeof detected?.serviceName === "string" && detected.serviceName.trim()
            ? detected.serviceName.trim()
            : null;
          if (!domain && !serviceName) continue;

          const { data: ownRows, error: lookupError } = await supabase
            .from("subscriptions")
            .select("id, user_id, name, website_domain, is_detected")
            .eq("user_id", userId)
            .neq("status", "deleted");
          if (lookupError) {
            console.warn("[Extension] Failed to find detected subscription match:", lookupError);
              errors.push(String(lookupError.message || "subscription lookup failed"));
            continue;
          }

          const { data: sharedRows } = await supabase
            .from("shared_subscriptions")
            .select("subscription_id")
            .eq("shared_with_user_id", userId);
          const sharedSubscriptionIds = (sharedRows || []).map((row: any) => row.subscription_id).filter(Boolean);
          const { data: sharedSubscriptions } = sharedSubscriptionIds.length > 0
            ? await supabase
              .from("subscriptions")
              .select("id, user_id, name, website_domain, is_detected")
              .in("id", sharedSubscriptionIds)
              .neq("status", "deleted")
            : { data: [] };
          const existingRows = [...(ownRows || []), ...(sharedSubscriptions || [])];

          const normalizedName = serviceName?.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() || "";
          const matchesExistingSubscription = (subscription: any) => {
            const existingDomain = normalizeDomain(subscription.website_domain);
            const existingName = String(subscription.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
            return (domain && existingDomain === domain) || (normalizedName && existingName === normalizedName);
          };
          const matchingRows = (existingRows || []).filter(matchesExistingSubscription);
          const existing = matchingRows.find((subscription: any) => subscription.is_detected !== true) || matchingRows[0];

          if (existing) {
            // Do not turn an existing active subscription into a pending detection.
            // Pending Gmail candidates should only create or update detected rows.
            if (!isApprovedForSync && existing.is_detected !== true) {
              const duplicateDetectedIds = matchingRows
                .filter((subscription: any) => subscription.is_detected === true && subscription.id !== existing.id)
                .map((subscription: any) => subscription.id)
                .filter(Boolean);
              if (duplicateDetectedIds.length > 0) {
                const { error: duplicateDeleteError } = await supabase
                  .from("subscriptions")
                  .delete()
                  .in("id", duplicateDetectedIds)
                  .eq("user_id", userId);
                if (duplicateDeleteError) {
                  errors.push(String(duplicateDeleteError.message || "duplicate detected subscription cleanup failed"));
                }
              }
              skipped += 1;
              continue;
            }

            const updatePayload: Record<string, any> = {
              is_detected: !isApprovedForSync,
              status: isApprovedForSync ? "active" : "pending",
            };
            if (domain && normalizeDomain(existing.website_domain) !== domain) updatePayload.website_domain = domain;
            if (!isApprovedForSync && existing.is_detected === true) {
              const detectedAmount = Number(detected?.amount ?? detected?.detectedPrice ?? detected?.price);
              if (Number.isFinite(detectedAmount) && detectedAmount > 0) updatePayload.amount = detectedAmount;
              if (typeof detected?.currency === "string" && detected.currency.trim()) {
                updatePayload.currency = detected.currency.trim().toUpperCase();
              }
              if (typeof detected?.frequency === "string" && detected.frequency.trim()) {
                updatePayload.frequency = detected.frequency.trim().toLowerCase();
              }
              if (typeof detected?.detectedRenewalDate === "string" && detected.detectedRenewalDate.trim()) {
                const parsedRenewal = toDateOnlyLocal(detected.detectedRenewalDate.trim());
                if (parsedRenewal) updatePayload.next_billing_at = formatDateLocal(parsedRenewal);
              }
              if (typeof detected?.planName === "string" && detected.planName.trim()) {
                updatePayload.description = detected.planName.trim();
              }
              updatePayload.updated_at = new Date().toISOString();
            }
            const { error: updateError } = await supabase
              .from("subscriptions")
              .update(updatePayload)
              .eq("id", existing.id);
            if (!updateError) persisted += 1;
            else errors.push(String(updateError.message || "subscription update failed"));
            continue;
          }

          const createdName = serviceName || domain || "Unknown subscription";
          const createdAmount = Number(detected?.amount ?? detected?.detectedPrice ?? detected?.price ?? 0);
          const createdCurrency = typeof detected?.currency === "string" && detected.currency.trim()
            ? detected.currency.trim().toUpperCase()
            : "USD";
          const createdFrequency = typeof detected?.frequency === "string" && detected.frequency.trim()
            ? detected.frequency.trim().toLowerCase()
            : "monthly";
          const createdStatus = isApprovedForSync ? "active" : "pending";
          const createdRenewal = typeof detected?.detectedRenewalDate === "string" && detected.detectedRenewalDate.trim()
            ? detected.detectedRenewalDate.trim()
            : null;
          const fallbackRenewal = createdRenewal || toIsoDateString(new Date(new Date().getFullYear(), new Date().getMonth() + 1, new Date().getDate()));

          const { error: insertError } = await supabase
            .from("subscriptions")
            .insert({
              id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
              user_id: userId,
              name: createdName,
              category: "other",
              amount: Number.isFinite(createdAmount) ? createdAmount : 0,
              currency: createdCurrency,
              frequency: createdFrequency,
              status: createdStatus,
              website_domain: domain || null,
              is_detected: !isApprovedForSync,
              next_billing_at: fallbackRenewal,
              description: typeof detected?.planName === 'string' && detected.planName.trim() ? detected.planName.trim() : null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });
          if (!insertError) persisted += 1;
          else errors.push(String(insertError.message || "subscription insert failed"));
        }

        if (subscriptions.length > 0 && persisted === 0 && skipped === 0) {
          return sendJson({
            error: "No detected subscriptions were persisted",
            received: subscriptions.length,
            persisted,
            skipped,
            errors: errors.slice(0, 5),
          }, { status: 500 });
        }

        return sendJson({
          success: true,
          received: subscriptions.length,
          persisted,
          skipped,
          errors: errors.slice(0, 5),
          message: "Detected subscriptions received"
        });
      } catch (err) {
        console.error("[Extension] Error processing detected subscriptions:", err);
        return sendJson(
          { error: "Failed to process detected subscriptions" },
          { status: 500 }
        );
      }
    }

    // Extension session scan endpoint
    if (pathname === "/extension/session-scan" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json() as { domains?: string[]; cookies?: any; scannedAt?: number };
        const { domains = [], scannedAt = Date.now() } = body;

        console.log(`[Extension] Session scan: found ${domains.length} authenticated domains`);

        // Acknowledge session scan - actual subscription tracking happens via /extension/usage-sync
        return sendJson({
          success: true,
          domainsProcessed: domains.length,
          message: "Session scan data received"
        });
      } catch (err) {
        console.error("[Extension] Error processing session scan:", err);
        return sendJson(
          { error: "Failed to process session scan" },
          { status: 500 }
        );
      }
    }

    if (pathname === "/extension/download" && req.method === "GET") {
      const zipUrl = Deno?.env?.get("EXTENSION_ZIP_URL")?.trim();
      if (zipUrl) {
        try {
          const response = await fetch(zipUrl);
          if (response.ok) {
            const body = await response.arrayBuffer();
            return new Response(body, {
              status: 200,
              headers: {
                "Content-Type": "application/zip",
                "Content-Disposition": 'attachment; filename="subveris-extension.zip"',
                "Cache-Control": "no-store",
              },
            });
          }
          console.error("Extension download fetch failed:", response.status, response.statusText);
        } catch (error) {
          console.error("Extension download fetch exception:", error);
        }
      }
      return sendJson({ error: "Extension download unavailable" }, { status: 404 });
    }

    if (pathname === "/cancellation-guides/scan" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) return sendJson({ error: "Login required" }, { status: 401 });
      const body = await req.json().catch(() => ({}));
      const websiteUrl = typeof body?.websiteUrl === "string" ? body.websiteUrl.trim() : "";
      if (!websiteUrl) return sendJson({ error: "Provider website URL is required" }, { status: 400 });
      try {
        const result = await scanProviderWebsite(websiteUrl);
        return sendJson({
          ...result,
          note: "Only public pages were scanned. The user must sign in and complete cancellation with the provider.",
        });
      } catch (error) {
        return sendJson({ error: error instanceof Error ? error.message : "Unable to scan provider website" }, { status: 400 });
      }
    }

    // Get subscriptions
    if (pathname === "/subscriptions" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        // 401, not an empty list: the extension replaced its subscription list
        // with [] when a token was refused, and then stopped measuring usage.
        return sendJson({ error: "Login required" }, { status: 401 });
      }

      const page = Number(url.searchParams.get("page") || "1");
      const perPage = Number(url.searchParams.get("perPage") || "1000");
      const includeDetected = url.searchParams.get("includeDetected") === "true";
      const excludeDetected = !includeDetected && url.searchParams.get("excludeDetected") !== "false";

      try {
        await advanceOverdueRenewalDates(userId, getRequestTimeZone(url) || "UTC");
        const { subscriptions, count } = await loadSubscriptions(userId, page, perPage, excludeDetected);
        return sendJson(subscriptions, {
          headers: {
            "x-total-count": String(count),
          },
        });
      } catch (err) {
        console.error("Error fetching subscriptions:", err);
        return sendJson({ error: "Failed to fetch subscriptions" }, { status: 500 });
      }
    }

    // Update subscription fields
    if (pathname.match(/^\/subscriptions\/[^/]+$/) && req.method === "PATCH") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Login required" }, { status: 401 });
      }

      const subscriptionId = pathname.split('/')[2];
      const body = await req.json();
      if (!subscriptionId) {
        return sendJson({ error: "Missing subscription ID" }, { status: 400 });
      }

      // Validate input fields
      const validationErrors = validateSubscription(body);
      if (validationErrors.length > 0) {
        return sendJson({ error: validationErrors.join('; ') }, { status: 400 });
      }

      if (body.status === "active") {
        const { data: existingSubscription, error: existingSubscriptionError } = await supabase
          .from("subscriptions")
          .select("id, status")
          .eq("id", subscriptionId)
          .eq("user_id", userId)
          .maybeSingle();
        if (existingSubscriptionError) {
          console.error("[Subscriptions] Failed to verify subscription status:", existingSubscriptionError);
          return sendJson({ error: "Failed to verify subscription status" }, { status: 500 });
        }
        if (!existingSubscription) {
          return sendJson({ error: "Subscription not found" }, { status: 404 });
        }

        const { data: userPlan, error: userPlanError } = await supabase
          .from("user_subscriptions")
          .select("plan_type, status")
          .eq("user_id", userId)
          .maybeSingle();
        if (userPlanError) {
          console.error("[Subscriptions] Failed to verify user plan:", userPlanError);
          return sendJson({ error: "Failed to verify subscription plan" }, { status: 500 });
        }
        const planType = String(userPlan?.plan_type || "free").toLowerCase();
        const planStatus = String(userPlan?.status || "active").toLowerCase();
        const isPaidPlan = ["premium", "family"].includes(planType) &&
          ["active", "trialing"].includes(planStatus);
        if (!isPaidPlan && existingSubscription.status !== "active") {
          const { count, error: countError } = await supabase
            .from("subscriptions")
            .select("id", { count: "exact", head: true })
            .eq("user_id", userId)
            .eq("status", "active");
          if (countError) {
            console.error("[Subscriptions] Failed to enforce Free plan limit:", countError);
            return sendJson({ error: "Failed to validate subscription limit" }, { status: 500 });
          }
          if ((count || 0) >= 3) {
            return sendJson(
              { error: "Free plan is limited to 3 active subscriptions. Upgrade to add more." },
              { status: 403 }
            );
          }
        }
      }

      const updates: any = {};
      if (body.nextBillingDate) {
        // Normalize incoming date to a local date-only string (YYYY-MM-DD)
        const parsed = toDateOnlyLocal(body.nextBillingDate);
        if (parsed) {
          updates.next_billing_at = formatDateLocal(parsed);
        } else {
          // Fallback to raw value if parsing failed
          updates.next_billing_at = body.nextBillingDate;
        }
      }
      if (body.status) {
        updates.status = body.status;
      }
      if (body.isDetected !== undefined || body.is_detected !== undefined) {
        updates.is_detected = Boolean(body.isDetected ?? body.is_detected);
      }
      if (body.usageCount !== undefined) {
        updates.usage_count = body.usageCount;
      }
      if (body.monthlyUsageCount !== undefined) {
        updates.monthly_usage_count = body.monthlyUsageCount;
      }
      if (body.name !== undefined) {
        updates.name = body.name;
      }
      if (body.category !== undefined) {
        updates.category = body.category;
      }
      if (body.frequency !== undefined) {
        updates.frequency = body.frequency;
      }
      if (body.amount !== undefined) {
        updates.amount = body.amount;
      }
      if (body.websiteDomain !== undefined) {
        updates.website_domain = body.websiteDomain || null;
      }
      if (body.websiteUrl !== undefined) {
        updates.website_url = body.websiteUrl || null;
      }

      if (body.nextBillingDate) {
        console.log(`[API] PATCH /subscriptions/${subscriptionId} incoming nextBillingDate:`, body.nextBillingDate);
        const { data: existingSub, error: existingError } = await supabase
          .from('subscriptions')
          .select('next_billing_at, billing_month')
          .eq('id', subscriptionId)
          .eq('user_id', userId)
          .maybeSingle();

        if (existingError) {
          console.warn(`[API] PATCH /subscriptions/${subscriptionId} existing subscription lookup error:`, existingError.message);
        }

        if (existingSub) {
          const parsedNewDate = toDateOnlyLocal(body.nextBillingDate);
          console.log(`[API] PATCH /subscriptions/${subscriptionId} parsedNewDate:`, parsedNewDate);
          const today = toDateOnlyLocal(new Date());
          console.log(`[API] PATCH /subscriptions/${subscriptionId} today:`, today);
          const existingRenewal = toDateOnlyLocal(existingSub.next_billing_at);
          console.log(`[API] PATCH /subscriptions/${subscriptionId} existingRenewal:`, existingRenewal);
          if (parsedNewDate && today) {
            // Once a subscription has been counted in the current month,
            // editing its next renewal must not remove that month's spend.
            const isAutoAdvance = Boolean(body.autoAdvanced);
            const currentBillingMonth = formatBillingMonth(today);
            updates.billing_month = getBillingMonthForRenewalUpdate(
              existingSub.billing_month,
              currentBillingMonth,
              existingRenewal,
              parsedNewDate,
              today,
              isAutoAdvance,
            ) || undefined;
            console.log(`[API] PATCH /subscriptions/${subscriptionId} computed billing_month:`, updates.billing_month, { autoAdvanced: isAutoAdvance });
          }
        } else {
          console.warn(`[API] PATCH /subscriptions/${subscriptionId} no matching subscription found for user ${userId}; skipping billing_month recalculation.`);
        }
      }

      if (Object.keys(updates).length === 0) {
        return sendJson({ error: "No updatable fields provided" }, { status: 400 });
      }

      try {
        console.log(`[API] PATCH /subscriptions/${subscriptionId} update payload:`, updates);
        const updated = await updateSubscription(userId, subscriptionId, updates);
        console.log(`[API] PATCH /subscriptions/${subscriptionId} update result:`, updated);
        if (!updated) {
          return sendJson({ error: "Subscription not found" }, { status: 404 });
        }
        return sendJson(updated);
      } catch (err) {
        console.error("Error updating subscription:", err);
        return sendJson(
          { error: toErrorMessage(err) || "Failed to update subscription" },
          { status: 500 }
        );
      }
    }

    // Update subscription status endpoint alias
    if (pathname.match(/^\/subscriptions\/[^/]+\/status$/) && req.method === "PATCH") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Login required" }, { status: 401 });
      }

      const subscriptionId = pathname.split('/')[2];
      const body = await req.json();
      if (!subscriptionId || !body.status) {
        return sendJson({ error: "Missing subscription ID or status" }, { status: 400 });
      }

      const allowedStatuses = new Set(["active", "unused", "to-cancel", "canceled", "deleted", "cancelling"]);
      if (typeof body.status !== "string" || !allowedStatuses.has(body.status)) {
        return sendJson({ error: "Invalid subscription status" }, { status: 400 });
      }

      if (body.status === "active") {
        const { data: existingSubscription, error: existingSubscriptionError } = await supabase
          .from("subscriptions")
          .select("id, status")
          .eq("id", subscriptionId)
          .eq("user_id", userId)
          .maybeSingle();
        if (existingSubscriptionError) {
          console.error("[Subscriptions] Failed to verify subscription status:", existingSubscriptionError);
          return sendJson({ error: "Failed to verify subscription status" }, { status: 500 });
        }
        if (!existingSubscription) {
          return sendJson({ error: "Subscription not found or not owned by the current user" }, { status: 404 });
        }

        const { data: userPlan, error: userPlanError } = await supabase
          .from("user_subscriptions")
          .select("plan_type, status")
          .eq("user_id", userId)
          .maybeSingle();
        if (userPlanError) {
          console.error("[Subscriptions] Failed to verify user plan:", userPlanError);
          return sendJson({ error: "Failed to verify subscription plan" }, { status: 500 });
        }
        const planType = String(userPlan?.plan_type || "free").toLowerCase();
        const planStatus = String(userPlan?.status || "active").toLowerCase();
        const isPaidPlan = ["premium", "family"].includes(planType) &&
          ["active", "trialing"].includes(planStatus);
        if (!isPaidPlan && existingSubscription.status !== "active") {
          const { count, error: countError } = await supabase
            .from("subscriptions")
            .select("id", { count: "exact", head: true })
            .eq("user_id", userId)
            .eq("status", "active");
          if (countError) {
            console.error("[Subscriptions] Failed to enforce Free plan limit:", countError);
            return sendJson({ error: "Failed to validate subscription limit" }, { status: 500 });
          }
          if ((count || 0) >= 3) {
            return sendJson(
              { error: "Free plan is limited to 3 active subscriptions. Upgrade to add more." },
              { status: 403 }
            );
          }
        }
      }

      console.log(`[API] PATCH /subscriptions/${subscriptionId}/status requested by user ${userId} with status=${body.status}`);

      try {
        const statusUpdates: Record<string, unknown> = { status: body.status };
        if (body.status === "canceled") {
          statusUpdates.canceled_at = new Date().toISOString();
        }
        if (body.status === "deleted") {
          statusUpdates.deleted_at = new Date().toISOString();
        }
        const updated = await updateSubscription(userId, subscriptionId, statusUpdates);
        if (!updated) {
          console.warn(`[API] PATCH /subscriptions/${subscriptionId}/status failed: no matching subscription for user ${userId}`);
          return sendJson({ error: "Subscription not found or not owned by the current user" }, { status: 404 });
        }
        return sendJson(updated);
      } catch (err) {
        console.error("Error updating subscription status:", err);
        return sendJson(
          { error: toErrorMessage(err) || "Failed to update subscription status" },
          { status: 500 }
        );
      }
    }

    if (pathname.match(/^\/subscriptions\/[^/]+\/confirm-cancellation$/) && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) return sendJson({ error: "Login required" }, { status: 401 });

      const subscriptionId = pathname.split('/')[2];
      if (!subscriptionId) return sendJson({ error: "Missing subscription ID" }, { status: 400 });

      try {
        const existing = await getSubscriptionById(userId, subscriptionId);
        if (!existing) return sendJson({ error: "Subscription not found" }, { status: 404 });

        const monthlySavings = calculateMonthlyCost(
          Number(existing.amount || 0),
          existing.frequency,
          existing.billing_cycle || existing.billingCycle
        );
        const updated = await updateSubscription(userId, subscriptionId, {
          status: "canceled",
          canceled_at: new Date().toISOString(),
          cancellation_confirmed_at: new Date().toISOString(),
          estimated_monthly_savings: Number(monthlySavings.toFixed(2)),
          estimated_annual_savings: Number((monthlySavings * 12).toFixed(2)),
        });

        return sendJson({
          success: true,
          subscription: updated,
          confirmedSavings: {
            monthly: Number(monthlySavings.toFixed(2)),
            annual: Number((monthlySavings * 12).toFixed(2)),
            currency: existing.currency || "USD",
          },
        });
      } catch (err) {
        console.error("Error confirming cancellation:", err);
        return sendJson({ error: toErrorMessage(err) || "Failed to confirm cancellation" }, { status: 500 });
      }
    }

    // Update subscription usage count
    if (pathname.match(/^\/subscriptions\/[^/]+\/usage$/) && req.method === "PATCH") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Login required" }, { status: 401 });
      }

      const subscriptionId = pathname.split('/')[2];
      const body = await req.json();
      if (!subscriptionId || body.monthlyUsageCount === undefined) {
        return sendJson({ error: "Missing subscription ID or monthlyUsageCount" }, { status: 400 });
      }

      try {
        const timeZone = getRequestTimeZone(url) || "UTC";
        const now = new Date();
        const currentMonth = getBillingMonth(now, timeZone);
        const existing = await getSubscriptionById(userId, subscriptionId);
        const existingMonth = (existing as any)?.usage_month || null;
        const normalizedMonthlyUsageCount = existingMonth === currentMonth
          ? Number(body.monthlyUsageCount ?? 0)
          : Number(body.monthlyUsageCount ?? 0);
        const updated = await updateSubscription(userId, subscriptionId, {
          usage_count: normalizedMonthlyUsageCount,
          monthly_usage_count: normalizedMonthlyUsageCount,
          usage_month: currentMonth,
          last_used_at: now.toISOString(),
        }, timeZone);
        return sendJson(updated || { success: true });
      } catch (err) {
        console.error("Error updating subscription usage:", err);
        return sendJson(
          { error: toErrorMessage(err) || "Failed to update subscription usage" },
          { status: 500 }
        );
      }
    }

    // Log subscription usage
    if (pathname.match(/^\/subscriptions\/[^/]+\/log-usage$/) && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Login required" }, { status: 401 });
      }

      const subscriptionId = pathname.split('/')[2];
      if (!subscriptionId) {
        return sendJson({ error: "Missing subscription ID" }, { status: 400 });
      }

      try {
        const timeZone = getRequestTimeZone(url) || "UTC";
        const updated = await incrementSubscriptionUsageCount(userId, subscriptionId, timeZone);
        if (updated) {
          // Manual logs feed the same daily usage history as automatic tracking.
          const { error: manualError } = await supabase.rpc("record_subscription_usage", {
            p_event_id: null,
            p_user_id: userId,
            p_subscription_id: subscriptionId,
            p_usage_date: getZonedDateString(new Date(), timeZone),
            p_active_seconds: 0,
            p_idle_seconds: 0,
            p_background_seconds: 0,
            p_sessions: 0,
            p_manual_sessions: 1,
          });
          if (manualError) console.warn("[Usage] Manual log not added to daily history:", manualError.code || manualError.message);
        }
        return sendJson(updated || { success: true });
      } catch (err) {
        console.error("Exception logging subscription usage:", err);
        return sendJson({ error: "Failed to log usage" }, { status: 500 });
      }
    }

    // Schedule a cancellation request
    if (pathname.match(/^\/subscriptions\/[^/]+\/schedule-cancellation$/) && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Login required" }, { status: 401 });
      }

      const subscriptionId = pathname.split('/')[2];
      if (!subscriptionId) {
        return sendJson({ error: "Missing subscription ID" }, { status: 400 });
      }

      try {
        const body = await req.json().catch(() => ({}));
        const scheduledDate = typeof body?.scheduledDate === "string" ? body.scheduledDate.trim() : "";
        const cancellationUrl = typeof body?.cancellationUrl === "string" ? body.cancellationUrl.trim() : "";

        if (!scheduledDate) {
          return sendJson({ error: "A cancellation date is required" }, { status: 400 });
        }

        const parsedScheduledDate = new Date(`${scheduledDate}T00:00:00`);
        const tomorrow = new Date();
        tomorrow.setHours(0, 0, 0, 0);
        tomorrow.setDate(tomorrow.getDate() + 1);
        if (Number.isNaN(parsedScheduledDate.getTime()) || parsedScheduledDate < tomorrow) {
          return sendJson({ error: "Cancellation date must be a valid date starting tomorrow" }, { status: 400 });
        }

        if (cancellationUrl) {
          try {
            const parsedUrl = new URL(cancellationUrl);
            if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
              return sendJson({ error: "Cancellation link must use HTTP or HTTPS" }, { status: 400 });
            }
          } catch {
            return sendJson({ error: "Cancellation link must be a valid URL" }, { status: 400 });
          }
        }

        const updated = await updateSubscription(userId, subscriptionId, {
          status: "to-cancel",
          scheduled_cancellation_date: scheduledDate,
          cancellation_url: cancellationUrl || null,
        });
        return sendJson(updated || { success: true });
      } catch (err) {
        console.error("Error scheduling cancellation:", err);
        return sendJson({ error: "Failed to schedule cancellation" }, { status: 500 });
      }
    }

    // Send cancellation reminder
    if (pathname.match(/^\/subscriptions\/[^/]+\/send-cancellation-reminder$/) && req.method === "POST") {
      return sendJson({ success: true });
    }

    // Delete subscription
    if (pathname.match(/^\/subscriptions\/[^/]+$/) && req.method === "DELETE") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Login required" }, { status: 401 });
      }

      const subscriptionId = pathname.split('/')[2];
      if (!subscriptionId) {
        return sendJson({ error: "Missing subscription ID" }, { status: 400 });
      }

      try {
        const deleted = await deleteSubscription(userId, subscriptionId);
        if (!deleted) {
          return sendJson({ error: "Subscription not found or not owned by the current user" }, { status: 404 });
        }
        return sendJson({ success: true });
      } catch (err) {
        console.error("Error deleting subscription:", err);
        return sendJson({ error: "Failed to delete subscription" }, { status: 500 });
      }
    }

    // Get premium status
    if (pathname === "/user/premium-status" && req.method === "GET") {
      const userId = await extractUserId(req);
      
      if (!userId) {
        // authenticated: false tells the extension its token was refused, so it
        // keeps the plan it knows instead of switching tracking off.
        return sendJson({
          authenticated: false,
          isPremium: false,
          planType: "free",
          status: "free",
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null,
        });
      }

      try {
        // Get user's subscription data from the user_subscriptions table
        const { data: userData, error: userError } = await supabase
          .from("user_subscriptions")
          .select("stripe_subscription_id, stripe_price_id, plan_type, status, current_period_end, cancel_at_period_end")
          .eq("user_id", userId)
          .maybeSingle();

        if (userError || !userData) {
          console.log("No subscription found for user:", userId);
          return sendJson({
            isPremium: false,
            planType: "free",
            status: "active",
            cancelAtPeriodEnd: false,
            currentPeriodEnd: null,
            stripeSubscriptionId: null,
          });
        }

        const now = new Date();
        const periodEnd = userData.current_period_end ? new Date(userData.current_period_end) : null;
        const expiredScheduledCancellation = Boolean(
          userData.cancel_at_period_end && periodEnd && periodEnd <= now
        );
        const effectiveStatus = expiredScheduledCancellation ? "canceled" : (userData.status || "active");
        const rawPlanType: "free" | "premium" | "family" = (userData.plan_type || "free") as "free" | "premium" | "family";
        const isPremium = (rawPlanType === "premium" || rawPlanType === "family") && effectiveStatus === "active";
        const planType: "free" | "premium" | "family" = isPremium ? rawPlanType : "free";

        if (expiredScheduledCancellation) {
          await supabase
            .from("user_subscriptions")
            .update({
              status: "canceled",
              plan_type: "free",
              cancel_at_period_end: false,
              updated_at: new Date().toISOString(),
            })
            .eq("user_id", userId);
        }

        let currency = "USD";
        try {
          const { data: userRow } = await supabase
            .from('users')
            .select('currency')
            .eq('id', userId)
            .maybeSingle();

          const rawCurrency = String(userRow?.currency || "USD").toUpperCase();
          if (/^[A-Z]{3}$/.test(rawCurrency)) {
            currency = rawCurrency;
          }
        } catch (currencyError) {
          console.warn("[PremiumStatus] Failed to load saved currency preference:", currencyError);
        }

        return sendJson({
          isPremium,
          planType,
          status: effectiveStatus,
          currency,
          cancelAtPeriodEnd: expiredScheduledCancellation ? false : (userData.cancel_at_period_end || false),
          currentPeriodEnd: userData.current_period_end,
          stripeSubscriptionId: userData.stripe_subscription_id ?? null,
          billingCycle: billingCycleForPriceId(userData.stripe_price_id, getStripePlanPriceIds((name) => Deno?.env?.get(name))),
        });
      } catch (err) {
        console.error("Exception fetching premium status:", err);
        return sendJson({
          isPremium: false,
          planType: "free",
          status: "active",
          currency: "USD",
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null,
        });
      }
    }

    // Get notification preferences
    if (pathname === "/account/notification-preferences" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        // select("*") so this keeps working before the product_news column exists.
        const { data, error } = await supabase
          .from("notification_preferences")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle();

        if (error || !data) {
          // Return defaults for new users. Product news stays off until the user opts in.
          return sendJson({
            emailNotifications: true,
            pushNotifications: true,
            weeklyDigest: true,
            productNews: false,
          });
        }

        return sendJson({
          emailNotifications: data.email_notifications ?? true,
          pushNotifications: data.push_notifications ?? true,
          weeklyDigest: data.weekly_digest ?? true,
          productNews: data.product_news === true,
        });
      } catch (error) {
        console.error("[Preferences] Error fetching:", error);
        return sendJson({ error: "Failed to fetch preferences" }, { status: 500 });
      }
    }

    // Update notification preferences
    if (pathname === "/account/notification-preferences" && req.method === "PATCH") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json();
        const values: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (typeof body?.emailNotifications === "boolean") values.email_notifications = body.emailNotifications;
        if (typeof body?.pushNotifications === "boolean") values.push_notifications = body.pushNotifications;
        if (typeof body?.weeklyDigest === "boolean") values.weekly_digest = body.weeklyDigest;

        const { data: current, error: currentError } = await supabase
          .from("notification_preferences")
          .select("*")
          .eq("user_id", userId)
          .maybeSingle();
        if (currentError) throw currentError;

        // Product news (marketing email) needs explicit consent; record when it was given.
        const productNewsColumn = !current || "product_news" in current;
        const turningOnNews = typeof body?.productNews === "boolean" && body.productNews && current?.product_news !== true;
        if (typeof body?.productNews === "boolean" && productNewsColumn) {
          values.product_news = body.productNews;
          if (turningOnNews) values.product_news_consent_at = new Date().toISOString();
        }

        const saveResult = current
          ? await supabase.from("notification_preferences").update(values).eq("user_id", userId)
          : await supabase.from("notification_preferences").insert({ id: crypto.randomUUID(), user_id: userId, ...values });
        if (saveResult.error) {
          console.error("[Preferences] Error saving:", saveResult.error);
          return sendJson({ error: "Failed to save preferences" }, { status: 500 });
        }

        if (turningOnNews && values.product_news === true) {
          // Opting in again lifts an earlier unsubscribe (not a bounce or a complaint).
          const email = (await getUserEmail(userId))?.trim().toLowerCase();
          if (email) {
            const { error: liftError } = await supabase.from("marketing_suppressions").delete().eq("email", email).eq("reason", "unsubscribed");
            if (liftError) console.warn("[Preferences] Could not lift marketing unsubscribe:", liftError.message || liftError);
          }
        }

        const merged = { ...(current ?? {}), ...values };
        return sendJson({
          emailNotifications: merged.email_notifications ?? true,
          pushNotifications: merged.push_notifications ?? true,
          weeklyDigest: merged.weekly_digest ?? true,
          productNews: merged.product_news === true,
        });
      } catch (error) {
        console.error("[Preferences] Error saving:", error);
        return sendJson({ error: "Failed to save preferences" }, { status: 500 });
      }
    }

    // Initialize 2FA
    if (pathname === "/account/2fa/init" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const authToken = req.headers.get('authorization')?.replace('Bearer ', '');
      if (!authToken) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const authBase = new URL('auth/v1/', process.env.SUPABASE_URL || '').href;
        const anonKey = runtimeDeno?.env?.get('SUPABASE_ANON_KEY');
        
        const response = await fetch(new URL('factors', authBase).href, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': anonKey || '',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            friendly_name: 'Authenticator App',
            factor_type: 'totp',
            issuer: 'Subveris',
          }),
        });

        const data = await response.json().catch(() => null);
        if (!response.ok || !data || !data.id || !data.totp) {
          console.error('[2FA] init error', response.status, data);
          return sendJson({ error: "Failed to initialize 2FA" }, { status: 500 });
        }

        const otpauthUrl = data.totp.uri ?? data.totp.qr_code ?? '';
        const secret = data.totp.secret ?? (() => {
          const match = String(data.totp?.uri ?? '').match(/[?&]secret=([^&]+)/i);
          return match ? decodeURIComponent(match[1]) : '';
        })();

        console.log('[2FA][function] init response from supabase:', {
          id: data.id,
          hasTotp: !!data.totp,
          totpKeys: Object.keys(data.totp || {}),
          otpauthUrlLength: typeof otpauthUrl === 'string' ? otpauthUrl.length : 0,
          secretPresent: !!secret,
        });

        return sendJson({
          id: data.id,
          secret,
          otpauthUrl,
        });
      } catch (error) {
        console.error("[2FA] Exception initializing 2FA:", error);
        return sendJson({ error: "Failed to initialize 2FA" }, { status: 500 });
      }
    }

    // Enable 2FA (verify code)
    if (pathname === "/account/2fa" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const authToken = req.headers.get('authorization')?.replace('Bearer ', '');
      if (!authToken) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json();
        const { code, factorId } = body;

        if (!code || !factorId) {
          return sendJson({ error: "Code and factor ID are required" }, { status: 400 });
        }

        const authBase = new URL('auth/v1/', process.env.SUPABASE_URL || '').href;
        const response = await fetch(new URL(`factors/${factorId}/verify`, authBase).href, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ code }),
        });

        const verifyData = await response.json().catch(() => null);
        if (!response.ok || !verifyData) {
          console.error('[2FA] verify error', response.status, verifyData);
          return sendJson({ error: "Invalid authentication code" }, { status: 400 });
        }

        // Send 2FA enabled email notification
        try {
          const { data: userData, error: userError } = await supabase.auth.admin.getUserById(userId);
          if (!userError && userData.user?.email) {
            console.log(`[2FA] 2FA enabled for user ${userId}`);
          }
        } catch (emailError) {
          console.error("[2FA] Error sending notification email:", emailError);
        }

        return sendJson({
          success: true,
          message: "Two-factor authentication enabled",
        });
      } catch (error) {
        console.error("[2FA] Exception enabling 2FA:", error);
        return sendJson({ error: "Failed to enable 2FA" }, { status: 500 });
      }
    }

    // Export user data
    if (pathname === "/account/export" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const verifiedUserId = await extractUserId(req);
        if (verifiedUserId !== userId) {
          return sendJson({ error: "Unauthorized" }, { status: 401 });
        }

        const [userResult, subscriptions, transactionsResult, insightsResult, planResult, notificationResult, familyMembershipResult, calendarResult, affiliateProfileResult, affiliateAttributionResult, referredCommissionResult] = await Promise.all([
          supabase.from("users").select("id, email, currency").eq("id", userId).maybeSingle(),
          loadAllSubscriptions(userId),
          supabase.from("transactions").select("*").eq("user_id", userId),
          supabase.from("insights").select("*").eq("user_id", userId),
          supabase.from("user_subscriptions").select("*").eq("user_id", userId).maybeSingle(),
          supabase.from("notification_preferences").select("*").eq("user_id", userId).maybeSingle(),
          supabase.from("family_group_members").select("*").eq("user_id", userId),
          supabase.from("subscription_calendar_events").select("*").eq("user_id", userId),
          supabase.from("affiliates").select("id,creator_name,platform,audience_size,promotion_plan,status,applied_at,reviewed_at").eq("user_id", userId).maybeSingle(),
          supabase.from("affiliate_attributions").select("id,affiliate_id,clicked_at,expires_at,locked_at,first_paid_at,first_paid_plan_type").eq("user_id", userId),
          supabase.from("affiliate_commissions").select("id,amount_paid_cents,currency,commission_rate_bps,commission_amount_cents,commission_basis,status,paid_at,created_at").eq("referred_user_id", userId),
        ]);

        const affiliateId = affiliateProfileResult.data?.id;
        const [affiliateCodesResult, affiliatePayoutsResult, affiliateCommissionsResult] = affiliateId
          ? await Promise.all([
              supabase.from("affiliate_referral_codes").select("code,is_active,created_at,revoked_at").eq("affiliate_id", affiliateId),
              supabase.from("affiliate_payouts").select("amount_cents,currency,paid_at,transaction_reference,notes,created_at").eq("affiliate_id", affiliateId),
              supabase.from("affiliate_commissions").select("id,amount_paid_cents,currency,commission_rate_bps,commission_amount_cents,commission_basis,status,paid_at,created_at,reversal_reason").eq("affiliate_id", affiliateId),
            ])
          : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }];

        const queryResults = [userResult, transactionsResult, insightsResult, planResult, notificationResult, familyMembershipResult, calendarResult, affiliateProfileResult, affiliateAttributionResult, referredCommissionResult, affiliateCodesResult, affiliatePayoutsResult, affiliateCommissionsResult];
        const failedResult = queryResults.find((result: any) => result.error);
        if (failedResult) {
          throw failedResult.error;
        }

        // Intelligence data (tables exist once the 20261210 migration is applied; missing tables export as []).
        const optionalRows = async (query: PromiseLike<{ data: any; error: any }>) => {
          const { data, error } = await query;
          return error ? [] : (Array.isArray(data) ? data : data ? [data] : []);
        };
        const [usageDaily, subscriptionHistory, recommendationActions, notificationLog, trackingStatus, familyPrivacy, appFeedback, researchParticipation, researchCandidateReviews, researchAdviceFeedback, researchWeeklyCheckins] = await Promise.all([
          optionalRows(supabase.from("subscription_usage_daily").select("subscription_id,usage_date,active_seconds,idle_seconds,background_seconds,sessions,manual_sessions").eq("user_id", userId)),
          optionalRows(supabase.from("subscription_history").select("*").eq("user_id", userId)),
          optionalRows(supabase.from("savings_recommendation_actions").select("*").eq("user_id", userId)),
          optionalRows(supabase.from("notification_log").select("dedupe_key,category,channel,sent_at").eq("user_id", userId)),
          optionalRows(supabase.from("usage_tracking_status").select("*").eq("user_id", userId)),
          optionalRows(supabase.from("family_member_privacy").select("*").eq("user_id", userId)),
          optionalRows(supabase.from("app_feedback").select("rating,what_to_change,source,page,created_at").eq("user_id", userId)),
          optionalRows(supabase.from("research_participants").select("participant_code,consent_version,consented_at,withdrawn_at").eq("user_id", userId)),
          optionalRows(supabase.from("research_candidate_reviews").select("*").eq("user_id", userId)),
          optionalRows(supabase.from("research_advice_feedback").select("*").eq("user_id", userId)),
          optionalRows(supabase.from("research_weekly_checkins").select("*").eq("user_id", userId)),
        ]);

        const exportData = {
          exportDate: new Date().toISOString(),
          usageDaily,
          subscriptionHistory,
          savingsRecommendationActions: recommendationActions,
          notificationLog,
          usageTrackingStatus: trackingStatus[0] ?? null,
          familyPrivacy: familyPrivacy[0] ?? null,
          appFeedback,
          researchPilot: {
            participation: researchParticipation[0] ?? null,
            candidateReviews: researchCandidateReviews,
            adviceFeedback: researchAdviceFeedback,
            weeklyCheckins: researchWeeklyCheckins,
          },
          user: userResult.data,
          subscriptions,
          transactions: transactionsResult.data || [],
          insights: insightsResult.data || [],
          userSubscription: planResult.data,
          notificationPreferences: notificationResult.data,
          familyGroupMemberships: familyMembershipResult.data || [],
          calendarEvents: calendarResult.data || [],
          affiliateProfile: affiliateProfileResult.data,
          affiliateAttributions: affiliateAttributionResult.data || [],
          referredAffiliateCommissions: referredCommissionResult.data || [],
          affiliateReferralCodes: affiliateCodesResult.data || [],
          affiliateCommissions: affiliateCommissionsResult.data || [],
          affiliatePayouts: affiliatePayoutsResult.data || [],
        };

        return sendJson(exportData, {
          headers: {
            "Content-Disposition": "attachment; filename=subveris-data.json",
          },
        });
      } catch (error) {
        console.error("[Export] Error exporting data:", error);
        return sendJson({ error: "Failed to export data" }, { status: 500 });
      }
    }

    // Change email
    if (pathname === "/account/email" && req.method === "PATCH") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const authToken = req.headers.get('authorization')?.replace('Bearer ', '');
      if (!authToken) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json();
        const { newEmail, password } = body;

        if (!newEmail || !password) {
          return sendJson({ error: "Missing email or password" }, { status: 400 });
        }

        // Use service role to update email via Auth API
        const authBase = new URL('auth/v1/', process.env.SUPABASE_URL || '').href;
        const serviceKey = runtimeDeno?.env?.get('SUPABASE_SERVICE_ROLE_KEY');

        const response = await fetch(new URL('admin/users/' + userId, authBase).href, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'apikey': serviceKey || '',
            'Authorization': `Bearer ${serviceKey}`,
          },
          body: JSON.stringify({
            email: newEmail,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          console.error('[Email] Update failed:', response.status, errorData);
          return sendJson({ error: errorData.message || "Failed to update email" }, { status: response.status });
        }

        console.log('[Email] Updated for user:', userId);
        return sendJson({ success: true, email: newEmail });
      } catch (error) {
        console.error("[Email] Exception updating email:", error);
        return sendJson({ error: "Failed to update email" }, { status: 500 });
      }
    }

    // Change password
    if (pathname === "/account/password" && req.method === "PATCH") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const authToken = req.headers.get('authorization')?.replace('Bearer ', '');
      if (!authToken) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json();
        const { newPassword } = body;

        if (!newPassword || newPassword.length < 6) {
          return sendJson({ error: "Password must be at least 6 characters" }, { status: 400 });
        }

        // Use service role to update password via Auth API
        const authBase = new URL('auth/v1/', process.env.SUPABASE_URL || '').href;
        const serviceKey = runtimeDeno?.env?.get('SUPABASE_SERVICE_ROLE_KEY');

        const response = await fetch(new URL('admin/users/' + userId, authBase).href, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'apikey': serviceKey || '',
            'Authorization': `Bearer ${serviceKey}`,
          },
          body: JSON.stringify({
            password: newPassword,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          console.error('[Password] Update failed:', response.status, errorData);
          return sendJson({ error: errorData.message || "Failed to update password" }, { status: response.status });
        }

        console.log('[Password] Updated for user:', userId);
        return sendJson({ success: true });
      } catch (error) {
        console.error("[Password] Exception updating password:", error);
        return sendJson({ error: "Failed to update password" }, { status: 500 });
      }
    }

    // Delete account
    if (pathname === "/account" && req.method === "DELETE") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const verifiedUserId = await extractUserId(req);
        if (verifiedUserId !== userId) {
          return sendJson({ error: "Unauthorized" }, { status: 401 });
        }

        // Delete child records before their referenced subscriptions and groups.
        const deleteResults = await Promise.all([
          supabase.from('subscription_calendar_events').delete().eq('user_id', userId),
          supabase.from('cost_splits').delete().eq('user_id', userId),
          supabase.from('shared_subscriptions').delete().eq('shared_by_user_id', userId),
          supabase.from('family_group_members').delete().eq('user_id', userId),
          supabase.from('insights').delete().eq('user_id', userId),
          supabase.from('transactions').delete().eq('user_id', userId),
          supabase.from('user_subscriptions').delete().eq('user_id', userId),
          supabase.from('push_subscriptions').delete().eq('user_id', userId),
          supabase.from('family_group_plan_backups').delete().eq('user_id', userId),
          supabase.from('family_group_settings').delete().eq('owner_id', userId),
          supabase.from('subscriptions').delete().eq('user_id', userId),
          supabase.from('notification_preferences').delete().eq('user_id', userId),
          supabase.from('users').delete().eq('id', userId),
          supabase.from('family_groups').delete().eq('owner_id', userId),
        ]);

        // Verify deletion succeeded (no errors)
        for (const result of deleteResults) {
          if (result.error) {
            console.error('[Account] Delete data failed:', result.error);
            return sendJson({ error: "Failed to delete some user data" }, { status: 500 });
          }
        }

        // Marketing email history holds the address; a missing table (migration not run) must not block deletion.
        const marketingSends = await supabase.from('marketing_email_sends').delete().eq('user_id', userId);
        if (marketingSends.error) console.warn('[Account] Could not delete marketing email history:', marketingSends.error.message || marketingSends.error);
        const marketingSignup = await supabase.from('marketing_signup_attributions').delete().eq('user_id', userId);
        if (marketingSignup.error) console.warn('[Account] Could not delete campaign sign-up record:', marketingSignup.error.message || marketingSignup.error);
        // Research pilot rows also cascade with the auth user; deleted here so they go even if that step fails.
        for (const table of ['research_candidate_reviews', 'research_advice_feedback', 'research_weekly_checkins', 'research_participants']) {
          const result = await supabase.from(table).delete().eq('user_id', userId);
          if (result.error) console.warn('[Account] Could not delete research pilot rows:', table, result.error.code || 'database error');
        }

        console.log('[Account] Deleted user data for:', userId);

        // Delete user from Auth using service role
        const authBase = new URL('auth/v1/', process.env.SUPABASE_URL || '').href;
        const serviceKey = runtimeDeno?.env?.get('SUPABASE_SERVICE_ROLE_KEY');

        const response = await fetch(new URL('admin/users/' + userId, authBase).href, {
          method: 'DELETE',
          headers: {
            'apikey': serviceKey || '',
            'Authorization': `Bearer ${serviceKey}`,
          },
        });

        if (!response.ok && response.status !== 404) {
          const errorData = await response.json().catch(() => ({}));
          console.error('[Account] Delete auth failed:', response.status, errorData);
          return sendJson({ error: errorData.message || "Failed to delete account" }, { status: response.status });
        }

        console.log('[Account] Deleted auth user:', userId);

        // Verify deletion: query to ensure no user data remains
        const verifyDeleted = await Promise.all([
          supabase.from('subscriptions').select('id').eq('user_id', userId).limit(1),
          supabase.from('users').select('id').eq('id', userId).limit(1),
        ]);

        if (verifyDeleted[0].data?.length || verifyDeleted[1].data?.length) {
          console.error('[Account] Verification failed: some data still exists after deletion');
          return sendJson({ error: "Failed to verify account deletion" }, { status: 500 });
        }

        return sendJson({ success: true });
      } catch (error) {
        console.error("[Account] Exception deleting account:", error);
        return sendJson({ error: "Failed to delete account" }, { status: 500 });
      }
    }

    // Update user currency preference
    if (pathname === "/user/currency" && req.method === "PATCH") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json();
        const currency = String(body.currency || '').toUpperCase();

        // Validate currency code (3-letter uppercase)
        if (!currency || !/^[A-Z]{3}$/.test(currency)) {
          return sendJson({ error: "Invalid currency code" }, { status: 400 });
        }

        // Update user metadata in auth
        try {
          await supabase.auth.admin.updateUserById(userId, {
            user_metadata: { currency }
          });
        } catch (authError) {
          console.warn("[Currency] Auth update error:", authError);
        }

        // The users table is what every browser reads back, so a failed write must not look like success.
        // (supabase-js returns errors instead of throwing them.)
        const { error: dbError } = await supabase.from('users').upsert({ id: userId, currency }, { onConflict: 'id' });
        if (dbError) {
          console.error("[Currency] Failed to save currency in users table:", dbError.code || dbError.message);
          return sendJson({ error: "Failed to save currency" }, { status: 500 });
        }

        return sendJson({ currency, saved: true });
      } catch (error) {
        console.error("[Currency] Error updating currency:", error);
        return sendJson({ error: "Failed to update currency" }, { status: 500 });
      }
    }

    // Browser extension usage sync endpoint
    if ((pathname === "/track-usage-for-all-members" || pathname === "/track-usage-by-domain" || pathname === "/extension/usage-sync") && req.method === "POST") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return sendJson({ error: "Invalid request body" }, { status: 400 });
      }

      if (!supabaseAuth || !supabase) {
        return sendJson({ error: "Authentication service is unavailable" }, { status: 503 });
      }

      let userId: string | null = null;
      let authUser: any = null;

      try {
        userId = await extractUserId(req);
        if (!userId) {
          return sendJson({ error: "Unauthorized" }, { status: 401 });
        }

        if (!userId) {
          return sendJson({ error: "User ID is required" }, { status: 400 });
        }

        const { data: userSubscription, error: userSubscriptionError } = await supabase
          .from("user_subscriptions")
          .select("plan_type, status")
          .eq("user_id", userId)
          .maybeSingle();

        let planType: "free" | "premium" | "family" = "free";
        if (!userSubscriptionError && userSubscription) {
          const rawPlanType = String(userSubscription.plan_type || "free").toLowerCase();
          const normalizedPlanType = rawPlanType === "premium" || rawPlanType === "family" ? rawPlanType : "free";
          const effectiveStatus = String(userSubscription.status || "active").toLowerCase();
          const isActivePlan = effectiveStatus === "active" || effectiveStatus === "trialing";
          planType = (normalizedPlanType === "premium" || normalizedPlanType === "family") && isActivePlan ? normalizedPlanType : "free";
        }

        const { count: subscriptionCount, error: subscriptionCountError } = await supabase
          .from("subscriptions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId);

        if (subscriptionCountError) {
          console.error("[Extension Sync] Failed to count subscriptions:", subscriptionCountError);
          return sendJson({ error: "Failed to validate subscription access" }, { status: 500 });
        }

        if (planType === "free") {
          const count = Number(subscriptionCount || 0);
          if (count >= 3) {
            return sendJson(
              { error: "Subscription limit reached for Free Tier. Upgrade to Premium." },
              { status: 403 }
            );
          }

          return sendJson(
            { error: "Browser extension tracking is unavailable for Free Tier. Upgrade to Premium." },
            { status: 403 }
          );
        }

        // Periodic "extension is alive" ping: lets Subveris tell "not used" apart from "not measured".
        if (body.heartbeatOnly === true) {
          const { error: heartbeatError } = await supabase.rpc("touch_usage_tracking", {
            p_user_id: userId,
            p_date: getZonedDateString(new Date(), getRequestTimeZone(url) || "UTC"),
            p_version: typeof body.extensionVersion === "string" ? body.extensionVersion : null,
          });
          return sendJson({ success: !heartbeatError, heartbeat: true });
        }

        const discoveredDomains = Array.isArray(body.discoveredDomains)
          ? body.discoveredDomains.filter((value: unknown): value is string => typeof value === "string" && value.trim() !== "")
          : [];
        const fallbackDomain = normalizeDomain(typeof body.domain === "string"
          ? body.domain
          : typeof body.hostname === "string"
            ? body.hostname
            : null);
        if (fallbackDomain && !discoveredDomains.includes(fallbackDomain)) {
          discoveredDomains.push(fallbackDomain);
        }

        const familyTrackableUserIds = await getFamilyTrackableUserIds(userId);
        const createdDomains: string[] = [];
        for (const discoveredDomain of discoveredDomains) {
          const normalizedDiscoveredDomain = normalizeDomain(discoveredDomain);
          if (!normalizedDiscoveredDomain) {
            continue;
          }

          const { data: existingDiscoveries, error: discoveryLookupError } = familyTrackableUserIds.length > 0
            ? await supabase
              .from("subscriptions")
              .select("id, name, website_domain, status, is_detected")
              .in("user_id", familyTrackableUserIds)
              .neq("status", "deleted")
            : await supabase
              .from("subscriptions")
              .select("id, name, website_domain, status, is_detected")
              .eq("user_id", userId)
              .neq("status", "deleted");

          if (discoveryLookupError) {
            console.warn("[Extension Sync] Failed to lookup discovered domain:", discoveryLookupError);
            continue;
          }

          const normalizedDiscoveredName = normalizedDiscoveredDomain
            .split(".")[0]
            .replace(/[-_]/g, " ")
            .trim();
          const existingDiscovery = (existingDiscoveries || []).find((subscription: any) => {
            const existingDomain = normalizeDomain(subscription.website_domain);
            const existingName = String(subscription.name || "")
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, " ")
              .trim();
            const isStripeBillingSubscription =
              existingName.includes("stripe") ||
              existingName.endsWith(" plan") && existingName.includes("premium");
            if (isStripeBillingSubscription) return false;
            return existingDomain === normalizedDiscoveredDomain ||
              existingName === normalizedDiscoveredName ||
              existingName.includes(normalizedDiscoveredName) ||
              normalizedDiscoveredName.includes(existingName);
          });

          if (existingDiscovery) {
            const detectedPlanName = typeof body.detectedPlanName === "string" && body.detectedPlanName.trim()
              ? body.detectedPlanName.trim()
              : null;
            const detectedServiceName = typeof body.serviceName === "string" && body.serviceName.trim()
              ? body.serviceName.trim()
              : null;
            const combinedDetectedName = detectedPlanName && detectedServiceName &&
              !detectedPlanName.toLowerCase().includes(detectedServiceName.toLowerCase())
              ? detectedServiceName.toLowerCase().includes(detectedPlanName.toLowerCase())
                ? detectedServiceName
                : `${detectedServiceName} ${detectedPlanName}`
              : detectedPlanName || detectedServiceName;
            const existingName = String(existingDiscovery.name || "").toLowerCase().trim();
            const shouldUseDetectedName = Boolean(
              combinedDetectedName &&
              (existingDiscovery.is_detected || existingName === normalizedDiscoveredDomain || !existingName)
            );
            const existingUpdate: Record<string, string> = {};
            if (normalizeDomain(existingDiscovery.website_domain) !== normalizedDiscoveredDomain) {
              existingUpdate.website_domain = normalizedDiscoveredDomain;
            }
            if (shouldUseDetectedName) {
              existingUpdate.name = combinedDetectedName;
            }
            if (Object.keys(existingUpdate).length > 0) {
              const { error: existingUpdateError } = await supabase
                .from("subscriptions")
                .update(existingUpdate)
                .eq("id", existingDiscovery.id)
                .eq("user_id", userId);
              if (existingUpdateError) {
                console.warn("[Extension Sync] Failed to update existing subscription details:", existingUpdateError);
              }
            }
            continue;
          }

          const detectedBillingCycle = normalizeBillingCycle(body.detectedBillingCycle ?? body.billingCycle ?? null);
          const detectedRenewalDate = normalizeRenewalDate(body.detectedRenewalDate ?? body.nextRenewalDate ?? null);
          const detectedPrice = typeof body.detectedPrice === "number" && Number.isFinite(body.detectedPrice)
            ? body.detectedPrice
            : null;
          const detectedPlanName = typeof body.detectedPlanName === "string" && body.detectedPlanName.trim()
            ? body.detectedPlanName.trim()
            : null;
          const detectedServiceName = typeof body.serviceName === "string" && body.serviceName.trim()
            ? body.serviceName.trim()
            : null;
          if (!(detectedPrice > 0 && detectedPlanName && detectedRenewalDate)) {
            continue;
          }
          const now = new Date();
          const displayName = detectedPlanName && detectedServiceName &&
            !detectedPlanName.toLowerCase().includes(detectedServiceName.toLowerCase())
            ? detectedServiceName.toLowerCase().includes(detectedPlanName.toLowerCase())
              ? detectedServiceName
              : `${detectedServiceName} ${detectedPlanName}`
            : detectedPlanName || detectedServiceName || normalizedDiscoveredDomain;
          const detectedCurrency = typeof body.currency === "string" && body.currency.trim()
            ? body.currency.trim().toUpperCase()
            : "USD";
          const insertedSubscription = {
            id: generateId(),
            user_id: userId,
            name: displayName,
            category: "other",
            amount: detectedPrice ?? 0,
            currency: detectedCurrency,
            frequency: "monthly",
            billing_cycle: detectedBillingCycle || null,
            next_renewal_date: detectedRenewalDate || null,
            next_billing_at: toIsoDateString(new Date(now.getFullYear(), now.getMonth() + 1, now.getDate())),
            status: "detected_pending_verification",
            usage_count: 0,
            monthly_usage_count: 0,
            usage_month: getBillingMonth(now, getRequestTimeZone(url) || "UTC"),
            last_used_at: null,
            is_detected: true,
            website_domain: normalizedDiscoveredDomain,
            billing_month: getBillingMonth(now, getRequestTimeZone(url) || "UTC"),
            description: detectedPlanName
              ? `Auto-discovered from extension scan: ${detectedPlanName}`
              : detectedServiceName
                ? `Auto-discovered from extension scan: ${detectedServiceName}`
                : "Auto-discovered from extension scan",
          };

          let { error: insertError } = await supabase.from("subscriptions").insert(insertedSubscription);
          if (insertError) {
            // Older databases lack these optional columns; save the subscription without them.
            const { billing_cycle: _cycle, next_renewal_date: _renewal, ...basicSubscription } = insertedSubscription;
            ({ error: insertError } = await supabase.from("subscriptions").insert(basicSubscription));
          }
          if (insertError) {
            console.error("[Extension Sync] Failed to create detected subscription:", insertError);
          } else {
            createdDomains.push(normalizedDiscoveredDomain);
          }
        }

        let matchingSubscription: any = null;
        let matchingSharedSubscriptionId: string | null = null;
        const normalizedDomain = normalizeDomain(typeof body.domain === "string" ? body.domain : null);
        const serviceUrl = typeof body.serviceUrl === "string" && body.serviceUrl.trim()
          ? body.serviceUrl.trim()
          : typeof body.websiteUrl === "string" && body.websiteUrl.trim()
            ? body.websiteUrl.trim()
            : null;
        if (normalizedDomain) {
          const { data: matchingSubscriptions, error: matchingError } = await supabase
            .from("subscriptions")
            .select("*")
              .eq("user_id", userId)
            .neq("status", "deleted");

          if (!matchingError && matchingSubscriptions?.length) {
            const normalizedServiceName = String(body.serviceName || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
            const sameSite = (candidate: string | null) => Boolean(candidate && normalizedDomain && (
              candidate === normalizedDomain ||
              candidate.endsWith(`.${normalizedDomain}`) ||
              normalizedDomain.endsWith(`.${candidate}`)
            ));
            // Extension >= 1.5 sends the id of the subscription it matched locally; prefer it.
            const requestedSubscriptionId = typeof body.subscriptionId === "string" ? body.subscriptionId : null;
            matchingSubscription = (requestedSubscriptionId
              ? matchingSubscriptions.find((subscription: any) => String(subscription.id) === requestedSubscriptionId)
              : null) || matchingSubscriptions.find((subscription: any) => {
              const subscriptionDomain = normalizeDomain(subscription.website_domain);
              const subscriptionUrlDomain = normalizeDomain(subscription.website_url);
              const subscriptionName = String(subscription.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
              return sameSite(subscriptionDomain) ||
                sameSite(subscriptionUrlDomain) ||
                (normalizedServiceName && subscriptionName && (
                  subscriptionName === normalizedServiceName ||
                  subscriptionName.includes(normalizedServiceName) ||
                  normalizedServiceName.includes(subscriptionName)
                ));
            }) || null;

          if (!matchingSubscription) {
            const { data: sharedRows } = await supabase
              .from('shared_subscriptions')
              .select('id, subscription_id')
              .eq('shared_with_user_id', userId);
            const sharedSubscriptionIds = (sharedRows || []).map((row: any) => row.subscription_id).filter(Boolean);
            if (sharedSubscriptionIds.length > 0) {
              const { data: sharedSubscriptions } = await supabase
                .from('subscriptions')
                .select('*')
                .in('id', sharedSubscriptionIds)
                .neq('status', 'deleted');
              const normalizedServiceName = String(body.serviceName || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
              const sharedMatch = (sharedSubscriptions || []).find((subscription: any) => {
                const subscriptionDomain = normalizeDomain(subscription.website_domain);
                const subscriptionName = String(subscription.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
                return subscriptionDomain === normalizedDomain || (normalizedServiceName && subscriptionName && (subscriptionName === normalizedServiceName || subscriptionName.includes(normalizedServiceName) || normalizedServiceName.includes(subscriptionName)));
              });
              if (sharedMatch) {
                matchingSubscription = sharedMatch;
                matchingSharedSubscriptionId = String((sharedRows || []).find((row: any) => String(row.subscription_id) === String(sharedMatch.id))?.id || '');
              }
            }
          }
          }
        }

        let updatedSubscription: any = matchingSubscription;
        if (!matchingSubscription) {
          return sendJson({
            error: `No subscription matched domain ${normalizedDomain || 'unknown'} or service ${body.serviceName || 'unknown'}. Add the subscription with this domain first.`,
            domain: normalizedDomain || null,
            serviceUrl,
          }, { status: 404 });
        }
        let duplicateEvent = false;
        let countedActiveDay = false;
        let usageDateKey: string | null = null;
        // Whether the per-day usage row was written; false means the intelligence
        // migration is missing, which the extension reports in its console.
        let dailyUsageRecorded = false;
        let dayActiveSecondsTotal: number | null = null;
        let countedUse = false;
        let usageCountSaved = true;
        if (matchingSubscription) {
          const timeZone = getRequestTimeZone(url) || "UTC";
          const toSeconds = (value: unknown, max: number) => {
            const number = Number(value);
            return Number.isFinite(number) ? Math.max(0, Math.min(max, Math.round(number))) : 0;
          };
          // Extension >= 1.5 reports real foreground time split into active / idle / background.
          // Older versions only send `timeSpent` (time the tab was open), which we keep accepting.
          const isLegacyPayload = typeof body.activeSeconds !== "number";
          const activeSeconds = toSeconds(isLegacyPayload ? (body.activeTimeSeconds ?? body.timeSpent) : body.activeSeconds, 4 * 3600);
          const idleSeconds = isLegacyPayload ? 0 : toSeconds(body.idleSeconds, 4 * 3600);
          const backgroundSeconds = isLegacyPayload ? 0 : toSeconds(body.backgroundSeconds, 24 * 3600);
          const eventId = typeof body.eventId === "string" && /^[A-Za-z0-9:_-]{8,128}$/.test(body.eventId) ? body.eventId : null;
          const todayKey = getZonedDateString(new Date(), timeZone);
          const requestedDate = typeof body.usageDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.usageDate) ? body.usageDate : null;
          // Queued heartbeats may arrive late, but never from the future or more than 7 days back.
          usageDateKey = requestedDate && requestedDate <= todayKey && (Date.parse(todayKey) - Date.parse(requestedDate)) <= 7 * 86_400_000
            ? requestedDate
            : todayKey;
          const newSession = isLegacyPayload || body.newSession === true;

          let dayActiveTotal: number | null = null;
          // Price/plan discovery messages carry no usage; they must not create a session.
          const hasUsage = activeSeconds + idleSeconds + backgroundSeconds > 0;
          const { data: recordedTotal, error: recordError } = !hasUsage
            ? { data: 0, error: null }
            : await supabase.rpc("record_subscription_usage", {
            p_event_id: eventId,
            p_user_id: userId,
            p_subscription_id: matchingSubscription.id,
            p_usage_date: usageDateKey,
            p_active_seconds: activeSeconds,
            p_idle_seconds: idleSeconds,
            p_background_seconds: backgroundSeconds,
            p_sessions: newSession ? 1 : 0,
            p_manual_sessions: 0,
          });
          if (recordError) {
            console.warn("[Extension Sync] Daily usage could not be recorded (is the intelligence migration applied?):", recordError.code || recordError.message);
          } else if (Number(recordedTotal) === -1) {
            duplicateEvent = true;
            dailyUsageRecorded = true;
          } else {
            dayActiveTotal = Number(recordedTotal);
            dailyUsageRecorded = hasUsage;
            dayActiveSecondsTotal = hasUsage ? dayActiveTotal : null;
          }
          await supabase.rpc("touch_usage_tracking", {
            p_user_id: userId,
            p_date: todayKey,
            p_version: typeof body.extensionVersion === "string" ? body.extensionVersion : null,
          }).then(() => undefined, () => undefined);

          if (duplicateEvent) {
            return sendJson({ success: true, duplicate: true, dailyUsageRecorded: true, updatedSubscriptionId: matchingSubscription.id });
          }

          // An "active day" starts once a day reaches 60 seconds of real foreground use.
          const ACTIVE_DAY_SECONDS = 60;
          if (dayActiveTotal !== null) {
            const previousTotal = dayActiveTotal - Math.min(activeSeconds, 86400);
            countedActiveDay = previousTotal < ACTIVE_DAY_SECONDS && dayActiveTotal >= ACTIVE_DAY_SECONDS;
          } else {
            countedActiveDay = newSession && activeSeconds >= ACTIVE_DAY_SECONDS;
          }

          const detectedPrice = typeof body.detectedPrice === "number" && Number.isFinite(body.detectedPrice) && body.detectedPrice > 0 ? body.detectedPrice : null;
          const detectedPlanName = typeof body.detectedPlanName === "string" && body.detectedPlanName.trim()
            ? body.detectedPlanName.trim().slice(0, 80)
            : null;
          const detectedBillingCycle = normalizeBillingCycle(body.detectedBillingCycle ?? body.billingCycle ?? null);
          const detectedRenewalDate = normalizeRenewalDate(body.detectedRenewalDate ?? body.nextRenewalDate ?? null);

          const currentMonth = getBillingMonth(new Date(), timeZone);
          const currentMonthlyUsage = matchingSubscription.usage_month === currentMonth
            ? Number(matchingSubscription.monthly_usage_count || 0)
            : 0;
          const updatePayload: Record<string, any> = {
            total_active_seconds: Number(matchingSubscription.total_active_seconds || 0) + activeSeconds,
          };
          // A "use" is one visit: extension >= 1.5.6 sets newSession once a visit (active
          // again after 30 minutes away) reaches one minute of active use, so returning to a
          // tab left open counts again. Older payloads keep the one-use-per-active-day rule.
          countedUse = isLegacyPayload ? countedActiveDay : (newSession && activeSeconds > 0);
          if (countedUse) {
            updatePayload.usage_count = Number(matchingSubscription.usage_count || 0) + 1;
            updatePayload.monthly_usage_count = currentMonthlyUsage + 1;
            updatePayload.usage_month = currentMonth;
            updatePayload.is_zero_usage_flag = false;
          }
          if (countedActiveDay || (dayActiveTotal !== null && dayActiveTotal >= ACTIVE_DAY_SECONDS && activeSeconds > 0)) {
            updatePayload.last_used_at = new Date().toISOString();
          }

          updatePayload.website_domain = normalizedDomain || matchingSubscription.website_domain;
          if (serviceUrl && !matchingSubscription.website_url) updatePayload.website_url = serviceUrl;

          // A price seen on a web page may belong to another plan, so it never overwrites a
          // price the user already has. It only fills in a missing one.
          if (detectedPrice !== null && !(Number(matchingSubscription.amount) > 0)) {
            updatePayload.amount = detectedPrice;
          }

          if (detectedPlanName && !String(matchingSubscription.description || "").toLowerCase().includes(detectedPlanName.toLowerCase())) {
            updatePayload.description = [matchingSubscription.description, detectedPlanName].filter(Boolean).join(" | ").slice(0, 500);
          }

          if (detectedBillingCycle) {
            updatePayload.billing_cycle = detectedBillingCycle;
          }

          if (detectedRenewalDate) {
            updatePayload.next_renewal_date = detectedRenewalDate;
          }

          // Write only columns this database really has (the row was read with
          // select *): one unknown column makes Postgres refuse the whole update,
          // and the use would be lost while the extension is told it counted.
          const knownColumns = new Set(Object.keys(matchingSubscription));
          for (const column of Object.keys(updatePayload)) {
            if (!knownColumns.has(column)) delete updatePayload[column];
          }

          const { data: updatedRows, error: updateError } = await supabase
            .from("subscriptions")
            .update(updatePayload)
            .eq("id", matchingSubscription.id)
            .select("*");

          if (updateError) {
            console.error("[Extension Sync] Failed to update subscription usage:", updateError);
            usageCountSaved = false;
            countedUse = false;
          } else {
            updatedSubscription = updatedRows?.[0] || matchingSubscription;
          }
        }

        // Unused-subscription alerts are sent by the daily smart-alert job (with dedupe), not
        // here: this request means the subscription is being used right now.
        const zeroUsageTriggered = false;

        const subscriptionForCost = updatedSubscription || matchingSubscription;
        const monthlyPrice = subscriptionForCost
          ? calculateMonthlyCost(
              Number(subscriptionForCost.amount || 0),
              subscriptionForCost.frequency,
              subscriptionForCost.billing_cycle || subscriptionForCost.billingCycle
            )
          : 0;
        const usageBasis = Math.max(1, Number(updatedSubscription?.monthly_usage_count || matchingSubscription?.monthly_usage_count || 0));
        const costPerUse = monthlyPrice > 0 ? monthlyPrice / usageBasis : 0;

        return sendJson({
          success: true,
          message: "Extension usage sync processed successfully",
          userId,
          profile: authUser ? { id: authUser.id, email: authUser.email || null } : null,
          tier: planType,
          domain: normalizedDomain || null,
          createdDomains,
          updatedSubscriptionId: updatedSubscription?.id || null,
          zeroUsageTriggered,
          countedActiveDay,
          countedUse,
          usageCountSaved,
          monthlyUsageCount: updatedSubscription?.monthly_usage_count ?? null,
          usageDate: usageDateKey,
          dailyUsageRecorded,
          dayActiveSeconds: dayActiveSecondsTotal,
          costPerUse: Number(costPerUse.toFixed(2)),
        });
      } catch (error) {
        console.error("[Extension Sync] Exception processing extension sync:", error);
        return sendJson({ error: "Failed to process extension sync" }, { status: 500 });
      }
    }

    // Subveris never cancels subscriptions or sends cancellation notices.
    if (pathname === "/subscriptions/cancel" && req.method === "POST") {
      return sendJson({
        error: "Subveris does not cancel subscriptions. Open the provider's official cancellation page and complete it yourself."
      }, { status: 410 });

      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") {
        return sendJson({ error: "Invalid request body" }, { status: 400 });
      }

      const subscriptionId = typeof body.subscriptionId === "string" ? body.subscriptionId.trim() : "";
      const providedEmail = typeof body.email === "string" ? body.email.trim() : "";
      const customerName = typeof body.customerName === "string" ? body.customerName.trim() : "";

      if (!subscriptionId) {
        return sendJson({ error: "Subscription ID is required" }, { status: 400 });
      }

      if (!supabaseAuth || !supabase) {
        return sendJson({ error: "Authentication service is unavailable" }, { status: 503 });
      }

      let userId = await extractUserId(req);

      try {
        if (!userId) {
          return sendJson({ error: "Unauthorized" }, { status: 401 });
        }

        if (!userId) {
          return sendJson({ error: "User ID is required" }, { status: 400 });
        }

        const { data: userSubscription, error: userSubscriptionError } = await supabase
          .from("user_subscriptions")
          .select("plan_type, status")
          .eq("user_id", userId)
          .maybeSingle();

        let planType: "free" | "premium" | "family" = "free";
        if (!userSubscriptionError && userSubscription) {
          const rawPlanType = String(userSubscription.plan_type || "free").toLowerCase();
          const normalizedPlanType = rawPlanType === "premium" || rawPlanType === "family"
            ? (rawPlanType as "premium" | "family")
            : "free";
          const effectiveStatus = String(userSubscription.status || "active").toLowerCase();
          const isActivePlan = effectiveStatus === "active" || effectiveStatus === "trialing";
          planType = (normalizedPlanType === "premium" || normalizedPlanType === "family") && isActivePlan ? normalizedPlanType : "free";
        }

        if (planType === "free") {
          return sendJson({ error: "Cancellation is only available on Premium or Family plans" }, { status: 403 });
        }

        const { data: subscription, error: subscriptionError } = await supabase
          .from("subscriptions")
          .select("id, user_id, name, description, website_domain, amount, currency, frequency, cancellation_url")
          .eq("id", subscriptionId)
          .eq("user_id", userId)
          .maybeSingle();

        if (subscriptionError || !subscription) {
          return sendJson({ error: "Subscription not found" }, { status: 404 });
        }

        const { error: updateError } = await supabase
          .from("subscriptions")
          .update({
            status: "cancelling",
            description: `${subscription.name || "Subscription"} cancellation requested via Subveris`,
          })
          .eq("id", subscriptionId)
          .eq("user_id", userId);

        if (updateError) {
          console.error("[Cancel] Failed to mark subscription as cancelling:", updateError);
          return sendJson({ error: "Failed to initiate cancellation" }, { status: 500 });
        }

        let userEmail = providedEmail || null;
        if (!userEmail) {
          try {
            const { data: authUserData } = await supabase.auth.admin.getUserById(userId);
            userEmail = authUserData?.user?.email || null;
          } catch (emailLookupError) {
            console.warn("[Cancel] Failed to lookup user email:", emailLookupError);
          }
        }

        await sendCancellationNoticeEmail(userEmail || "support@subveris.com", {
          id: subscription.id,
          name: subscription.name,
          companyName: subscription.name || subscription.website_domain || "Adobe",
          customerName: customerName || "Customer",
          contractId: subscription.id,
          policyNumber: subscription.id,
        });

        const guideSlugs: Record<string, string> = {
          "Netflix": "cancel-netflix",
          "Spotify Premium": "cancel-spotify",
          "Amazon Prime": "cancel-amazon-prime",
          "Disney Plus": "cancel-disney-plus",
          "YouTube Premium": "cancel-youtube-premium",
          "HBO Max": "cancel-hbo-max",
          "Tinder Gold": "cancel-tinder-gold",
          "LinkedIn Premium": "cancel-linkedin-premium",
          "HelloFresh": "cancel-hellofresh",
          "iCloud": "cancel-icloud",
          "Canva Pro": "cancel-canva-pro",
          "Microsoft 365": "cancel-microsoft-365",
          "NordVPN": "cancel-nordvpn",
          "PlayStation Plus": "cancel-playstation-plus",
          "Xbox Game Pass": "cancel-xbox-game-pass",
          "Audible": "cancel-audible",
          "Readly": "cancel-readly",
          "Duolingo Plus": "cancel-duolingo",
          "Viaplay": "cancel-viaplay",
          "Adobe": "cancel-adobe",
        };
        const guideUrl = subscription.cancellation_url || (guideSlugs[subscription.name]
          ? `https://subveris.com/${guideSlugs[subscription.name]}`
          : null);

        return sendJson({
          success: true,
          message: "Cancellation process initiated. PDF notice sent to email.",
          subscriptionId,
          status: "cancelling",
          guideUrl,
        });
      } catch (error) {
        console.error("[Cancel] Exception processing cancellation request:", error);
        return sendJson({ error: "Failed to initiate cancellation" }, { status: 500 });
      }
    }

    // Create subscription
    if (pathname === "/subscriptions" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson(
          { error: "Login required to create subscriptions" },
          { status: 401 }
        );
      }

      const body = await req.json();
      const {
        name,
        amount,
        category = "other",
        currency = "USD",
        frequency = "monthly",
        nextBillingDate,
        websiteDomain,
        websiteUrl,
      } = body;

      if (!name || amount === undefined) {
        return sendJson(
          { error: "Missing required fields: name, amount" },
          { status: 400 }
        );
      }

      const { data: userPlan, error: userPlanError } = await supabase
        .from("user_subscriptions")
        .select("plan_type, status")
        .eq("user_id", userId)
        .maybeSingle();
      if (userPlanError) {
        console.error("[Subscriptions] Failed to verify user plan:", userPlanError);
        return sendJson({ error: "Failed to verify subscription plan" }, { status: 500 });
      }

      const planType = String(userPlan?.plan_type || "free").toLowerCase();
      const planStatus = String(userPlan?.status || "active").toLowerCase();
      const isPaidPlan = ["premium", "family"].includes(planType) &&
        ["active", "trialing"].includes(planStatus);
      if (!isPaidPlan) {
        const { count, error: countError } = await supabase
          .from("subscriptions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .eq("status", "active");
        if (countError) {
          console.error("[Subscriptions] Failed to enforce Free plan limit:", countError);
          return sendJson({ error: "Failed to validate subscription limit" }, { status: 500 });
        }
        if ((count || 0) >= 3) {
          return sendJson(
            { error: "Free plan is limited to 3 active subscriptions. Upgrade to add more." },
            { status: 403 }
          );
        }
      }

      const subscriptionId = generateId();
      let dateStr: string;
      if (nextBillingDate) {
        const parsedDate = toDateOnlyLocal(nextBillingDate);
        if (!parsedDate) {
          return sendJson(
            { error: "Invalid nextBillingDate" },
            { status: 400 }
          );
        }
        dateStr = `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, '0')}-${String(parsedDate.getDate()).padStart(2, '0')}`;
      } else {
        const fallbackDate = new Date();
        fallbackDate.setHours(0, 0, 0, 0);
        if (frequency === "monthly") fallbackDate.setMonth(fallbackDate.getMonth() + 1);
        else if (frequency === "yearly") fallbackDate.setFullYear(fallbackDate.getFullYear() + 1);
        else if (frequency === "quarterly") fallbackDate.setMonth(fallbackDate.getMonth() + 3);
        else if (frequency === "weekly") fallbackDate.setDate(fallbackDate.getDate() + 7);
        dateStr = `${fallbackDate.getFullYear()}-${String(fallbackDate.getMonth() + 1).padStart(2, '0')}-${String(fallbackDate.getDate()).padStart(2, '0')}`;
      }

      try {
        // Use PostgREST API directly to avoid Supabase JS client schema cache issue
        const restApiUrl = `${SUPABASE_URL}/rest/v1/subscriptions`;
        const now = new Date();
        
        // Calculate billing_month based on next billing date
        let billingMonth: string;
        if (nextBillingDate) {
          const parsedDate = toDateOnlyLocal(nextBillingDate);
          if (parsedDate) {
            // If renewal date is in the past or today, bill for current month
            // Otherwise, bill for the month of the renewal date
            const renewalMonth = parsedDate.getMonth();
            const renewalYear = parsedDate.getFullYear();
            const currentMonth = now.getMonth();
            const currentYear = now.getFullYear();
            
            if (parsedDate <= now) {
              // Renewal date is today or in the past, bill for current month
              billingMonth = `${String(currentMonth + 1).padStart(2, '0')}-${currentYear}`;
            } else {
              // Future renewal date, bill for that month
              billingMonth = `${String(renewalMonth + 1).padStart(2, '0')}-${renewalYear}`;
            }
          } else {
            billingMonth = `${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
          }
        } else {
          // No next billing date provided, use current month
          billingMonth = `${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
        }
        billingMonth = billingMonth.split('-').reverse().join('-'); // Convert to YYYY-MM format
        
        const postgresResponse = await fetch(restApiUrl, {
          method: "POST",
          headers: {
            "apikey": SUPABASE_SERVICE_ROLE_KEY,
            "Authorization": `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            "Content-Type": "application/json",
            "Prefer": "return=representation",
          },
          body: JSON.stringify({
            id: subscriptionId,
            user_id: userId,
            name,
            category,
            amount,
            currency,
            frequency,
            next_billing_at: dateStr,
            status: 'active',
            usage_count: 0,
            is_detected: false,
            website_domain: typeof websiteDomain === "string" ? websiteDomain.trim() || null : null,
            website_url: typeof websiteUrl === "string" ? websiteUrl.trim() || null : null,
            billing_month: billingMonth,
          }),
        });

        if (!postgresResponse.ok) {
          const errorText = await postgresResponse.text();
          console.error("PostgREST error:", postgresResponse.status, errorText);
          return sendJson(
            { error: "Failed to create subscription", details: errorText },
            { status: 500 }
          );
        }

        const createdSubscription = await postgresResponse.json();
        return sendJson(createdSubscription[0] || { id: subscriptionId }, { status: 201 });
      } catch (err) {
        console.error("Exception during subscription creation:", err);
        return sendJson(
          { error: "Failed to create subscription", details: String(err) },
          { status: 500 }
        );
      }
    }

    // Get insights
    if (pathname === "/insights" && req.method === "GET") {
      const userId = await extractUserId(req);
      // If no user, return empty for dev purposes
      if (!userId) {
        return sendJson([]);
      }

      const { data, error } = await supabase
        .from("insights")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching insights:", error);
        return sendJson(
          { error: "Failed to fetch insights" },
          origin,
          { status: 500 }
        );
      }

      return sendJson(data || []);
    }

    // Generate personalized recommendations from this user's approved subscriptions.
    if (pathname === "/recommendations" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) return sendJson([]);
      // Gemini advice is a paid feature (and every call costs money): check the plan server-side.
      if ((await getPlanType(supabase, userId)) === "free") {
        return sendJson(
          { error: "AI advice is included in Premium and Family.", upgradeRequired: true },
          { status: 402 }
        );
      }
      if (!AI_TEXT_READY) {
        return sendJson(
          { error: "AI recommendations are not configured on this server" },
          { status: 503 }
        );
      }

      try {
        const requestUrl = new URL(req.url);
        const familyMode = requestUrl.searchParams.get("family") === "true";
        const baseQuery = supabase
          .from("subscriptions")
          .select("id,user_id,name,category,amount,currency,frequency,status,monthly_usage_count,usage_count,last_used_at,next_billing_at,is_detected,deleted_at")
          .is("deleted_at", null);
        let subscriptionsQuery = baseQuery.eq("user_id", userId);

        if (familyMode) {
          const familyGroupId = requestUrl.searchParams.get("familyGroupId");
          if (!familyGroupId) {
            return sendJson({ error: "Family group ID is required" }, { status: 400 });
          }

          const { data: familyGroup, error: familyGroupError } = await supabase
            .from("family_groups")
            .select("id, owner_id")
            .eq("id", familyGroupId)
            .maybeSingle();
          if (familyGroupError) {
            console.error("Error verifying family recommendation group:", familyGroupError.code || "database error");
            return sendJson({ error: "Failed to verify family group" }, { status: 500 });
          }
          if (!familyGroup || familyGroup.owner_id !== userId) {
            return sendJson({ error: "Only the family owner can request family recommendations" }, { status: 403 });
          }

          const [{ data: settings, error: settingsError }, { data: ownerPlan, error: ownerPlanError }, { data: members, error: membersError }] = await Promise.all([
            supabase
              .from("family_group_settings")
              .select("show_family_data")
              .eq("family_group_id", familyGroupId)
              .maybeSingle(),
            supabase
              .from("user_subscriptions")
              .select("plan_type,status")
              .eq("user_id", userId)
              .maybeSingle(),
            supabase
              .from("family_group_members")
              .select("user_id")
              .eq("family_group_id", familyGroupId),
          ]);
          if (settingsError || ownerPlanError || membersError) {
            console.error("Error loading family recommendation permissions:", settingsError?.code || ownerPlanError?.code || membersError?.code || "database error");
            return sendJson({ error: "Failed to verify family recommendation access" }, { status: 500 });
          }
          if (settings?.show_family_data !== true) {
            return sendJson({ error: "Family data sharing is not enabled" }, { status: 403 });
          }
          if (!ownerPlan || ownerPlan.status !== "active" || !["premium", "family"].includes(ownerPlan.plan_type || "")) {
            return sendJson({ error: "An active eligible family plan is required" }, { status: 403 });
          }

          const familyUserIds = Array.from(new Set([
            userId,
            ...(members || []).map((member: any) => member.user_id),
          ]));
          subscriptionsQuery = baseQuery.in("user_id", familyUserIds);
        }

        const { data: subscriptions, error: subsError } = await subscriptionsQuery;

        if (subsError) {
          console.error("Error fetching subscriptions for recommendations:", subsError.code || "database error");
          return sendJson(
            { error: "Failed to load subscription data for recommendations" },
            { status: 500 }
          );
        }

        // Attach the usage Subveris measured itself, so Gemini judges from the same evidence as
        // the rest of the app (and not from one logged use). Family mode keeps the raw counters.
        let subscriptionsForModel: any[] = subscriptions || [];
        if (!familyMode) {
          try {
            const { portfolio } = await loadPortfolio(supabase, userId, getRequestTimeZone(url) || "UTC");
            const usageById = new Map(portfolio.subscriptions.map((item) => [item.subscription.id, item.usage]));
            subscriptionsForModel = subscriptionsForModel.map((sub: any) => {
              const usage = usageById.get(sub.id);
              if (!usage) return sub;
              return {
                ...sub,
                subverisUsage: {
                  hasData: hasReliableNonUseEvidence(usage),
                  enoughHistory: canJudgeLowUse(usage),
                  activeDays30: usage.activeDays30,
                  daysObserved: usage.coverage.daysObserved,
                  source: usage.coverage.label,
                },
              };
            });
          } catch (usageError) {
            console.warn("[Recommendations] Measured usage unavailable, using counters:", (usageError as Error)?.message || usageError);
          }
        }

        const { result: recommendations } = USE_GROQ
          ? await withGeminiFallback(GROQ_MODEL, GROQ_FALLBACK_MODEL, (model) => generateGeminiRecommendations(
            subscriptionsForModel,
            groqInteractions(fetch, GROQ_API_KEY, model),
            new Date(),
            getRequestTimeZone(url) || "UTC",
            model,
          ))
          : await withGeminiFallback(GEMINI_MODEL, GEMINI_FALLBACK_MODEL, (model) => generateGeminiRecommendations(
          subscriptionsForModel,
          new GoogleGenAI({ apiKey: GEMINI_API_KEY }),
          new Date(),
          getRequestTimeZone(url) || "UTC",
          model,
        ));
        return sendJson(recommendations);
      } catch (error) {
        // The provider's message (e.g. an unknown model or an invalid key) goes to the function
        // logs only; it never contains the key itself. Users get a generic message.
        const failure = (error ?? {}) as { status?: unknown; name?: string; message?: string };
        console.error(
          "Gemini recommendation generation failed:",
          failure.status || failure.name || "provider error",
          `model=${GEMINI_MODEL}`,
          String(failure.message || "").slice(0, 300),
        );
        return sendJson(
          { error: "Gemini recommendations are temporarily unavailable" },
          { status: 502 }
        );
      }
    }

    // Metrics
    if (pathname === "/metrics" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (userId) await advanceOverdueRenewalDates(userId, getRequestTimeZone(url) || "UTC");
      // If no user, return empty for dev purposes
      if (!userId) {
        return sendJson({
          totalMonthlySpend: 0,
          totalItems: 0,
          activeSubscriptions: 0,
          inactiveSubscriptions: 0,
          potentialSavings: 0,
          thisMonthSavings: 0,
          averageCostPerUse: 0,
          metrics: { healthScore: 100 },
        });
      }

      const { data, error } = await supabase
        .from("subscriptions")
        .select("*")
        .eq("user_id", userId)
        .eq("is_detected", false);

      if (error) {
        console.error("Error fetching metrics:", error);
        return sendJson(
          { error: "Failed to fetch metrics" },
          { status: 500 }
        );
      }

      const now = getRequestLocalNow(url);
      const { monthStart, monthEnd } = getLocalMonthRange(now, getRequestTimeZone(url));
      
      const allSubs: any[] = data || [];
      const activeSubs = allSubs.filter((s: any) => normalizeSubscriptionStatus(s.status) === "active");
      const renewalRelevantSubs = allSubs.filter((s: any) => {
        const status = normalizeSubscriptionStatus(s.status);
        return status === "active" || status === "unused" || status === "to-cancel" || isSubscriptionDeleted(s) || isSubscriptionCanceled(s);
      });
      const currentUsageMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
      const unusedSubs = allSubs.filter((s: any) => normalizeSubscriptionStatus(s.status) === "unused");
      const toCancelSubs = allSubs.filter((s: any) => normalizeSubscriptionStatus(s.status) === "to-cancel");
      const inactiveActiveSubs = allSubs.filter((s: any) => {
        if (normalizeSubscriptionStatus(s.status) !== "active" || isSubscriptionDeleted(s) || isPendingDetectedSubscription(s)) {
          return false;
        }

        const lastUsedAt = s.last_used_at ? new Date(s.last_used_at) : null;
        if (!lastUsedAt || Number.isNaN(lastUsedAt.getTime()) || now.getTime() - lastUsedAt.getTime() <= 30 * 86_400_000) {
          return false;
        }

        const hasCurrentMonthUsage = s.usage_month === currentUsageMonth && Number(s.monthly_usage_count) > 0;
        return !hasCurrentMonthUsage;
      });
      
      // Calculate total monthly spend only for subscriptions renewing in this month.
      // Includes active, unused, and to-cancel subscriptions when their next renewal falls in the current month.
      // Also includes subscriptions that have already renewed in this month (created_at day has passed).
      const dayOfMonth = now.getDate();
      
      const totalCost = calculateTotalMonthlySpending(allSubs, monthStart, monthEnd, now, getRequestTimeZone(url) || "UTC");

      // Include active subscriptions with more than 30 days of recorded inactivity.
      const potentialSavings = [...unusedSubs, ...toCancelSubs, ...inactiveActiveSubs].reduce((sum, s) => {
        const monthlyAmount = calculateMonthlyCost(Number(s.amount) || 0, s.frequency);
        return sum + convertToUSD(monthlyAmount, s.currency);
      }, 0);
      
      const deletedSubs = allSubs.filter((s: any) => isSubscriptionDeleted(s));
      
      // Calculate this month's savings (subscriptions deleted this month)
      const thisMonthSavings = deletedSubs
        .filter((s: any) => {
          const deletedAt = s.deleted_at || s.deletedAt;
          if (!deletedAt) return false;
          const deleted = new Date(deletedAt);
          return deleted >= monthStart && deleted <= now;
        })
        .reduce((sum: number, s: any) => {
          const monthlyAmount = calculateMonthlyCost(Number(s.amount) || 0, s.frequency);
          return sum + convertToUSD(monthlyAmount, s.currency);
        }, 0);

      return sendJson({
        totalMonthlySpend: totalCost,
        totalItems: allSubs.length,
        activeSubscriptions: allSubs.filter((s: any) => s.status === 'active').length,
        inactiveSubscriptions: unusedSubs.length + toCancelSubs.length,
        potentialSavings: potentialSavings,
        thisMonthSavings: thisMonthSavings,
        averageCostPerUse: 0,
        metrics: { healthScore: 100 },
      });
    }

    if (pathname === "/family-groups" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson([]);
      }

      try {
        const [ownerGroupsResult, memberRowsResult] = await Promise.all([
          supabase
            .from("family_groups")
            .select("id,name,created_at,owner_id")
            .eq("owner_id", userId),
          supabase
            .from("family_group_members")
            .select("family_group_id, role, family_groups(id, name, created_at, owner_id)")
            .eq("user_id", userId),
        ]);
        const { data: ownerGroups, error: ownerError } = ownerGroupsResult;
        const { data: memberRows, error: memberError } = memberRowsResult;

        if (ownerError) {
          console.error("Error fetching owner groups:", ownerError);
        }

        if (memberError) {
          console.error("Error fetching member groups:", memberError);
        }

        const combineGroup = (group: any, fallbackRole?: string) => {
          if (!group || !group.id) return null;
          return {
            id: group.id,
            name: group.name,
            createdAt: group.created_at || group.createdAt,
            ownerId: group.owner_id || group.ownerId,
            role: group.role || fallbackRole || 'member',
          };
        };

        const merged = new Map<string, any>();

        for (const group of ownerGroups || []) {
          const normalized = combineGroup(group, 'owner');
          if (normalized) {
            merged.set(normalized.id, normalized);
          }
        }

        for (const row of memberRows || []) {
          const nestedGroup = Array.isArray(row?.family_groups) ? row.family_groups[0] : row?.family_groups;
          const normalized = combineGroup(nestedGroup || { id: row?.family_group_id }, row?.role || 'member');
          if (normalized) {
            const existing = merged.get(normalized.id);
            merged.set(normalized.id, {
              ...existing,
              ...normalized,
              role: existing?.role || normalized.role,
            });
          }
        }

        return sendJson([...merged.values()], origin);
      } catch (err) {
        console.error("Error fetching family groups:", err);
        return sendJson([]);
      }
    }

    if (pathname === "/family-groups/me/membership" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ groups: [], isMemberOfFamily: false, membershipCount: 0, membershipInfo: [] });
      }

      try {
        // Get groups where user is owner
        const [ownerGroupsResult, memberRowsResult] = await Promise.all([
          supabase
            .from("family_groups")
            .select("id, name, created_at")
            .eq("owner_id", userId),
          supabase
            .from("family_group_members")
            .select("family_group_id, role, joined_at, family_groups(id, name, created_at, owner_id)")
            .eq("user_id", userId),
        ]);
        const { data: ownerGroups, error: ownerError } = ownerGroupsResult;
        const { data: memberRows, error: memberError } = memberRowsResult;

        if (ownerError) {
          console.error("Error fetching owned groups:", ownerError);
          return sendJson({ groups: [], isMemberOfFamily: false, membershipCount: 0, membershipInfo: [] });
        }

        // Get groups where user is a member
        if (memberError) {
          console.error("Error fetching member groups:", memberError);
          return sendJson({ groups: [], isMemberOfFamily: false, membershipCount: 0, membershipInfo: [] });
        }

        const getNestedFamilyGroup = (m: any) => {
          const nested = m?.family_groups;
          if (Array.isArray(nested)) {
            return nested[0];
          }
          return nested;
        };

        const allGroups = [
          ...(ownerGroups || []).map((g: any) => ({ ...g, role: 'owner' })),
          ...(memberRows || []).map((m: any) => {
            const nestedGroup = getNestedFamilyGroup(m);
            return {
              id: nestedGroup?.id,
              name: nestedGroup?.name,
              created_at: nestedGroup?.created_at,
              role: m.role,
            };
          }).filter((g: any) => g.id)
        ];

        const membershipInfo = (memberRows || []).map((m: any) => {
          const nestedGroup = getNestedFamilyGroup(m);
          return {
            groupId: m.family_group_id,
            role: m.role,
            joinedAt: m.joined_at,
            groupName: nestedGroup?.name,
            isOwner: nestedGroup?.owner_id === userId,
          };
        });

        return sendJson({
          groups: allGroups,
          isMemberOfFamily: allGroups.length > 0,
          membershipCount: allGroups.length,
          membershipInfo
        });
      } catch (err) {
        console.error("Error fetching membership:", err);
        return sendJson({ groups: [], isMemberOfFamily: false, membershipCount: 0, membershipInfo: [] });
      }
    }

    if (pathname === "/family-groups/me/family-data" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ familyData: null, isMemberOfFamily: false });
      }

      try {
        // Get user's family group membership
        const { data: membership, error: memberError } = await supabase
          .from("family_group_members")
          .select("family_group_id, role, family_groups(id, name, owner_id, created_at)")
          .eq("user_id", userId)
          .single();

        if (memberError && memberError.code !== 'PGRST116') { // PGRST116 is "not found"
          console.error("Error fetching membership:", memberError);
          return sendJson({ familyData: null, isMemberOfFamily: false });
        }

        // Check if user is owner of a group
        const { data: ownedGroup, error: ownerError } = await supabase
          .from("family_groups")
          .select("id, name, owner_id, created_at")
          .eq("owner_id", userId)
          .single();

        if (ownerError && ownerError.code !== 'PGRST116') {
          console.error("Error fetching owned group:", ownerError);
          return sendJson({ familyData: null, isMemberOfFamily: false });
        }

        const familyGroup = ownedGroup || getNestedFamilyGroup(membership);
        const normalizedFamilyGroup = Array.isArray(familyGroup) ? familyGroup[0] : familyGroup;
        const isOwner = !!ownedGroup;
        const isMember = !!membership;
        const isMemberOfFamily = isOwner || isMember;

        if (!isMemberOfFamily || !normalizedFamilyGroup?.id) {
          return sendJson({ familyData: null, isMemberOfFamily: false });
        }

        // Get all members of the family group
        const { data: members, error: membersError } = await supabase
          .from("family_group_members")
          .select(`
            user_id,
            role,
            joined_at,
            profiles:user_id (
              id,
              email,
              full_name,
              avatar_url
            )
          `)
          .eq("family_group_id", normalizedFamilyGroup.id);

        if (membersError) {
          console.error("Error fetching members:", membersError);
          return sendJson({ familyData: null, isMemberOfFamily: false });
        }

        // Get owner profile
        const { data: ownerProfile, error: ownerProfileError } = await supabase
          .from("profiles")
          .select("id, email, full_name, avatar_url")
          .eq("id", normalizedFamilyGroup.owner_id)
          .single();

        if (ownerProfileError) {
          console.error("Error fetching owner profile:", ownerProfileError);
          return sendJson({ familyData: null, isMemberOfFamily: false });
        }

        const familyData = {
          group: {
            id: normalizedFamilyGroup.id,
            name: normalizedFamilyGroup.name,
            ownerId: normalizedFamilyGroup.owner_id,
            createdAt: normalizedFamilyGroup.created_at,
            owner: ownerProfile
          },
          members: members || [],
          userRole: isOwner ? 'owner' : membership?.role || 'member',
          isOwner,
          isMember
        };

        return sendJson({ familyData, isMemberOfFamily: true });
      } catch (err) {
        console.error("Error fetching family data:", err);
        return sendJson({ familyData: null, isMemberOfFamily: false });
      }
    }

    if (pathname === "/family-groups/me/family-metrics" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ familyMetrics: null, isMemberOfFamily: false });
      }

      try {
        // Get user's family group
        const { data: membership, error: memberError } = await supabase
          .from("family_group_members")
          .select("family_group_id, family_groups(id, name, owner_id)")
          .eq("user_id", userId)
          .single();

        if (memberError && memberError.code !== 'PGRST116') {
          console.error("Error fetching membership:", memberError);
          return sendJson({ familyMetrics: null, isMemberOfFamily: false });
        }

        // Check if user owns a group
        const { data: ownedGroup, error: ownerError } = await supabase
          .from("family_groups")
          .select("id, name, owner_id")
          .eq("owner_id", userId)
          .single();

        if (ownerError && ownerError.code !== 'PGRST116') {
          console.error("Error fetching owned group:", ownerError);
          return sendJson({ familyMetrics: null, isMemberOfFamily: false });
        }

        const familyGroup = ownedGroup || getNestedFamilyGroup(membership);
        const normalizedFamilyGroup = Array.isArray(familyGroup) ? familyGroup[0] : familyGroup;
        if (!normalizedFamilyGroup?.id) {
          return sendJson({ familyMetrics: null, isMemberOfFamily: false });
        }

        // Get all members of the family group
        const { data: members, error: membersError } = await supabase
          .from("family_group_members")
          .select("user_id")
          .eq("family_group_id", normalizedFamilyGroup.id);

        if (membersError) {
          console.error("Error fetching members:", membersError);
          return sendJson({ familyMetrics: null, isMemberOfFamily: false });
        }

        const memberIds = members?.map((m: any) => m.user_id) || [];
        if (!memberIds.includes(userId)) {
          memberIds.push(userId); // Include owner if not already in members
        }

        // Get metrics for all family members
        const { data: metrics, error: metricsError } = await supabase
          .from("user_metrics")
          .select("*")
          .in("user_id", memberIds);

        if (metricsError) {
          console.error("Error fetching family metrics:", metricsError);
          return sendJson({ familyMetrics: null, isMemberOfFamily: false });
        }

        // Aggregate metrics
        const totalSavings = (metrics || []).reduce((sum: number, m: any) => sum + (m.total_savings || 0), 0);
        const totalSpent = (metrics || []).reduce((sum: number, m: any) => sum + (m.total_spent || 0), 0);
        const activeSubscriptions = (metrics || []).reduce((sum: number, m: any) => sum + (m.active_subscriptions || 0), 0);
        const cancelledSubscriptions = (metrics || []).reduce((sum: number, m: any) => sum + (m.cancelled_subscriptions || 0), 0);

        const familyMetrics = {
          totalSavings,
          totalSpent,
          activeSubscriptions,
          cancelledSubscriptions,
          memberCount: memberIds.length,
          individualMetrics: metrics || []
        };

        return sendJson({ familyMetrics, isMemberOfFamily: true });
      } catch (err) {
        console.error("Error fetching family metrics:", err);
        return sendJson({ familyMetrics: null, isMemberOfFamily: false });
      }
    }

    if (pathname === "/family-groups" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json();
        const name = body.name || "My family";

        // Check if user already has a family group
        const { data: existingGroups, error: checkError } = await supabase
          .from("family_groups")
          .select("id")
          .eq("owner_id", userId);

        if (checkError) {
          return sendJson({ error: "Failed to check existing groups" }, { status: 500 });
        }

        if ((existingGroups?.length ?? 0) >= 1) {
          return sendJson({ error: "You can only create 1 family group." }, { status: 400 });
        }

        // Create the family group
        const { data: createdGroup, error: createError } = await supabase
          .from("family_groups")
          .insert({
            name,
            owner_id: userId,
          })
          .select()
          .single();

        if (createError || !createdGroup) {
          console.error("Failed to create family group:", createError);
          return sendJson({ error: "Failed to create family group" }, { status: 500 });
        }

        // Get owner's email for member record
        let ownerEmail: string | null = null;
        try {
          const { data: { user }, error: userError } = await supabase.auth.admin.getUserById(userId);
          if (!userError && user?.email) {
            ownerEmail = user.email;
          }
        } catch (err) {
          console.error('Error fetching owner email:', err);
        }

        // Add the owner as a member
        const { error: memberError } = await supabase
          .from("family_group_members")
          .insert({
            family_group_id: createdGroup.id,
            user_id: userId,
            role: "owner",
            email: ownerEmail,
          });

        if (memberError) {
          console.error("Failed to add owner as member:", memberError);
          // Don't fail the whole request, the group was created
        }

        // Initialize the settings record
        const { error: settingsError } = await supabase
          .from("family_group_settings")
          .insert({
            family_group_id: createdGroup.id,
            owner_id: userId,
            show_family_data: false,
          });

        if (settingsError) {
          console.error("Failed to create settings for family group:", settingsError);
          // Don't fail the whole request, the group was created
        }

        return sendJson({
          id: createdGroup.id,
          name: createdGroup.name,
          ownerId: createdGroup.owner_id,
          createdAt: createdGroup.created_at,
        });
      } catch (error) {
        console.error("Error creating family group:", error);
        return sendJson({ error: "Failed to create family group" }, { status: 500 });
      }
    }

    if (pathname.match(/^\/family-groups\/[^/]+$/) && req.method === "DELETE") {
      return sendJson({ success: true });
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/members$/) && req.method === "GET") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/members$/);
      const groupId = match?.[1];
      if (!groupId) {
        return sendJson({ error: 'Invalid family group ID' }, { status: 400 });
      }

      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: 'Unauthorized' }, { status: 401 });
      }

      try {
        const { data: groupRow, error: groupRowError } = await supabase
          .from('family_groups')
          .select('owner_id')
          .eq('id', groupId)
          .single();

        if (groupRowError || !groupRow) {
          return sendJson({ error: 'Family group not found' }, { status: 404 });
        }

        if (groupRow.owner_id !== userId) {
          const { data: membership, error: membershipError } = await supabase
            .from('family_group_members')
            .select('id')
            .eq('family_group_id', groupId)
            .eq('user_id', userId)
            .single();

          if (membershipError || !membership) {
            return sendJson({ error: 'Not authorized to view family members' }, { status: 403 });
          }
        }

        const { data: members, error: membersError } = await supabase
          .from('family_group_members')
          .select('*')
          .eq('family_group_id', groupId);

        if (membersError) {
          console.error('Error fetching family members:', membersError);
          return sendJson({ error: 'Failed to fetch family members' }, { status: 500 });
        }

        const membersWithEmails = await loadFamilyGroupMembersWithEmails(members || []);

        return sendJson(membersWithEmails);
      } catch (error) {
        console.error('Error in GET /family-groups/:id/members:', error);
        return sendJson({ error: 'Failed to fetch family members' }, { status: 500 });
      }
    }

    if (pathname === "/family-invitations" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) return sendJson({ error: "Unauthorized" }, { status: 401 });

      const { data: invitations, error } = await supabase
        .from("family_group_invitations")
        .select("id, family_group_id, inviter_user_id, invitee_email, status, created_at, family_groups(name)")
        .eq("invitee_user_id", userId)
        .eq("status", "pending")
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching family invitations:", error);
        return sendJson({ error: "Failed to fetch family invitations" }, { status: 500 });
      }

      return sendJson((invitations || []).map((invitation: any) => ({
        id: invitation.id,
        familyGroupId: invitation.family_group_id,
        inviterUserId: invitation.inviter_user_id,
        inviteeEmail: invitation.invitee_email,
        status: invitation.status,
        createdAt: invitation.created_at,
        groupName: invitation.family_groups?.name || "Family group",
      })));
    }

    if (pathname.match(/^\/family-invitations\/[^/]+\/(accept|decline)$/) && req.method === "POST") {
      const match = pathname.match(/^\/family-invitations\/([^/]+)\/(accept|decline)$/);
      const invitationId = match?.[1];
      const action = match?.[2];
      const userId = await extractUserId(req);
      if (!invitationId || !action) return sendJson({ error: "Invalid invitation" }, { status: 400 });
      if (!userId) return sendJson({ error: "Unauthorized" }, { status: 401 });

      const { data: invitation, error: invitationError } = await supabase
        .from("family_group_invitations")
        .select("id, family_group_id, inviter_user_id, invitee_user_id, invitee_email, status")
        .eq("id", invitationId)
        .eq("invitee_user_id", userId)
        .eq("status", "pending")
        .maybeSingle();

      if (invitationError || !invitation) return sendJson({ error: "Invitation not found or already handled" }, { status: 404 });

      if (action === "decline") {
        const { error } = await supabase
          .from("family_group_invitations")
          .update({ status: "declined", responded_at: new Date().toISOString() })
          .eq("id", invitationId)
          .eq("invitee_user_id", userId);
        if (error) return sendJson({ error: "Failed to decline invitation" }, { status: 500 });
        return sendJson({ success: true, status: "declined" });
      }

      const { data: existingMember } = await supabase
        .from("family_group_members")
        .select("id")
        .eq("family_group_id", invitation.family_group_id)
        .eq("user_id", userId)
        .maybeSingle();

      if (!existingMember) {
        const { error: memberError } = await supabase
          .from("family_group_members")
          .insert({
            family_group_id: invitation.family_group_id,
            user_id: userId,
            role: "member",
            email: invitation.invitee_email,
          });
        if (memberError) return sendJson({ error: "Failed to accept family invitation" }, { status: 500 });
      }

      const { error: acceptError } = await supabase
        .from("family_group_invitations")
        .update({ status: "accepted", responded_at: new Date().toISOString() })
        .eq("id", invitationId)
        .eq("invitee_user_id", userId);
      if (acceptError) return sendJson({ error: "Family membership was added but invitation status failed to update" }, { status: 500 });

      return sendJson({ success: true, status: "accepted", familyGroupId: invitation.family_group_id });
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/members$/) && req.method === "POST") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/members$/);
      const groupId = match?.[1];
      if (!groupId) {
        return sendJson({ error: 'Invalid family group ID' }, { status: 400 });
      }

      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: 'Unauthorized' }, { status: 401 });
      }

      let body: any;
      try {
        body = await req.json();
      } catch (error) {
        return sendJson({ error: 'Invalid request body' }, { status: 400 });
      }

      const rawIdentifier = (body.memberIdentifier || body.memberEmail || body.memberId || '').trim();
      if (!rawIdentifier || typeof rawIdentifier !== 'string') {
        return sendJson({ error: 'Missing member email or user ID' }, { status: 400 });
      }

      if (rawIdentifier === groupId) {
        return sendJson({ error: 'Member identifier cannot be the family group ID; provide an exact email or user ID' }, { status: 400 });
      }

      try {
        const { data: groupRow, error: groupRowError } = await supabase
          .from('family_groups')
          .select('owner_id')
          .eq('id', groupId)
          .single();

        if (groupRowError || !groupRow) {
          return sendJson({ error: 'Family group not found' }, { status: 404 });
        }

        if (groupRow.owner_id !== userId) {
          return sendJson({ error: 'Only group owner can add members' }, { status: 403 });
        }

        let memberUserId: string | null = null;
        const isEmail = rawIdentifier.includes('@');
        const isUuid = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(rawIdentifier) || /^[0-9a-fA-F]{32}$/.test(rawIdentifier);

        if (isUuid) {
          try {
            const { data: userData, error: userError } = await supabase.auth.admin.getUserById(rawIdentifier);
            if (!userError && userData?.user?.id) {
              memberUserId = userData.user.id;
            }
          } catch (error) {
            // ignore admin lookup failures and fall back
          }
        }

        if (!memberUserId && isEmail) {
          const emailCandidate = rawIdentifier.toLowerCase();
          const { data: userRow, error: userRowError } = await supabase
            .from('users')
            .select('id')
            .eq('email', emailCandidate)
            .single();
          if (!userRowError && userRow?.id) {
            memberUserId = userRow.id;
          }
        }

        if (!memberUserId) {
          const { data: userRow, error: userRowError } = await supabase
            .from('users')
            .select('id')
            .or(`id.eq.${rawIdentifier},email.eq.${rawIdentifier.toLowerCase()}`)
            .single();
          if (!userRowError && userRow?.id) {
            memberUserId = userRow.id;
          }
        }

        if (!memberUserId) {
          const { data: listData, error: listError } = await supabase.auth.admin.listUsers({ perPage: 1000 });
          const users = listData?.users ?? [];
          if (!listError) {
            const found = users.find((u: any) => u.id === rawIdentifier || u.email?.toLowerCase() === rawIdentifier.toLowerCase());
            if (found) {
              memberUserId = found.id;
            }
          }
        }

        if (!memberUserId) {
          return sendJson({ error: 'User not found; please use an exact registered email or user ID' }, { status: 404 });
        }

        // Fetch the member's email
        let memberEmail: string | null = null;
        try {
          const { data: userData } = await supabase.auth.admin.getUserById(memberUserId);
          if (userData?.user?.email) {
            memberEmail = userData.user.email;
          }
        } catch (err) {
          console.error('Error fetching member email:', err);
        }

        const { data: invitationData, error: invitationError } = await supabase
          .from('family_group_invitations')
          .insert({
            family_group_id: groupId,
            inviter_user_id: userId,
            invitee_user_id: memberUserId,
            invitee_email: memberEmail || rawIdentifier.toLowerCase(),
            status: 'pending',
          })
          .select()
          .single();

        if (invitationError) {
          if (String(invitationError.code) === '23505') {
            return sendJson({ error: 'A pending invitation already exists for this user' }, { status: 409 });
          }
          console.error('Error creating family invitation:', invitationError);
          return sendJson({ error: 'Failed to send family invitation' }, { status: 500 });
        }

        const { data: groupDetails } = await supabase
          .from('family_groups')
          .select('name')
          .eq('id', groupId)
          .maybeSingle();
        await sendFamilyInvitationEmail(
          memberEmail || rawIdentifier.toLowerCase(),
          String(groupDetails?.name || 'a Subveris family group'),
        );

        return sendJson({
          id: invitationData.id,
          familyGroupId: invitationData.family_group_id,
          inviteeUserId: invitationData.invitee_user_id,
          status: invitationData.status,
          email: invitationData.invitee_email,
        }, { status: 202 });
      } catch (error) {
        console.error('Error in POST /family-groups/:id/members:', error);
        return sendJson({ error: 'Failed to add family member' }, { status: 500 });
      }
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/members\/[^/]+\/dashboard$/) && req.method === "GET") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/members\/([^/]+)\/dashboard$/);
      const groupId = match?.[1];
      const memberId = match?.[2];
      if (!groupId || !memberId) {
        return sendJson({ error: 'Invalid request' }, { status: 400 });
      }

      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: 'Unauthorized' }, { status: 401 });
      }

      try {
        // Verify the requested member exists in the group
        const { data: member, error: memberError } = await supabase
          .from('family_group_members')
          .select('*')
          .eq('family_group_id', groupId)
          .eq('user_id', memberId)
          .single();

        if (memberError || !member) {
          return sendJson({ error: 'Member not found in group' }, { status: 404 });
        }

        // If requester is the member themselves, return their dashboard
        if (userId === memberId) {
          const { data: subscriptions, error: subsError } = await supabase
            .from('subscriptions')
            .select('*')
            .eq('user_id', memberId);

          const { data: userSub } = await supabase
            .from('user_subscriptions')
            .select('*')
            .eq('user_id', memberId)
            .single();

          return sendJson({
            member,
            subscriptions: subscriptions || [],
            userSubscription: userSub || null,
          });
        }

        // Otherwise, requester must be the group owner to view other member info
        const { data: groupInfo, error: groupInfoError } = await supabase
          .from('family_groups')
          .select('owner_id')
          .eq('id', groupId)
          .single();

        if (groupInfoError || !groupInfo) {
          return sendJson({ error: 'Failed to fetch group info' }, { status: 500 });
        }

        // Only owner can view other members' dashboards
        if (groupInfo.owner_id !== userId) {
          return sendJson({ error: 'Members can only view their own dashboard' }, { status: 403 });
        }

        // Owner can view specific member's subscriptions and details
        const { data: subscriptions } = await supabase
          .from('subscriptions')
          .select('*')
          .eq('user_id', memberId);

        const { data: userSub } = await supabase
          .from('user_subscriptions')
          .select('*')
          .eq('user_id', memberId)
          .single();

        return sendJson({
          member,
          subscriptions: subscriptions || [],
          userSubscription: userSub || null,
        });
      } catch (error) {
        console.error('Error in GET /family-groups/:id/members/:memberId/dashboard:', error);
        return sendJson({ error: 'Failed to fetch member dashboard data' }, { status: 500 });
      }
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/members\/[^/]+$/) && req.method === "DELETE") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/members\/([^/]+)$/);
      const groupId = match?.[1];
      const memberId = match?.[2];
      if (!groupId || !memberId) {
        return sendJson({ error: 'Invalid request' }, { status: 400 });
      }

      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: 'Unauthorized' }, { status: 401 });
      }

      try {
        const { data: groupRow, error: groupRowError } = await supabase
          .from('family_groups')
          .select('owner_id')
          .eq('id', groupId)
          .single();

        if (groupRowError || !groupRow) {
          return sendJson({ error: 'Family group not found' }, { status: 404 });
        }

        if (groupRow.owner_id !== userId) {
          return sendJson({ error: 'Only group owner can remove members' }, { status: 403 });
        }

        const { data: removedMember, error: memberLookupError } = await supabase
          .from('family_group_members')
          .select('user_id')
          .eq('id', memberId)
          .eq('family_group_id', groupId)
          .maybeSingle();

        if (memberLookupError || !removedMember) {
          return sendJson({ error: 'Family member not found' }, { status: 404 });
        }

        const { data: memberShares } = await supabase
          .from('shared_subscriptions')
          .select('id')
          .eq('family_group_id', groupId)
          .eq('shared_with_user_id', removedMember.user_id);
        const shareIds = (memberShares || []).map((share: any) => share.id).filter(Boolean);

        if (shareIds.length > 0) {
          await supabase.from('cost_splits').delete().in('shared_subscription_id', shareIds);
          await supabase.from('shared_subscriptions').delete().in('id', shareIds);
        }

        const { error: deleteError } = await supabase
          .from('family_group_members')
          .delete()
          .eq('id', memberId)
          .eq('family_group_id', groupId);

        if (deleteError) {
          console.error('Error deleting family member:', deleteError);
          return sendJson({ error: 'Failed to remove family member' }, { status: 500 });
        }

        return sendJson({ success: true });
      } catch (error) {
        console.error('Error in DELETE /family-groups/:id/members/:memberId:', error);
        return sendJson({ error: 'Failed to remove family member' }, { status: 500 });
      }
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/shared-subscriptions$/) && req.method === "GET") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/shared-subscriptions$/);
      const groupId = match?.[1];
      if (!groupId) {
        return sendJson({ error: "Invalid group ID" }, { status: 400 });
      }

      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const { data: groupRow, error: groupRowError } = await supabase
        .from('family_groups')
        .select('owner_id')
        .eq('id', groupId)
        .single();

      if (groupRowError || !groupRow) {
        return sendJson({ error: 'Family group not found' }, { status: 404 });
      }

      if (groupRow.owner_id !== userId) {
        const { data: membership, error: membershipError } = await supabase
          .from('family_group_members')
          .select('id')
          .eq('family_group_id', groupId)
          .eq('user_id', userId)
          .single();

        if (membershipError || !membership) {
          return sendJson({ error: 'Not authorized to view shared subscriptions' }, { status: 403 });
        }
      }

      const { data: sharedSubs, error: sharedError } = await supabase
        .from('shared_subscriptions')
        .select('id,family_group_id,subscription_id,shared_by_user_id,shared_with_user_id,shared_at')
        .eq('family_group_id', groupId);

      if (sharedError) {
        console.error('Error fetching shared subscriptions:', sharedError);
        return sendJson({ error: 'Failed to fetch shared subscriptions' }, { status: 500 });
      }

      // Filter results based on user permissions
      let filteredSharedSubs: any[] = sharedSubs || [];
      if (groupRow.owner_id !== userId) {
        // Members only see subscriptions shared with them
        filteredSharedSubs = filteredSharedSubs.filter((sub: any) => sub.shared_with_user_id === userId);
      }
      // Owners see all shared subscriptions in their group
      const subscriptionIds = filteredSharedSubs.map((shared: any) => shared.subscription_id).filter(Boolean);
      const { data: sharedSubscriptionRows } = subscriptionIds.length > 0
        ? await supabase.from('subscriptions').select('*').in('id', subscriptionIds)
        : { data: [] };
      const subscriptionById = new Map((sharedSubscriptionRows || []).map((subscription: any) => [String(subscription.id), subscription]));
      return sendJson(filteredSharedSubs.map((shared: any) => ({
        ...shared,
        subscription: subscriptionById.get(String(shared.subscription_id)) || null,
      })));
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/share-subscription$/) && req.method === "POST") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/share-subscription$/);
      const groupId = match?.[1];
      if (!groupId) {
        return sendJson({ error: 'Invalid group ID' }, { status: 400 });
      }

      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: 'Unauthorized' }, { status: 401 });
      }

      let body: any;
      try {
        body = await req.json();
      } catch (error) {
        return sendJson({ error: 'Invalid request body' }, { status: 400 });
      }

      const subscriptionId = body.subscriptionId;
      const memberIds = body.memberIds;
      if (!subscriptionId) {
        return sendJson({ error: 'Missing subscriptionId' }, { status: 400 });
      }
      if (!memberIds || !Array.isArray(memberIds) || memberIds.length === 0) {
        return sendJson({ error: 'Missing or invalid memberIds' }, { status: 400 });
      }

      const { data: groupRow, error: groupRowError } = await supabase
        .from('family_groups')
        .select('owner_id')
        .eq('id', groupId)
        .single();

      if (groupRowError || !groupRow) {
        return sendJson({ error: 'Family group not found' }, { status: 404 });
      }

      if (groupRow.owner_id !== userId) {
        return sendJson({ error: 'Only the group owner can share subscriptions' }, { status: 403 });
      }

      // Verify all specified members are part of the family group
      for (const memberId of memberIds) {
        const { data: membership, error: membershipError } = await supabase
          .from('family_group_members')
          .select('id')
          .eq('family_group_id', groupId)
          .eq('user_id', memberId)
          .single();

        if (membershipError || !membership) {
          return sendJson({ error: `Member ${memberId} is not part of this family group` }, { status: 403 });
        }
      }

      if (memberIds.includes(groupRow.owner_id)) {
        return sendJson({ error: 'Cannot share subscriptions to the family group owner' }, { status: 400 });
      }

      const { data: subRow, error: subError } = await supabase
        .from('subscriptions')
        .select('user_id')
        .eq('id', subscriptionId)
        .single();

      if (subError || !subRow) {
        return sendJson({ error: 'Subscription not found' }, { status: 404 });
      }

      // Check that none of the selected members own the subscription
      if (memberIds.includes(subRow.user_id)) {
        return sendJson({ error: 'Cannot share subscription with its owner' }, { status: 400 });
      }

      // Create shared subscription records for each selected member
      const sharedRecords = [];
      for (const memberId of memberIds) {
        const { data: newShare, error: insertError } = await supabase
          .from('shared_subscriptions')
          .insert({
            family_group_id: groupId,
            subscription_id: subscriptionId,
            shared_by_user_id: subRow.user_id, // The member who owns the subscription
            shared_with_user_id: memberId, // The member it's being shared with
            shared_at: new Date().toISOString(),
          })
          .select()
          .single();

        if (insertError) {
          console.error('Error sharing subscription:', insertError);
          return sendJson({ error: `Failed to share subscription with member ${memberId}` }, { status: 500 });
        }

        const defaultPercentage = Math.round((100 / memberIds.length) * 100) / 100;
        const { error: splitInsertError } = await supabase
          .from('cost_splits')
          .upsert({
            shared_subscription_id: newShare.id,
            user_id: memberId,
            percentage: defaultPercentage,
            updated_at: new Date().toISOString(),
          }, { onConflict: 'shared_subscription_id,user_id' });
        if (splitInsertError) {
          console.error('Error creating default cost split:', splitInsertError);
          return sendJson({ error: `Failed to initialize cost split for member ${memberId}` }, { status: 500 });
        }

        sharedRecords.push(newShare);
      }

      return sendJson(sharedRecords, { status: 201 });
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/shared-subscriptions\/[^/]+$/) && req.method === "DELETE") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/shared-subscriptions\/([^/]+)$/);
      const groupId = match?.[1];
      const sharedId = match?.[2];
      if (!groupId || !sharedId) {
        return sendJson({ error: 'Invalid request' }, { status: 400 });
      }

      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: 'Unauthorized' }, { status: 401 });
      }

      const { data: groupRow, error: groupRowError } = await supabase
        .from('family_groups')
        .select('owner_id')
        .eq('id', groupId)
        .maybeSingle();

      if (groupRowError || !groupRow) {
        return sendJson({ error: 'Family group not found' }, { status: 404 });
      }

      // Check if user is owner or the member the subscription was shared with
      let canUnshare = groupRow.owner_id === userId;
      if (!canUnshare) {
        // Check if this shared subscription was shared with the current user
        const { data: sharedRecord, error: sharedCheckError } = await supabase
          .from('shared_subscriptions')
          .select('shared_with_user_id')
          .eq('id', sharedId)
          .eq('family_group_id', groupId)
          .maybeSingle();

        if (!sharedCheckError && sharedRecord && sharedRecord.shared_with_user_id === userId) {
          canUnshare = true;
        }
      }

      if (!canUnshare) {
        return sendJson({ error: 'Not authorized to unshare this subscription' }, { status: 403 });
      }

      const { error: deleteError } = await supabase
        .from('shared_subscriptions')
        .delete()
        .eq('id', sharedId)
        .eq('family_group_id', groupId);

      if (deleteError) {
        console.error('Error unsharing subscription:', deleteError);
        return sendJson({ error: 'Failed to unshare subscription' }, { status: 500 });
      }

      return sendJson({ success: true });
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/shared-subscriptions\/[^/]+\/cost-splits$/) && (req.method === "GET" || req.method === "POST")) {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/shared-subscriptions\/([^/]+)\/cost-splits$/);
      const groupId = match?.[1];
      const sharedId = match?.[2];
      const userId = await extractUserId(req);
      if (!groupId || !sharedId) return sendJson({ error: 'Invalid request' }, { status: 400 });
      if (!userId) return sendJson({ error: 'Unauthorized' }, { status: 401 });

      const { data: groupRow } = await supabase.from('family_groups').select('owner_id').eq('id', groupId).maybeSingle();
      const { data: sharedRow } = await supabase
        .from('shared_subscriptions')
        .select('id, family_group_id')
        .eq('id', sharedId)
        .eq('family_group_id', groupId)
        .maybeSingle();
      if (!groupRow || !sharedRow) return sendJson({ error: 'Shared subscription not found' }, { status: 404 });

      if (req.method === 'GET') {
        const { data, error } = await supabase.from('cost_splits').select('*').eq('shared_subscription_id', sharedId);
        if (error) return sendJson({ error: 'Failed to fetch cost splits' }, { status: 500 });
        let normalizedSplits = (data || []).map((split: any) => ({ ...split, userId: split.user_id }));
        if (normalizedSplits.length === 0) {
          const { data: recipient } = await supabase
            .from('shared_subscriptions')
            .select('shared_with_user_id')
            .eq('id', sharedId)
            .eq('family_group_id', groupId)
            .maybeSingle();
          if (recipient?.shared_with_user_id) {
            normalizedSplits = [{
              shared_subscription_id: sharedId,
              user_id: recipient.shared_with_user_id,
              userId: recipient.shared_with_user_id,
              percentage: 100,
            }];
          }
        }
        const { data: groupMembers } = await supabase
          .from('family_group_members')
          .select('user_id, email, role')
          .eq('family_group_id', groupId);
        return sendJson({
          splits: normalizedSplits,
          members: (groupMembers || []).map((member: any) => ({
            userId: member.user_id,
            email: member.email || null,
            role: member.role,
          })),
        });
      }

      if (groupRow.owner_id !== userId) return sendJson({ error: 'Only the group owner can decide cost splits' }, { status: 403 });
      let body: any;
      try { body = await req.json(); } catch { return sendJson({ error: 'Invalid request body' }, { status: 400 }); }
      const splitUserId = body?.userId;
      const percentage = Number(body?.percentage);
      if (!splitUserId || !Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
        return sendJson({ error: 'userId and a percentage from 0 to 100 are required' }, { status: 400 });
      }
      const { data, error } = await supabase.from('cost_splits').upsert({
        shared_subscription_id: sharedId,
        user_id: splitUserId,
        percentage: Math.round(percentage * 100) / 100,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'shared_subscription_id,user_id' }).select().single();
      if (error) return sendJson({ error: 'Failed to save cost split' }, { status: 500 });
      return sendJson({ ...data, userId: data.user_id }, { status: 201 });
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/settings$/) && req.method === "PUT") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/settings$/);
      const groupId = match?.[1];

      if (!groupId) {
        return sendJson({ error: "Invalid group ID" }, { status: 400 });
      }

      try {
        const userId = await extractUserId(req);
        if (!userId) {
          return sendJson({ error: "Unauthorized" }, { status: 401 });
        }

        // Verify user is owner of the group
        const { data: groupRow, error: groupError } = await supabase
          .from("family_groups")
          .select("owner_id")
          .eq("id", groupId)
          .single();

        if (groupError || !groupRow) {
          return sendJson({ error: "Family group not found" }, { status: 404 });
        }

        if (groupRow.owner_id !== userId) {
          return sendJson({ error: "Only group owner can update settings" }, { status: 403 });
        }

        // Get the request body
        const body = await req.json();
        const showFamilyData = !!body.show_family_data;

        // Upsert the settings
        const { data: settings, error: settingsError } = await supabase
          .from("family_group_settings")
          .upsert({
            family_group_id: groupId,
            owner_id: userId,
            show_family_data: showFamilyData,
          }, {
            onConflict: "family_group_id"
          })
          .select()
          .single();

        if (settingsError) {
          console.error("Failed to update family group settings:", settingsError);
          return sendJson({ error: "Failed to update settings" }, { status: 500 });
        }

        return sendJson(settings);
      } catch (error) {
        console.error("Error updating family group settings:", error);
        return sendJson({ error: "Failed to update settings" }, { status: 500 });
      }
    }

    if (pathname === "/notifications/vapid-public-key" && req.method === "GET") {
      return sendJson({ publicKey: Deno?.env?.get("VAPID_PUBLIC_KEY") || "" });
    }

    if (pathname === "/notifications/subscribe" && req.method === "POST") {
      return sendJson({ success: true });
    }

    if (pathname === "/notifications/unsubscribe" && req.method === "POST") {
      const userId = supabaseAuth
        ? await extractVerifiedBearerUserId(req, supabaseAuth)
        : null;
      if (!userId) return sendJson({ error: "Unauthorized" }, { status: 401 });

      try {
        const body = await req.json();
        const preference = resolveUnsubscribePreference(body);
        if (!preference) {
          return sendJson({ error: "Invalid notification preference" }, { status: 400 });
        }

        await persistNotificationUnsubscribe(supabase, userId, preference, generateId);
        return sendJson({ success: true, preference });
      } catch (error) {
        console.error("[Preferences] Failed to unsubscribe notification preference:", error);
        return sendJson({ error: "Failed to update notification preference" }, { status: 500 });
      }
    }

    if (pathname === "/stripe/config" && req.method === "GET") {
      const { premium: premiumPriceId, family: familyPriceId, premiumYearly, familyYearly } =
        getStripePlanPriceIds((name) => Deno?.env?.get(name));

      if (!premiumPriceId || !familyPriceId) {
        console.error("Stripe price IDs are not configured in runtime environment.");
        return sendJson({ error: "Stripe price IDs are not configured." }, { status: 500 });
      }

      return sendJson({ priceIds: { premium: premiumPriceId, family: familyPriceId, premiumYearly, familyYearly } });
    }

    if (pathname === "/stripe/create-checkout-session" && req.method === "POST") {
      const userId = await extractUserId(req);
      console.log("[Stripe] Create checkout session for user:", userId);
      
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json();
        const priceResolution = resolveStripeCheckoutPrice(
          body,
          getStripePlanPriceIds((name) => Deno?.env?.get(name)),
        );
        if ("error" in priceResolution) {
          return sendJson({ error: priceResolution.error }, { status: priceResolution.status });
        }
        const { priceId } = priceResolution;
        console.log("[Stripe] Selected configured checkout price:", priceId);

        const stripeSecretKey = Deno?.env?.get("STRIPE_SECRET_KEY") ?? "";
        console.log("[Stripe] Secret key configured:", !!stripeSecretKey);
        if (!stripeSecretKey) {
          console.error("STRIPE_SECRET_KEY not configured");
          return sendJson({ error: "Stripe not configured" }, { status: 500 });
        }

        const stripeAuthorization = `Basic ${btoa(stripeSecretKey + ':')}`;
        const stripePriceResponse = await fetch(`https://api.stripe.com/v1/prices/${encodeURIComponent(priceId)}`, {
          headers: { Authorization: stripeAuthorization },
        });
        const stripePrice = await stripePriceResponse.json();
        if (!stripePriceResponse.ok) {
          console.error("[Stripe] Could not verify configured checkout price:", stripePrice.error?.message);
          return sendJson({ error: "Could not verify the configured subscription price." }, { status: 500 });
        }
        if (!stripePrice.active || stripePrice.type !== "recurring" || !stripePrice.currency) {
          console.error("[Stripe] Configured checkout price is not an active recurring price.");
          return sendJson({ error: "The configured plan price is not an active recurring price." }, { status: 500 });
        }
        const expectedInterval = body.billingCycle === "yearly" ? "year" : "month";
        if (
          stripePrice.recurring?.interval !== expectedInterval ||
          Number(stripePrice.recurring?.interval_count ?? 1) !== 1
        ) {
          console.error("[Stripe] Configured price interval does not match the selected billing period.");
          return sendJson({ error: "The configured Stripe price does not match the selected billing period." }, { status: 500 });
        }

        const { data: subData, error: subError } = await supabase
          .from("user_subscriptions")
          .select("stripe_customer_id,stripe_subscription_id")
          .eq("user_id", userId)
          .maybeSingle();

        if (subError) {
          console.error("[Stripe] Could not load the user's existing subscription:", subError.message);
          return sendJson({ error: "Could not verify your existing subscription." }, { status: 500 });
        }

        let customerId = subData?.stripe_customer_id;
        let replacesSubscriptionId: string | undefined;

        if (customerId && subData?.stripe_subscription_id) {
          const currentSubscriptionResponse = await fetch(
            `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subData.stripe_subscription_id)}`,
            { headers: { Authorization: stripeAuthorization } },
          );
          const currentSubscription = await currentSubscriptionResponse.json();
          if (!currentSubscriptionResponse.ok) {
            console.error("[Stripe] Could not verify existing subscription currency:", currentSubscription.error?.message);
            return sendJson({ error: "Could not verify your existing subscription before changing plans." }, { status: 500 });
          }

          const currentPrice = currentSubscription.items?.data?.[0]?.price;
          if (
            currentSubscription.metadata?.user_id &&
            currentSubscription.metadata.user_id !== userId
          ) {
            console.error("[Stripe] Existing subscription metadata does not match the authenticated user.");
            return sendJson({ error: "Could not safely verify your existing subscription. Contact support." }, { status: 409 });
          }

          const currencyTransition = resolveStripeCustomerCurrencyTransition(
            customerId,
            {
              id: currentSubscription.id,
              customer: typeof currentSubscription.customer === "string"
                ? currentSubscription.customer
                : currentSubscription.customer?.id,
              currency: currentPrice?.currency ?? null,
              status: currentSubscription.status,
            },
            stripePrice.currency,
          );
          if ("error" in currencyTransition) {
            return sendJson({ error: currencyTransition.error }, { status: currencyTransition.status });
          }
          if (!currencyTransition.useExistingCustomer) {
            replacesSubscriptionId = currencyTransition.replacesSubscriptionId;
            customerId = undefined;
          }
        }

        if (!customerId) {
          const { data: { user }, error: authError } = await supabase.auth.admin.getUserById(userId);

          if (authError || !user?.email) {
            console.error("[Stripe] Auth error or no email:", { authError, email: user?.email });
            return sendJson({ error: "Could not retrieve user email" }, { status: 400 });
          }

          const currencyCustomerSearchUrl = new URL("https://api.stripe.com/v1/customers/search");
          currencyCustomerSearchUrl.searchParams.set(
            "query",
            `metadata['user_id']:'${userId}' AND metadata['billing_currency']:'${stripePrice.currency}'`,
          );
          currencyCustomerSearchUrl.searchParams.set("limit", "1");
          const currencyCustomerSearch = await fetch(currencyCustomerSearchUrl, {
            headers: { Authorization: stripeAuthorization },
          });
          const searchResult = await currencyCustomerSearch.json();
          if (!currencyCustomerSearch.ok) {
            console.error("[Stripe] Could not look up a customer for the plan currency:", searchResult.error?.message);
            return sendJson({ error: "Could not prepare billing for this account." }, { status: 500 });
          }

          customerId = searchResult.data?.[0]?.id;
          if (!customerId) {
            const customerParams = new URLSearchParams({
              email: user.email,
              "metadata[user_id]": userId,
              "metadata[billing_currency]": stripePrice.currency,
            });
            const customerRes = await fetch("https://api.stripe.com/v1/customers", {
              method: "POST",
              headers: {
                Authorization: stripeAuthorization,
                "Content-Type": "application/x-www-form-urlencoded",
                "Idempotency-Key": `subveris-${userId}-${stripePrice.currency}`,
              },
              body: customerParams,
            });

            if (!customerRes.ok) {
              const customerError = await customerRes.text();
              console.error("Failed to create Stripe customer:", customerRes.status, customerError);
              return sendJson({ error: `Failed to create Stripe customer: ${customerError}` }, { status: 500 });
            }

            const customerData = await customerRes.json();
            customerId = customerData.id;
            console.log("[Stripe] Created billing customer for currency:", stripePrice.currency);
          }

          if (!replacesSubscriptionId) {
            const customerRecord = {
              user_id: userId,
              stripe_customer_id: customerId,
            };
            const customerWrite = subData
              ? await supabase
                  .from("user_subscriptions")
                  .update(customerRecord)
                  .eq("user_id", userId)
              : await supabase
                  .from("user_subscriptions")
                  .insert({ id: generateId(), ...customerRecord });
            if (customerWrite.error) {
              console.error("[Stripe] Could not save the Stripe customer:", customerWrite.error.message);
              return sendJson({ error: "Could not prepare billing for this account." }, { status: 500 });
            }
          }
        }

        let affiliateReferral: { attributionId: string; affiliateId: string; couponId: string | null } | null = null;
        try {
          const referralResult = await resolveCheckoutReferral({
            db: supabase,
            userId,
            creatorCode: body.creatorCode,
            stripeSecretKey,
          });
          if ("error" in referralResult) {
            return sendJson({ error: referralResult.error }, { status: referralResult.status });
          }
          affiliateReferral = referralResult.referral;
        } catch (referralError) {
          console.error("[Stripe] Could not validate the referral:", referralError instanceof Error ? referralError.message : referralError);
          return sendJson({ error: "Could not validate referral eligibility." }, { status: 500 });
        }

        // Create checkout session
        const successUrl = "https://subveris.com/pricing?checkout=success";
        const cancelUrl = "https://subveris.com/pricing?checkout=cancel";

        console.log("[Stripe] Creating checkout session with:", {
          usesSeparateCurrencyCustomer: Boolean(replacesSubscriptionId),
          priceId,
          currency: stripePrice.currency,
          successUrl,
          cancelUrl,
        });

        const checkoutParams = new URLSearchParams({
          customer: customerId,
          client_reference_id: userId,
          "line_items[0][price]": priceId,
          "line_items[0][quantity]": "1",
          mode: "subscription",
          success_url: successUrl,
          cancel_url: cancelUrl,
          "metadata[user_id]": userId,
          "subscription_data[metadata][user_id]": userId,
        });
        if (replacesSubscriptionId) {
          checkoutParams.set("metadata[replaces_subscription_id]", replacesSubscriptionId);
          checkoutParams.set("subscription_data[metadata][replaces_subscription_id]", replacesSubscriptionId);
        }
        if (affiliateReferral) {
          checkoutParams.set("metadata[affiliate_attribution_id]", affiliateReferral.attributionId);
          checkoutParams.set("metadata[affiliate_id]", affiliateReferral.affiliateId);
          checkoutParams.set("subscription_data[metadata][affiliate_attribution_id]", affiliateReferral.attributionId);
          checkoutParams.set("subscription_data[metadata][affiliate_id]", affiliateReferral.affiliateId);
          if (affiliateReferral.couponId) checkoutParams.set("discounts[0][coupon]", affiliateReferral.couponId);
        }
        const checkoutRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
          method: "POST",
          headers: {
            Authorization: stripeAuthorization,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: checkoutParams,
        });

        console.log("[Stripe] Checkout response status:", checkoutRes.status);
        
        if (!checkoutRes.ok) {
          const checkoutError = await checkoutRes.text();
          console.error("Failed to create checkout session:", checkoutRes.status, checkoutError);
          
          // Parse Stripe error response
          let stripleErrorMsg = checkoutError;
          try {
            const errorJson = JSON.parse(checkoutError);
            stripleErrorMsg = errorJson.error?.message || checkoutError;
          } catch {/* ignore */}

          if (isStripeCustomerCurrencyConflict(stripleErrorMsg)) {
            return sendJson({
              error: "Your Stripe account has another billing item in a different currency. Contact support so we can safely switch your subscription.",
            }, { status: 409 });
          }

          return sendJson({ error: `Stripe error: ${stripleErrorMsg}` }, { status: 500 });
        }

        const checkoutData = await checkoutRes.json();
        console.log("[Stripe] Session created:", checkoutData.id);
        
        return sendJson({
          url: checkoutData.url,
          sessionId: checkoutData.id,
        });
      } catch (err) {
        console.error("Exception creating checkout session:", err);
        return sendJson({ error: `Internal error: ${err}` }, { status: 500 });
      }
    }

    // Complete checkout session - retrieve session details and create subscription
    if (pathname === "/stripe/complete-checkout-session" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const body = await req.json();
        const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";

        if (!sessionId) {
          return sendJson({ error: "Missing sessionId" }, { status: 400 });
        }

        const stripeSecretKey = Deno?.env?.get("STRIPE_SECRET_KEY") ?? "";
        if (!stripeSecretKey) {
          return sendJson({ error: "Stripe not configured" }, { status: 500 });
        }

        // Retrieve session details from Stripe
        const auth = btoa(stripeSecretKey + ':');
        const sessionRes = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
          method: "GET",
          headers: {
            "Authorization": `Basic ${auth}`,
          },
        });

        if (!sessionRes.ok) {
          const sessionError = await sessionRes.text();
          console.error("[Stripe] Failed to retrieve session:", sessionRes.status, sessionError);
          return sendJson({ error: "Failed to retrieve checkout session" }, { status: 500 });
        }

        const sessionData = await sessionRes.json();
        console.log("[Stripe] Session retrieved:", { id: sessionData.id, payment_status: sessionData.payment_status, status: sessionData.status });

        const ownerValidation = validateCheckoutSessionOwner(userId, sessionData);
        if (ownerValidation) {
          return sendJson({ error: ownerValidation.error }, { status: ownerValidation.status });
        }

        const customerId = getStripeResourceId(sessionData.customer);
        const subscriptionId = getStripeResourceId(sessionData.subscription);
        if (!customerId || !subscriptionId) {
          return sendJson({ error: "Checkout session billing details could not be verified" }, { status: 409 });
        }

        // Retrieve subscription details to get price and customer
        const subRes = await fetch(`https://api.stripe.com/v1/subscriptions/${subscriptionId}`, {
          method: "GET",
          headers: {
            "Authorization": `Basic ${auth}`,
          },
        });

        if (!subRes.ok) {
          const subError = await subRes.text();
          console.error("[Stripe] Failed to retrieve subscription:", subRes.status, subError);
          return sendJson({ error: "Failed to retrieve subscription" }, { status: 500 });
        }

        const subData = await subRes.json();
        console.log("[Stripe] Subscription retrieved:", { id: subData.id, status: subData.status, items: subData.items?.data?.length });

        const [customerLinksResult, subscriptionLinksResult] = await Promise.all([
          supabase
            .from("user_subscriptions")
            .select("user_id")
            .eq("stripe_customer_id", customerId),
          supabase
            .from("user_subscriptions")
            .select("user_id")
            .eq("stripe_subscription_id", subscriptionId),
        ]);
        if (customerLinksResult.error || subscriptionLinksResult.error) {
          console.error("[Stripe] Could not verify checkout session account links:", {
            customerLinksError: customerLinksResult.error,
            subscriptionLinksError: subscriptionLinksResult.error,
          });
          return sendJson({ error: "Could not verify checkout session ownership" }, { status: 500 });
        }

        const checkoutValidation = validateCheckoutSession({
          userId,
          session: sessionData,
          subscription: subData,
          customerLinkedUserIds: (customerLinksResult.data ?? []).map((row: { user_id: string }) => row.user_id),
          subscriptionLinkedUserIds: (subscriptionLinksResult.data ?? []).map((row: { user_id: string }) => row.user_id),
          planPriceIds: getStripePlanPriceIds((name) => runtimeDeno?.env?.get(name)),
        });
        if ("error" in checkoutValidation) {
          return sendJson({ error: checkoutValidation.error }, { status: checkoutValidation.status });
        }

        const price = subData.items?.data?.[0]?.price;
        const recurringInterval = price?.recurring?.interval || "month";
        const recurringIntervalCount = Number(price?.recurring?.interval_count || 1);
        const periodStartSeconds = Number(subData.current_period_start || subData.start_date || subData.created);
        let periodEndSeconds = Number(subData.current_period_end || subData.billing_cycle_anchor);
        if (!Number.isFinite(periodEndSeconds) && Number.isFinite(periodStartSeconds)) {
          const fallbackEnd = new Date(periodStartSeconds * 1000);
          if (recurringInterval === "year") {
            fallbackEnd.setFullYear(fallbackEnd.getFullYear() + recurringIntervalCount);
          } else if (recurringInterval === "month") {
            fallbackEnd.setMonth(fallbackEnd.getMonth() + recurringIntervalCount);
          } else if (recurringInterval === "week") {
            fallbackEnd.setDate(fallbackEnd.getDate() + (7 * recurringIntervalCount));
          } else {
            fallbackEnd.setDate(fallbackEnd.getDate() + recurringIntervalCount);
          }
          periodEndSeconds = fallbackEnd.getTime() / 1000;
        }
        if (!Number.isFinite(periodEndSeconds)) {
          console.error("[Stripe] Subscription has no usable billing period:", {
            id: subData.id,
            keys: Object.keys(subData),
          });
          return sendJson({ error: "Stripe subscription has no valid billing period" }, { status: 500 });
        }
        const periodEnd = new Date(periodEndSeconds * 1000);
        if (Number.isNaN(periodEnd.getTime())) {
          console.error("[Stripe] Subscription current period end is out of range:", subData.id);
          return sendJson({ error: "Stripe subscription has an invalid billing period" }, { status: 500 });
        }
        const periodStart = Number.isFinite(periodStartSeconds)
          ? new Date(periodStartSeconds * 1000)
          : new Date(Date.now());

        // Determine subscription type based on price ID
        const { priceId, tier } = checkoutValidation;

        const subscriptionRow = {
          user_id: userId,
          id: generateId(),
          name: `${tier.charAt(0).toUpperCase() + tier.slice(1)} Plan (Stripe)`,
          description: `Stripe ${tier} subscription`,
          amount: (subData.items?.data?.[0]?.price?.unit_amount ?? 0) / 100,
          currency: (subData.items?.data?.[0]?.price?.currency ?? "USD").toUpperCase(),
          frequency: recurringInterval === "year" ? "yearly" : recurringInterval === "week" ? "weekly" : recurringInterval === "month" ? "monthly" : "quarterly",
          category: "software",
          next_billing_at: periodEnd.toISOString(),
          status: "active",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        // Store or refresh the Stripe subscription record. Checkout completion
        // can be retried after a redirect or webhook without creating a duplicate.
        try {
          const { data: existingSubscription, error: lookupError } = await supabase
            .from("subscriptions")
            .select("id")
            .eq("user_id", userId)
            .eq("name", subscriptionRow.name)
            .eq("description", subscriptionRow.description)
            .maybeSingle();

          if (lookupError) throw lookupError;

          const result = existingSubscription
            ? await supabase.from("subscriptions").update({
                ...subscriptionRow,
                id: undefined,
                created_at: undefined,
              }).eq("id", existingSubscription.id).eq("user_id", userId)
            : await supabase.from("subscriptions").insert(subscriptionRow);
          const error = result.error;

          if (error) {
            console.error("[Stripe] Failed to store subscription:", error);
            return sendJson({ error: "Failed to store subscription" }, { status: 500 });
          }

          console.log("[Stripe] Subscription stored for user:", userId);
        } catch (dbError) {
          console.error("[Stripe] Database error:", dbError);
          return sendJson({ error: "Failed to store subscription" }, { status: 500 });
        }

        const planRecord = {
          user_id: userId,
          stripe_customer_id: checkoutValidation.customerId,
          stripe_subscription_id: checkoutValidation.subscriptionId,
          stripe_price_id: priceId,
          plan_type: tier,
          status: subData.status || "active",
          current_period_start: periodStart.toISOString(),
          current_period_end: periodEnd.toISOString(),
          cancel_at_period_end: Boolean(subData.cancel_at_period_end),
          updated_at: new Date().toISOString(),
        };
        const { data: existingPlan, error: planLookupError } = await supabase
          .from("user_subscriptions")
          .select("id")
          .eq("user_id", userId)
          .maybeSingle();
        const planWrite = planLookupError
          ? { error: planLookupError }
          : existingPlan
            ? await supabase
                .from("user_subscriptions")
                .update(planRecord)
                .eq("id", existingPlan.id)
                .eq("user_id", userId)
            : await supabase
                .from("user_subscriptions")
                .insert({ id: generateId(), ...planRecord });
        const planUpdateError = planWrite.error;

        if (planUpdateError) {
          console.error("[Stripe] Failed to activate user plan:", planUpdateError);
          return sendJson({ error: "Failed to activate subscription plan" }, { status: 500 });
        }

        return sendJson({
          success: true,
          subscription: {
            id: subData.id,
            tier,
            status: subData.status,
          },
        });
      } catch (err) {
        return sendJson(checkoutCompletionError(err, console.error), { status: 500 });
      }
    }

    if (pathname === "/stripe/subscription-status" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const { data: userData, error } = await supabase
        .from("user_subscriptions")
        .select("stripe_subscription_id, plan_type, status, current_period_end, cancel_at_period_end")
        .eq("user_id", userId)
        .single();

      if (error || !userData) {
        return sendJson({ status: "free", tier: "free" });
      }

      return sendJson({
        status: userData.status || "active",
        tier: userData.plan_type || "free",
        cancelAtPeriodEnd: userData.cancel_at_period_end || false,
        currentPeriodEnd: userData.current_period_end,
        stripeSubscriptionId: userData.stripe_subscription_id ?? null,
      });
    }

    if (pathname === "/stripe/schedule-plan-change" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const { data: userData, error: userError } = await supabase
        .from("user_subscriptions")
        .select("stripe_subscription_id, plan_type")
        .eq("user_id", userId)
        .single();

      if (userError || !userData?.stripe_subscription_id) {
        return sendJson({ error: "No Stripe subscription found" }, { status: 400 });
      }

      if (userData.plan_type !== "family") {
        return sendJson({ error: "Only family subscriptions can be downgraded to Premium." }, { status: 400 });
      }

      const requestBody = await req.json();
      const requestedBillingCycle = requestBody?.billingCycle ?? "monthly";
      if (requestedBillingCycle !== "monthly" && requestedBillingCycle !== "yearly") {
        return sendJson({ error: "Invalid billing period." }, { status: 400 });
      }

      const stripeSecretKey = Deno?.env?.get("STRIPE_SECRET_KEY") ?? "";
      if (!stripeSecretKey) {
        return sendJson({ error: "Stripe not configured" }, { status: 500 });
      }

      const configuredPriceIds = getStripePlanPriceIds((name) => Deno?.env?.get(name));
      const premiumPriceId = requestedBillingCycle === "yearly"
        ? configuredPriceIds.premiumYearly
        : configuredPriceIds.premium;
      if (!premiumPriceId) {
        return sendJson({ error: `Stripe Premium ${requestedBillingCycle} price ID is not configured` }, { status: 500 });
      }

      const auth = btoa(stripeSecretKey + ":");
      const targetPriceResponse = await fetch(`https://api.stripe.com/v1/prices/${encodeURIComponent(premiumPriceId)}`, {
        headers: { Authorization: `Basic ${auth}` },
      });
      const targetPrice = await targetPriceResponse.json();
      const expectedInterval = requestedBillingCycle === "yearly" ? "year" : "month";
      if (
        !targetPriceResponse.ok ||
        !targetPrice.active ||
        targetPrice.type !== "recurring" ||
        targetPrice.recurring?.interval !== expectedInterval ||
        Number(targetPrice.recurring?.interval_count ?? 1) !== 1
      ) {
        console.error("[Stripe] Could not verify configured Premium price for scheduled plan change.");
        return sendJson({ error: "Could not verify the configured Premium price for the selected billing period." }, { status: 500 });
      }

      const subscriptionRes = await fetch(`https://api.stripe.com/v1/subscriptions/${userData.stripe_subscription_id}`, {
        method: "GET",
        headers: {
          Authorization: `Basic ${auth}`,
        },
      });

      if (!subscriptionRes.ok) {
        const fetchError = await subscriptionRes.text();
        console.error("[Stripe] Failed to retrieve subscription for plan change:", subscriptionRes.status, fetchError);
        return sendJson({ error: "Failed to retrieve Stripe subscription" }, { status: 500 });
      }

      const subscriptionData = await subscriptionRes.json();
      const currentItem = subscriptionData.items?.data?.find((item: any) => item?.price?.type === "recurring" && item?.quantity > 0);
      if (!currentItem || !currentItem.id || !currentItem.price?.id) {
        return sendJson({ error: "Unable to determine current subscription item" }, { status: 400 });
      }

      const currentPeriodStart = Number(subscriptionData.current_period_start);
      const currentPeriodEnd = Number(subscriptionData.current_period_end);
      if (!currentPeriodStart || !currentPeriodEnd) {
        return sendJson({ error: "Unable to determine current billing period" }, { status: 400 });
      }

      const currentQuantity = Number(currentItem.quantity ?? 1);
      const targetInterval = requestedBillingCycle === "yearly" ? "year" : "month";
      const scheduleId = subscriptionData.schedule as string | null;
      let activeScheduleId = scheduleId;

      if (!activeScheduleId) {
        const createScheduleRes = await fetch(`https://api.stripe.com/v1/subscription_schedules`, {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            from_subscription: userData.stripe_subscription_id,
            end_behavior: "release",
          }),
        });

        if (!createScheduleRes.ok) {
          const scheduleError = await createScheduleRes.text();
          console.error("[Stripe] Failed to create subscription schedule:", createScheduleRes.status, scheduleError);
          return sendJson({ error: "Failed to schedule plan change" }, { status: 500 });
        }

        const scheduleData = await createScheduleRes.json();
        activeScheduleId = scheduleData.id;
        if (!activeScheduleId) {
          return sendJson({ error: "Failed to schedule plan change" }, { status: 500 });
        }
      }

      const updateScheduleParams = new URLSearchParams();
      updateScheduleParams.set("phases[0][items][0][price]", currentItem.price.id);
      updateScheduleParams.set("phases[0][items][0][quantity]", String(currentQuantity));
      updateScheduleParams.set("phases[0][start_date]", String(currentPeriodStart));
      updateScheduleParams.set("phases[0][end_date]", String(currentPeriodEnd));
      updateScheduleParams.set("phases[1][items][0][price]", premiumPriceId);
      updateScheduleParams.set("phases[1][items][0][quantity]", String(currentQuantity));
      updateScheduleParams.set("phases[1][duration][interval]", targetInterval);
      updateScheduleParams.set("phases[1][duration][interval_count]", "1");
      updateScheduleParams.set("proration_behavior", "none");
      updateScheduleParams.set("end_behavior", "release");

      const updateScheduleRes = await fetch(`https://api.stripe.com/v1/subscription_schedules/${activeScheduleId}`, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: updateScheduleParams,
      });

      if (!updateScheduleRes.ok) {
        const updateError = await updateScheduleRes.text();
        console.error("[Stripe] Failed to update subscription schedule:", updateScheduleRes.status, updateError);
        return sendJson({ error: "Failed to schedule plan change" }, { status: 500 });
      }

      const updateData = await updateScheduleRes.json();

      await supabase
        .from("user_subscriptions")
        .update({ updated_at: new Date().toISOString() })
        .eq("user_id", userId);

      return sendJson({
        success: true,
        message: "Your family plan will switch to Premium at the end of the current billing cycle.",
        scheduleId: updateData.id,
        currentPeriodEnd: new Date(currentPeriodEnd * 1000).toISOString(),
      });
    }

    if (pathname === "/stripe/cancel-subscription" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const { data: userData, error: userError } = await supabase
        .from("user_subscriptions")
        .select("stripe_subscription_id")
        .eq("user_id", userId)
        .single();

      if (userError || !userData?.stripe_subscription_id) {
        return sendJson({ error: "No Stripe subscription found" }, { status: 400 });
      }

      const stripeSecretKey = Deno?.env?.get("STRIPE_SECRET_KEY") ?? "";
      if (!stripeSecretKey) {
        return sendJson({ error: "Stripe not configured" }, { status: 500 });
      }

      const auth = btoa(stripeSecretKey + ":");
      const cancelRes = await fetch(
        `https://api.stripe.com/v1/subscriptions/${userData.stripe_subscription_id}`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            cancel_at_period_end: "true",
          }),
        }
      );

      if (!cancelRes.ok) {
        const cancelError = await cancelRes.text();
        console.error("[Stripe] Failed to schedule subscription cancellation:", cancelRes.status, cancelError);
        return sendJson({ error: "Failed to schedule cancellation" }, { status: 500 });
      }

      const cancelData = await cancelRes.json();
      const dbUpdates: any = {
        cancel_at_period_end: true,
        status: cancelData.status || "active",
        updated_at: new Date().toISOString(),
      };
      if (cancelData.current_period_end) {
        dbUpdates.current_period_end = new Date(cancelData.current_period_end * 1000).toISOString();
      }

      await supabase.from("user_subscriptions").update(dbUpdates).eq("user_id", userId);

      return sendJson({ success: true, status: cancelData.status });
    }

    if (pathname === "/stripe/reactivate-subscription" && req.method === "POST") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      const { data: userData, error: userError } = await supabase
        .from("user_subscriptions")
        .select("stripe_subscription_id")
        .eq("user_id", userId)
        .single();

      if (userError || !userData?.stripe_subscription_id) {
        return sendJson({ error: "No Stripe subscription found" }, { status: 400 });
      }

      const stripeSecretKey = Deno?.env?.get("STRIPE_SECRET_KEY") ?? "";
      if (!stripeSecretKey) {
        return sendJson({ error: "Stripe not configured" }, { status: 500 });
      }

      const auth = btoa(stripeSecretKey + ":");
      const reactivateRes = await fetch(
        `https://api.stripe.com/v1/subscriptions/${userData.stripe_subscription_id}`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            cancel_at_period_end: "false",
          }),
        }
      );

      if (!reactivateRes.ok) {
        const reactivateError = await reactivateRes.text();
        console.error("[Stripe] Failed to reactivate subscription:", reactivateRes.status, reactivateError);
        return sendJson({ error: "Failed to reactivate subscription" }, { status: 500 });
      }

      const reactivateData = await reactivateRes.json();
      const dbUpdates: any = {
        cancel_at_period_end: false,
        status: reactivateData.status || "active",
        updated_at: new Date().toISOString(),
      };
      if (reactivateData.current_period_end) {
        dbUpdates.current_period_end = new Date(reactivateData.current_period_end * 1000).toISOString();
      }

      await supabase.from("user_subscriptions").update(dbUpdates).eq("user_id", userId);

      return sendJson({ success: true, status: reactivateData.status });
    }

    if (pathname === "/healthz" && req.method === "GET") {
      if (!supabase || !supabaseAuth) {
        return sendJson({ status: "error", dependency: "configuration" }, { status: 503 });
      }

      try {
        const { error } = await supabase.from("users").select("id").limit(1);
        if (error) {
          console.error("[Health] Supabase database query failed:", error);
          return sendJson({ status: "error", dependency: "database" }, { status: 503 });
        }
        return sendJson({ status: "ok" });
      } catch (error) {
        console.error("[Health] Supabase database health check failed:", error);
        return sendJson({ status: "error", dependency: "database" }, { status: 503 });
      }
    }

    if (pathname === "/spending/monthly" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (userId) await advanceOverdueRenewalDates(userId, getRequestTimeZone(url) || "UTC");
      if (!userId) {
        console.warn("[spending/monthly] No userId found");
        return sendJson([]);
      }

      console.log('[spending/monthly] Request URL:', req.url);
      console.log('[spending/monthly] URL object:', url.href);
      console.log('[spending/monthly] Search params:', Array.from(url.searchParams.entries()));

      try {
        const familyMode = url.searchParams.get('family') === 'true';
        let subscriptions: any[] = [];

        const { data: ownedGroups } = await supabase.from('family_groups').select('id, owner_id').eq('owner_id', userId);
        const { data: memberGroups } = await supabase.from('family_group_members').select('family_group_id, user_id').eq('user_id', userId);
        const groupIds = Array.from(new Set([
          ...(ownedGroups || []).map((group: any) => group.id),
          ...(memberGroups || []).map((group: any) => group.family_group_id),
        ])).filter(Boolean);

        if (groupIds.length > 0) {
          const { data: groupMembers } = await supabase.from('family_group_members').select('user_id, family_group_id').in('family_group_id', groupIds);
          const { data: groupOwners } = await supabase.from('family_groups').select('id, owner_id').in('id', groupIds);
          const ownerIds = new Set((groupOwners || []).map((group: any) => String(group.owner_id)));
          const isOwner = ownerIds.has(String(userId));

          if (familyMode && groupOwners?.length) {
            const reportOwnerId = groupOwners.find((group: any) => String(group.owner_id) === String(userId))?.owner_id
              || groupOwners[0].owner_id;
            try {
              const { data: ownerData, error: ownerError } = await supabase.auth.admin.getUserById(String(reportOwnerId));
              const ownerTimeZone = ownerData?.user?.user_metadata?.timezone;
              url.searchParams.set("timeZone", !ownerError && isValidTimeZone(ownerTimeZone) ? ownerTimeZone : "UTC");
            } catch (error) {
              console.warn("[spending/monthly] Could not load family owner timezone; using UTC.", error);
              url.searchParams.set("timeZone", "UTC");
            }
          }

          const memberIds = Array.from(new Set([
            userId,
            ...(groupMembers || []).map((member: any) => member.user_id),
            ...(groupOwners || []).map((group: any) => group.owner_id),
          ])).filter(Boolean);

          const { data: familySubscriptions, error } = await supabase
            .from('subscriptions')
            .select('*')
            .in('user_id', memberIds)
            .eq('is_detected', false);

          if (error) {
            console.error('Error fetching family subscriptions for spending monthly:', error);
            return sendJson([]);
          }

          const { data: sharedRecords } = await supabase
            .from('shared_subscriptions')
            .select('subscription_id, shared_with_user_id, family_group_id')
            .in('family_group_id', groupIds);

          const sharedIds = new Set((sharedRecords || [])
            .filter((record: any) => isOwner || !record.shared_with_user_id || record.shared_with_user_id === userId)
            .map((record: any) => String(record.subscription_id))
            .filter(Boolean));

          subscriptions = (familySubscriptions || []).filter((sub: any) => {
            const subId = String(sub.id);
            if (familyMode && isOwner) return true;
            if (familyMode) return sub.user_id === userId || sharedIds.has(subId);
            if (isOwner) return false;
            return sub.user_id === userId || sharedIds.has(subId);
          });
        }

        if ((!familyMode && !subscriptions.length) || (familyMode && subscriptions.length === 0)) {
          const { data: personalSubscriptions, error } = await supabase
            .from('subscriptions')
            .select('*')
            .eq('user_id', userId)
            .eq('is_detected', false);

          if (error || !personalSubscriptions) {
            console.error('Error fetching subscriptions for spending monthly:', error);
            return sendJson([]);
          }

          subscriptions = personalSubscriptions;
        }

        console.log(`[spending/monthly] Found ${subscriptions.length} subscriptions for user`);

        // Generate monthly spending for LAST 6 COMPLETE MONTHS + CURRENT MONTH
        const monthlyData: Array<{ month: string; amount: number; isCurrentMonth: boolean }> = [];
        const offsetMinutes = getRequestOffsetMinutes(url);
        const now = getRequestLocalNow(url);

        console.log(`[spending/monthly] Current date: ${now.toISOString()} (offsetMinutes=${offsetMinutes})`);

        const monthBuckets = getMonthlySpendingBuckets(now, 6, getRequestTimeZone(url));
        for (const bucket of monthBuckets) {
          const { monthStart, monthEnd, monthLabel, isCurrentMonth } = bucket;

          // Calculate spending for this month based on subscriptions that RENEW in that month
          let monthlyAmount = 0;
          let currentMonthIncluded = 0;

          for (const sub of subscriptions) {
            if (isSubscriptionDeleted(sub)) {
              if (isCurrentMonth) console.log(`[spending/monthly] Skip ${sub.name}: deleted subscription`);
              continue;
            }
            const normalizedStatus = normalizeSubscriptionStatus(sub.status);
            if (normalizedStatus !== 'active' && normalizedStatus !== 'unused' && normalizedStatus !== 'to-cancel') {
              if (isCurrentMonth) console.log(`[spending/monthly] Skip ${sub.name}: invalid status ${sub.status}`);
              continue;
            }

            // Get the renewal date for this subscription
            const renewalDateStr = normalizeSubscriptionDate(sub);
            if (!renewalDateStr) {
              if (isCurrentMonth) console.log(`[spending/monthly] Skip ${sub.name}: no renewal date found`);
              continue;
            }

            const renewalDate = toLocalDateTimeInOffset(renewalDateStr, offsetMinutes);
            if (!renewalDate) {
              if (isCurrentMonth) console.log(`[spending/monthly] Skip ${sub.name}: failed to parse renewal date ${renewalDateStr}`);
              continue;
            }

            let includeInMonthlySpend = false;
            if (isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, isCurrentMonth, renewalDate, getRequestTimeZone(url) || "UTC")) {
              includeInMonthlySpend = true;
              if (isCurrentMonth) {
                console.log(`[spending/monthly] Include ${sub.name} (${renewalDateStr}): renews today or earlier in current month or already billed month`);
              }
            } else if (isCurrentMonth) {
              console.log(`[spending/monthly] Skip ${sub.name} (${renewalDateStr}): renewal date in future`);
            }

            if (includeInMonthlySpend) {
              // Calculate monthly cost
              const frequency = (sub.frequency || 'monthly').toLowerCase();
              const amount = Number(sub.amount) || 0;
              const cost = frequency === 'yearly' ? amount / 12 :
                          frequency === 'quarterly' ? amount / 3 :
                          frequency === 'weekly' ? amount * 4 : amount;

              const convertedCost = convertToUSD(cost, sub.currency);
              monthlyAmount += convertedCost;
              if (isCurrentMonth) {
                console.log(`[spending/monthly] ${sub.name}: ${amount} ${sub.currency} (${frequency}) = $${convertedCost.toFixed(2)}`);
                currentMonthIncluded++;
              }
            }
          }

          if (isCurrentMonth) {
            console.log(`[spending/monthly] Current month: ${currentMonthIncluded} subscriptions included, total = $${monthlyAmount.toFixed(2)}`);
          }

          monthlyData.push({
            month: monthLabel,
            amount: Math.round(monthlyAmount * 100) / 100,
            isCurrentMonth,
          });
        }

        console.log(`[spending/monthly] Returning ${monthlyData.length} months of data`);
        return sendJson(monthlyData);
      } catch (err) {
        console.error("Exception generating spending monthly data:", err);
        return sendJson([]);

      }
    }

    if (pathname === "/insights/behavioral" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson([]);
      }

      const query = new URL(req.url).searchParams;
      const wantFamily = String(query.get("family")).toLowerCase() === "true";

      try {
        let subscriptions: any[] = [];

        if (wantFamily) {
          const { data: ownerGroups, error: ownerGroupsError } = await supabase
            .from("family_groups")
            .select("id")
            .eq("owner_id", userId);
          if (ownerGroupsError) {
            throw ownerGroupsError;
          }

          const { data: memberGroups, error: memberGroupsError } = await supabase
            .from("family_group_members")
            .select("family_group_id")
            .eq("user_id", userId);
          if (memberGroupsError) {
            throw memberGroupsError;
          }

          const groupIds = Array.from(
            new Set([
              ...(ownerGroups || []).map((g: any) => g.id),
              ...(memberGroups || []).map((m: any) => m.family_group_id),
            ])
          ).filter(Boolean);

          if (groupIds.length > 0) {
            const { data: groupMembers, error: groupMembersError } = await supabase
              .from("family_group_members")
              .select("family_group_id,user_id")
              .in("family_group_id", groupIds);
            if (groupMembersError) {
              throw groupMembersError;
            }

            const allMemberIds = Array.from(new Set([
              userId,
              ...(groupMembers || []).map((m: any) => m.user_id),
            ]));

            const { data: allSubscriptions, error: allSubscriptionsError } = await supabase
              .from("subscriptions")
              .select("*")
              .in("user_id", allMemberIds)
              .eq("is_detected", false);
            if (allSubscriptionsError) {
              throw allSubscriptionsError;
            }

            const { data: sharedRecords, error: sharedRecordsError } = await supabase
              .from("shared_subscriptions")
              .select("family_group_id,subscription_id,shared_with_user_id")
              .in("family_group_id", groupIds);
            if (sharedRecordsError) {
              throw sharedRecordsError;
            }

            const ownedGroupIdSet = new Set<string>((ownerGroups || []).map((g: any) => g.id));
            const groupMemberIdsByGroup: Record<string, Set<string>> = {};
            for (const member of (groupMembers || [])) {
              if (!member.family_group_id || !member.user_id) continue;
              groupMemberIdsByGroup[member.family_group_id] ??= new Set();
              groupMemberIdsByGroup[member.family_group_id].add(member.user_id);
            }
            for (const ownerGroup of (ownerGroups || [])) {
              if (!ownerGroup?.id) continue;
              groupMemberIdsByGroup[ownerGroup.id] ??= new Set();
              groupMemberIdsByGroup[ownerGroup.id].add(userId);
            }

            const visibleSubscriptionIds = new Set<string>();
            for (const subscription of (allSubscriptions || [])) {
              if (subscription.user_id === userId) {
                visibleSubscriptionIds.add(subscription.id);
              }
            }

            for (const sharedRecord of (sharedRecords || [])) {
              if (!sharedRecord?.subscription_id) continue;
              if (sharedRecord.shared_with_user_id === null || sharedRecord.shared_with_user_id === userId) {
                visibleSubscriptionIds.add(sharedRecord.subscription_id);
              }
            }

            if (ownedGroupIdSet.size > 0) {
              for (const ownedGroupId of Array.from(ownedGroupIdSet)) {
                const memberIdsForGroup = groupMemberIdsByGroup[ownedGroupId as string];
                if (!memberIdsForGroup) continue;
                for (const subscription of (allSubscriptions || [])) {
                  if (memberIdsForGroup.has(subscription.user_id)) {
                    visibleSubscriptionIds.add(subscription.id);
                  }
                }
              }
            }

            subscriptions = (allSubscriptions || []).filter((sub: any) => visibleSubscriptionIds.has(sub.id));
          }
        }

        if (!wantFamily || subscriptions.length === 0) {
          const { data: personalSubscriptions, error: personalSubscriptionsError } = await supabase
            .from("subscriptions")
            .select("*")
            .eq("user_id", userId)
            .eq("is_detected", false);
          if (personalSubscriptionsError) {
            throw personalSubscriptionsError;
          }
          subscriptions = personalSubscriptions || [];
        }

        const behavioralInsights = (subscriptions || [])
          .filter((sub: any) => !isSubscriptionDeleted(sub) && !isPendingDetectedSubscription(sub))
          .filter((sub: any) => sub.status === 'unused' || sub.status === 'to-cancel')
          .map((sub: any) => {
            const monthlyAmount = sub.frequency === 'yearly' ? sub.amount / 12 : 
                                sub.frequency === 'quarterly' ? sub.amount / 3 : 
                                sub.frequency === 'weekly' ? sub.amount * 4 : sub.amount;

            // Calculate opportunity costs
            const currency = (sub.currency || 'USD').toUpperCase();
            const exchangeRates: Record<string, number> = {
              USD: 1,
              EUR: 0.92,
              GBP: 0.79,
              CAD: 1.35,
              AUD: 1.52,
              JPY: 152.0,
              CHF: 0.88,
              SEK: 10.85,
              NOK: 10.75,
              DKK: 6.95,
              PLN: 4.05,
              CZK: 23.5,
              HUF: 365.0,
              BRL: 5.25,
              MXN: 18.5,
              ARS: 950.0,
              TRY: 34.0,
              ZAR: 18.5,
              INR: 84.0,
              CNY: 7.25,
              KRW: 1350.0,
              SGD: 1.35,
              HKD: 7.8,
              NZD: 1.65,
            };
            const rate = exchangeRates[currency] ?? 1;
            const baseItems = [
              { item: "coffee drinks", unitCostUsd: 4.5, icon: "coffee" },
              { item: "breakfast sandwiches", unitCostUsd: 6.5, icon: "shopping" },
              { item: "lunch meals", unitCostUsd: 13, icon: "utensils" },
              { item: "movie tickets", unitCostUsd: 14.5, icon: "film" },
              { item: "Spotify months", unitCostUsd: 10.99, icon: "music" },
              { item: "Netflix months", unitCostUsd: 15.49, icon: "tv" },
              { item: "gym day passes", unitCostUsd: 20, icon: "dumbbell" },
              { item: "gas tank fills", unitCostUsd: 55, icon: "fuel" },
              { item: "meal kit deliveries", unitCostUsd: 60, icon: "shopping" },
              { item: "one-way flights", unitCostUsd: 150, icon: "plane" },
            ];
            const equivalents = baseItems
              .map(({ item, unitCostUsd, icon }) => ({
                item,
                count: Math.floor(monthlyAmount / (unitCostUsd * rate)),
                icon,
              }))
              .filter(eq => eq.count > 0)
              .sort((a, b) => b.count - a.count || a.item.localeCompare(b.item))
              .slice(0, 3);

            return {
              subscriptionId: sub.id,
              subscriptionName: sub.name || 'Unknown Subscription',
              userId: sub.user_id,
              monthlyAmount,
              equivalents,
              subStatus: sub.status,
              status: sub.status,
              currency: sub.currency || 'USD'
            };
          });

        return sendJson(behavioralInsights);
      } catch (err) {
        console.error("Exception generating behavioral insights:", err);
        return sendJson([]);
      }
    }

    if (pathname === "/analysis/cost-per-use" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson([]);
      }

      const query = new URL(req.url).searchParams;
      const familyGroupId = query.get("familyGroupId");
      
      let subscriptions: any[] = [];
      
      if (familyGroupId) {
        // Family mode: get family data
        const { data: groupRow, error: groupError } = await supabase
          .from("family_groups")
          .select("owner_id")
          .eq("id", familyGroupId)
          .single();

        if (groupError || !groupRow) {
          return sendJson({ error: "Family group not found" }, { status: 404 });
        }

        // Check if user is owner or member
        const isOwner = groupRow.owner_id === userId;
        let isMember = false;
        if (!isOwner) {
          const { data: membership, error: membershipError } = await supabase
            .from("family_group_members")
            .select("id")
            .eq("family_group_id", familyGroupId)
            .eq("user_id", userId)
            .single();
          if (membershipError && membershipError.code !== 'PGRST116') {
            console.error("Error checking membership:", membershipError);
            return sendJson({ error: "Failed to verify membership" }, { status: 500 });
          }
          isMember = !!membership;
        }

        if (!isOwner && !isMember) {
          return sendJson({ error: "Not authorized to view family cost analysis" }, { status: 403 });
        }

        const { data: settingsData, error: settingsError } = await supabase
          .from("family_group_settings")
          .select("show_family_data")
          .eq("family_group_id", familyGroupId)
          .single();

        if (settingsError && settingsError.code !== 'PGRST116') {
          console.error("Error fetching family group settings:", settingsError);
          return sendJson({ error: "Failed to load family settings" }, { status: 500 });
        }

        const showFamilyData = settingsData?.show_family_data !== undefined ? settingsData.show_family_data : true;
        if (!showFamilyData) {
          return sendJson({ error: 'Family sharing not enabled for this group' }, { status: 403 });
        }

        try {
          const { data: ownerAuthData, error: ownerAuthError } = await supabase.auth.admin.getUserById(String(groupRow.owner_id));
          const ownerTimeZone = ownerAuthData?.user?.user_metadata?.timezone;
          url.searchParams.set("timeZone", !ownerAuthError && isValidTimeZone(ownerTimeZone) ? ownerTimeZone : "UTC");
        } catch (error) {
          console.warn("[Cost Per Use] Could not load family owner timezone; using UTC.", error);
          url.searchParams.set("timeZone", "UTC");
        }

        if (isOwner) {
          const { data: members, error: membersError } = await supabase
            .from("family_group_members")
            .select("user_id")
            .eq("family_group_id", familyGroupId);

          if (membersError) {
            console.error("Error fetching family members:", membersError);
            return sendJson({ error: "Failed to verify family members" }, { status: 500 });
          }

          const memberIds = Array.from(new Set([groupRow.owner_id, ...(members || []).map((m: any) => m.user_id)]));
          const { data: familySubs, error: subsError } = await supabase
            .from("subscriptions")
            .select("*")
            .in("user_id", memberIds)
            .neq("status", "deleted");

          if (subsError) {
            console.error("Error fetching family subscriptions:", subsError);
            return sendJson([]);
          }

          subscriptions = familySubs || [];
        } else {
          const { data: personalSubs, error: personalError } = await supabase
            .from("subscriptions")
            .select("*")
            .eq("user_id", userId)
            .neq("status", "deleted");

          if (personalError) {
            console.error("Error fetching personal subscriptions:", personalError);
            return sendJson([]);
          }

          const { data: sharedRecords, error: sharedError } = await supabase
            .from("shared_subscriptions")
            .select("subscription_id")
            .eq("family_group_id", familyGroupId)
            .eq("shared_with_user_id", userId);

          if (sharedError) {
            console.error("Error fetching shared subscriptions:", sharedError);
            return sendJson([]);
          }

          const sharedSubscriptionIds = (sharedRecords || []).map((record: any) => record.subscription_id).filter(Boolean);
          let sharedSubscriptions: any[] = [];
          if (sharedSubscriptionIds.length > 0) {
            const { data: sharedSubs, error: sharedSubsError } = await supabase
              .from("subscriptions")
              .select("*")
              .in("id", sharedSubscriptionIds)
              .neq("status", "deleted");
            if (sharedSubsError) {
              console.error("Error fetching shared subscription details:", sharedSubsError);
              return sendJson([]);
            }
            sharedSubscriptions = sharedSubs || [];
          }

          const combined = new Map<string, any>();
          (personalSubs || []).forEach((sub: any) => combined.set(sub.id, sub));
          sharedSubscriptions.forEach((sub: any) => combined.set(sub.id, sub));
          subscriptions = Array.from(combined.values());
        }
      } else {
        // Personal mode: get user's subscriptions
        await advanceOverdueRenewalDates(userId, getRequestTimeZone(url) || "UTC");
        const { subscriptions: userSubs } = await loadSubscriptions(userId);
        subscriptions = userSubs;
      }

      const analysis = buildCostPerUseAnalysis(subscriptions, getRequestTimeZone(url) || "UTC")
        .sort((a, b) => (b.costPerUse || 0) - (a.costPerUse || 0))
        .slice(0, 12);

      return sendJson(analysis);
    }

    // Monthly savings from deleted subscriptions
    if (pathname === "/analytics/monthly-savings" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({
          monthlySavings: 0,
        }, origin);
      }

      const query = new URL(req.url).searchParams;
      const familyMode = query.get("family") === "true";

      let timeZone = getRequestTimeZone(url);
      if (familyMode) {
        const { data: ownedGroup } = await supabase
          .from("family_groups")
          .select("owner_id")
          .eq("owner_id", userId)
          .limit(1)
          .maybeSingle();
        let familyOwnerId = ownedGroup?.owner_id;

        if (!familyOwnerId) {
          const { data: membership } = await supabase
            .from("family_group_members")
            .select("family_groups(owner_id)")
            .eq("user_id", userId)
            .limit(1)
            .maybeSingle();
          familyOwnerId = getNestedFamilyGroup(membership)?.owner_id;
        }

        if (familyOwnerId) {
          try {
            const { data: ownerData, error: ownerError } = await supabase.auth.admin.getUserById(String(familyOwnerId));
            const ownerTimeZone = ownerData?.user?.user_metadata?.timezone;
            timeZone = !ownerError && isValidTimeZone(ownerTimeZone) ? ownerTimeZone : "UTC";
            url.searchParams.set("timeZone", timeZone);
          } catch (error) {
            console.warn("[Monthly Savings] Could not load family owner timezone; using UTC.", error);
            timeZone = "UTC";
            url.searchParams.set("timeZone", timeZone);
          }
        }
      }

      const today = getRequestLocalNow(url);
      const localDateMatch = /^(\d{4})-(\d{2})-\d{2}$/.exec(query.get("localDate") || "");
      const year = localDateMatch ? Number(localDateMatch[1]) : today.getFullYear();
      const month = localDateMatch ? Number(localDateMatch[2]) - 1 : today.getMonth();
      const fallbackOffset = getRequestOffsetMinutes(url);
      const parsedStartOffset = Number(query.get("monthStartOffsetMinutes"));
      const parsedNextOffset = Number(query.get("nextMonthOffsetMinutes"));
      const monthStartOffset = Number.isFinite(parsedStartOffset) ? parsedStartOffset : fallbackOffset;
      const nextMonthOffset = Number.isFinite(parsedNextOffset) ? parsedNextOffset : fallbackOffset;
      const zonedMonthBounds = timeZone ? getZonedMonthBounds(today, timeZone) : null;
      const monthStart = zonedMonthBounds?.monthStart ?? (localDateMatch
        ? new Date(Date.UTC(year, month, 1) + monthStartOffset * 60 * 1000)
        : getLocalMonthRange(today).monthStart);
      const nextMonthStart = zonedMonthBounds?.nextMonthStart ?? (localDateMatch
        ? new Date(Date.UTC(year, month + 1, 1) + nextMonthOffset * 60 * 1000)
        : new Date(today.getFullYear(), today.getMonth() + 1, 1));

      const normalizeStatus = (status: any) => String(status || '').trim().toLowerCase();
      const isInCurrentMonth = (timestamp: string | undefined | null) => {
        if (!timestamp) return false;
        const parsed = new Date(timestamp);
        if (Number.isNaN(parsed.getTime())) return false;
        return parsed >= monthStart && parsed < nextMonthStart;
      };

      let subscriptions: any[] = [];
      if (familyMode) {
        const { data: ownedGroups, error: ownedGroupsError } = await supabase
          .from("family_groups")
          .select("id")
          .eq("owner_id", userId);

        const { data: memberGroups, error: memberGroupsError } = await supabase
          .from("family_group_members")
          .select("family_group_id")
          .eq("user_id", userId);

        if (ownedGroupsError || memberGroupsError) {
          console.error("Error fetching family groups for monthly savings:", ownedGroupsError || memberGroupsError);
          return sendJson({ monthlySavings: 0 });
        }

        const groupIds = Array.from(new Set([
          ...(ownedGroups || []).map((g: any) => g.id),
          ...(memberGroups || []).map((m: any) => m.family_group_id),
        ])).filter(Boolean);

        if (groupIds.length > 0) {
          const { data: members, error: membersError } = await supabase
            .from("family_group_members")
            .select("user_id")
            .in("family_group_id", groupIds);

          const { data: groupsWithOwners, error: groupsWithOwnersError } = await supabase
            .from("family_groups")
            .select("owner_id")
            .in("id", groupIds);

          if (membersError || groupsWithOwnersError) {
            console.error("Error fetching family members for monthly savings:", membersError || groupsWithOwnersError);
            return sendJson({ monthlySavings: 0 });
          }

          const memberIds = Array.from(new Set([
            userId,
            ...(members || []).map((m: any) => m.user_id),
            ...(groupsWithOwners || []).map((g: any) => g.owner_id),
          ])).filter(Boolean);

          const { data: subs, error } = await supabase
            .from("subscriptions")
            .select("amount, currency, frequency, deleted_at, canceled_at, cancellation_confirmed_at, status, user_id")
            .in("user_id", memberIds);

          if (error) {
            console.error("Error fetching family monthly savings subscriptions:", error);
            return sendJson({ monthlySavings: 0 });
          }

          subscriptions = subs || [];
        } else {
          const { data: subs, error } = await supabase
            .from("subscriptions")
            .select("amount, currency, frequency, deleted_at, canceled_at, cancellation_confirmed_at, status, user_id")
            .eq("user_id", userId);

          if (error) {
            console.error("Error fetching monthly savings subscriptions:", error);
            return sendJson({ monthlySavings: 0 });
          }

          subscriptions = subs || [];
        }
      } else {
        const { data: subs, error } = await supabase
          .from("subscriptions")
          .select("amount, currency, frequency, deleted_at, canceled_at, cancellation_confirmed_at, status, user_id")
          .eq("user_id", userId);

        if (error) {
          console.error("Error fetching monthly savings subscriptions:", error);
          return sendJson({ monthlySavings: 0 });
        }

        subscriptions = subs || [];
      }

      const savingsByUser: Record<string, number> = {};
      let totalMonthlySavings = 0;

      for (const sub of subscriptions) {
        if (!isSubscriptionDeleted(sub)) continue;
        const savingsEventAt = sub.deleted_at || sub.cancellation_confirmed_at || sub.canceled_at;
        if (!isInCurrentMonth(savingsEventAt)) continue;

        const monthlyAmount = convertToUSD(
          calculateMonthlyCost(Number(sub.amount) || 0, sub.frequency),
          sub.currency,
        );
        const subUserId = sub.user_id || userId;
        savingsByUser[subUserId] = (savingsByUser[subUserId] || 0) + monthlyAmount;
        totalMonthlySavings += monthlyAmount;
      }

      const ownerMonthlySavings = Math.round((savingsByUser[userId] || 0) * 100) / 100;
      const memberMonthlySavings = Math.round((totalMonthlySavings - (savingsByUser[userId] || 0)) * 100) / 100;
      const monthlySavings = Math.round(totalMonthlySavings * 100) / 100;

      return sendJson({
        monthlySavings,
        ownerMonthlySavings,
        memberMonthlySavings,
      }, origin);
    }

    if (pathname === "/calendar-events" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson([]);
      }

      await advanceOverdueRenewalDates(userId, getRequestTimeZone(url) || "UTC");
      const { subscriptions } = await loadSubscriptions(userId);
      return sendJson(buildCalendarEvents(subscriptions));
    }

    if (pathname === "/health-score" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson(buildHealthScore([]));
      }

      const { subscriptions } = await loadSubscriptions(userId);
      return sendJson(buildHealthScore(subscriptions));
    }

    if (pathname === "/user/currency" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ currency: "USD", symbol: "$" });
      }

      let currency = "USD";
      // saved=false means the user never chose a currency, so "USD" is only the default.
      // Clients use this to tell "chose dollars" apart from "chose nothing".
      let saved = false;
      const { data: userRow, error: currencyError } = await supabase
        .from('users')
        .select('currency')
        .eq('id', userId)
        .maybeSingle();
      if (currencyError) {
        console.warn("[UserCurrency] Failed to load saved currency preference:", currencyError.code || currencyError.message);
        return sendJson({ error: "Failed to load currency" }, { status: 500 });
      }

      const rawCurrency = String(userRow?.currency || "").toUpperCase();
      if (/^[A-Z]{3}$/.test(rawCurrency)) {
        currency = rawCurrency;
        saved = true;
      }

      return sendJson({ currency, saved, symbol: "$" });
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/family-data$/) && req.method === "GET") {
      const userId = await extractUserId(req);
      if (!userId) {
        return sendJson({ error: "Login required" }, { status: 401 });
      }

      const groupId = pathname.split('/')[2];
      if (!groupId) {
        return sendJson({ error: "Invalid group ID" }, { status: 400 });
      }

      const { data: groupRow, error: groupRowError } = await supabase
        .from("family_groups")
        .select("id, name, owner_id")
        .eq("id", groupId)
        .single();

      if (groupRowError || !groupRow) {
        return sendJson({ error: "Family group not found" }, { status: 404 });
      }

      const { data: membership, error: membershipError } = await supabase
        .from("family_group_members")
        .select("user_id, role, joined_at, email")
        .eq("family_group_id", groupId)
        .eq("user_id", userId)
        .single();

      if (membershipError && membershipError.code !== 'PGRST116') {
        console.error("Error checking membership:", membershipError);
        return sendJson({ error: "Failed to verify membership" }, { status: 500 });
      }

      const isOwner = groupRow.owner_id === userId;
      if (!isOwner && !membership) {
        return sendJson({ error: "Not authorized to view family data" }, { status: 403 });
      }

      const { data: members, error: membersError } = await supabase
        .from("family_group_members")
        .select("user_id, role, joined_at, email")
        .eq("family_group_id", groupId);

      if (membersError) {
        console.error("Error fetching family members:", membersError);
        return sendJson({ error: "Failed to load family data" }, { status: 500 });
      }

      const { data: settingsData, error: settingsError } = await supabase
        .from("family_group_settings")
        .select("show_family_data")
        .eq("family_group_id", groupId)
        .single();

      if (settingsError && settingsError.code !== 'PGRST116') {
        console.error("Error fetching family group settings:", settingsError);
        return sendJson({ error: "Failed to load family settings" }, { status: 500 });
      }

      let showFamilyData = settingsData?.show_family_data !== undefined ? settingsData.show_family_data : true;
      const ownerId = String(groupRow.owner_id);

      // Verify owner's subscription tier — if the owner no longer has a premium/family plan
      // we must not expose combined family data even if `show_family_data` was left enabled.
      try {
        const { data: ownerSub, error: ownerSubError } = await supabase
          .from('user_subscriptions')
          .select('plan_type, status')
          .eq('user_id', ownerId)
          .single();

        if (!ownerSub || ownerSubError) {
          // treat missing subscription record as non-eligible
          showFamilyData = false;
        } else {
          const planType = ownerSub.plan_type || 'free';
          const active = ownerSub.status === 'active';
          if (!(planType === 'premium' || planType === 'family') || !active) {
            showFamilyData = false;
          }
        }
      } catch (err) {
        console.error('Error checking owner subscription eligibility for family-data:', err);
        showFamilyData = false;
      }
      const isMember = !!membership;

      const memberIds = Array.from(new Set([ownerId, ...(members || []).map((m: any) => String(m.user_id))]));

      let familyTimeZone = "UTC";
      try {
        const { data: ownerAuthData, error: ownerAuthError } = await supabase.auth.admin.getUserById(ownerId);
        const savedOwnerTimeZone = ownerAuthData?.user?.user_metadata?.timezone;
        if (!ownerAuthError && isValidTimeZone(savedOwnerTimeZone)) familyTimeZone = savedOwnerTimeZone;
      } catch (error) {
        console.warn("[Family Data] Could not load family owner timezone; using UTC.", error);
      }
      url.searchParams.set("timeZone", familyTimeZone);
      await advanceOverdueRenewalDates(showFamilyData ? memberIds : [userId], familyTimeZone);

      if (!showFamilyData && isOwner) {
        const { data: personalSubscriptions, error: personalSubsError } = await supabase
          .from("subscriptions")
          .select("id, user_id, name, category, amount, currency, frequency, next_billing_at, billing_month, status, usage_count, monthly_usage_count, usage_month, total_active_seconds, last_used_at, logo_url, description, is_detected, scheduled_cancellation_date, cancellation_url, cancellation_confirmed_at, estimated_monthly_savings, estimated_annual_savings, deleted_at, website_domain, website_url, created_at")
          .eq("user_id", userId);

        if (personalSubsError) {
          console.error("Error fetching personal subscriptions:", personalSubsError);
          return sendJson({ error: "Failed to load personal subscriptions" }, { status: 500 });
        }

        const allSubs = (personalSubscriptions || []).map(normalizeSubscriptionRow);
        const deletedSubscriptions = allSubs.filter((sub: any) => isSubscriptionDeleted(sub));
        const visibleSubscriptions = allSubs.filter((sub: any) => !isSubscriptionDeleted(sub));

        const recommendations: any[] = [];
        const unusedSubs = visibleSubscriptions.filter((sub: any) => sub.status === 'unused');
        for (const sub of unusedSubs) {
          recommendations.push({
            id: `rec-${sub.id}-unused`,
            type: 'cancel',
            title: `Cancel ${sub.name}`,
            description: `You've barely used ${sub.name} this month. Consider cancelling to save money.`,
            currentCost: sub.amount || 0,
            suggestedCost: 0,
            savings: sub.amount || 0,
            subscriptionId: sub.id,
            confidence: 0.92,
            currency: sub.currency || 'USD',
          });
        }

        const toCancelSubs = visibleSubscriptions.filter((sub: any) => sub.status === 'to-cancel');
        for (const sub of toCancelSubs) {
          recommendations.push({
            id: `rec-${sub.id}-tocancel`,
            type: 'cancel',
            title: `Complete cancellation of ${sub.name}`,
            description: `${sub.name} is marked for cancellation. Finalize the cancellation to stop future charges.`,
            currentCost: sub.amount || 0,
            suggestedCost: 0,
            savings: sub.amount || 0,
            subscriptionId: sub.id,
            confidence: 0.95,
            currency: sub.currency || 'USD',
          });
        }

        const now = getRequestLocalNow(url);
        const { monthStart, nextMonthStart } = getZonedMonthBounds(now, familyTimeZone);
        const thisMonthSavings = deletedSubscriptions
          .filter((s: any) => {
            if (!s.deleted_at) return false;
            const deletedAt = new Date(s.deleted_at);
            return !Number.isNaN(deletedAt.getTime()) && deletedAt >= monthStart && deletedAt < nextMonthStart && deletedAt <= now;
          })
          .reduce((sum: number, s: any) => {
            const monthlyAmount = calculateMonthlyCost(Number(s.amount) || 0, s.frequency);
            return sum + convertToUSD(monthlyAmount, s.currency);
          }, 0);

        const spending: Array<{ month: string; amount: number; isCurrentMonth: boolean }> = [];
        const monthBuckets = getMonthlySpendingBuckets(now, 6, getRequestTimeZone(url));

        for (const bucket of monthBuckets) {
          const { monthStart, monthEnd, monthLabel, isCurrentMonth } = bucket;
          let monthlyAmount = 0;
          for (const sub of visibleSubscriptions) {
            const status = normalizeSubscriptionStatus(sub.status);
            if (status !== 'active' && status !== 'unused' && status !== 'to-cancel') continue;
            if (isSubscriptionDeleted(sub)) continue;

            const renewalDateStr = normalizeSubscriptionDate(sub);
            if (!renewalDateStr) continue;

            const renewalDate = toDateOnlyLocal(renewalDateStr);
            if (!renewalDate) continue;

            if (isCurrentMonth) {
              if (!isSubscriptionBilledInCurrentMonth(sub, now, renewalDate, getRequestTimeZone(url) || "UTC")) continue;
            } else if (!isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, isCurrentMonth, renewalDate, getRequestTimeZone(url) || "UTC")) {
              continue;
            }

            const monthlyAmountCost = calculateMonthlyCost(Number(sub.amount) || 0, sub.frequency);
            monthlyAmount += convertToUSD(monthlyAmountCost, sub.currency);
          }

          spending.push({
            month: monthLabel,
            amount: Math.round(monthlyAmount * 100) / 100,
            isCurrentMonth,
          });
        }

        const categoryMap = new Map<string, { amount: number; count: number }>();
        const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const currentMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

        for (const sub of visibleSubscriptions) {
          const normalizedStatus = normalizeSubscriptionStatus(sub.status);
          if (normalizedStatus !== 'active' && normalizedStatus !== 'unused' && normalizedStatus !== 'to-cancel') continue;
          if (isSubscriptionDeleted(sub)) continue;

          const renewalDateStr = normalizeSubscriptionDate(sub);
          if (!renewalDateStr) continue;

          const renewalDate = toDateOnlyLocal(renewalDateStr);
          if (!renewalDate) continue;

          if (!isSubscriptionBilledInCurrentMonth(sub, now, renewalDate, getRequestTimeZone(url) || "UTC")) continue;

          const monthlyAmount = calculateMonthlyCost(Number(sub.amount) || 0, sub.frequency);
          const amountUsd = convertToUSD(monthlyAmount, sub.currency);
          const existing = categoryMap.get(sub.category) || { amount: 0, count: 0 };
          categoryMap.set(sub.category, {
            amount: existing.amount + amountUsd,
            count: existing.count + 1,
          });
        }

        const byCategory = Array.from(categoryMap.entries()).map(([category, data]) => ({
          category,
          amount: Math.round(data.amount * 100) / 100,
          percentage: 0,
          count: data.count,
        }));

        const currentMonthSpending = spending.find((entry) => entry.isCurrentMonth)?.amount || 0;
        const totalMonthlySpending = Math.round(currentMonthSpending * 100) / 100;

        const totalAmount = byCategory.reduce((sum, entry) => sum + entry.amount, 0);
        const byCategoryWithPercentages = byCategory.map((entry) => ({
          ...entry,
          percentage: totalAmount > 0 ? Math.round((entry.amount / totalAmount) * 100) : 0,
        }));

        return sendJson({
          subscriptions: allSubs,
          sharedSubscriptions: [],
          members: members || [],
          timeZone: familyTimeZone,
          isOwner,
          isMember,
          groupOwnerId: groupRow.owner_id,
          recommendations,
          behavioralInsights: [],
          metrics: {
            totalSubscriptions: visibleSubscriptions.length,
            activeSubscriptions: visibleSubscriptions.filter((sub: any) => sub.status === 'active').length,
            totalMonthlySpending: totalMonthlySpending,
            memberCount: memberIds.length,
            thisMonthSavings: thisMonthSavings,
          },
          spending,
          byCategory: byCategoryWithPercentages,
          familyDataSharingEnabled: false,
        });
      }

      const includeDetected = url.searchParams.get("includeDetected") === "true";
      let allSubscriptionsQuery = supabase
        .from("subscriptions")
          .select("id, user_id, name, category, amount, currency, frequency, next_billing_at, billing_month, status, usage_count, monthly_usage_count, usage_month, total_active_seconds, last_used_at, logo_url, description, is_detected, scheduled_cancellation_date, cancellation_url, cancellation_confirmed_at, estimated_monthly_savings, estimated_annual_savings, deleted_at, website_domain, website_url, created_at")
        .in("user_id", memberIds);
      if (!includeDetected) {
        allSubscriptionsQuery = allSubscriptionsQuery.eq("is_detected", false);
      } else {
        allSubscriptionsQuery = allSubscriptionsQuery.or("is_detected.eq.true,amount.gt.0");
      }
      const { data: allSubscriptions, error: subsError } = await allSubscriptionsQuery;

      if (subsError) {
        console.error("Error fetching family subscriptions:", subsError);
        return sendJson({ error: "Failed to load family subscriptions" }, { status: 500 });
      }

      const allSubs = (allSubscriptions || [])
        .map(normalizeSubscriptionRow)
        .filter((sub: any) => includeDetected || !isPendingDetectedSubscription(sub));

      const { data: sharedRecords, error: sharedError } = await supabase
        .from('shared_subscriptions')
        .select('id,family_group_id,subscription_id,shared_by_user_id,shared_with_user_id,shared_at')
        .eq('family_group_id', groupId);

      if (sharedError) {
        console.error('Error fetching shared subscription records:', sharedError);
        return sendJson({ error: 'Failed to load shared subscriptions' }, { status: 500 });
      }

      // Filter shared records based on user permissions
      let filteredSharedRecords: any[] = sharedRecords || [];
      if (!isOwner) {
        // Members only see subscriptions explicitly shared with them.
        filteredSharedRecords = filteredSharedRecords.filter((record: any) => record.shared_with_user_id === userId);
      }
      // Owners see all shared subscriptions in their group

      const sharesForVisibleRecords = filteredSharedRecords || [];
      const visibleSharedRecordIds = sharesForVisibleRecords
        .map((shared: any) => shared.id)
        .filter((id: any) => id !== null && id !== undefined)
        .map((id: any) => String(id));

      let visibleCostSplits: any[] = [];
      if (visibleSharedRecordIds.length > 0) {
        const { data: costSplitRows, error: costSplitError } = await supabase
          .from('cost_splits')
          .select('id, shared_subscription_id, user_id, percentage, created_at, updated_at')
          .in('shared_subscription_id', visibleSharedRecordIds);

        if (costSplitError) {
          console.error('Error fetching cost splits for family data:', costSplitError);
          return sendJson({ error: 'Failed to load cost splits' }, { status: 500 });
        }

        visibleCostSplits = (costSplitRows || []).map((split: any) => ({
          ...split,
          userId: split.user_id,
          sharedSubscriptionId: split.shared_subscription_id,
        }));
        for (const record of sharesForVisibleRecords) {
          const recordId = String(record.id);
          if (!visibleCostSplits.some((split: any) => String(split.sharedSubscriptionId) === recordId)) {
            visibleCostSplits.push({
              sharedSubscriptionId: record.id,
              userId: record.shared_with_user_id,
              percentage: 100,
            });
          }
        }
      }

      const costSplitsBySharedId = new Map<string, any[]>();
      for (const split of visibleCostSplits) {
        const key = String(split.sharedSubscriptionId || split.shared_subscription_id || '');
        if (!key) continue;
        const existing = costSplitsBySharedId.get(key) || [];
        existing.push(split);
        costSplitsBySharedId.set(key, existing);
      }

      const allSubsRaw = allSubscriptions || [];
      const sharedSubscriptionIds = filteredSharedRecords
        .map((shared: any) => shared.subscription_id)
        .filter((id: any) => id !== null && id !== undefined)
        .map((id: any) => String(id));

      const deletedSubscriptions = allSubsRaw.filter((sub: any) => isSubscriptionDeleted(sub));
      const visibleSubscriptions = allSubsRaw.filter((sub: any) => {
        if (isSubscriptionDeleted(sub)) return false;
        if (isOwner) return true;
        const subOwnerId = String(sub.user_id);
        const subId = String(sub.id);
        return subOwnerId === String(userId) || sharedSubscriptionIds.includes(subId);
      });

      const recommendations: any[] = [];
      const unusedSubs = visibleSubscriptions.filter((sub: any) => sub.status === 'unused');
      for (const sub of unusedSubs) {
        recommendations.push({
          id: `rec-${sub.id}-unused`,
          type: 'cancel',
          title: `Cancel ${sub.name}`,
          description: `You've barely used ${sub.name} this month. Consider cancelling to save money.`,
          currentCost: sub.amount || 0,
          suggestedCost: 0,
          savings: sub.amount || 0,
          subscriptionId: sub.id,
          confidence: 0.92,
          currency: sub.currency || 'USD',
        });
      }

      const toCancelSubs = visibleSubscriptions.filter((sub: any) => sub.status === 'to-cancel');
      for (const sub of toCancelSubs) {
        recommendations.push({
          id: `rec-${sub.id}-tocancel`,
          type: 'cancel',
          title: `Complete cancellation of ${sub.name}`,
          description: `${sub.name} is marked for cancellation. Finalize the cancellation to stop future charges.`,
          currentCost: sub.amount || 0,
          suggestedCost: 0,
          savings: sub.amount || 0,
          subscriptionId: sub.id,
          confidence: 0.95,
          currency: sub.currency || 'USD',
        });
      }

      const now = getRequestLocalNow(url);
      const { monthStart, nextMonthStart } = getZonedMonthBounds(now, familyTimeZone);
      const thisMonthSavings = deletedSubscriptions
        .filter((s: any) => {
          if (!s.deleted_at) return false;
          const deletedAt = new Date(s.deleted_at);
          return !Number.isNaN(deletedAt.getTime()) && deletedAt >= monthStart && deletedAt < nextMonthStart && deletedAt <= now;
        })
        .reduce((sum: number, s: any) => {
          const monthlyAmount = calculateMonthlyCost(Number(s.amount) || 0, s.frequency);
          return sum + convertToUSD(monthlyAmount, s.currency);
        }, 0);

      const spending: Array<{ month: string; amount: number; isCurrentMonth: boolean }> = [];
      const monthBuckets = getMonthlySpendingBuckets(now, 6, getRequestTimeZone(url));

      for (const bucket of monthBuckets) {
        const { monthStart, monthEnd, monthLabel, isCurrentMonth } = bucket;
        let monthlyAmount = 0;
        for (const sub of visibleSubscriptions) {
          const status = normalizeSubscriptionStatus(sub.status);
          if (status !== 'active' && status !== 'unused' && status !== 'to-cancel') continue;
          if (isSubscriptionDeleted(sub)) continue;

          const renewalDateStr = normalizeSubscriptionDate(sub);
          if (!renewalDateStr) continue;

          const renewalDate = toDateOnlyLocal(renewalDateStr);
          if (!renewalDate) continue;

          if (!isSubscriptionScheduledInMonth(sub, monthStart, monthEnd, now, isCurrentMonth, renewalDate, getRequestTimeZone(url) || "UTC")) {
            continue;
          }

          const monthlyAmountCost = calculateMonthlyCost(Number(sub.amount) || 0, sub.frequency);
          monthlyAmount += convertToUSD(monthlyAmountCost, sub.currency);
        }

        spending.push({
          month: monthLabel,
          amount: Math.round(monthlyAmount * 100) / 100,
          isCurrentMonth,
        });
      }

      const categoryMap = new Map<string, { amount: number; count: number }>();
      const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const currentMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

      for (const sub of visibleSubscriptions) {
        const normalizedStatus = normalizeSubscriptionStatus(sub.status);
        if (normalizedStatus !== 'active' && normalizedStatus !== 'unused' && normalizedStatus !== 'to-cancel') continue;
        if (isSubscriptionDeleted(sub)) continue;

        const renewalDateStr = normalizeSubscriptionDate(sub);
        if (!renewalDateStr) continue;

        const renewalDate = toDateOnlyLocal(renewalDateStr);
        if (!renewalDate) continue;

        if (!isSubscriptionBilledInCurrentMonth(sub, now, renewalDate, getRequestTimeZone(url) || "UTC")) continue;

        const monthlyAmount = calculateMonthlyCost(Number(sub.amount) || 0, sub.frequency);
        const amountUsd = convertToUSD(monthlyAmount, sub.currency);
        const existing = categoryMap.get(sub.category) || { amount: 0, count: 0 };
        categoryMap.set(sub.category, {
          amount: existing.amount + amountUsd,
          count: existing.count + 1,
        });
      }

      const byCategory = Array.from(categoryMap.entries()).map(([category, data]) => ({
        category,
        amount: Math.round(data.amount * 100) / 100,
        percentage: 0,
        count: data.count,
      }));

      const currentMonthSpending = spending.find((entry) => entry.isCurrentMonth)?.amount || 0;
      const totalMonthlySpending = Math.round(currentMonthSpending * 100) / 100;

      const totalAmount = byCategory.reduce((sum, entry) => sum + entry.amount, 0);
      const byCategoryWithPercentages = byCategory.map((entry) => ({
        ...entry,
        percentage: totalAmount > 0 ? Math.round((entry.amount / totalAmount) * 100) : 0,
      }));

      const payloadSubscriptions = isOwner ? allSubs : visibleSubscriptions;
      const sharedSubscriptionsWithCostSplits = (filteredSharedRecords || []).map((record: any) => ({
        ...record,
        costSplits: costSplitsBySharedId.get(String(record.id)) || [],
      }));
      const assignedFamilyCost = (filteredSharedRecords || []).reduce((total: number, record: any) => {
        const subscription = allSubsRaw.find((sub: any) => String(sub.id) === String(record.subscription_id));
        if (!subscription) return total;

        const relevantSplits = costSplitsBySharedId.get(String(record.id)) || [];
        const memberSplits = relevantSplits.filter((split: any) => String(split.userId || split.user_id) === String(userId));

        if (memberSplits.length > 0) {
          return total + memberSplits.reduce((splitTotal: number, split: any) => {
            const amount = Number(subscription.amount) || 0;
            const percentage = Number(split.percentage) || 0;
            return splitTotal + convertToUSD((amount * percentage) / 100, subscription.currency);
          }, 0);
        }

        if (String(record.shared_with_user_id || record.sharedWithUserId || '') === String(userId) && relevantSplits.length === 0) {
          return total + convertToUSD(Number(subscription.amount) || 0, subscription.currency);
        }

        return total;
      }, 0);

      return sendJson({
        subscriptions: payloadSubscriptions,
        sharedSubscriptions: sharedSubscriptionsWithCostSplits,
        costSplits: visibleCostSplits,
        members: members || [],
        timeZone: familyTimeZone,
        isOwner,
        isMember: true,
        groupOwnerId: groupRow.owner_id,
        recommendations,
        behavioralInsights: [],
        metrics: {
          totalSubscriptions: visibleSubscriptions.length,
          activeSubscriptions: visibleSubscriptions.filter((sub: any) => sub.status === 'active').length,
          totalMonthlySpending: totalMonthlySpending,
          memberCount: memberIds.length,
          thisMonthSavings: thisMonthSavings,
          assignedFamilyCost: Math.round(assignedFamilyCost * 100) / 100,
        },
        spending,
        byCategory: byCategoryWithPercentages,
        familyDataSharingEnabled: true,
      });
    }

    if (pathname.match(/^\/family-groups\/[^/]+\/settings$/) && req.method === "GET") {
      const match = pathname.match(/^\/family-groups\/([^/]+)\/settings$/);
      const groupId = match?.[1];

      if (!groupId) {
        return sendJson({ error: "Invalid group ID" }, { status: 400 });
      }

      try {
        const userId = await extractUserId(req);
        if (!userId) {
          return sendJson({ error: "Unauthorized" }, { status: 401 });
        }

        // Verify user is owner or member of the group
        const { data: groupRow, error: groupError } = await supabase
          .from("family_groups")
          .select("owner_id")
          .eq("id", groupId)
          .single();

        if (groupError || !groupRow) {
          return sendJson({ error: "Family group not found" }, { status: 404 });
        }

        if (groupRow.owner_id !== userId) {
          const { data: membership, error: memberError } = await supabase
            .from("family_group_members")
            .select("id")
            .eq("family_group_id", groupId)
            .eq("user_id", userId)
            .single();

          if (memberError || !membership) {
            return sendJson({ error: "Not authorized to view family group settings" }, { status: 403 });
          }
        }

        // Fetch the settings
        const { data: settings, error: settingsError } = await supabase
          .from("family_group_settings")
          .select("*")
          .eq("family_group_id", groupId)
          .single();

        if (settingsError) {
          console.warn("Failed to fetch family group settings:", settingsError);
          // Return default if settings don't exist
          return sendJson({ show_family_data: false, family_group_id: groupId });
        }

        return sendJson(settings);
      } catch (error) {
        console.error("Error fetching family group settings:", error);
        return sendJson({ error: "Failed to fetch settings" }, { status: 500 });
      }
    }

    if (pathname === "/family-groups" && req.method === "GET") {
      return sendJson([]);
    }

    if (pathname === "/spending/category" && req.method === "GET") {
      const userId = await extractUserId(req);
      if (userId) await advanceOverdueRenewalDates(userId, getRequestTimeZone(url) || "UTC");
      if (!userId) {
        return sendJson([]);
      }

      try {
        const familyMode = url.searchParams.get('family') === 'true';

        let subscriptions: any[] = [];
        const { data: ownedGroups } = await supabase.from('family_groups').select('id, owner_id').eq('owner_id', userId);
        const { data: memberGroups } = await supabase.from('family_group_members').select('family_group_id, user_id').eq('user_id', userId);
        const groupIds = Array.from(new Set([
          ...(ownedGroups || []).map((group: any) => group.id),
          ...(memberGroups || []).map((group: any) => group.family_group_id),
        ])).filter(Boolean);

        if (groupIds.length > 0) {
          const { data: groupMembers } = await supabase.from('family_group_members').select('user_id, family_group_id').in('family_group_id', groupIds);
          const { data: groupOwners } = await supabase.from('family_groups').select('id, owner_id').in('id', groupIds);
          const ownerIds = new Set((groupOwners || []).map((group: any) => String(group.owner_id)));
          const isOwner = ownerIds.has(String(userId));

          if (familyMode && groupOwners?.length) {
            const reportOwnerId = groupOwners.find((group: any) => String(group.owner_id) === String(userId))?.owner_id
              || groupOwners[0].owner_id;
            try {
              const { data: ownerData, error: ownerError } = await supabase.auth.admin.getUserById(String(reportOwnerId));
              const ownerTimeZone = ownerData?.user?.user_metadata?.timezone;
              url.searchParams.set("timeZone", !ownerError && isValidTimeZone(ownerTimeZone) ? ownerTimeZone : "UTC");
            } catch (error) {
              console.warn("[spending/category] Could not load family owner timezone; using UTC.", error);
              url.searchParams.set("timeZone", "UTC");
            }
          }

          const memberIds = Array.from(new Set([
            userId,
            ...(groupMembers || []).map((member: any) => member.user_id),
            ...(groupOwners || []).map((group: any) => group.owner_id),
          ])).filter(Boolean);

          const { data: familySubscriptions, error: familyError } = await supabase
            .from('subscriptions')
            .select('*')
            .in('user_id', memberIds)
            .eq('is_detected', false);

          if (familyError) {
            console.error('Error fetching family subscriptions for spending category:', familyError);
            return sendJson([]);
          }

          const { data: sharedRecords } = await supabase
            .from('shared_subscriptions')
            .select('subscription_id, shared_with_user_id, family_group_id')
            .in('family_group_id', groupIds);

          const sharedIds = new Set((sharedRecords || [])
            .filter((record: any) => isOwner || !record.shared_with_user_id || record.shared_with_user_id === userId)
            .map((record: any) => String(record.subscription_id))
            .filter(Boolean));

          subscriptions = (familySubscriptions || []).filter((sub: any) => {
            const subId = String(sub.id);
            if (familyMode && isOwner) return true;
            if (familyMode) return sub.user_id === userId || sharedIds.has(subId);
            if (isOwner) return false;
            return sub.user_id === userId || sharedIds.has(subId);
          });
        }

        if ((!familyMode && !subscriptions.length) || (familyMode && subscriptions.length === 0)) {
          const { data: personalSubscriptions, error } = await supabase
            .from('subscriptions')
            .select('*')
            .eq('user_id', userId)
            .eq('is_detected', false);

          if (error || !personalSubscriptions) {
            console.error('Error fetching subscriptions for spending category:', error);
            return sendJson([]);
          }

          subscriptions = personalSubscriptions;
        }

        const offsetMinutes = getRequestOffsetMinutes(url);
        const now = getRequestLocalNow(url);
        const { monthStart, monthEnd } = getLocalMonthRange(now, getRequestTimeZone(url));

        const categoryMap = new Map<string, { amount: number; count: number }>();

        (subscriptions || []).forEach((sub: any) => {
          if (isSubscriptionDeleted(sub)) return;
          const normalizedStatus = normalizeSubscriptionStatus(sub.status);
          if (normalizedStatus !== 'active' && normalizedStatus !== 'unused' && normalizedStatus !== 'to-cancel') return;

          let includeInSpending = false;
          const renewalDateStr = normalizeSubscriptionDate(sub);
          if (renewalDateStr) {
            const renewalDate = toLocalDateTimeInOffset(renewalDateStr, offsetMinutes);
            if (renewalDate && isSubscriptionBilledInMonth(sub, monthStart, monthEnd, now, true, renewalDate, getRequestTimeZone(url) || "UTC")) {
              includeInSpending = true;
            }
          }

          if (includeInSpending) {
            const frequency = (sub.frequency || 'monthly').toLowerCase();
            const amount = Number(sub.amount) || 0;
            const usdAmount = convertToUSD(amount, sub.currency);
            const monthlyAmount = frequency === 'yearly' ? usdAmount / 12 :
                                frequency === 'quarterly' ? usdAmount / 3 :
                                frequency === 'weekly' ? usdAmount * 4 : usdAmount;

            const existing = categoryMap.get(sub.category) || { amount: 0, count: 0 };
            categoryMap.set(sub.category, {
              amount: existing.amount + monthlyAmount,
              count: existing.count + 1,
            });
          }
        });

        const total = Array.from(categoryMap.values()).reduce((sum, cat) => sum + cat.amount, 0);
        const categories = Array.from(categoryMap.entries()).map(([category, data]) => ({
          category,
          amount: Math.round(data.amount * 100) / 100,
          percentage: total > 0 ? Math.round((data.amount / total) * 100) : 0,
          count: data.count,
        }));

        return sendJson(categories);
      } catch (err) {
        console.error('Exception generating spending category data:', err);
        return sendJson([]);
      }
    }

    if (pathname === "/family-groups/me/membership" && req.method === "GET") {
      return sendJson(null);
    }

    // Contact form endpoint
    if (pathname === "/contact" && req.method === "POST") {
      try {
        const body = await req.json();
        const { name, email, subject, message } = body;

        // Basic validation
        if (!name || !email || !message) {
          return sendJson(
            {
              error: "Missing required fields",
              message: "Name, email, and message are required."
            },
            { status: 400 }
          );
        }

        // Email validation
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
          return sendJson(
            {
              error: "Invalid email",
              message: "Please provide a valid email address."
            },
            { status: 400 }
          );
        }

        // Log the contact request
        console.log("[Contact] New contact form submission:", {
          name,
          email,
          subject: subject || "No subject",
          message,
          timestamp: new Date().toISOString(),
        });

        const RESEND_API_KEY = Deno?.env?.get("RESEND_API_KEY")?.trim();
        const SENDGRID_API_KEY = Deno?.env?.get("SENDGRID_API_KEY")?.trim();
        let emailSent = false;
        let emailErrorMessage: string | null = null;

        const emailPayload = {
          subject: `Support Request from ${name}: ${subject || "General Inquiry"}`,
          html: `
            <h2>New Support Request</h2>
            <p><strong>From:</strong> ${name} (${email})</p>
            <p><strong>Subject:</strong> ${subject || "No subject"}</p>
            <p><strong>Message:</strong></p>
            <p>${message.replace(/\n/g, "<br>")}</p>
          `,
        };

        if (RESEND_API_KEY) {
          try {
            const emailResponse = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${RESEND_API_KEY}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: "noreply@subveris.com",
                to: "help.subveris@gmail.com",
                ...emailPayload,
              }),
            });

            if (emailResponse.ok) {
              emailSent = true;
              console.log("[Contact] Email sent successfully via Resend");
            } else {
              emailErrorMessage = await emailResponse.text();
              console.error("[Contact] Failed to send email via Resend:", emailErrorMessage);
            }
          } catch (emailError) {
            emailErrorMessage = emailError instanceof Error ? emailError.message : String(emailError);
            console.error("[Contact] Error sending email via Resend:", emailError);
          }
        } else {
          console.log("[Contact] RESEND_API_KEY not configured, trying SendGrid if available");
        }

        if (!emailSent && SENDGRID_API_KEY) {
          try {
            const emailResponse = await fetch("https://api.sendgrid.com/v3/mail/send", {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${SENDGRID_API_KEY}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                personalizations: [{
                  to: [{ email: "help.subveris@gmail.com" }],
                  subject: emailPayload.subject,
                }],
                from: { email: "noreply@subveris.com" },
                content: [{ type: "text/html", value: emailPayload.html }],
              }),
            });

            if (emailResponse.ok) {
              emailSent = true;
              console.log("[Contact] Email sent successfully via SendGrid");
            } else {
              emailErrorMessage = await emailResponse.text();
              console.error("[Contact] Failed to send email via SendGrid:", emailErrorMessage);
            }
          } catch (emailError) {
            emailErrorMessage = emailError instanceof Error ? emailError.message : String(emailError);
            console.error("[Contact] Error sending email via SendGrid:", emailError);
          }
        }

        if (!emailSent) {
          const providerInfo = {
            resendConfigured: Boolean(RESEND_API_KEY),
            sendgridConfigured: Boolean(SENDGRID_API_KEY),
            lastError: emailErrorMessage,
          };
          console.error("[Contact] Contact form failed to send email", providerInfo);
          return sendJson(
            {
              error: "Failed to send contact message",
              message: "Unable to deliver your message right now. Please try again later.",
            },
            { status: 500 }
          );
        }

        return sendJson({
          message: "Thank you for your message! We'll get back to you soon.",
          success: true,
        });
      } catch (err) {
        console.error("[Contact] Error processing contact form:", err);
        const errorMessage = err instanceof Error ? err.message : "Unknown error";
        return sendJson(
          {
            error: "Failed to process contact form",
            message: errorMessage
          },
          { status: 500 }
        );
      }
    }

    if (pathname === "/admin/renewal-checks" && req.method === "POST") {
      if (!isAdminRequest(req, getAdminApiKey())) {
        return sendJson({ error: "Unauthorized" }, { status: 401 });
      }

      try {
        const testEmail = url.searchParams.get("test_email")?.trim() || "";
        if (testEmail) {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
            return sendJson({ error: "Invalid test email address" }, { status: 400 });
          }

          const testRenewalDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
          const testResult = await sendRenewalReminderEmail(null, testEmail, [{
            name: "Sample subscription (test)",
            amount: 9.99,
            currency: "USD",
            frequency: "monthly",
            next_billing_at: testRenewalDate,
          }]);

          return sendJson({
            success: testResult.success,
            sent: testResult.success ? 1 : 0,
            skipped: 0,
            failures: testResult.success ? [] : [{ email: testEmail, error: testResult.error || "Test email failed" }],
            test: true,
            message: testResult.success ? "Test renewal reminder sent" : "Test renewal reminder failed",
          }, { status: testResult.success ? 200 : 502 });
        }

        const result = await sendRenewalReminders(5);
        return sendJson({
          success: result.success,
          sent: result.sent,
          skipped: result.skipped,
          failures: result.failures,
          message: result.success ? "Renewal reminders processed" : "Renewal reminders completed with failures",
        });
      } catch (err) {
        console.error("[Renewal] Manual renewal check failed:", err);
        return sendJson(
          {
            error: "Failed to run renewal checks",
            message: toErrorMessage(err),
          },
          { status: 500 }
        );
      }
    }

    // Return 404 for unknown routes
    return sendJson({ error: "Not found" }, { status: 404 });
  } catch (err) {
    console.error("API error:", err);
    return sendJson(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
});
