// When to ask for a review. Pure functions over a small per-user state kept in
// localStorage; the component in components/feedback-prompt.tsx drives them.

export const FEEDBACK_ACTIVE_MS_REQUIRED = 5 * 60 * 1000; // 5 minutes of real use, over any number of visits
export const FEEDBACK_VISIT_MS_REQUIRED = 60 * 1000; // never in the first minute of a visit
export const FEEDBACK_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000; // "Not now" asks again after 3 days
export const FEEDBACK_MAX_DISMISSALS = 3; // after 3 "Not now"s, only the menu item remains
export const FEEDBACK_MAX_TICK_MS = 60 * 1000; // a longer gap means the computer slept: don't count it

export const FEEDBACK_OPEN_EVENT = "subveris:open-feedback";

export interface FeedbackPromptState {
  activeMs: number;
  snoozedUntil: number | null;
  dismissCount: number;
  reviewedAt: number | null;
}

export const EMPTY_FEEDBACK_STATE: FeedbackPromptState = {
  activeMs: 0,
  snoozedUntil: null,
  dismissCount: 0,
  reviewedAt: null,
};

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
  context: { now: number; visitActiveMs: number; path: string },
): boolean {
  if (state.reviewedAt !== null) return false;
  if (state.dismissCount >= FEEDBACK_MAX_DISMISSALS) return false;
  if (state.snoozedUntil !== null && context.now < state.snoozedUntil) return false;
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

/** Opens the review dialog from anywhere (for example the account menu). */
export function openFeedbackDialog() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(FEEDBACK_OPEN_EVENT));
}
