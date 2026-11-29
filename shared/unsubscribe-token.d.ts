export type EmailUnsubscribePreference = "email_notifications" | "weekly_digest";

export interface EmailUnsubscribeDetails {
  url: string;
  headers: {
    "List-Unsubscribe": string;
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click";
  };
}

export function createUnsubscribeToken(
  userId: string,
  preference: EmailUnsubscribePreference,
  secret: string,
  nowSeconds?: number,
): Promise<string>;

export function verifyUnsubscribeToken(
  token: unknown,
  secret: string,
): Promise<{ userId: string; preference: EmailUnsubscribePreference } | null>;

export function createEmailUnsubscribeDetails(options: {
  userId: string;
  preference: EmailUnsubscribePreference;
  supabaseUrl: string | undefined;
  secret: string;
}): Promise<EmailUnsubscribeDetails>;
