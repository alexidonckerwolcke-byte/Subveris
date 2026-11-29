import { describe, expect, it, vi } from "vitest";
import {
  handleNotificationUnsubscribeRequest,
  persistNotificationUnsubscribe,
  resolveUnsubscribePreference,
  shouldSendRenewalReminder,
  shouldSendWeeklyDigest,
} from "../supabase/functions/api/notification-preferences.ts";
import {
  createEmailUnsubscribeDetails,
  createUnsubscribeToken,
  verifyUnsubscribeToken,
} from "../shared/unsubscribe-token.js";

const unsubscribeSecret = "test-secret-with-at-least-thirty-two-bytes";

function createPreferenceStore(initial: Record<string, unknown> | null = null) {
  const records = new Map<string, Record<string, unknown>>();
  if (initial && typeof initial.user_id === "string") {
    records.set(initial.user_id, initial);
  }
  const store = {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn((_column: string, userId: string) => ({
          maybeSingle: vi.fn(async () => {
            const record = records.get(userId);
            return { data: record ? { id: record.id as string } : null, error: null };
          }),
        })),
      })),
      update: vi.fn((values: Record<string, unknown>) => ({
        eq: vi.fn(async (_column: string, userId: string) => {
          const record = records.get(userId);
          if (record) records.set(userId, { ...record, ...values });
          return { error: null };
        }),
      })),
      insert: vi.fn(async (values: Record<string, unknown>) => {
        records.set(values.user_id as string, values);
        return { error: null };
      }),
    })),
  };
  return { store, getRecord: (userId = "user-1") => records.get(userId) ?? null };
}

