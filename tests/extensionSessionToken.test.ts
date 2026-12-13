import { describe, expect, it } from "vitest";
import {
  EXTENSION_SESSION_MAX_AGE_MS,
  EXTENSION_SESSION_TTL_MS,
  createExtensionSessionToken,
  isExtensionSessionToken,
  verifyExtensionSessionToken,
} from "../supabase/functions/api/extension-session.ts";

const SECRET = "test-secret";
const NOW = Date.UTC(2026, 11, 13, 12);
const DAY = 24 * 60 * 60 * 1000;

describe("extension session tokens", () => {
  it("can be verified by any instance that knows the secret", async () => {
    const { sessionToken, expiresAt } = await createExtensionSessionToken(SECRET, "user-1", { now: NOW });
    expect(isExtensionSessionToken(sessionToken)).toBe(true);
    expect(new Date(expiresAt).getTime()).toBe(NOW + EXTENSION_SESSION_TTL_MS);
    expect(await verifyExtensionSessionToken(SECRET, sessionToken, NOW + DAY)).toEqual({
      userId: "user-1",
      expiresAt: NOW + EXTENSION_SESSION_TTL_MS,
      signedInAt: NOW,
    });
  });

  it("rejects expired, forged and tampered tokens", async () => {
    const { sessionToken } = await createExtensionSessionToken(SECRET, "user-1", { now: NOW });
    expect(await verifyExtensionSessionToken(SECRET, sessionToken, NOW + EXTENSION_SESSION_TTL_MS)).toBeNull();
    expect(await verifyExtensionSessionToken("other-secret", sessionToken, NOW)).toBeNull();
    const [prefix, , signature] = sessionToken.split(".");
    const forgedPayload = Buffer.from(JSON.stringify({ u: "user-2", e: NOW + DAY, s: NOW })).toString("base64url");
    expect(await verifyExtensionSessionToken(SECRET, `${prefix}.${forgedPayload}.${signature}`, NOW)).toBeNull();
    expect(await verifyExtensionSessionToken(SECRET, "sxs1.bad", NOW)).toBeNull();
    expect(await verifyExtensionSessionToken(SECRET, "eyJhbGciOiJIUzI1NiJ9.e30.sig", NOW)).toBeNull();
    expect(await verifyExtensionSessionToken(SECRET, null, NOW)).toBeNull();
  });

  it("renewals keep the sign-in time and stop at the maximum age", async () => {
    const renewedAt = NOW + 28 * DAY;
    const renewed = await createExtensionSessionToken(SECRET, "user-1", { now: renewedAt, signedInAt: NOW });
    // Capped at 30 days after sign-in, not 7 days after the renewal.
    expect(new Date(renewed.expiresAt).getTime()).toBe(NOW + EXTENSION_SESSION_MAX_AGE_MS);
    expect(await verifyExtensionSessionToken(SECRET, renewed.sessionToken, NOW + 29 * DAY)).not.toBeNull();
    expect(await verifyExtensionSessionToken(SECRET, renewed.sessionToken, NOW + 30 * DAY)).toBeNull();
  });
});
