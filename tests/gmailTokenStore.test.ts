import { describe, expect, it } from "vitest";
import { isSealedGmailToken, openGmailToken, sealGmailToken } from "../supabase/functions/api/gmail-token-store";

const key = Buffer.alloc(32, 7).toString("base64");
const otherKey = Buffer.alloc(32, 9).toString("base64");

describe("Gmail token storage", () => {
  it("encrypts tokens so the stored value never contains the token", async () => {
    const sealed = await sealGmailToken("1//refresh-token-value", key);
    expect(isSealedGmailToken(sealed)).toBe(true);
    expect(sealed).not.toContain("refresh-token-value");
    expect(await openGmailToken(sealed, key)).toBe("1//refresh-token-value");
  });

  it("uses a new random IV each time", async () => {
    expect(await sealGmailToken("same", key)).not.toBe(await sealGmailToken("same", key));
  });

  it("still reads plain tokens written before encryption", async () => {
    expect(await openGmailToken("ya29.legacy", key)).toBe("ya29.legacy");
    expect(await openGmailToken("ya29.legacy", null)).toBe("ya29.legacy");
  });

  it("never double-encrypts and keeps empty values empty", async () => {
    const sealed = await sealGmailToken("token", key);
    expect(await sealGmailToken(sealed, key)).toBe(sealed);
    expect(await sealGmailToken(null, key)).toBe(null);
    expect(await openGmailToken(null, key)).toBe(null);
  });

  it("asks for reauthorization instead of failing when the key is missing or wrong", async () => {
    const sealed = await sealGmailToken("token", key);
    expect(await openGmailToken(sealed, null)).toBe(null);
    expect(await openGmailToken(sealed, otherKey)).toBe(null);
  });

  it("stores the plain token when no key is configured, as before", async () => {
    expect(await sealGmailToken("token", null)).toBe("token");
  });
});
