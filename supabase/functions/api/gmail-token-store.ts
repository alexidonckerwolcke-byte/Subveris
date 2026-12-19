// Gmail OAuth tokens in public.users are stored encrypted (AES-GCM, same helper as the
// marketing tokens). Rows written before encryption hold the plain token; those are still
// read, and are re-encrypted the next time the token is refreshed or saved.
import { decryptToken, encryptToken } from "./marketing-crypto.ts";

const PREFIX = "gmailenc:";

export function isSealedGmailToken(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(PREFIX);
}

/** Encrypts a token for storage. Without a key the token is stored as before (plain). */
export async function sealGmailToken(value: string | null | undefined, keyBase64: string | null): Promise<string | null> {
  if (!value) return null;
  if (isSealedGmailToken(value)) return value;
  if (!keyBase64) return value;
  return `${PREFIX}${await encryptToken(value, keyBase64)}`;
}

/**
 * Returns the usable token. Plain (older) values are returned as they are.
 * An encrypted value that cannot be decrypted (no key, wrong key) returns null,
 * which the API treats as "Gmail reauthorization required".
 */
export async function openGmailToken(value: string | null | undefined, keyBase64: string | null): Promise<string | null> {
  if (!value) return null;
  if (!isSealedGmailToken(value)) return value;
  if (!keyBase64) return null;
  try {
    return await decryptToken(value.slice(PREFIX.length), keyBase64);
  } catch {
    return null;
  }
}