describe("notification preference unsubscribe", () => {
  it("defaults the existing push endpoint request to push unsubscribe", () => {
    expect(resolveUnsubscribePreference({ endpoint: "https://push.example/subscription" }))
      .toBe("push_notifications");
  });

  it("accepts only known preference names", () => {
    expect(resolveUnsubscribePreference({ preference: "weekly_digest" })).toBe("weekly_digest");
    expect(resolveUnsubscribePreference({ preference: "unknown" })).toBeNull();
  });

  it("persists the selected preference for the authenticated user row", async () => {
    const update = vi.fn(async () => ({ error: null }));
    const eq = vi.fn(() => update());
    const maybeSingle = vi.fn(async () => ({ data: { id: "pref-1" }, error: null }));
    const selectEq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq: selectEq }));
    const table = { select, update: vi.fn(() => ({ eq })), insert: vi.fn() };
    const store = { from: vi.fn(() => table) };

    await persistNotificationUnsubscribe(
      store,
      "authenticated-user",
      "weekly_digest",
      () => "unused-id",
    );

    expect(store.from).toHaveBeenCalledWith("notification_preferences");
    expect(selectEq).toHaveBeenCalledWith("user_id", "authenticated-user");
    expect(table.update).toHaveBeenCalledWith(expect.objectContaining({ weekly_digest: false }));
    expect(eq).toHaveBeenCalledWith("user_id", "authenticated-user");
    expect(table.insert).not.toHaveBeenCalled();
  });

  it("creates a preference row when one does not exist", async () => {
    const insert = vi.fn(async () => ({ error: null }));
    const maybeSingle = vi.fn(async () => ({ data: null, error: null }));
    const store = {
      from: vi.fn(() => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({ maybeSingle })),
        })),
        update: vi.fn(),
        insert,
      })),
    };

    await persistNotificationUnsubscribe(store, "authenticated-user", "email_notifications", () => "pref-id");

    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      id: "pref-id",
      user_id: "authenticated-user",
      email_notifications: false,
    }));
  });

  it("skips renewal reminders when email notifications are disabled", () => {
    expect(shouldSendRenewalReminder({ email_notifications: false })).toBe(false);
    expect(shouldSendRenewalReminder({ email_notifications: true })).toBe(true);
    expect(shouldSendRenewalReminder(null)).toBe(true);
  });

  it("skips weekly digests when either email notifications or weekly digest is disabled", () => {
    expect(shouldSendWeeklyDigest({ email_notifications: false, weekly_digest: true })).toBe(false);
    expect(shouldSendWeeklyDigest({ email_notifications: true, weekly_digest: false })).toBe(false);
    expect(shouldSendWeeklyDigest({ email_notifications: true, weekly_digest: true })).toBe(true);
    expect(shouldSendWeeklyDigest(null)).toBe(true);
  });

  it("uses a signed token to show a confirmation page without unsubscribing on GET", async () => {
    const token = await createUnsubscribeToken("user-1", "weekly_digest", unsubscribeSecret);
    const { store, getRecord } = createPreferenceStore({
      id: "pref-1",
      user_id: "user-1",
      weekly_digest: true,
    });

    const response = await handleNotificationUnsubscribeRequest(
      new Request(`https://project.supabase.co/functions/v1/api/notifications/unsubscribe?token=${token}`),
      null,
      store,
      unsubscribeSecret,
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('name="confirm" value="unsubscribe"');
    expect(getRecord()?.weekly_digest).toBe(true);
  });

  it("a token disables only its signed preference and cannot enable another preference", async () => {
    const token = await createUnsubscribeToken("user-1", "weekly_digest", unsubscribeSecret);
    const { store, getRecord } = createPreferenceStore({
      id: "pref-1",
      user_id: "user-1",
      email_notifications: true,
      weekly_digest: true,
    });

    const response = await handleNotificationUnsubscribeRequest(
      new Request(`https://project.supabase.co/functions/v1/email-unsubscribe?token=${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click&preference=email_notifications&enabled=true",
      }),
      null,
      store,
      unsubscribeSecret,
    );

    expect(response.status).toBe(200);
    expect(getRecord()).toMatchObject({
      user_id: "user-1",
      email_notifications: true,
      weekly_digest: false,
    });
  });

  it("a token for user one cannot modify user two's preferences", async () => {
    const token = await createUnsubscribeToken("user-1", "email_notifications", unsubscribeSecret);
    const { store, getRecord } = createPreferenceStore({
      id: "pref-2",
      user_id: "user-2",
      email_notifications: true,
    });

    const response = await handleNotificationUnsubscribeRequest(
      new Request(`https://project.supabase.co/functions/v1/email-unsubscribe?token=${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }),
      null,
      store,
      unsubscribeSecret,
      () => "pref-1",
    );

    expect(response.status).toBe(200);
    expect(getRecord("user-2")).toMatchObject({ email_notifications: true });
    expect(getRecord("user-1")).toMatchObject({
      user_id: "user-1",
      email_notifications: false,
    });
  });

  it("rejects a modified unsubscribe token without changing preferences", async () => {
    const token = await createUnsubscribeToken("user-1", "email_notifications", unsubscribeSecret);
    const [payload, signature] = token.split(".");
    const invalidToken = `${payload}.${signature[0] === "a" ? "b" : "a"}${signature.slice(1)}`;
    const { store, getRecord } = createPreferenceStore();

    const response = await handleNotificationUnsubscribeRequest(
      new Request(`https://project.supabase.co/functions/v1/api/notifications/unsubscribe?token=${invalidToken}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }),
      null,
      store,
      unsubscribeSecret,
    );

    expect(response.status).toBe(401);
    expect(getRecord()).toBeNull();
  });

  it("rejects malformed tokens and tokens expired after 90 days", async () => {
    expect(await verifyUnsubscribeToken("not-a-token", unsubscribeSecret)).toBeNull();

    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
      const token = await createUnsubscribeToken("user-1", "weekly_digest", unsubscribeSecret);
      vi.setSystemTime(new Date("2026-04-02T00:00:00.000Z"));
      expect(await verifyUnsubscribeToken(token, unsubscribeSecret)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates HTTPS one-click headers and rejects weak signing secrets", async () => {
    const details = await createEmailUnsubscribeDetails({
      userId: "user-1",
      preference: "email_notifications",
      supabaseUrl: "https://project.supabase.co/",
      secret: unsubscribeSecret,
    });

    expect(details.headers).toEqual({
      "List-Unsubscribe": `<${details.url}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    expect(await verifyUnsubscribeToken(
      new URL(details.url).searchParams.get("token"),
      unsubscribeSecret,
    )).toEqual({ userId: "user-1", preference: "email_notifications" });
    await expect(createUnsubscribeToken("user-1", "email_notifications", "weak")).rejects.toThrow(
      "at least 32 bytes",
    );
  });
});
