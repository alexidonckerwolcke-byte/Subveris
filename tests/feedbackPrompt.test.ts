import { describe, expect, it } from "vitest";
import {
  EMPTY_FEEDBACK_STATE,
  FEEDBACK_ACTIVE_MS_REQUIRED,
  FEEDBACK_MAX_DISMISSALS,
  FEEDBACK_SNOOZE_MS,
  activeTimeForTick,
  changeQuestion,
  isFeedbackPath,
  loadFeedbackState,
  markFeedbackReviewed,
  saveFeedbackState,
  shouldPromptForFeedback,
  snoozeFeedback,
} from "../client/src/lib/feedback-prompt";

const NOW = Date.UTC(2026, 11, 15, 12);
const ready = { ...EMPTY_FEEDBACK_STATE, activeMs: FEEDBACK_ACTIVE_MS_REQUIRED };
const visit = { now: NOW, visitActiveMs: 90_000, path: "/dashboard" };

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

describe("feedback prompt timing", () => {
  it("waits for 5 minutes of use in total", () => {
    expect(shouldPromptForFeedback({ ...ready, activeMs: FEEDBACK_ACTIVE_MS_REQUIRED - 1 }, visit)).toBe(false);
    expect(shouldPromptForFeedback(ready, visit)).toBe(true);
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
    expect(loadFeedbackState("user-a", storage)).toMatchObject({ activeMs: FEEDBACK_ACTIVE_MS_REQUIRED, dismissCount: 1 });
    expect(loadFeedbackState("user-b", storage)).toEqual(EMPTY_FEEDBACK_STATE);

    storage.data.set("subveris.feedback.v1:user-c", "{broken");
    expect(loadFeedbackState("user-c", storage)).toEqual(EMPTY_FEEDBACK_STATE);
    storage.data.set("subveris.feedback.v1:user-d", JSON.stringify({ activeMs: -5, dismissCount: "x", reviewedAt: "yes" }));
    expect(loadFeedbackState("user-d", storage)).toEqual(EMPTY_FEEDBACK_STATE);
    expect(loadFeedbackState("user-a", null)).toEqual(EMPTY_FEEDBACK_STATE);
  });

  it("asks what should change for low ratings, what would improve it for high ones", () => {
    expect(changeQuestion(null)).toBe("What should change?");
    expect(changeQuestion(2)).toBe("What should change?");
    expect(changeQuestion(5)).toBe("What would make it even better?");
  });
});
