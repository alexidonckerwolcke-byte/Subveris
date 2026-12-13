// Signed browser-extension sessions.
//
// The extension trades the website's short-lived Supabase access token for
// one of these. They are signed with a server secret instead of being kept in
// memory, so every Edge Function instance can verify them and they survive
// instance restarts. A session lasts EXTENSION_SESSION_TTL_MS and can be
// renewed with itself, but never beyond EXTENSION_SESSION_MAX_AGE_MS from the
// moment the user last signed in on the website; after that the extension
// needs a fresh website token again.

export const EXTENSION_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const EXTENSION_SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const TOKEN_PREFIX = "sxs1";

export type ExtensionSessionClaims = {
  userId: string;
  /** When this token stops working (ms since epoch). */
  expiresAt: number;
  /** When the user last proved their identity with a website token (ms since epoch). */
  signedInAt: number;
};

const encoder = new TextEncoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
    const binary = atob(base64);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

function signingKey(secret: string): Promise<CryptoKey> {
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey(
      "raw",
      encoder.encode(`subveris-extension-session:${secret}`),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
    keyCache.set(secret, key);
  }
  return key;
}

export function isExtensionSessionToken(token: string | null | undefined): boolean {
  return typeof token === "string" && token.startsWith(`${TOKEN_PREFIX}.`);
}

export async function createExtensionSessionToken(
  secret: string,
  userId: string,
  options: { now?: number; signedInAt?: number } = {},
): Promise<{ sessionToken: string; expiresAt: string; claims: ExtensionSessionClaims }> {
  const now = options.now ?? Date.now();
  const signedInAt = options.signedInAt ?? now;
  const expiresAt = Math.min(now + EXTENSION_SESSION_TTL_MS, signedInAt + EXTENSION_SESSION_MAX_AGE_MS);
  const claims: ExtensionSessionClaims = { userId, expiresAt, signedInAt };
  const payload = toBase64Url(encoder.encode(JSON.stringify({ u: userId, e: expiresAt, s: signedInAt })));
  const signed = `${TOKEN_PREFIX}.${payload}`;
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(secret), encoder.encode(signed)));
  return {
    sessionToken: `${signed}.${toBase64Url(signature)}`,
    expiresAt: new Date(expiresAt).toISOString(),
    claims,
  };
}

/** The session's claims, or null when the token is forged, malformed or expired. */
export async function verifyExtensionSessionToken(
  secret: string,
  token: string | null | undefined,
  now = Date.now(),
): Promise<ExtensionSessionClaims | null> {
  if (!secret || !isExtensionSessionToken(token)) return null;
  const parts = String(token).split(".");
  if (parts.length !== 3) return null;
  const [prefix, payload, signaturePart] = parts;
  const signature = fromBase64Url(signaturePart);
  if (!signature) return null;

  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      "HMAC",
      await signingKey(secret),
      signature,
      encoder.encode(`${prefix}.${payload}`),
    );
  } catch {
    return null;
  }
  if (!valid) return null;

  const payloadBytes = fromBase64Url(payload);
  if (!payloadBytes) return null;
  let data: { u?: unknown; e?: unknown; s?: unknown };
  try {
    data = JSON.parse(new TextDecoder().decode(payloadBytes));
  } catch {
    return null;
  }
  if (typeof data.u !== "string" || !data.u || typeof data.e !== "number" || typeof data.s !== "number") return null;
  if (now >= data.e || now >= data.s + EXTENSION_SESSION_MAX_AGE_MS) return null;
  return { userId: data.u, expiresAt: data.e, signedInAt: data.s };
}
