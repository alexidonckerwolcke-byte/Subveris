// AES-GCM encryption for OAuth tokens stored in marketing_integrations.
// Kept free of Deno-only APIs so it can be unit tested with vitest.


function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary);
}

async function importTokenKey(keyBase64: string): Promise<CryptoKey> {
  const raw = base64ToBytes(keyBase64.trim());
  if (raw.length !== 32) throw new Error("MARKETING_TOKEN_KEY must be 32 bytes in base64 (openssl rand -base64 32)");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encryptToken(plain: string, keyBase64: string): Promise<string> {
  const key = await importTokenKey(keyBase64);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain)));
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(cipher)}`;
}

export async function decryptToken(value: string, keyBase64: string): Promise<string> {
  const [version, ivPart, cipherPart] = value.split(":");
  if (version !== "v1" || !ivPart || !cipherPart) throw new Error("Unknown token format");
  const key = await importTokenKey(keyBase64);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(ivPart) }, key, base64ToBytes(cipherPart));
  return new TextDecoder().decode(plain);
}

