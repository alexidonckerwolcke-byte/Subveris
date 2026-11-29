const EMAIL_UNSUBSCRIBE_PREFERENCES = new Set([
  "email_notifications",
  "weekly_digest",
]);
const TOKEN_LIFETIME_SECONDS = 90 * 24 * 60 * 60;

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64Url(value) {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")), (char) =>
    char.charCodeAt(0)
  );
}

async function getHmacKey(secret) {
  const secretBytes = new TextEncoder().encode(secret);
  if (secretBytes.length < 32) {
    throw new Error("UNSUBSCRIBE_TOKEN_SECRET must be at least 32 bytes.");
  }

  return crypto.subtle.importKey(
    "raw",
    secretBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function createUnsubscribeToken(
  userId,
  preference,
  secret,
  nowSeconds = Math.floor(Date.now() / 1000),
) {
  if (!userId || !EMAIL_UNSUBSCRIBE_PREFERENCES.has(preference)) {
    throw new Error("Invalid email unsubscribe token claims.");
  }

  const payload = encodeBase64Url(
    new TextEncoder().encode(JSON.stringify({
      v: 1,
      userId,
      preference,
      exp: nowSeconds + TOKEN_LIFETIME_SECONDS,
    })),
  );
  const key = await getHmacKey(secret);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(payload),
  );
  return `${payload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function verifyUnsubscribeToken(token, secret) {
  if (typeof token !== "string" || token.length > 2048) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;

  try {
    const key = await getHmacKey(secret);
    // Web Crypto verifies the HMAC without exposing a timing-sensitive byte comparison.
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      decodeBase64Url(signature),
      new TextEncoder().encode(payload),
    );
    if (!valid) return null;

    const claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
    if (
      claims?.v !== 1 ||
      typeof claims.userId !== "string" ||
      !claims.userId ||
      !EMAIL_UNSUBSCRIBE_PREFERENCES.has(claims.preference) ||
      !Number.isSafeInteger(claims.exp) ||
      claims.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return { userId: claims.userId, preference: claims.preference };
  } catch {
    return null;
  }
}

export async function createEmailUnsubscribeDetails({
  userId,
  preference,
  supabaseUrl,
  secret,
}) {
  const baseUrl = supabaseUrl?.trim().replace(/\/+$/, "");
  if (!baseUrl || new URL(baseUrl).protocol !== "https:") {
    throw new Error("SUPABASE_URL must be an HTTPS URL to create unsubscribe links.");
  }

  const endpoint = new URL(`${baseUrl}/functions/v1/email-unsubscribe`);
  endpoint.searchParams.set(
    "token",
    await createUnsubscribeToken(userId, preference, secret),
  );
  const url = endpoint.toString();
  return {
    url,
    headers: {
      "List-Unsubscribe": `<${url}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}
