// Marketing email (Phase 3): unsubscribe tokens, Resend webhook signatures,
// message composition and sending through Resend. No Deno-only APIs, so vitest can run it.
// Rules: business outreach one message at a time; the newsletter only to users who
// turned on "Product news"; every message has an unsubscribe link and the sender's identity.

import type { FetchLike } from "./marketing-connections.ts";

export const MARKETING_UNSUBSCRIBE_TTL_SECONDS = 365 * 24 * 60 * 60;
export const RESEND_BATCH_SIZE = 100;

export interface MarketingEmailConfig {
  apiKey: string;
  /** "Name <address>" or an address. */
  from: string;
  /** Where replies to outreach go (the founder's inbox). Required for outreach. */
  replyTo: string | null;
  /** Postal address or registered business address shown in every footer. */
  senderAddress: string | null;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  replyTo?: string | null;
}

// ---------------------------------------------------------------------------
// Unsubscribe tokens: HMAC-SHA256 over {v, k: "mkt", e: email, exp}. The "k"
// claim keeps them apart from the account notification tokens.
// ---------------------------------------------------------------------------

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function utf8(value: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(value);
  const bytes = new Uint8Array(new ArrayBuffer(encoded.length));
  bytes.set(encoded);
  return bytes;
}

async function hmacKey(secret: string | Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const raw = typeof secret === "string" ? utf8(secret) : secret;
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export function unsubscribeSecretUsable(secret: string | null | undefined): boolean {
  return Boolean(secret) && new TextEncoder().encode(String(secret)).length >= 32;
}

export async function createMarketingUnsubscribeToken(email: string, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  if (!unsubscribeSecretUsable(secret)) throw new Error("UNSUBSCRIBE_TOKEN_SECRET must be at least 32 bytes.");
  const normalized = email.trim().toLowerCase();
  if (!normalized.includes("@")) throw new Error("Invalid email for unsubscribe token.");
  const payload = base64UrlEncode(utf8(JSON.stringify({ v: 1, k: "mkt", e: normalized, exp: nowSeconds + MARKETING_UNSUBSCRIBE_TTL_SECONDS })));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(payload)));
  return `${payload}.${base64UrlEncode(signature)}`;
}

export async function verifyMarketingUnsubscribeToken(token: unknown, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string | null> {
  if (typeof token !== "string" || token.length > 2048 || !unsubscribeSecretUsable(secret)) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), base64UrlDecode(signature), utf8(payload));
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload)));
    if (claims?.v !== 1 || claims.k !== "mkt" || typeof claims.e !== "string" || !claims.e.includes("@")) return null;
    if (!Number.isSafeInteger(claims.exp) || claims.exp <= nowSeconds) return null;
    return claims.e;
  } catch {
    return null;
  }
}

// Stop-marketing links in the admin's daily email: HMAC over {v, k: "stop", exp}.
// The link opens a confirm page; only its button stops anything, so mail
// scanners that open links cannot stop marketing by accident.
export const MARKETING_STOP_TTL_SECONDS = 45 * 24 * 60 * 60;

export async function createMarketingStopToken(secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  if (!unsubscribeSecretUsable(secret)) throw new Error("UNSUBSCRIBE_TOKEN_SECRET must be at least 32 bytes.");
  const payload = base64UrlEncode(utf8(JSON.stringify({ v: 1, k: "stop", exp: nowSeconds + MARKETING_STOP_TTL_SECONDS })));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(payload)));
  return `${payload}.${base64UrlEncode(signature)}`;
}

export async function verifyMarketingStopToken(token: unknown, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<boolean> {
  if (typeof token !== "string" || token.length > 1024 || !unsubscribeSecretUsable(secret)) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return false;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), base64UrlDecode(signature), utf8(payload));
    if (!valid) return false;
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload)));
    return claims?.v === 1 && claims.k === "stop" && Number.isSafeInteger(claims.exp) && claims.exp > nowSeconds;
  } catch {
    return false;
  }
}

/** A link to send or drop one creator email. It names the draft and a hash of its exact text, so an edited draft needs a new link. */
export const MARKETING_APPROVAL_TTL_SECONDS = 7 * 24 * 60 * 60;

export async function createApprovalToken(secret: string, actionId: string, contentHash: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<string> {
  if (!unsubscribeSecretUsable(secret)) throw new Error("UNSUBSCRIBE_TOKEN_SECRET must be at least 32 bytes.");
  const payload = base64UrlEncode(utf8(JSON.stringify({ v: 1, k: "approve", a: actionId, h: contentHash, exp: nowSeconds + MARKETING_APPROVAL_TTL_SECONDS })));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), utf8(payload)));
  return `${payload}.${base64UrlEncode(signature)}`;
}

