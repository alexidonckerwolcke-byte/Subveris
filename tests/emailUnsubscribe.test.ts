import { afterEach, describe, expect, it, vi } from "vitest";
import { createEmailUnsubscribeHandler } from "../supabase/functions/email-unsubscribe/handler.ts";
import { createEmailUnsubscribeDetails } from "../shared/unsubscribe-token.js";
import { verifyUnsubscribeToken } from "../shared/unsubscribe-token.js";

describe("weekly digest unsubscribe email", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("sends a confirmation link and RFC 8058 headers through SendGrid", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SENDGRID_API_KEY", "sendgrid-test-key");
    vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("UNSUBSCRIBE_TOKEN_SECRET", "test-secret-with-at-least-thirty-two-bytes");
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();

    const { emailService } = await import("../server/email.js");
    const result = await emailService.sendWeeklyDigest("user-42", "user@example.com", (unsubscribeUrl: string) => ({
      subject: "Your digest",
      html: `<a href="${unsubscribeUrl}">Unsubscribe from the weekly digest</a>`,
      text: `Unsubscribe from the weekly digest: ${unsubscribeUrl}`,
    }));

    expect(result).toEqual({ success: true });
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    const headers = payload.personalizations[0].headers;
    expect(headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(headers["List-Unsubscribe"]).toMatch(/^<https:\/\/project\.supabase\.co\/functions\/v1\/email-unsubscribe\?token=/);
    expect(payload.content.map((part: any) => part.type)).toEqual(["text/plain", "text/html"]);
    expect(payload.content[1].value).toContain("Unsubscribe from the weekly digest");
    expect(payload.from).toEqual({ email: "noreply@subveris.com", name: "Subveris" });

    const unsubscribeUrl = headers["List-Unsubscribe"].slice(1, -1);
    const token = new URL(unsubscribeUrl).searchParams.get("token");
    await expect(verifyUnsubscribeToken(
      token,
      "test-secret-with-at-least-thirty-two-bytes",
    )).resolves.toEqual({ userId: "user-42", preference: "weekly_digest" });
  });

  it.each([
    ["undefined", undefined],
    ["empty", ""],
    ["short", "short-secret"],
  ])("does not generate links or send a digest with an %s signing secret", async (_label, secret) => {
    const fetchMock = vi.fn();
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("SENDGRID_API_KEY", "sendgrid-test-key");
    vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("UNSUBSCRIBE_TOKEN_SECRET", secret);
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();

    await expect(createEmailUnsubscribeDetails({
      userId: "user-42",
      preference: "weekly_digest",
      supabaseUrl: "https://project.supabase.co",
      secret,
    })).rejects.toThrow("at least 32 bytes");

    const { emailService } = await import("../server/email.js");
    const result = await emailService.sendWeeklyDigest("user-42", "user@example.com", (unsubscribeUrl: string) => ({
      subject: "Your digest",
      html: `<a href="${unsubscribeUrl}">Unsubscribe from the weekly digest</a>`,
      text: `Unsubscribe from the weekly digest: ${unsubscribeUrl}`,
    }));

    expect(result.success).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["undefined", undefined],
    ["empty", ""],
    ["short", "short-secret"],
  ])("returns generic 500 when the endpoint signing secret is %s", async (_label, secret) => {
    const env: Record<string, string> = {
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role",
    };
    if (secret !== undefined) env.UNSUBSCRIBE_TOKEN_SECRET = secret;
    const createClient = vi.fn();
    const handler = createEmailUnsubscribeHandler({
      getEnv: (name) => env[name],
      createClient,
    });

    const response = await handler(
      new Request("https://project.supabase.co/functions/v1/email-unsubscribe?token=invalid"),
    );

    expect(response.status).toBe(500);
    expect(await response.text()).toBe("<h1>Unsubscribe is temporarily unavailable.</h1>");
    expect(createClient).not.toHaveBeenCalled();
  });

  it("returns generic failures without revealing user lookup details", async () => {
    const env = {
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role",
      UNSUBSCRIBE_TOKEN_SECRET: "test-secret-with-at-least-thirty-two-bytes",
    };
    const createClient = vi.fn(() => {
      throw new Error("specific database failure");
    });
    const handler = createEmailUnsubscribeHandler({
      getEnv: (name) => env[name],
      createClient,
    });
    const token = await (await import("../shared/unsubscribe-token.js")).createUnsubscribeToken(
      "user-does-not-exist",
      "weekly_digest",
      env.UNSUBSCRIBE_TOKEN_SECRET,
    );
    const response = await handler(
      new Request(`https://project.supabase.co/functions/v1/email-unsubscribe?token=${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "List-Unsubscribe=One-Click",
      }),
    );

    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).toBe("<h1>Failed to update email preference.</h1>");
    expect(body).not.toContain("specific database failure");
  });

  it("rate limits requests per client IP", async () => {
    const env = {
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role",
      UNSUBSCRIBE_TOKEN_SECRET: "test-secret-with-at-least-thirty-two-bytes",
    };
    const handler = createEmailUnsubscribeHandler({
      getEnv: (name) => env[name],
      createClient: vi.fn(),
      now: vi.fn(() => 1_000),
      limit: 1,
    });
    const request = () => new Request(
      "https://project.supabase.co/functions/v1/email-unsubscribe?token=invalid",
      { headers: { "cf-connecting-ip": "203.0.113.12" } },
    );

    expect(await handler(request()).then((response) => response.status)).toBe(401);
    expect(await handler(request()).then((response) => response.status)).toBe(429);
  });

  it("does not grant wildcard cross-origin access to the unsubscribe capability endpoint", async () => {
    const env = {
      SUPABASE_URL: "https://project.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "service-role",
      UNSUBSCRIBE_TOKEN_SECRET: "test-secret-with-at-least-thirty-two-bytes",
    };
    const handler = createEmailUnsubscribeHandler({
      getEnv: (name) => env[name],
      createClient: vi.fn(),
    });

    const response = await handler(
      new Request("https://project.supabase.co/functions/v1/email-unsubscribe", {
        method: "OPTIONS",
        headers: { Origin: "https://attacker.invalid" },
      }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});
