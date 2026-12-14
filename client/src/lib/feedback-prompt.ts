// When to ask for a review. Pure functions over a small per-user state kept in
// localStorage; the component in components/feedback-prompt.tsx drives them.

// Ask only once someone has really experienced Subveris, not right after signing up:
export const FEEDBACK_MIN_ACCOUNT_AGE_MS = 3 * 24 * 60 * 60 * 1000; // account at least 3 days old
export const FEEDBACK_MIN_USE_DAYS = 2; // used on at least 2 different days
export const FEEDBACK_ACTIVE_MS_REQUIRED = 10 * 60 * 1000; // 10 minutes of real use in total
export const FEEDBACK_MIN_SUBSCRIPTIONS = 1; // and tracking at least one subscription (checked by the server)
export const FEEDBACK_VISIT_MS_REQUIRED = 60 * 1000; // never in the first minute of a visit
export const FEEDBACK_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000; // "Not now" asks again after 3 days
export const FEEDBACK_MAX_DISMISSALS = 3; // after 3 "Not now"s, only the menu item remains
export const FEEDBACK_MAX_TICK_MS = 60 * 1000; // a longer gap means the computer slept: don't count it

export const FEEDBACK_OPEN_EVENT = "subveris:open-feedback";

export interface FeedbackPromptState {
  activeMs: number;
  useDays: string[]; // local dates (YYYY-MM-DD) with some use, newest last
  snoozedUntil: number | null;
  dismissCount: number;
  reviewedAt: number | null;
}

export const EMPTY_FEEDBACK_STATE: FeedbackPromptState = {
  activeMs: 0,
  useDays: [],
  snoozedUntil: null,
  dismissCount: 0,
  reviewedAt: null,
};

const MAX_USE_DAYS = 30;

const storageKey = (userId: string) => `subveris.feedback.v1:${userId}`;

const finiteOr = (value: unknown, fallback: number | null) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;

export function loadFeedbackState(userId: string, storage: Pick<Storage, "getItem"> | null): FeedbackPromptState {
  if (!storage) return { ...EMPTY_FEEDBACK_STATE };
  try {
    const raw = storage.getItem(storageKey(userId));
    if (!raw) return { ...EMPTY_FEEDBACK_STATE };
    const parsed = JSON.parse(raw);
    return {
      activeMs: finiteOr(parsed?.activeMs, 0) as number,
      useDays: Array.isArray(parsed?.useDays)
        ? parsed.useDays.filter((day: unknown) => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)).slice(-MAX_USE_DAYS)
        : [],
      snoozedUntil: finiteOr(parsed?.snoozedUntil, null),
      dismissCount: Math.floor(finiteOr(parsed?.dismissCount, 0) as number),
      reviewedAt: finiteOr(parsed?.reviewedAt, null),
    };
  } catch {
    return { ...EMPTY_FEEDBACK_STATE };
  }
}

export function saveFeedbackState(userId: string, state: FeedbackPromptState, storage: Pick<Storage, "setItem"> | null) {
  if (!storage) return;
  try {
    storage.setItem(storageKey(userId), JSON.stringify(state));
  } catch {
    // Storage full or blocked: the prompt simply waits.
  }
}

export function localDayKey(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Adds use time and remembers the day it happened on. */
export function recordUse(state: FeedbackPromptState, addMs: number, now: number): FeedbackPromptState {
  if (addMs <= 0) return state;
  const day = localDayKey(now);
  const useDays = state.useDays.includes(day) ? state.useDays : [...state.useDays, day].slice(-MAX_USE_DAYS);
  return { ...state, activeMs: state.activeMs + addMs, useDays };
}

/** Time to add for one tick: the real gap, but nothing when the gap shows the device slept. */
export function activeTimeForTick(elapsedMs: number): number {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  return elapsedMs > FEEDBACK_MAX_TICK_MS ? 0 : elapsedMs;
}

const EXCLUDED_PATHS = [/^\/pricing/, /^\/login/, /^\/auth/, /^\/affiliate/, /^\/docs/, /^\/checkout/];

export function isFeedbackPath(path: string): boolean {
  return !EXCLUDED_PATHS.some((pattern) => pattern.test(path));
}

export function shouldPromptForFeedback(
  state: FeedbackPromptState,
  context: { now: number; visitActiveMs: number; path: string; accountCreatedAt: number | null },
): boolean {
  if (state.reviewedAt !== null) return false;
  if (state.dismissCount >= FEEDBACK_MAX_DISMISSALS) return false;
  if (state.snoozedUntil !== null && context.now < state.snoozedUntil) return false;
  if (context.accountCreatedAt === null || context.now - context.accountCreatedAt < FEEDBACK_MIN_ACCOUNT_AGE_MS) return false;
  if (state.useDays.length < FEEDBACK_MIN_USE_DAYS) return false;
  if (state.activeMs < FEEDBACK_ACTIVE_MS_REQUIRED) return false;
  if (context.visitActiveMs < FEEDBACK_VISIT_MS_REQUIRED) return false;
  return isFeedbackPath(context.path);
}

export function snoozeFeedback(state: FeedbackPromptState, now: number): FeedbackPromptState {
  return { ...state, snoozedUntil: now + FEEDBACK_SNOOZE_MS, dismissCount: state.dismissCount + 1 };
}

export function markFeedbackReviewed(state: FeedbackPromptState, now: number): FeedbackPromptState {
  return { ...state, reviewedAt: now, snoozedUntil: null };
}

export const RATING_LABELS = ["Poor", "Fair", "Okay", "Good", "Great"] as const;

export function changeQuestion(rating: number | null): string {
  return rating !== null && rating >= 4 ? "What would make it even better?" : "What should change?";
}

/** The server's answer to GET /feedback/status allows a prompt. */
export function serverAllowsPrompt(status: { hasReviewed?: boolean; available?: boolean; subscriptionCount?: number | null } | null): boolean {
  if (!status || status.hasReviewed || status.available === false) return false;
  if (typeof status.subscriptionCount === "number" && status.subscriptionCount < FEEDBACK_MIN_SUBSCRIPTIONS) return false;
  return true;
}

/** Opens the review dialog from anywhere (for example the account menu). */
export function openFeedbackDialog() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(FEEDBACK_OPEN_EVENT));
}