export async function verifyApprovalToken(token: unknown, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<{ actionId: string; contentHash: string } | null> {
  if (typeof token !== "string" || token.length > 1024 || !unsubscribeSecretUsable(secret)) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), base64UrlDecode(signature), utf8(payload));
    if (!valid) return null;
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload)));
    if (claims?.v !== 1 || claims.k !== "approve" || !Number.isSafeInteger(claims.exp) || claims.exp <= nowSeconds) return null;
    if (typeof claims.a !== "string" || !/^[0-9a-f-]{36}$/i.test(claims.a) || typeof claims.h !== "string" || !/^[0-9a-f]{64}$/.test(claims.h)) return null;
    return { actionId: claims.a, contentHash: claims.h };
  } catch {
    return null;
  }
}

/** The exact email a link approves: recipient, subject line and text. */
export async function approvalContentHash(to: string, title: string, body: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(JSON.stringify([to.toLowerCase(), title, body]))));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function unsubscribeLinks(email: string, secret: string, appOrigin: string, apiBaseUrl: string) {
  const token = await createMarketingUnsubscribeToken(email, secret);
  const page = `${appOrigin.replace(/\/+$/, "")}/email/unsubscribe?token=${encodeURIComponent(token)}`;
  const oneClick = `${apiBaseUrl.replace(/\/+$/, "")}/marketing/unsubscribe?token=${encodeURIComponent(token)}`;
  return {
    page,
    headers: {
      "List-Unsubscribe": `<${oneClick}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  };
}

// ---------------------------------------------------------------------------
// Resend webhooks are signed with Svix: base64(HMAC-SHA256(secret, `${id}.${timestamp}.${body}`)).
// ---------------------------------------------------------------------------

export async function verifyResendWebhook(input: { body: string; id: string | null; timestamp: string | null; signature: string | null; secret: string; nowSeconds?: number }): Promise<boolean> {
  const { body, id, timestamp, signature, secret } = input;
  if (!id || !timestamp || !signature || !secret) return false;
  const seconds = Number(timestamp);
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(seconds) || Math.abs(now - seconds) > 300) return false;
  let keyBytes: Uint8Array<ArrayBuffer>;
  try {
    const raw = atob(secret.replace(/^whsec_/, ""));
    keyBytes = new Uint8Array(new ArrayBuffer(raw.length));
    for (let i = 0; i < raw.length; i++) keyBytes[i] = raw.charCodeAt(i);
  } catch {
    return false;
  }
  const expected = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(keyBytes), utf8(`${id}.${timestamp}.${body}`)));
  let expectedBase64 = "";
  for (const byte of expected) expectedBase64 += String.fromCharCode(byte);
  expectedBase64 = btoa(expectedBase64);
  // The header can carry several signatures: "v1,abc v1,def".
  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",");
    return version === "v1" && typeof value === "string" && constantTimeEqual(value, expectedBase64);
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Addresses to suppress from a Resend event, or none. Temporary bounces are not suppressed. */
export function suppressionFromResendEvent(event: any): { emails: string[]; reason: "bounced" | "complained" } | null {
  const type = event?.type;
  if (type !== "email.bounced" && type !== "email.complained") return null;
  if (type === "email.bounced") {
    const bounceType = String(event?.data?.bounce?.type ?? "").toLowerCase();
    if (bounceType === "transient" || bounceType === "temporary" || bounceType === "undetermined") return null;
  }
  const to = event?.data?.to;
  const list = (Array.isArray(to) ? to : [to]).filter((value: unknown): value is string => typeof value === "string" && value.includes("@"));
  const emails = Array.from(new Set(list.map((value) => extractAddress(value)).filter((value): value is string => Boolean(value))));
  return emails.length ? { emails, reason: type === "email.bounced" ? "bounced" : "complained" } : null;
}

export function extractAddress(value: string): string | null {
  const match = value.match(/<([^<>\s]+@[^<>\s]+)>/);
  const address = (match ? match[1] : value).trim().toLowerCase();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(address) ? address : null;
}

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] ?? character);
}

/** Drafts start with "Subject: ..." on the first line (the AI is asked for that). */
export function splitSubject(body: string, fallbackSubject: string): { subject: string; text: string } {
  const trimmed = body.replace(/\r\n/g, "\n").trim();
  // "Subject: x", "Subject line: x", "**Subject:** x", Dutch and French too.
  const match = trimmed.match(/^\s*\**\s*(?:subject(?:\s*line)?|onderwerp(?:regel)?|objet)\s*(?:\**\s*:|:\s*\**)\s*(.+)\n+([\s\S]*)$/i);
  const subject = (match ? match[1] : fallbackSubject).replace(/\*+/g, "").replace(/[\r\n]+/g, " ").trim().slice(0, 200);
  return { subject: subject || "Subveris", text: (match ? match[2] : trimmed).trim() };
}

function paragraphsToHtml(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((paragraph) => `<p style="margin:0 0 14px">${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

export function composeMarketingEmail(input: {
  /** reply: an answer in a conversation the recipient started or answered. */
  kind: "outreach" | "newsletter" | "reply";
  to: string;
  subject: string;
  text: string;
  unsubscribeUrl: string;
  unsubscribeHeaders: Record<string, string>;
  senderAddress: string;
  replyTo?: string | null;
  /** In-Reply-To and References, so the reply stays in the same thread. */
  extraHeaders?: Record<string, string>;
}): OutgoingEmail {
  const why = input.kind === "newsletter"
    ? "You get this email because you turned on product news in your Subveris settings."
    : input.kind === "reply"
      ? "This is a reply in our conversation. Reply 'stop' and you will not hear from us again."
      : "You got this one message because your address is listed publicly for business contact. Reply 'no thanks' and you will not hear from us again.";
  const footerText = `${why}\nUnsubscribe: ${input.unsubscribeUrl}\nSubveris, ${input.senderAddress}`;
  const html = [
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:15px;line-height:1.55;color:#1f2328;max-width:560px">`,
    paragraphsToHtml(input.text),
    `<hr style="border:none;border-top:1px solid #d0d7de;margin:24px 0 12px">`,
    `<p style="margin:0 0 6px;font-size:12px;color:#57606a">${escapeHtml(why)}</p>`,
    `<p style="margin:0 0 6px;font-size:12px;color:#57606a"><a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#57606a">Unsubscribe</a> · Subveris, ${escapeHtml(input.senderAddress)}</p>`,
    `</div>`,
  ].join("\n");
  return {
    to: input.to,
    subject: input.subject,
    html,
    text: `${input.text}\n\n--\n${footerText}`,
    headers: { ...input.unsubscribeHeaders, ...(input.extraHeaders ?? {}) },
    replyTo: input.replyTo ?? null,
  };
}

// ---------------------------------------------------------------------------
// Sending (Resend)
// ---------------------------------------------------------------------------

function resendPayload(config: MarketingEmailConfig, email: OutgoingEmail) {
  return {
    from: config.from,
    to: [email.to],
    subject: email.subject,
    html: email.html,
    text: email.text,
    headers: email.headers,
    ...(email.replyTo ? { reply_to: email.replyTo } : {}),
  };
}

async function resendError(response: Response): Promise<string> {
  let detail = "";
  try {
    const body = await response.json();
    detail = String(body?.message ?? body?.error ?? "").slice(0, 300);
  } catch {
    // no JSON body
  }
  const base = `Resend refused the email (HTTP ${response.status})${detail ? `: ${detail}` : ""}`;
  // The sender's domain must be verified for sending in Resend. A receiving
  // subdomain (for creator replies) is not enough.
  const domain = /The (\S+) domain is not verified/i.exec(detail)?.[1];
  if (domain) {
    return `${base} Fix: the sender address (Supabase secret MARKETING_EMAIL_FROM, or EMAIL_FROM) uses ${domain}, which Resend has not verified for sending. Set it to an address on a domain that shows "Verified" under Resend > Domains, for example Subveris <hello@subveris.com>. A domain only set up to receive replies (MARKETING_REPLY_TO) cannot send.`;
  }
  return base;
}

export async function sendOne(fetchImpl: FetchLike, config: MarketingEmailConfig, email: OutgoingEmail, idempotencyKey?: string): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  try {
    const response = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey.slice(0, 256) } : {}),
      },
      body: JSON.stringify(resendPayload(config, email)),
    });
    if (!response.ok) return { ok: false, error: await resendError(response) };
    const body = await response.json().catch(() => ({}));
    return { ok: true, id: typeof body?.id === "string" ? body.id : null };
  } catch (error) {
    return { ok: false, error: `Could not reach Resend: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500) };
  }
}

/** Sends up to 100 personal emails in one Resend batch call. Returns one result per email, in order. */
export async function sendBatch(fetchImpl: FetchLike, config: MarketingEmailConfig, emails: OutgoingEmail[]): Promise<Array<{ ok: true; id: string | null } | { ok: false; error: string }>> {
  if (!emails.length) return [];
  if (emails.length > RESEND_BATCH_SIZE) throw new Error(`A batch holds at most ${RESEND_BATCH_SIZE} emails.`);
  try {
    const response = await fetchImpl("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(emails.map((email) => resendPayload(config, email))),
    });
    if (!response.ok) {
      const error = await resendError(response);
      return emails.map(() => ({ ok: false as const, error }));
    }
    const body = await response.json().catch(() => ({}));
    const ids: unknown[] = Array.isArray(body?.data) ? body.data : [];
    return emails.map((_, index) => ({ ok: true as const, id: typeof (ids[index] as any)?.id === "string" ? (ids[index] as any).id : null }));
  } catch (error) {
    const message = `Could not reach Resend: ${error instanceof Error ? error.message : String(error)}`.slice(0, 500);
    return emails.map(() => ({ ok: false as const, error: message }));
  }
}
