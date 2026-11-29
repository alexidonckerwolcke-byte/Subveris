import { verifyUnsubscribeToken } from "../../../shared/unsubscribe-token.js";

export type NotificationPreferenceField =
  | "email_notifications"
  | "push_notifications"
  | "weekly_digest";

interface NotificationPreferencesStore {
  from(table: "notification_preferences"): {
    select(columns: string): {
      eq(column: string, value: string): {
        maybeSingle(): Promise<{ data: { id: string } | null; error: unknown }>;
      };
    };
    update(values: Record<string, unknown>): {
      eq(column: string, value: string): Promise<{ error: unknown }>;
    };
    insert(values: Record<string, unknown>): Promise<{ error: unknown }>;
  };
}

export function resolveUnsubscribePreference(body: unknown): NotificationPreferenceField | null {
  const preference = body && typeof body === "object"
    ? (body as Record<string, unknown>).preference
    : undefined;
  if (preference === undefined) return "push_notifications";

  if (
    preference === "email_notifications" ||
    preference === "push_notifications" ||
    preference === "weekly_digest"
  ) {
    return preference;
  }
  return null;
}

export function shouldSendRenewalReminder(
  preferences: { email_notifications?: boolean | null } | null | undefined,
): boolean {
  return preferences?.email_notifications !== false;
}

export function shouldSendWeeklyDigest(
  preferences: {
    email_notifications?: boolean | null;
    weekly_digest?: boolean | null;
  } | null | undefined,
): boolean {
  return preferences?.email_notifications !== false && preferences?.weekly_digest !== false;
}

export async function persistNotificationUnsubscribe(
  store: NotificationPreferencesStore,
  userId: string,
  preference: NotificationPreferenceField,
  createId: () => string = () => crypto.randomUUID(),
): Promise<void> {
  const table = store.from("notification_preferences");
  const { data: existing, error: lookupError } = await table
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();
  if (lookupError) throw lookupError;

  const values = {
    [preference]: false,
    updated_at: new Date().toISOString(),
  };
  const result = existing
    ? await table.update(values).eq("user_id", userId)
    : await table.insert({
        id: createId(),
        user_id: userId,
        ...values,
      });
  if (result.error) throw result.error;
}

function unsubscribeResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function handleNotificationUnsubscribeRequest(
  req: Request,
  authenticatedUserId: string | null,
  store: NotificationPreferencesStore,
  tokenSecret: string,
  createId?: () => string,
): Promise<Response> {
  const url = new URL(req.url);
  const token = url.searchParams.get("token");

  if (token) {
    const claims = await verifyUnsubscribeToken(token, tokenSecret);
    if (!claims) return unsubscribeResponse("<h1>Invalid or expired unsubscribe link.</h1>", 401);

    if (req.method === "GET") {
      const action = `${url.pathname}?token=${encodeURIComponent(token)}`;
      return unsubscribeResponse(
        `<!doctype html><html lang="en"><meta charset="utf-8"><title>Email preferences</title><body><main><h1>Unsubscribe from email</h1><p>Confirm to stop these Subveris emails.</p><form method="post" action="${action}"><button type="submit" name="confirm" value="unsubscribe">Unsubscribe</button></form></main></body></html>`,
      );
    }

    if (req.method !== "POST") {
      return unsubscribeResponse("<h1>Method not allowed.</h1>", 405);
    }

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return unsubscribeResponse("<h1>Invalid unsubscribe request.</h1>", 400);
    }

    const isOneClickRequest = form.get("List-Unsubscribe") === "One-Click";
    const isBrowserConfirmation = form.get("confirm") === "unsubscribe";
    if (!isOneClickRequest && !isBrowserConfirmation) {
      return unsubscribeResponse("<h1>Invalid unsubscribe request.</h1>", 400);
    }

    await persistNotificationUnsubscribe(
      store,
      claims.userId,
      claims.preference,
      createId,
    );
    return unsubscribeResponse("<h1>You have been unsubscribed.</h1>");
  }

  if (req.method !== "POST" || !authenticatedUserId) {
    return unsubscribeResponse("<h1>Unauthorized.</h1>", 401);
  }

  const body = await req.json();
  const preference = resolveUnsubscribePreference(body);
  if (!preference) return unsubscribeResponse("<h1>Invalid notification preference.</h1>", 400);

  await persistNotificationUnsubscribe(store, authenticatedUserId, preference, createId);
  return new Response(JSON.stringify({ success: true, preference }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
