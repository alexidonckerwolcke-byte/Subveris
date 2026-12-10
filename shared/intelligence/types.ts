/**
 * Shared types for the Subveris intelligence engine.
 *
 * The engine is pure (no I/O): the API loads rows from the database, hands them
 * to the engine and returns the computed result. The same code runs in the
 * Supabase Edge Function (Deno) and in unit tests (Node), so every import in
 * this folder uses an explicit `.ts` extension and no runtime-specific APIs.
 */

export type BillingFrequency = "weekly" | "monthly" | "quarterly" | "yearly";

export interface IntelSubscription {
  id: string;
  userId: string;
  name: string;
  category: string;
  amount: number;
  currency: string;
  frequency: BillingFrequency;
  status: string;
  nextBillingAt: string | null;
  lastUsedAt: string | null;
  createdAt: string | null;
  websiteDomain: string | null;
  isDetected: boolean;
  monthlyUsageCount: number;
  usageMonth: string | null;
  usageCount: number;
  cancellationUrl: string | null;
}

export type UsageSource = "extension" | "manual";

/** One aggregated row per subscription, per user, per local calendar day. */
export interface DailyUsageRow {
  subscriptionId: string;
  userId: string;
  date: string; // YYYY-MM-DD in the account time zone
  activeSeconds: number;
  idleSeconds: number;
  backgroundSeconds: number;
  sessions: number;
  manualSessions: number;
}

export type HistoryEventType =
  | "created"
  | "price_change"
  | "billing_change"
  | "status_change"
  | "renamed";

export interface SubscriptionHistoryEvent {
  subscriptionId: string;
  eventType: HistoryEventType;
  oldAmount: number | null;
  newAmount: number | null;
  oldCurrency: string | null;
  newCurrency: string | null;
  oldFrequency: string | null;
  newFrequency: string | null;
  oldStatus: string | null;
  newStatus: string | null;
  occurredAt: string;
}

export type RecommendationActionType = "dismissed" | "acted" | "snoozed";

export interface RecommendationAction {
  recommendationKey: string;
  title?: string | null;
  action: RecommendationActionType;
  subscriptionId: string | null;
  baselineMonthlyAmount: number | null;
  expectedMonthlySavings: number | null;
  currency: string | null;
  snoozedUntil: string | null;
  createdAt: string;
}

export interface TrackingContext {
  /** Earliest day the browser extension reported any usage for this user. */
  extensionFirstSeen: string | null;
  /** Latest day the browser extension reported any usage for this user. */
  extensionLastSeen: string | null;
}

export type Confidence = "high" | "medium" | "low";
