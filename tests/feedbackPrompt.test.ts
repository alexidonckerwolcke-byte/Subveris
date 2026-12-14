import { describe, expect, it } from "vitest";
import {
  EMPTY_FEEDBACK_STATE,
  FEEDBACK_ACTIVE_MS_REQUIRED,
  FEEDBACK_MAX_DISMISSALS,
  FEEDBACK_MIN_ACCOUNT_AGE_MS,
  FEEDBACK_SNOOZE_MS,
  activeTimeForTick,
  changeQuestion,
  isFeedbackPath,
  loadFeedbackState,
  localDayKey,
  markFeedbackReviewed,
  recordUse,
  saveFeedbackState,
  serverAllowsPrompt,
  shouldPromptForFeedback,
  snoozeFeedback,
} from "../client/src/lib/feedback-prompt";

const NOW = Date.UTC(2026, 11, 15, 12);
const DAY = 86_400_000;
const ready = { ...EMPTY_FEEDBACK_STATE, activeMs: FEEDBACK_ACTIVE_MS_REQUIRED, useDays: ["2026-12-13", "2026-12-15"] };
const visit = { now: NOW, visitActiveMs: 90_000, path: "/dashboard", accountCreatedAt: NOW - 4 * DAY };

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

describe("feedback prompt timing", () => {
  it("asks once someone has really used it: 3 days, 2 days of use, 10 minutes", () => {
    expect(FEEDBACK_ACTIVE_MS_REQUIRED).toBe(10 * 60 * 1000);
    expect(shouldPromptForFeedback(ready, visit)).toBe(true);
  });

  it("never asks in the first 3 days after signing up, however much it is used", () => {
    const heavyUse = { ...ready, activeMs: 3 * 60 * 60 * 1000, useDays: ["2026-12-13", "2026-12-14", "2026-12-15"] };
    expect(shouldPromptForFeedback(heavyUse, { ...visit, accountCreatedAt: NOW - FEEDBACK_MIN_ACCOUNT_AGE_MS + 1 })).toBe(false);
    expect(shouldPromptForFeedback(heavyUse, { ...visit, accountCreatedAt: NOW - FEEDBACK_MIN_ACCOUNT_AGE_MS })).toBe(true);
    expect(shouldPromptForFeedback(heavyUse, { ...visit, accountCreatedAt: null })).toBe(false);
  });

  it("needs use on 2 different days, not one long session", () => {
    expect(shouldPromptForFeedback({ ...ready, activeMs: 60 * 60 * 1000, useDays: ["2026-12-15"] }, visit)).toBe(false);
  });

  it("needs 10 minutes of use in total", () => {
    expect(shouldPromptForFeedback({ ...ready, activeMs: FEEDBACK_ACTIVE_MS_REQUIRED - 1 }, visit)).toBe(false);
  });

  it("remembers each day with use once", () => {
    const morning = Date.UTC(2026, 11, 14, 9);
    let state = recordUse(EMPTY_FEEDBACK_STATE, 15_000, morning);
    state = recordUse(state, 15_000, morning + 60_000);
    expect(state.useDays).toEqual([localDayKey(morning)]);
    state = recordUse(state, 15_000, morning + DAY);
    expect(state.useDays).toEqual([localDayKey(morning), localDayKey(morning + DAY)]);
    expect(state.activeMs).toBe(45_000);
    expect(recordUse(state, 0, morning + 2 * DAY)).toBe(state);
  });

  it("only asks people who track at least one subscription", () => {
    expect(serverAllowsPrompt({ hasReviewed: false, available: true, subscriptionCount: 0 })).toBe(false);
    expect(serverAllowsPrompt({ hasReviewed: false, available: true, subscriptionCount: 2 })).toBe(true);
    expect(serverAllowsPrompt({ hasReviewed: true, available: true, subscriptionCount: 2 })).toBe(false);
    expect(serverAllowsPrompt({ hasReviewed: false, available: false })).toBe(false);
    expect(serverAllowsPrompt(null)).toBe(false);
  });

  it("never asks in the first minute of a visit", () => {
    expect(shouldPromptForFeedback(ready, { ...visit, visitActiveMs: 30_000 })).toBe(false);
  });

  it("does not ask on pricing, login or checkout pages", () => {
    for (const path of ["/pricing", "/login", "/auth/callback", "/affiliate", "/checkout/success"]) {
      expect(isFeedbackPath(path)).toBe(false);
      expect(shouldPromptForFeedback(ready, { ...visit, path })).toBe(false);
    }
    expect(isFeedbackPath("/usage")).toBe(true);
  });

  it("'Not now' waits 3 days, and stops asking after 3 times", () => {
    const snoozed = snoozeFeedback(ready, NOW);
    expect(shouldPromptForFeedback(snoozed, { ...visit, now: NOW + FEEDBACK_SNOOZE_MS - 1 })).toBe(false);
    expect(shouldPromptForFeedback(snoozed, { ...visit, now: NOW + FEEDBACK_SNOOZE_MS })).toBe(true);

    let state = ready;
    for (let i = 0; i < FEEDBACK_MAX_DISMISSALS; i++) state = snoozeFeedback(state, NOW);
    expect(shouldPromptForFeedback(state, { ...visit, now: NOW + 365 * 86_400_000 })).toBe(false);
  });

  it("never asks again after a review", () => {
    expect(shouldPromptForFeedback(markFeedbackReviewed(ready, NOW), { ...visit, now: NOW + 365 * 86_400_000 })).toBe(false);
  });

  it("does not count time while the device slept", () => {
    expect(activeTimeForTick(15_000)).toBe(15_000);
    expect(activeTimeForTick(60 * 60 * 1000)).toBe(0);
    expect(activeTimeForTick(-5)).toBe(0);
    expect(activeTimeForTick(Number.NaN)).toBe(0);
  });

  it("keeps the state per user and survives broken storage", () => {
    const storage = memoryStorage();
    saveFeedbackState("user-a", { ...ready, dismissCount: 1 }, storage);
    expect(loadFeedbackState("user-a", storage)).toMatchObject({ activeMs: FEEDBACK_ACTIVE_MS_REQUIRED, dismissCount: 1, useDays: ready.useDays });
    expect(loadFeedbackState("user-b", storage)).toEqual(EMPTY_FEEDBACK_STATE);

    storage.data.set("subveris.feedback.v1:user-c", "{broken");
    expect(loadFeedbackState("user-c", storage)).toEqual(EMPTY_FEEDBACK_STATE);
    storage.data.set("subveris.feedback.v1:user-d", JSON.stringify({ activeMs: -5, dismissCount: "x", reviewedAt: "yes", useDays: ["bad", 3] }));
    expect(loadFeedbackState("user-d", storage)).toEqual(EMPTY_FEEDBACK_STATE);
    expect(loadFeedbackState("user-a", null)).toEqual(EMPTY_FEEDBACK_STATE);
  });

  it("asks what should change for low ratings, what would improve it for high ones", () => {
    expect(changeQuestion(null)).toBe("What should change?");
    expect(changeQuestion(2)).toBe("What should change?");
    expect(changeQuestion(5)).toBe("What would make it even better?");
  });
});
