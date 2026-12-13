import { describe, expect, it } from "vitest";
import { effectiveRenewalKey, isRenewalDueForReminder } from "../supabase/functions/api/index.ts";
import { shouldSendRenewalReminder } from "../supabase/functions/api/notification-preferences.ts";

const now = new Date("2026-12-13T08:00:00Z");
const sub = (overrides: Record<string, unknown> = {}) => ({
  id: "s1",
  user_id: "u1",
  name: "Netflix",
  amount: 13.99,
  frequency: "monthly",
  status: "active",
  is_detected: false,
  next_billing_at: "2026-12-18T00:00:00+00:00",
  ...overrides,
});

describe("renewal reminder selection", () => {
  it("selects a charge exactly five days away", () => {
    expect(isRenewalDueForReminder(sub(), 5, now)).toBe(true);
    expect(isRenewalDueForReminder(sub({ next_billing_at: "2026-12-19T00:00:00+00:00" }), 5, now)).toBe(false);
  });

  it("follows the schedule when the stored date was never moved forward", () => {
    // Owner has not opened the app since October: the stored date is stale.
    const stale = sub({ next_billing_at: "2026-10-18T00:00:00+00:00" });
    expect(effectiveRenewalKey(stale, now)).toBe("2026-12-18");
    expect(isRenewalDueForReminder(stale, 5, now)).toBe(true);
  });

  it("skips deleted, cancelled and pending detected subscriptions", () => {
    expect(isRenewalDueForReminder(sub({ status: "canceled" }), 5, now)).toBe(false);
    expect(isRenewalDueForReminder(sub({ deleted_at: "2026-12-01T00:00:00Z" }), 5, now)).toBe(false);
    expect(isRenewalDueForReminder(sub({ is_detected: true }), 5, now)).toBe(false);
    expect(isRenewalDueForReminder(sub({ status: "to-cancel" }), 5, now)).toBe(true);
  });

  it("keeps the email preference check separate from the date check", () => {
    expect(shouldSendRenewalReminder(undefined)).toBe(true);
    expect(shouldSendRenewalReminder({ email_notifications: true })).toBe(true);
    expect(shouldSendRenewalReminder({ email_notifications: false })).toBe(false);
  });
});
