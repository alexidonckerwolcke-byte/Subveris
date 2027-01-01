// Marketing platform, Phase 2: OAuth connections and the platform API calls.
// Only official APIs: Google (Search Console, GA4, YouTube Data), LinkedIn
// (Share on LinkedIn), Facebook Pages (Graph API, posts and Reels), Instagram
// (Graph API content publishing, Reels), X (API v2), TikTok (Content Posting
// API, photo posts and videos sent to the inbox), YouTube uploads and Bing Webmaster. Tokens are stored encrypted
// (AES-GCM, MARKETING_TOKEN_KEY) and never leave the server.
// Kept free of Deno-only APIs so it can be unit tested with vitest.

import { type InstagramReel, isoSeconds, type ViralVideo } from "./marketing-viral.ts";
import { findBusinessEmail } from "./marketing-creators.ts";
import { decryptToken, encryptToken } from "./marketing-crypto.ts";

export type OAuthProvider = "google" | "linkedin" | "facebook" | "instagram" | "x" | "tiktok";
export const OAUTH_PROVIDER_IDS: readonly OAuthProvider[] = ["google", "linkedin", "facebook", "instagram", "x", "tiktok"];
export function isOAuthProvider(value: unknown): value is OAuthProvider {
  return typeof value === "string" && (OAUTH_PROVIDER_IDS as readonly string[]).includes(value);
}
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface OAuthClient {
  clientId: string;
  clientSecret: string;
}

export interface ConnectionContext {
  db: any;
  userId: string | null;
  fetch: FetchLike;
  tokenKey: string | null;
  oauthClients: Partial<Record<OAuthProvider, OAuthClient>>;
  appOrigin: string;
  now: () => Date;
  /** Graph API version, e.g. "v26.0" (FACEBOOK_GRAPH_VERSION). */
  facebookGraphVersion?: string;
  /** Facebook Login for Business configuration id (FACEBOOK_LOGIN_CONFIG_ID); replaces the scope list when set. */
  facebookConfigId?: string | null;
  /** Page to post to when the account manages several (FACEBOOK_PAGE_ID). */
  facebookPageId?: string | null;
  /** Facebook Login for Business configuration with the Instagram permissions (FACEBOOK_INSTAGRAM_CONFIG_ID). */
  instagramConfigId?: string | null;
  /** Waits between checks of an Instagram video that is still processing (tests pass 0). */
  pollDelayMs?: number;
}

/** Instagram is still processing an uploaded video: publishing finishes on a later run. */
export class PublishPending extends Error {
  constructor(message: string, public metadata: Record<string, unknown>) {
    super(message);
  }
}

export const PROVIDER_LABELS: Record<OAuthProvider, string> = { google: "Google", linkedin: "LinkedIn", facebook: "Facebook", instagram: "Instagram", x: "X", tiktok: "TikTok" };
export const FACEBOOK_GRAPH_VERSION = "v26.0";
/**
 * business_management: a Page owned by a business portfolio is often missing
 * from /me/accounts without it; the Page lookup then reads the portfolio's Pages.
 */
export const FACEBOOK_SCOPES = ["pages_show_list", "pages_read_engagement", "pages_manage_posts", "business_management"];
/** Instagram API with Facebook Login: the Instagram professional account linked to a Facebook Page. */
/** instagram_manage_insights is needed for Business Discovery (looking up other professional accounts by name). */
export const INSTAGRAM_SCOPES = ["instagram_basic", "instagram_content_publish", "instagram_manage_insights", "pages_show_list", "pages_read_engagement", "business_management"];
/** Permissions only one of the two Meta connections uses: disconnecting one keeps the other working. */
const META_OWN_PERMISSIONS: Record<"facebook" | "instagram", string[]> = { facebook: ["pages_manage_posts"], instagram: ["instagram_content_publish", "instagram_basic", "instagram_manage_insights"] };
/** Videos the server downloads to upload them (TikTok, YouTube). Reels are far smaller. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const X_SCOPES = ["tweet.read", "tweet.write", "users.read", "offline.access"];
export const TIKTOK_SCOPES = ["user.info.basic", "video.upload"];
export const X_MAX_POST_LENGTH = 280;
export const FACEBOOK_MAX_POST_LENGTH = 5000;
export const TIKTOK_TITLE_MAX = 90;
export const TIKTOK_DESCRIPTION_MAX = 4000;
export const TIKTOK_MAX_PHOTOS = 35;

function graphVersion(ctx: ConnectionContext): string {
  const version = ctx.facebookGraphVersion?.trim();
  return version && /^v\d{1,3}\.\d$/.test(version) ? version : FACEBOOK_GRAPH_VERSION;
}

function graphUrl(ctx: ConnectionContext, path: string): string {
  return `https://graph.facebook.com/${graphVersion(ctx)}/${path.replace(/^\//, "")}`;
}

export const GOOGLE_SCOPES = {
  searchConsole: "https://www.googleapis.com/auth/webmasters.readonly",
  analytics: "https://www.googleapis.com/auth/analytics.readonly",
  youtube: "https://www.googleapis.com/auth/youtube.readonly",
  youtubeUpload: "https://www.googleapis.com/auth/youtube.upload",
} as const;

export const OAUTH_PROVIDERS: Record<OAuthProvider, {
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  scopes: string[];
  pkce: boolean;
  extraParams: Record<string, string>;
  /** TikTok calls the client id "client_key" and separates scopes with commas. */
  clientIdParam?: string;
  scopeSeparator?: string;
  /** X: confidential clients authenticate at the token endpoints with HTTP Basic. */
  basicAuth?: boolean;
}> = {
  google: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    revokeUrl: "https://oauth2.googleapis.com/revoke",
    scopes: ["openid", "email", GOOGLE_SCOPES.searchConsole, GOOGLE_SCOPES.analytics, GOOGLE_SCOPES.youtube, GOOGLE_SCOPES.youtubeUpload],
    pkce: true,
    // offline + consent: Google only returns a refresh token this way.
    extraParams: { access_type: "offline", prompt: "consent", include_granted_scopes: "true" },
  },
  linkedin: {
    authorizeUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    revokeUrl: "https://www.linkedin.com/oauth/v2/revoke",
    // "Sign In with LinkedIn using OpenID Connect" + "Share on LinkedIn" (both self-serve products).
    scopes: ["openid", "profile", "w_member_social"],
    pkce: false,
    extraParams: {},
  },
  facebook: {
    // The version is filled in from the context (graphVersion); these are the v26.0 defaults.
    authorizeUrl: `https://www.facebook.com/${FACEBOOK_GRAPH_VERSION}/dialog/oauth`,
    tokenUrl: `https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}/oauth/access_token`,
    revokeUrl: `https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}/me/permissions`,
    scopes: FACEBOOK_SCOPES,
    pkce: false,
    extraParams: {},
    scopeSeparator: ",",
  },
  instagram: {
    // Same Meta app and sign-in dialog as Facebook, with the Instagram permissions.
    authorizeUrl: `https://www.facebook.com/${FACEBOOK_GRAPH_VERSION}/dialog/oauth`,
    tokenUrl: `https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}/oauth/access_token`,
    revokeUrl: `https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}/me/permissions`,
    scopes: INSTAGRAM_SCOPES,
    pkce: false,
    extraParams: {},
    scopeSeparator: ",",
  },
  x: {
    authorizeUrl: "https://x.com/i/oauth2/authorize",
    tokenUrl: "https://api.x.com/2/oauth2/token",
    revokeUrl: "https://api.x.com/2/oauth2/revoke",
    scopes: X_SCOPES,
    pkce: true,
    extraParams: {},
    basicAuth: true,
  },
  tiktok: {
    authorizeUrl: "https://www.tiktok.com/v2/auth/authorize/",
    tokenUrl: "https://open.tiktokapis.com/v2/oauth/token/",
    revokeUrl: "https://open.tiktokapis.com/v2/oauth/revoke/",
    // video.upload sends posts to the TikTok inbox; the account owner finishes and posts them in the app.
    scopes: TIKTOK_SCOPES,
    // PKCE is only for TikTok's desktop and mobile clients; web apps keep the secret on the server.
    pkce: false,
    extraParams: {},
    clientIdParam: "client_key",
    scopeSeparator: ",",
  },
};

const SETUP_SECRETS: Record<OAuthProvider, string> = {
  google: "GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET (or GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, as for the Gmail import)",
  linkedin: "LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET",
  facebook: "FACEBOOK_APP_ID and FACEBOOK_APP_SECRET",
  instagram: "FACEBOOK_APP_ID and FACEBOOK_APP_SECRET (Instagram uses the Facebook app)",
  x: "X_CLIENT_ID and X_CLIENT_SECRET",
  tiktok: "TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET",
};

function basicAuth(client: OAuthClient): string {
  return `Basic ${btoa(`${client.clientId}:${client.clientSecret}`)}`;
}

export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
export const LINKEDIN_MAX_POST_LENGTH = 3000;

export class ConnectionError extends Error {
  constructor(message: string, public status = 502, public expired = false) {
    super(message);
  }
}

export function oauthRedirectUri(appOrigin: string): string {
  return `${appOrigin.replace(/\/$/, "")}/marketing/oauth/callback`;
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => (binary += String.fromCharCode(byte)));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

export function decodeJwtPayload(token: unknown): Record<string, unknown> | null {
  if (typeof token !== "string") return null;
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const padded = part.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((part.length + 3) % 4);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))));
  } catch {
    return null;
  }
}

export function missingConnectionSetup(ctx: ConnectionContext, provider: OAuthProvider): string | null {
  if (!ctx.tokenKey) return "Set the MARKETING_TOKEN_KEY secret first (openssl rand -base64 32).";
  const client = ctx.oauthClients[provider];
  if (!client?.clientId || !client?.clientSecret) {
    return `Set ${SETUP_SECRETS[provider]} first.`;
  }
  return null;
}

/** Step 1: make the platform's consent URL and remember the state for 10 minutes. */
export async function startOAuth(ctx: ConnectionContext, provider: OAuthProvider): Promise<string> {
  const setup = missingConnectionSetup(ctx, provider);
  if (setup) throw new ConnectionError(setup, 503);
  const config = OAUTH_PROVIDERS[provider];
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const verifier = config.pkce ? base64Url(crypto.getRandomValues(new Uint8Array(48))) : null;
  const now = ctx.now();
  await ctx.db.from("marketing_oauth_states").delete().lt("expires_at", now.toISOString());
  const { error } = await ctx.db.from("marketing_oauth_states").insert({
    state_hash: await sha256Hex(state),
    provider,
    user_id: ctx.userId,
    code_verifier: verifier,
    expires_at: new Date(now.getTime() + OAUTH_STATE_TTL_MS).toISOString(),
  });
  if (error) throw error;
  const params = new URLSearchParams({
    response_type: "code",
    [config.clientIdParam ?? "client_id"]: ctx.oauthClients[provider]!.clientId,
    redirect_uri: oauthRedirectUri(ctx.appOrigin),
    scope: config.scopes.join(config.scopeSeparator ?? " "),
    state,
    ...config.extraParams,
  });
  const metaConfigId = provider === "facebook" ? ctx.facebookConfigId : provider === "instagram" ? ctx.instagramConfigId : null;
  if (metaConfigId) {
    // Facebook Login for Business: the configuration holds the permissions.
    params.delete("scope");
    params.set("config_id", metaConfigId);
  }
  if (provider === "facebook" || provider === "instagram") return `https://www.facebook.com/${graphVersion(ctx)}/dialog/oauth?${params}`;
  if (verifier) {
    params.set("code_challenge", await pkceChallenge(verifier));
    params.set("code_challenge_method", "S256");
  }
  return `${config.authorizeUrl}?${params}`;
}

async function readJson(response: Response): Promise<any> {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return { raw: text.slice(0, 300) };
  }
}

function platformError(body: any, fallback: string): string {
  const message = body?.error_description || body?.error?.message || body?.detail || body?.errors?.[0]?.message || body?.message || body?.title || (typeof body?.error === "string" ? body.error : null);
  return String(message || fallback).slice(0, 300);
}

interface ConnectedAccount {
  accountId: string | null;
  accountLabel: string | null;
  scopes: string[];
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number | null;
  metadata?: Record<string, unknown>;
}

async function postForm(ctx: ConnectionContext, url: string, form: Record<string, string>, client?: OAuthClient): Promise<{ response: Response; body: any }> {
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  if (client) headers.Authorization = basicAuth(client);
  const response = await ctx.fetch(url, { method: "POST", headers, body: new URLSearchParams(form).toString() });
  return { response, body: await readJson(response) };
}

/** Exchanges the code for tokens at the platform's token endpoint. */
async function exchangeCode(ctx: ConnectionContext, provider: OAuthProvider, client: OAuthClient, code: string, verifier: string | null): Promise<{ response: Response; body: any }> {
  const redirectUri = oauthRedirectUri(ctx.appOrigin);
  if (provider === "facebook" || provider === "instagram") {
    const query = new URLSearchParams({ client_id: client.clientId, client_secret: client.clientSecret, redirect_uri: redirectUri, code });
    const response = await ctx.fetch(`${graphUrl(ctx, "oauth/access_token")}?${query}`, { headers: { Accept: "application/json" } });
    return { response, body: await readJson(response) };
  }
  const config = OAUTH_PROVIDERS[provider];
  const form: Record<string, string> = { grant_type: "authorization_code", code, redirect_uri: redirectUri };
  if (provider === "tiktok") {
    form.client_key = client.clientId;
    form.client_secret = client.clientSecret;
  } else if (config.basicAuth) {
    form.client_id = client.clientId;
  } else {
    form.client_id = client.clientId;
    form.client_secret = client.clientSecret;
  }
  if (verifier) form.code_verifier = verifier;
  return postForm(ctx, config.tokenUrl, form, config.basicAuth ? client : undefined);
}

function scopeList(value: unknown, fallback: string[]): string[] {
  return typeof value === "string" ? value.split(/[\s,]+/).filter(Boolean) : fallback;
}

/** Facebook: long-lived user token, the granted permissions and the Pages the account can post to. */
async function metaUserToken(ctx: ConnectionContext, client: OAuthClient, shortToken: string): Promise<{ userToken: string; scopes: string[] }> {
  const exchange = new URLSearchParams({ grant_type: "fb_exchange_token", client_id: client.clientId, client_secret: client.clientSecret, fb_exchange_token: shortToken });
  const longResponse = await ctx.fetch(`${graphUrl(ctx, "oauth/access_token")}?${exchange}`, { headers: { Accept: "application/json" } });
  const longBody = await readJson(longResponse);
  if (!longResponse.ok || typeof longBody.access_token !== "string") throw new ConnectionError(`Facebook did not give a long-lived token: ${platformError(longBody, `HTTP ${longResponse.status}`)}`, 502);
  const userToken = longBody.access_token as string;
  const permissionsResponse = await ctx.fetch(`${graphUrl(ctx, "me/permissions")}?${new URLSearchParams({ access_token: userToken })}`, { headers: { Accept: "application/json" } });
  const permissions = await readJson(permissionsResponse);
  const scopes = Array.isArray(permissions?.data) ? permissions.data.filter((item: any) => item?.status === "granted").map((item: any) => String(item.permission)) : [];
  return { userToken, scopes };
}

/** At most this many business portfolios are read when /me/accounts has no usable Page. */
const META_MAX_BUSINESSES = 10;

/**
 * The Pages the person can use: /me/accounts first. A Page owned by a business
 * portfolio is often missing there, so with business_management the portfolio's
 * own and client Pages are read too. Duplicates are dropped; order is kept.
 */
async function metaPages(ctx: ConnectionContext, userToken: string, scopes: string[], fields: string, usable: (page: any) => boolean): Promise<any[]> {
  const get = async (path: string, extra: Record<string, string>) => {
    const response = await ctx.fetch(`${graphUrl(ctx, path)}?${new URLSearchParams({ ...extra, limit: "100", access_token: userToken })}`, { headers: { Accept: "application/json" } });
    return { response, body: await readJson(response) };
  };
  const mine = await get("me/accounts", { fields });
  if (!mine.response.ok) throw new ConnectionError(`Facebook did not list your Pages: ${platformError(mine.body, `HTTP ${mine.response.status}`)}`, 502);
  const found: any[] = (Array.isArray(mine.body?.data) ? mine.body.data : []).filter(usable);
  if (found.length || !scopes.includes("business_management")) return found;

  const businesses = await get("me/businesses", { fields: "id" });
  if (!businesses.response.ok) return found;
  const ids = (Array.isArray(businesses.body?.data) ? businesses.body.data : [])
    .map((item: any) => item?.id).filter((id: unknown): id is string => typeof id === "string" && /^\d+$/.test(id)).slice(0, META_MAX_BUSINESSES);
  // The Page token is only returned to someone with a task on the Page; "tasks"
  // is not a field of a portfolio's Page list, so it is not asked for there.
  const pageFields = fields.split(",").filter((field) => field !== "tasks").join(",");
  const seen = new Set<string>();
  for (const id of ids) {
    for (const edge of ["owned_pages", "client_pages"]) {
      const list = await get(`${id}/${edge}`, { fields: pageFields });
      if (!list.response.ok) continue;
      for (const page of Array.isArray(list.body?.data) ? list.body.data : []) {
        if (usable(page) && !seen.has(page.id)) {
          seen.add(page.id);
          found.push(page);
        }
      }
    }
  }
  return found;
}

function noPageMessage(scopes: string[], start: string): string {
  const portfolio = scopes.includes("business_management")
    ? ""
    : " If the Page belongs to a business portfolio, also allow access to your business (business_management) when Facebook asks.";
  return `${start} Connect again, choose "Edit access" (Toegang bewerken) in the Facebook window and tick your Page.${portfolio} You need a role on the Page that can create content.`;
}

async function facebookAccount(ctx: ConnectionContext, client: OAuthClient, shortToken: string, previous: any): Promise<ConnectedAccount> {
  const { userToken, scopes } = await metaUserToken(ctx, client, shortToken);
  if (!scopes.includes("pages_manage_posts")) {
    throw new ConnectionError("Facebook did not grant permission to post to your Pages (pages_manage_posts). Connect again and allow it for your Page.", 400);
  }

  const canPost = (page: any) => typeof page?.id === "string" && typeof page?.access_token === "string" && (!Array.isArray(page.tasks) || page.tasks.includes("CREATE_CONTENT"));
  const pages = await metaPages(ctx, userToken, scopes, "id,name,access_token,tasks", canPost);
  if (!pages.length) throw new ConnectionError(noPageMessage(scopes, "No Facebook Page found that this account can post to."), 400);
  const wanted = [ctx.facebookPageId, previous?.metadata?.pageId].find((id) => id && pages.some((page: any) => page.id === id));
  const page = pages.find((item: any) => item.id === wanted) ?? pages[0];
  return {
    accountId: page.id,
    accountLabel: typeof page.name === "string" ? page.name.slice(0, 200) : null,
    scopes,
    // A Page token made from a long-lived user token does not expire.
    accessToken: page.access_token,
    // Kept to switch Pages and to revoke the permissions on disconnect.
    refreshToken: userToken,
    expiresIn: null,
    metadata: { ...(previous?.metadata ?? {}), pageId: page.id, pages: pages.map((item: any) => ({ id: item.id, name: typeof item.name === "string" ? item.name.slice(0, 200) : item.id })).slice(0, 50) },
  };
}

/** Instagram: the professional account linked to one of the Facebook Pages the person manages. */
async function instagramAccount(ctx: ConnectionContext, client: OAuthClient, shortToken: string, previous: any): Promise<ConnectedAccount> {
  const { userToken, scopes } = await metaUserToken(ctx, client, shortToken);
  if (!scopes.includes("instagram_content_publish")) {
    throw new ConnectionError("Instagram did not grant permission to publish (instagram_content_publish). Connect again and allow it.", 400);
  }
  const hasInstagram = (page: any) => typeof page?.id === "string" && typeof page?.access_token === "string" && typeof page?.instagram_business_account?.id === "string";
  const pages = await metaPages(ctx, userToken, scopes, "id,name,access_token,instagram_business_account{id,username}", hasInstagram);
  if (!pages.length) {
    throw new ConnectionError("No Instagram professional account was found. In the Instagram app, switch to a business or creator account and link it to your Facebook Page, then connect again and pick that Page.", 400);
  }
  const wanted = [ctx.facebookPageId, previous?.metadata?.pageId].find((id) => id && pages.some((page: any) => page.id === id));
  const page = pages.find((item: any) => item.id === wanted) ?? pages[0];
  const username = typeof page.instagram_business_account.username === "string" ? page.instagram_business_account.username.slice(0, 100) : null;
  return {
    accountId: page.instagram_business_account.id,
    accountLabel: username ? `@${username}` : typeof page.name === "string" ? page.name.slice(0, 200) : null,
    scopes,
    // The Page token reaches the linked Instagram account and does not expire.
    accessToken: page.access_token,
    refreshToken: userToken,
    expiresIn: null,
    metadata: { pageId: page.id, username },
  };
}

async function xAccount(ctx: ConnectionContext, tokens: any): Promise<ConnectedAccount> {
  const response = await ctx.fetch("https://api.x.com/2/users/me", { headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: "application/json" } });
  const body = await readJson(response);
  const user = body?.data;
  if (!response.ok || typeof user?.id !== "string") throw new ConnectionError(`X did not return your account: ${platformError(body, `HTTP ${response.status}`)}`, 502);
  const username = typeof user.username === "string" ? user.username : null;
  return {
    accountId: user.id,
    accountLabel: username ? `@${username}` : typeof user.name === "string" ? user.name : null,
    scopes: scopeList(tokens.scope, X_SCOPES),
    accessToken: tokens.access_token,
    refreshToken: typeof tokens.refresh_token === "string" ? tokens.refresh_token : null,
    expiresIn: Number(tokens.expires_in) || null,
    metadata: { username },
  };
}

async function tiktokAccount(ctx: ConnectionContext, tokens: any): Promise<ConnectedAccount> {
  const response = await ctx.fetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", { headers: { Authorization: `Bearer ${tokens.access_token}`, Accept: "application/json" } });
  const body = await readJson(response);
  const user = body?.data?.user;
  const openId = typeof user?.open_id === "string" ? user.open_id : typeof tokens.open_id === "string" ? tokens.open_id : null;
  if (!response.ok || !openId) throw new ConnectionError(`TikTok did not return your account: ${platformError(body, `HTTP ${response.status}`)}`, 502);
  return {
    accountId: openId,
    accountLabel: typeof user?.display_name === "string" ? user.display_name.slice(0, 200) : null,
    scopes: scopeList(tokens.scope, TIKTOK_SCOPES),
    accessToken: tokens.access_token,
    refreshToken: typeof tokens.refresh_token === "string" ? tokens.refresh_token : null,
    expiresIn: Number(tokens.expires_in) || null,
  };
}

/** Step 2: the callback page sends back code + state; exchange and store the tokens. */
export async function completeOAuth(ctx: ConnectionContext, input: { state: string; code: string }): Promise<{ provider: OAuthProvider; accountLabel: string | null; scopes: string[] }> {
  if (!ctx.tokenKey) throw new ConnectionError("Set the MARKETING_TOKEN_KEY secret first.", 503);
  const stateHash = await sha256Hex(input.state);
  const { data: stateRow, error: stateError } = await ctx.db.from("marketing_oauth_states").delete().eq("state_hash", stateHash).select("*");
  if (stateError) throw stateError;
  const row = Array.isArray(stateRow) ? stateRow[0] : null;
  if (!row) throw new ConnectionError("This sign-in link was already used or is unknown. Start again from Integrations.", 400);
  if (new Date(row.expires_at).getTime() < ctx.now().getTime()) throw new ConnectionError("The sign-in took longer than 10 minutes. Start again.", 400);
  if (row.user_id !== ctx.userId) throw new ConnectionError("This connection was started by another admin account.", 403);
  if (!isOAuthProvider(row.provider)) throw new ConnectionError("Unknown platform.", 400);
  const provider: OAuthProvider = row.provider;
  const label = PROVIDER_LABELS[provider];
  const client = ctx.oauthClients[provider];
  if (!client) throw new ConnectionError("This platform is not configured on the server.", 503);

  const { response, body: tokens } = await exchangeCode(ctx, provider, client, input.code, row.code_verifier ?? null);
  if (!response.ok || typeof tokens.access_token !== "string") {
    throw new ConnectionError(`${label} refused the sign-in: ${platformError(tokens, `HTTP ${response.status}`)}`, 502);
  }

  const { data: existing } = await ctx.db.from("marketing_integrations").select("refresh_token_encrypted, metadata").eq("provider", provider).maybeSingle();
  let account: ConnectedAccount;
  if (provider === "google") {
    const idToken = decodeJwtPayload(tokens.id_token);
    account = {
      accountId: typeof idToken?.sub === "string" ? idToken.sub : null,
      accountLabel: typeof idToken?.email === "string" ? idToken.email : null,
      scopes: scopeList(tokens.scope, OAUTH_PROVIDERS.google.scopes),
      accessToken: tokens.access_token,
      refreshToken: typeof tokens.refresh_token === "string" ? tokens.refresh_token : null,
      expiresIn: Number(tokens.expires_in) || null,
    };
  } else if (provider === "linkedin") {
    const info = await ctx.fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    const profile = await readJson(info);
    if (!info.ok || typeof profile.sub !== "string") throw new ConnectionError(`LinkedIn did not return your profile: ${platformError(profile, `HTTP ${info.status}`)}`, 502);
    account = {
      accountId: `urn:li:person:${profile.sub}`,
      accountLabel: typeof profile.name === "string" ? profile.name : null,
      scopes: scopeList(tokens.scope, OAUTH_PROVIDERS.linkedin.scopes),
      accessToken: tokens.access_token,
      refreshToken: typeof tokens.refresh_token === "string" ? tokens.refresh_token : null,
      expiresIn: Number(tokens.expires_in) || null,
    };
  } else if (provider === "facebook") {
    account = await facebookAccount(ctx, client, tokens.access_token, existing);
  } else if (provider === "instagram") {
    account = await instagramAccount(ctx, client, tokens.access_token, existing);
  } else if (provider === "x") {
    account = await xAccount(ctx, tokens);
  } else {
    account = await tiktokAccount(ctx, tokens);
  }

  const now = ctx.now();
  const expiresIn = Number(account.expiresIn);
  const { error } = await ctx.db.from("marketing_integrations").upsert({
    provider,
    status: "connected",
    account_label: account.accountLabel,
    account_id: account.accountId,
    scopes: account.scopes,
    access_token_encrypted: await encryptToken(account.accessToken, ctx.tokenKey),
    // Google sends a refresh token only on the first consent; keep the old one otherwise.
    refresh_token_encrypted: account.refreshToken ? await encryptToken(account.refreshToken, ctx.tokenKey) : existing?.refresh_token_encrypted ?? null,
    token_expires_at: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(now.getTime() + expiresIn * 1000).toISOString() : null,
    last_error: null,
    connected_by: ctx.userId,
    connected_at: now.toISOString(),
    updated_at: now.toISOString(),
    ...(account.metadata ? { metadata: account.metadata } : {}),
  }, { onConflict: "provider" });
  if (error) throw error;
  return { provider, accountLabel: account.accountLabel, scopes: account.scopes };
}

async function markConnectionProblem(ctx: ConnectionContext, provider: OAuthProvider, status: "expired" | "error", message: string) {
  await ctx.db.from("marketing_integrations").update({ status, last_error: message.slice(0, 2000), updated_at: ctx.now().toISOString() }).eq("provider", provider);
}

/** Returns a valid access token, refreshing it when it is about to expire. */
export async function getAccessToken(ctx: ConnectionContext, provider: OAuthProvider): Promise<{ token: string; row: any }> {
  if (!ctx.tokenKey) throw new ConnectionError("MARKETING_TOKEN_KEY is not set.", 503);
  const { data: row, error } = await ctx.db.from("marketing_integrations").select("*").eq("provider", provider).maybeSingle();
  if (error) throw error;
  if (!row || !row.access_token_encrypted || (row.status !== "connected" && row.status !== "error")) {
    throw new ConnectionError(`${PROVIDER_LABELS[provider]} is not connected.`, 409, row?.status === "expired");
  }
  const expiresAt = row.token_expires_at ? new Date(row.token_expires_at).getTime() : Infinity;
  if (expiresAt - ctx.now().getTime() > 60_000) {
    return { token: await decryptToken(row.access_token_encrypted, ctx.tokenKey), row };
  }
  if (!row.refresh_token_encrypted) {
    await markConnectionProblem(ctx, provider, "expired", "The access token expired. Connect again.");
    throw new ConnectionError(`The ${PROVIDER_LABELS[provider]} connection expired. Connect again.`, 409, true);
  }
  const client = ctx.oauthClients[provider];
  if (!client) throw new ConnectionError("This platform is not configured on the server.", 503);
  const config = OAUTH_PROVIDERS[provider];
  const form: Record<string, string> = { grant_type: "refresh_token", refresh_token: await decryptToken(row.refresh_token_encrypted, ctx.tokenKey) };
  if (provider === "tiktok") {
    form.client_key = client.clientId;
    form.client_secret = client.clientSecret;
  } else {
    form.client_id = client.clientId;
    if (!config.basicAuth) form.client_secret = client.clientSecret;
  }
  const { response, body: tokens } = await postForm(ctx, config.tokenUrl, form, config.basicAuth ? client : undefined);
  if (!response.ok || typeof tokens.access_token !== "string") {
    // X answers a used or revoked refresh token with 400 invalid_request; TikTok and Google with invalid_grant.
    const revoked = tokens?.error === "invalid_grant" || (provider === "x" && (response.status === 400 || response.status === 401));
    const message = revoked ? "Access was revoked or expired. Connect again." : `Token refresh failed: ${platformError(tokens, `HTTP ${response.status}`)}`;
    await markConnectionProblem(ctx, provider, revoked ? "expired" : "error", message);
    throw new ConnectionError(message, revoked ? 409 : 502, revoked);
  }
  const now = ctx.now();
  const expiresIn = Number(tokens.expires_in);
  const update: Record<string, unknown> = {
    status: "connected",
    access_token_encrypted: await encryptToken(tokens.access_token, ctx.tokenKey),
    token_expires_at: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(now.getTime() + expiresIn * 1000).toISOString() : null,
    last_error: null,
    updated_at: now.toISOString(),
  };
  if (typeof tokens.refresh_token === "string") update.refresh_token_encrypted = await encryptToken(tokens.refresh_token, ctx.tokenKey);
  // X gives a new refresh token each time and the old one stops working: losing this write
  // would disconnect the account on the next refresh, so it is tried twice.
  let { error: saveError } = await ctx.db.from("marketing_integrations").update(update).eq("provider", provider);
  if (saveError) ({ error: saveError } = await ctx.db.from("marketing_integrations").update(update).eq("provider", provider));
  if (saveError) console.error(`[Marketing] Saving the refreshed ${provider} token failed:`, String((saveError as any)?.message ?? saveError).slice(0, 200));
  return { token: tokens.access_token, row: { ...row, ...update } };
}

async function revokeAtPlatform(ctx: ConnectionContext, provider: OAuthProvider, row: any, tokenKey: string): Promise<boolean> {
  const client = ctx.oauthClients[provider];
  const access = await decryptToken(row.access_token_encrypted, tokenKey);
  const refresh = row.refresh_token_encrypted ? await decryptToken(row.refresh_token_encrypted, tokenKey) : null;
  if (provider === "facebook" || provider === "instagram") {
    // The stored refresh token is the long-lived user token. Facebook and Instagram share the
    // Meta app: while the other one stays connected, only this connection's own permissions go.
    const other = provider === "facebook" ? "instagram" : "facebook";
    const { data: otherRow } = await ctx.db.from("marketing_integrations").select("status").eq("provider", other).maybeSingle();
    const token = new URLSearchParams({ access_token: refresh ?? access });
    if (otherRow?.status === "connected") {
      let ok = true;
      for (const permission of META_OWN_PERMISSIONS[provider]) {
        const response = await ctx.fetch(`${graphUrl(ctx, `me/permissions/${permission}`)}?${token}`, { method: "DELETE" });
        ok = ok && response.ok;
      }
      return ok;
    }
    // Deleting all the permissions removes the app from the account.
    const response = await ctx.fetch(`${graphUrl(ctx, "me/permissions")}?${token}`, { method: "DELETE" });
    return response.ok;
  }
  if (provider === "tiktok") {
    if (!client) return false;
    return (await postForm(ctx, OAUTH_PROVIDERS.tiktok.revokeUrl, { client_key: client.clientId, client_secret: client.clientSecret, token: access })).response.ok;
  }
  if (provider === "x") {
    if (!client) return false;
    const form: Record<string, string> = refresh ? { token: refresh, token_type_hint: "refresh_token" } : { token: access, token_type_hint: "access_token" };
    form.client_id = client.clientId;
    return (await postForm(ctx, OAUTH_PROVIDERS.x.revokeUrl, form, client)).response.ok;
  }
  const form: Record<string, string> = { token: refresh ?? access };
  if (provider === "linkedin" && client) {
    form.client_id = client.clientId;
    form.client_secret = client.clientSecret;
  }
  const response = await ctx.fetch(OAUTH_PROVIDERS[provider].revokeUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  return response.ok;
}

export async function disconnect(ctx: ConnectionContext, provider: OAuthProvider): Promise<{ revoked: boolean }> {
  const { data: row } = await ctx.db.from("marketing_integrations").select("*").eq("provider", provider).maybeSingle();
  let revoked = false;
  if (row?.access_token_encrypted && ctx.tokenKey) {
    try {
      revoked = await revokeAtPlatform(ctx, provider, row, ctx.tokenKey);
    } catch (error) {
      console.warn("[Marketing] Token revoke failed:", error instanceof Error ? error.message : "unknown error");
    }
  }
  const { error } = await ctx.db.from("marketing_integrations").delete().eq("provider", provider);
  if (error) throw error;
  return { revoked };
}

/** Facebook: switch the Page that posts go to, among the Pages found at connect time. */
export async function selectFacebookPage(ctx: ConnectionContext, pageId: string): Promise<{ pageId: string; pageName: string | null }> {
  if (!ctx.tokenKey) throw new ConnectionError("MARKETING_TOKEN_KEY is not set.", 503);
  const { data: row, error } = await ctx.db.from("marketing_integrations").select("*").eq("provider", "facebook").maybeSingle();
  if (error) throw error;
  if (!row || row.status !== "connected" || !row.refresh_token_encrypted) throw new ConnectionError("Facebook is not connected.", 409);
  const known = Array.isArray(row.metadata?.pages) ? row.metadata.pages : [];
  if (!known.some((page: any) => page?.id === pageId)) throw new ConnectionError("That Page was not found on the connected account. Connect Facebook again to refresh the list.", 400);
  const userToken = await decryptToken(row.refresh_token_encrypted, ctx.tokenKey);
  const response = await ctx.fetch(`${graphUrl(ctx, encodeURIComponent(pageId))}?${new URLSearchParams({ fields: "id,name,access_token", access_token: userToken })}`, { headers: { Accept: "application/json" } });
  const body = await readJson(response);
  if (!response.ok || typeof body?.access_token !== "string") {
    if (body?.error?.code === 190) {
      await markConnectionProblem(ctx, "facebook", "expired", "Facebook sign-in expired. Connect again.");
      throw new ConnectionError("The Facebook sign-in expired. Connect Facebook again to switch Pages.", 409, true);
    }
    throw new ConnectionError(`Facebook did not give access to that Page: ${platformError(body, `HTTP ${response.status}`)}`, 502);
  }
  const pageName = typeof body.name === "string" ? body.name.slice(0, 200) : null;
  const now = ctx.now().toISOString();
  const { error: updateError } = await ctx.db.from("marketing_integrations").update({
    access_token_encrypted: await encryptToken(body.access_token, ctx.tokenKey),
    account_id: pageId,
    account_label: pageName,
    metadata: { ...(row.metadata ?? {}), pageId },
    last_error: null,
    updated_at: now,
  }).eq("provider", "facebook");
  if (updateError) throw updateError;
  return { pageId, pageName };
}

// ---------------------------------------------------------------------------
// Google APIs
// ---------------------------------------------------------------------------

async function googleGet(ctx: ConnectionContext, url: string, token: string, init?: RequestInit): Promise<any> {
  const response = await ctx.fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
  const body = await readJson(response);
  if (!response.ok) {
    const message = platformError(body, `HTTP ${response.status}`);
    const hint = /has not been used|is disabled|SERVICE_DISABLED/i.test(message) ? " Enable this API in your Google Cloud project." : "";
    throw new ConnectionError(`Google: ${message}.${hint}`, response.status === 403 ? 403 : 502);
  }
  return body;
}

function requireScope(row: any, scope: string, label: string) {
  if (!Array.isArray(row?.scopes) || !row.scopes.includes(scope)) {
    throw new ConnectionError(`The Google connection has no ${label} permission. Connect Google again and tick ${label}.`, 409);
  }
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export async function pickSearchConsoleSite(ctx: ConnectionContext, token: string, configured: string | null): Promise<string> {
  if (configured) return configured;
  const sites = await googleGet(ctx, "https://www.googleapis.com/webmasters/v3/sites", token);
  const entries: any[] = (sites.siteEntry ?? []).filter((site: any) => site.permissionLevel !== "siteUnverifiedUser");
  const preferred = entries.find((site) => site.siteUrl === "sc-domain:subveris.com")
    ?? entries.find((site) => /subveris\.com/.test(site.siteUrl))
    ?? entries[0];
  if (!preferred) throw new ConnectionError("This Google account has no verified Search Console property.", 409);
  return preferred.siteUrl;
}

export interface SearchQueryRow { query: string; clicks: number; impressions: number; ctr: number; position: number }
export interface SeoOpportunity { query: string; impressions: number; clicks: number; ctr: number; position: number; kind: "move_up" | "improve_snippet"; advice: string }

/** Rules, not AI: queries Google already shows us for, where a better page or title would pay off. */
export function findSeoOpportunities<T extends SearchQueryRow>(rows: T[]): (T & Pick<SeoOpportunity, "kind" | "advice">)[] {
  const result: (T & Pick<SeoOpportunity, "kind" | "advice">)[] = [];
  for (const row of rows) {
    if (row.impressions < 30) continue;
    if (row.position > 3 && row.position <= 20) {
      result.push({ ...row, kind: "move_up", advice: `Shown ${row.impressions} times at position ${row.position.toFixed(1)}. Answer "${row.query}" more directly on the page that ranks, or give it its own guide.` });
    } else if (row.position <= 3 && row.ctr < 0.02) {
      result.push({ ...row, kind: "improve_snippet", advice: `Already in the top 3 but only ${(row.ctr * 100).toFixed(1)}% click. Rewrite the title and description for "${row.query}".` });
    }
  }
  return result.sort((a, b) => b.impressions - a.impressions).slice(0, 25);
}

export async function searchConsoleReport(ctx: ConnectionContext, days: number, configuredSite: string | null) {
  const { token, row } = await getAccessToken(ctx, "google");
  requireScope(row, GOOGLE_SCOPES.searchConsole, "Search Console");
  const site = await pickSearchConsoleSite(ctx, token, configuredSite ?? row?.metadata?.searchConsoleSite ?? null);
  // Search Console data lags 2-3 days.
  const end = new Date(ctx.now().getTime() - 3 * 86_400_000);
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  const base = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`;
  const query = (dimensions: string[], rowLimit: number) => googleGet(ctx, base, token, {
    method: "POST",
    body: JSON.stringify({ startDate: isoDay(start), endDate: isoDay(end), dimensions, rowLimit }),
  });
  const [byQuery, byPage, totals] = await Promise.all([query(["query"], 250), query(["page"], 25), query([], 1)]);
  const mapRow = (item: any) => ({ clicks: Number(item.clicks ?? 0), impressions: Number(item.impressions ?? 0), ctr: Number(item.ctr ?? 0), position: Number(item.position ?? 0) });
  const queries: SearchQueryRow[] = (byQuery.rows ?? []).map((item: any) => ({ query: String(item.keys?.[0] ?? ""), ...mapRow(item) }));
  return {
    site,
    startDate: isoDay(start),
    endDate: isoDay(end),
    totals: totals.rows?.[0] ? mapRow(totals.rows[0]) : { clicks: 0, impressions: 0, ctr: 0, position: 0 },
    queries: queries.slice(0, 50),
    pages: (byPage.rows ?? []).map((item: any) => ({ page: String(item.keys?.[0] ?? ""), ...mapRow(item) })),
    opportunities: findSeoOpportunities(queries),
  };
}

export interface SearchQueryPageRow extends SearchQueryRow { page: string }

/** Query and page together, so the SEO agent knows which page to improve. */
export async function searchConsoleQueryPages(ctx: ConnectionContext, days: number, configuredSite: string | null): Promise<{ site: string; startDate: string; endDate: string; rows: SearchQueryPageRow[] }> {
  const { token, row } = await getAccessToken(ctx, "google");
  requireScope(row, GOOGLE_SCOPES.searchConsole, "Search Console");
  const site = await pickSearchConsoleSite(ctx, token, configuredSite ?? row?.metadata?.searchConsoleSite ?? null);
  const end = new Date(ctx.now().getTime() - 3 * 86_400_000);
  const start = new Date(end.getTime() - (days - 1) * 86_400_000);
  const result = await googleGet(ctx, `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, token, {
    method: "POST",
    body: JSON.stringify({ startDate: isoDay(start), endDate: isoDay(end), dimensions: ["query", "page"], rowLimit: 500 }),
  });
  const rows: SearchQueryPageRow[] = (result.rows ?? []).map((item: any) => ({
    query: String(item.keys?.[0] ?? ""),
    page: String(item.keys?.[1] ?? ""),
    clicks: Number(item.clicks ?? 0),
    impressions: Number(item.impressions ?? 0),
    ctr: Number(item.ctr ?? 0),
    position: Number(item.position ?? 0),
  })).filter((item: SearchQueryPageRow) => item.query && item.page);
  return { site, startDate: isoDay(start), endDate: isoDay(end), rows };
}

export async function pickGa4Property(ctx: ConnectionContext, token: string, configured: string | null): Promise<{ id: string; name: string }> {
  if (configured) return { id: configured.replace(/^properties\//, ""), name: configured };
  const summaries = await googleGet(ctx, "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=50", token);
  const properties: any[] = (summaries.accountSummaries ?? []).flatMap((account: any) => account.propertySummaries ?? []);
  const preferred = properties.find((property) => /subveris/i.test(property.displayName ?? "")) ?? properties[0];
  if (!preferred) throw new ConnectionError("This Google account has no Google Analytics 4 property.", 409);
  return { id: String(preferred.property).replace(/^properties\//, ""), name: String(preferred.displayName ?? preferred.property) };
}

export async function analyticsReport(ctx: ConnectionContext, days: number, configuredProperty: string | null) {
  const { token, row } = await getAccessToken(ctx, "google");
  requireScope(row, GOOGLE_SCOPES.analytics, "Google Analytics");
  const property = await pickGa4Property(ctx, token, configuredProperty ?? row?.metadata?.ga4Property ?? null);
  const url = `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(property.id)}:runReport`;
  const dateRanges = [{ startDate: `${days}daysAgo`, endDate: "yesterday" }];
  const metrics = [{ name: "sessions" }, { name: "totalUsers" }, { name: "keyEvents" }];
  const run = (dimension: string, limit: number) => googleGet(ctx, url, token, {
    method: "POST",
    body: JSON.stringify({ dateRanges, dimensions: [{ name: dimension }], metrics, limit, orderBys: [{ metric: { metricName: "sessions" }, desc: true }] }),
  });
  const [channels, sources] = await Promise.all([run("sessionDefaultChannelGroup", 12), run("sessionSourceMedium", 20)]);
  const mapRows = (report: any) => (report.rows ?? []).map((item: any) => ({
    name: String(item.dimensionValues?.[0]?.value ?? "(not set)"),
    sessions: Number(item.metricValues?.[0]?.value ?? 0),
    users: Number(item.metricValues?.[1]?.value ?? 0),
    keyEvents: Number(item.metricValues?.[2]?.value ?? 0),
  }));
  const channelRows = mapRows(channels);
  return {
    property,
    days,
    totals: channelRows.reduce((sum: any, item: any) => ({ sessions: sum.sessions + item.sessions, users: sum.users + item.users, keyEvents: sum.keyEvents + item.keyEvents }), { sessions: 0, users: 0, keyEvents: 0 }),
    channels: channelRows,
    sources: mapRows(sources),
  };
}

export interface YouTubeChannelCandidate {
  channelId: string;
  name: string;
  handle: string | null;
  url: string;
  subscribers: number | null;
  videos: number | null;
  country: string | null;
  description: string;
  /** A business email from the full channel description, if the creator published one. */
  email: string | null;
  /** Titles of their recent videos on the topic (newest first). */
  recentTitles: string[];
  /** The newest of those videos. */
  lastVideoAt: string | null;
  /** Median views of those recent videos (null when YouTube gave none). */
  medianViews: number | null;
  /** Languages of their recent videos as YouTube reports them, and of the channel. */
  languages: string[];
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/**
 * Creators who made a video on the topic recently. Searching videos (not channel
 * names) finds channels by what they make now, and leaves out channels that
 * stopped posting. Same quota as a channel search (100 units).
 */
/** Details of YouTube videos (1 quota unit for up to 50). */
export async function youTubeVideos(ctx: ConnectionContext, ids: string[]): Promise<ViralVideo[]> {
  if (!ids.length) return [];
  const { token, row } = await getAccessToken(ctx, "google");
  requireScope(row, GOOGLE_SCOPES.youtube, "YouTube");
  const details = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=${ids.slice(0, 50).map(encodeURIComponent).join(",")}`, token);
  const clean = (value: unknown) => (typeof value === "string" ? value.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"') : "");
  return (details.items ?? []).filter((item: any) => typeof item?.id === "string").map((item: any) => ({
    id: item.id,
    url: `https://www.youtube.com/shorts/${item.id}`,
    title: clean(item.snippet?.title).slice(0, 150),
    channel: clean(item.snippet?.channelTitle).slice(0, 100),
    views: Number(item.statistics?.viewCount ?? 0) || 0,
    seconds: isoSeconds(item.contentDetails?.duration),
    publishedAt: typeof item.snippet?.publishedAt === "string" ? item.snippet.publishedAt : null,
    description: clean(item.snippet?.description).slice(0, 500),
  }));
}

/** The most-viewed short videos on a topic (search: 100 quota units). */
export async function searchViralShorts(ctx: ConnectionContext, query: string, publishedAfter: string): Promise<ViralVideo[]> {
  const { token, row } = await getAccessToken(ctx, "google");
  requireScope(row, GOOGLE_SCOPES.youtube, "YouTube");
  const params = new URLSearchParams({ part: "snippet", type: "video", q: query, videoDuration: "short", order: "viewCount", maxResults: "25", publishedAfter });
  const search = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/search?${params}`, token);
  const ids = (search.items ?? []).map((item: any) => item?.id?.videoId).filter((id: unknown): id is string => typeof id === "string");
  return youTubeVideos(ctx, ids);
}

export async function searchYouTubeChannels(ctx: ConnectionContext, query: string, regionCode: string | null, options: { publishedAfter?: string; language?: string | null } = {}): Promise<YouTubeChannelCandidate[]> {
  const { token, row } = await getAccessToken(ctx, "google");
  requireScope(row, GOOGLE_SCOPES.youtube, "YouTube");
  const params = new URLSearchParams({ part: "snippet", type: "video", q: query, maxResults: "40", order: "relevance" });
  if (options.publishedAfter) params.set("publishedAfter", options.publishedAfter);
  if (options.language) params.set("relevanceLanguage", options.language);
  if (regionCode) params.set("regionCode", regionCode);
  const search = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/search?${params}`, token);
  const byChannel = new Map<string, { titles: string[]; last: string | null; videoIds: string[] }>();
  for (const item of search.items ?? []) {
    const channelId = item.snippet?.channelId ?? item.id?.channelId;
    if (typeof channelId !== "string" || !channelId) continue;
    const entry = byChannel.get(channelId) ?? { titles: [], last: null, videoIds: [] };
    if (typeof item.id?.videoId === "string") entry.videoIds.push(item.id.videoId);
    const title = typeof item.snippet?.title === "string" ? item.snippet.title.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"') : "";
    if (title) entry.titles.push(title.slice(0, 150));
    const published = typeof item.snippet?.publishedAt === "string" ? item.snippet.publishedAt : null;
    if (published && (!entry.last || published > entry.last)) entry.last = published;
    byChannel.set(channelId, entry);
  }
  const ids = Array.from(byChannel.keys()).slice(0, 50);
  if (!ids.length) return [];
  const details = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${ids.map(encodeURIComponent).join(",")}`, token);
  // Views, language and the full description of the videos found (1 quota unit for up to 50).
  const videoIds = Array.from(byChannel.values()).flatMap((entry) => entry.videoIds).slice(0, 50);
  const videoStats = new Map<string, { views: number[]; languages: string[]; email: string | null }>();
  if (videoIds.length) {
    const videos = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${videoIds.map(encodeURIComponent).join(",")}`, token);
    for (const video of videos.items ?? []) {
      const channelId = video.snippet?.channelId;
      if (typeof channelId !== "string") continue;
      const entry = videoStats.get(channelId) ?? { views: [], languages: [], email: null };
      const views = Number(video.statistics?.viewCount);
      if (Number.isFinite(views) && views >= 0) entry.views.push(views);
      for (const language of [video.snippet?.defaultAudioLanguage, video.snippet?.defaultLanguage]) {
        if (typeof language === "string" && language) entry.languages.push(language.toLowerCase());
      }
      // Creators often put "Business inquiries: name@..." under every video.
      entry.email = entry.email ?? findBusinessEmail(String(video.snippet?.description ?? ""));
      videoStats.set(channelId, entry);
    }
  }
  return (details.items ?? []).map((item: any) => {
    const found = byChannel.get(item.id) ?? { titles: [], last: null, videoIds: [] };
    const stats = videoStats.get(item.id) ?? { views: [], languages: [], email: null };
    const channelLanguage = typeof item.snippet?.defaultLanguage === "string" ? [item.snippet.defaultLanguage.toLowerCase()] : [];
    return {
      channelId: item.id,
      name: String(item.snippet?.title ?? item.id),
      handle: item.snippet?.customUrl ?? null,
      url: `https://www.youtube.com/channel/${item.id}`,
      subscribers: item.statistics?.hiddenSubscriberCount ? null : Number(item.statistics?.subscriberCount ?? 0),
      videos: item.statistics?.videoCount !== undefined ? Number(item.statistics.videoCount) : null,
      country: typeof item.snippet?.country === "string" ? item.snippet.country.toUpperCase() : null,
      description: String(item.snippet?.description ?? "").slice(0, 600),
      email: findBusinessEmail(String(item.snippet?.description ?? "")) ?? stats.email,
      recentTitles: found.titles.slice(0, 5),
      lastVideoAt: found.last,
      medianViews: median(stats.views),
      languages: Array.from(new Set([...stats.languages, ...channelLanguage])),
    };
  });
}

/** For a re-check of saved creators: the channel and its newest uploads (titles and dates). */
export interface ChannelActivity {
  description: string;
  videos: number | null;
  subscribers: number | null;
  titles: string[];
  lastVideoAt: string | null;
  medianViews: number | null;
  languages: string[];
}

export async function youTubeChannelActivity(ctx: ConnectionContext, channelIds: string[]): Promise<Map<string, ChannelActivity | null>> {
  const { token, row } = await getAccessToken(ctx, "google");
  requireScope(row, GOOGLE_SCOPES.youtube, "YouTube");
  const result = new Map<string, ChannelActivity | null>();
  const videoOwner = new Map<string, string>();
  for (let index = 0; index < channelIds.length; index += 50) {
    const chunk = channelIds.slice(index, index + 50);
    const details = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails&id=${chunk.map(encodeURIComponent).join(",")}`, token);
    for (const id of chunk) result.set(id, null); // not returned: deleted or closed
    for (const item of details.items ?? []) {
      const uploads = item.contentDetails?.relatedPlaylists?.uploads;
      let titles: string[] = [];
      let last: string | null = null;
      if (typeof uploads === "string" && uploads) {
        try {
          const list = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=6&playlistId=${encodeURIComponent(uploads)}`, token);
          for (const video of list.items ?? []) {
            if (typeof video.snippet?.title === "string") titles.push(video.snippet.title.slice(0, 150));
            const videoId = video.contentDetails?.videoId;
            if (typeof videoId === "string" && videoId) videoOwner.set(videoId, item.id);
            const at = video.contentDetails?.videoPublishedAt ?? video.snippet?.publishedAt;
            if (typeof at === "string" && (!last || at > last)) last = at;
          }
        } catch (error) {
          if (!(error instanceof ConnectionError) || error.status !== 404) throw error;
          titles = [];
        }
      }
      result.set(item.id, {
        description: String(item.snippet?.description ?? "").slice(0, 600),
        videos: item.statistics?.videoCount !== undefined ? Number(item.statistics.videoCount) : null,
        subscribers: item.statistics?.hiddenSubscriberCount ? null : Number(item.statistics?.subscriberCount ?? 0),
        titles,
        lastVideoAt: last,
        medianViews: null,
        languages: typeof item.snippet?.defaultLanguage === "string" ? [item.snippet.defaultLanguage.toLowerCase()] : [],
      });
    }
  }
  // Views and language of their newest uploads (1 quota unit per 50 videos).
  const ids = Array.from(videoOwner.keys());
  const views = new Map<string, number[]>();
  for (let index = 0; index < ids.length; index += 50) {
    const chunk = ids.slice(index, index + 50);
    const videos = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${chunk.map(encodeURIComponent).join(",")}`, token);
    for (const video of videos.items ?? []) {
      const owner = videoOwner.get(video.id);
      const entry = owner ? result.get(owner) : null;
      if (!owner || !entry) continue;
      const count = Number(video.statistics?.viewCount);
      if (Number.isFinite(count) && count >= 0) views.set(owner, [...(views.get(owner) ?? []), count]);
      const language = video.snippet?.defaultAudioLanguage ?? video.snippet?.defaultLanguage;
      if (typeof language === "string" && language) entry.languages.push(language.toLowerCase());
    }
  }
  for (const [owner, list] of views) {
    const entry = result.get(owner);
    if (entry) entry.medianViews = median(list);
  }
  return result;
}

// ---------------------------------------------------------------------------
// LinkedIn publishing (Share on LinkedIn, member posts)
// ---------------------------------------------------------------------------

export async function publishToLinkedIn(ctx: ConnectionContext, text: string): Promise<{ url: string | null; id: string | null }> {
  if (text.length > LINKEDIN_MAX_POST_LENGTH) throw new ConnectionError(`LinkedIn posts can be at most ${LINKEDIN_MAX_POST_LENGTH} characters; this one has ${text.length}.`, 400);
  const { token, row } = await getAccessToken(ctx, "linkedin");
  if (!row.account_id) throw new ConnectionError("The LinkedIn connection has no member id. Connect LinkedIn again.", 409);
  if (!Array.isArray(row.scopes) || !row.scopes.includes("w_member_social")) throw new ConnectionError("The LinkedIn connection cannot post (w_member_social missing). Connect again.", 409);
  const response = await ctx.fetch("https://api.linkedin.com/v2/ugcPosts", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "X-Restli-Protocol-Version": "2.0.0" },
    body: JSON.stringify({
      author: row.account_id,
      lifecycleState: "PUBLISHED",
      specificContent: { "com.linkedin.ugc.ShareContent": { shareCommentary: { text }, shareMediaCategory: "NONE" } },
      visibility: { "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC" },
    }),
  });
  if (!response.ok) {
    const body = await readJson(response);
    if (response.status === 401) await markConnectionProblem(ctx, "linkedin", "expired", "LinkedIn rejected the token. Connect again.");
    throw new ConnectionError(`LinkedIn did not publish: ${platformError(body, `HTTP ${response.status}`)}`, response.status === 401 ? 409 : 502, response.status === 401);
  }
  const id = response.headers.get("x-restli-id") ?? (await readJson(response))?.id ?? null;
  return { id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : null };
}

// ---------------------------------------------------------------------------
// Facebook Page, X and TikTok publishing
// ---------------------------------------------------------------------------

/** Length as X counts it: every link is 23 characters, emoji and CJK count double. */
export function xPostLength(text: string): number {
  let length = 0;
  const withoutLinks = text.replace(/https?:\/\/[^\s]+/gi, () => {
    length += 23;
    return "";
  });
  for (const char of withoutLinks) {
    const code = char.codePointAt(0) ?? 0;
    const light = code <= 0x10ff || (code >= 0x2000 && code <= 0x200d) || (code >= 0x2010 && code <= 0x201f) || (code >= 0x2032 && code <= 0x2037);
    length += light ? 1 : 2;
  }
  return length;
}

export async function publishToFacebook(ctx: ConnectionContext, text: string): Promise<{ url: string | null; id: string | null }> {
  if (!text.trim()) throw new ConnectionError("The post is empty.", 400);
  if (text.length > FACEBOOK_MAX_POST_LENGTH) throw new ConnectionError(`Facebook posts from Subveris can be at most ${FACEBOOK_MAX_POST_LENGTH} characters; this one has ${text.length}.`, 400);
  const { token, row } = await getAccessToken(ctx, "facebook");
  if (!row.account_id) throw new ConnectionError("The Facebook connection has no Page. Connect Facebook again.", 409);
  const response = await ctx.fetch(graphUrl(ctx, `${encodeURIComponent(row.account_id)}/feed`), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ message: text, access_token: token }).toString(),
  });
  const body = await readJson(response);
  if (!response.ok || typeof body?.id !== "string") {
    // 190: the token is no longer valid (password change, removed app, lost Page role).
    const expired = body?.error?.code === 190;
    if (expired) await markConnectionProblem(ctx, "facebook", "expired", "Facebook rejected the Page token. Connect again.");
    throw new ConnectionError(`Facebook did not publish: ${platformError(body, `HTTP ${response.status}`)}`, expired ? 409 : 502, expired);
  }
  return { id: body.id, url: `https://www.facebook.com/${body.id}` };
}

export async function publishToX(ctx: ConnectionContext, text: string): Promise<{ url: string | null; id: string | null }> {
  if (!text.trim()) throw new ConnectionError("The post is empty.", 400);
  const length = xPostLength(text);
  if (length > X_MAX_POST_LENGTH) throw new ConnectionError(`X posts can be at most ${X_MAX_POST_LENGTH} characters (links count as 23); this one has ${length}. Shorten it.`, 400);
  const { token, row } = await getAccessToken(ctx, "x");
  if (!Array.isArray(row.scopes) || !row.scopes.includes("tweet.write")) throw new ConnectionError("The X connection cannot post (tweet.write missing). Connect again.", 409);
  const response = await ctx.fetch("https://api.x.com/2/tweets", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ text }),
  });
  const body = await readJson(response);
  const id = typeof body?.data?.id === "string" ? body.data.id : null;
  if (!response.ok || !id) {
    if (response.status === 401) await markConnectionProblem(ctx, "x", "expired", "X rejected the token. Connect again.");
    const hint = response.status === 402 || /credit|payment|enrolled|tier/i.test(JSON.stringify(body ?? {})) ? " Check that your X developer account has API credits for posting." : "";
    throw new ConnectionError(`X did not publish: ${platformError(body, `HTTP ${response.status}`)}.${hint}`, response.status === 401 ? 409 : 502, response.status === 401);
  }
  const username = typeof row.metadata?.username === "string" ? row.metadata.username : null;
  return { id, url: username ? `https://x.com/${username}/status/${id}` : `https://x.com/i/web/status/${id}` };
}

/**
 * TikTok photo post sent to the account's TikTok inbox (MEDIA_UPLOAD). TikTok's rules
 * leave the final Post tap to the account owner in the app, so this never goes public by itself.
 * The images must be on a domain or URL prefix verified in the TikTok developer portal.
 */
export async function sendTikTokPhotos(ctx: ConnectionContext, input: { title: string; description: string; imageUrls: string[] }): Promise<{ url: string | null; id: string | null }> {
  const imageUrls = input.imageUrls.filter((url) => /^https:\/\//.test(url)).slice(0, TIKTOK_MAX_PHOTOS);
  if (!imageUrls.length) throw new ConnectionError("A TikTok photo post needs at least one image.", 400);
  if (input.description.length > TIKTOK_DESCRIPTION_MAX) throw new ConnectionError(`TikTok captions can be at most ${TIKTOK_DESCRIPTION_MAX} characters; this one has ${input.description.length}.`, 400);
  const { token, row } = await getAccessToken(ctx, "tiktok");
  if (!Array.isArray(row.scopes) || !row.scopes.includes("video.upload")) throw new ConnectionError("The TikTok connection cannot upload (video.upload missing). Connect again.", 409);
  const response = await ctx.fetch("https://open.tiktokapis.com/v2/post/publish/content/init/", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8", Accept: "application/json" },
    body: JSON.stringify({
      post_info: { title: Array.from(input.title).slice(0, TIKTOK_TITLE_MAX).join(""), description: input.description },
      source_info: { source: "PULL_FROM_URL", photo_cover_index: 0, photo_images: imageUrls },
      post_mode: "MEDIA_UPLOAD",
      media_type: "PHOTO",
    }),
  });
  const body = await readJson(response);
  const code = typeof body?.error?.code === "string" ? body.error.code : null;
  const publishId = typeof body?.data?.publish_id === "string" ? body.data.publish_id : null;
  if (!response.ok || (code && code !== "ok") || !publishId) {
    const expired = code === "access_token_invalid" || response.status === 401;
    if (expired) await markConnectionProblem(ctx, "tiktok", "expired", "TikTok rejected the token. Connect again.");
    const hint = code === "url_ownership_unverified"
      ? " Verify your site's domain (or the /marketing/tiktok/ URL prefix) in the TikTok developer portal."
      : code === "spam_risk_too_many_pending_share" ? " Too many posts wait in your TikTok inbox: post or delete them in the app first." : "";
    throw new ConnectionError(`TikTok did not take the post: ${platformError(body, code ?? `HTTP ${response.status}`)}.${hint}`, expired ? 409 : 502, expired);
  }
  return { id: publishId, url: null };
}

// ---------------------------------------------------------------------------
// Reels: short vertical videos (TikTok inbox, Facebook Reels, Instagram Reels, YouTube Shorts)
// ---------------------------------------------------------------------------

export interface PublishedVideo {
  url: string | null;
  id: string | null;
  /** Something the admin should know, e.g. YouTube kept the video private. */
  note?: string | null;
}

function wait(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/** Downloads a rendered reel from storage, to upload it where the platform takes no link. */
export async function downloadVideo(ctx: ConnectionContext, videoUrl: string): Promise<Uint8Array> {
  if (!/^https:\/\//.test(videoUrl)) throw new ConnectionError("The video has no download link.", 409);
  const response = await ctx.fetch(videoUrl, { headers: { Accept: "video/mp4" } });
  if (!response.ok) throw new ConnectionError(`The rendered video could not be downloaded (HTTP ${response.status}).`, 502);
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_VIDEO_BYTES) throw new ConnectionError("The video is larger than 50 MB.", 413);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length) throw new ConnectionError("The rendered video is empty.", 502);
  if (bytes.length > MAX_VIDEO_BYTES) throw new ConnectionError("The video is larger than 50 MB.", 413);
  return bytes;
}

async function graphFailure(ctx: ConnectionContext, provider: "facebook" | "instagram", body: any, status: number, what: string): Promise<ConnectionError> {
  const expired = body?.error?.code === 190;
  if (expired) await markConnectionProblem(ctx, provider, "expired", `${PROVIDER_LABELS[provider]} rejected the token. Connect again.`);
  return new ConnectionError(`${what}: ${platformError(body, `HTTP ${status}`)}`, expired ? 409 : 502, expired);
}

/**
 * TikTok video sent to the account's inbox (FILE_UPLOAD, one chunk). TikTok leaves the caption,
 * the sound and the final Post tap to the account owner in the app.
 */
export async function sendTikTokVideo(ctx: ConnectionContext, video: Uint8Array): Promise<PublishedVideo> {
  if (!video.length) throw new ConnectionError("The video is empty.", 400);
  if (video.length > MAX_VIDEO_BYTES) throw new ConnectionError("The video is larger than 50 MB.", 413);
  const { token, row } = await getAccessToken(ctx, "tiktok");
  if (!Array.isArray(row.scopes) || !row.scopes.includes("video.upload")) throw new ConnectionError("The TikTok connection cannot upload (video.upload missing). Connect again.", 409);
  const init = await ctx.fetch("https://open.tiktokapis.com/v2/post/publish/inbox/video/init/", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=UTF-8", Accept: "application/json" },
    // Up to 64 MB may go in one chunk.
    body: JSON.stringify({ source_info: { source: "FILE_UPLOAD", video_size: video.length, chunk_size: video.length, total_chunk_count: 1 } }),
  });
  const body = await readJson(init);
  const code = typeof body?.error?.code === "string" ? body.error.code : null;
  const publishId = typeof body?.data?.publish_id === "string" ? body.data.publish_id : null;
  const uploadUrl = typeof body?.data?.upload_url === "string" ? body.data.upload_url : null;
  if (!init.ok || (code && code !== "ok") || !publishId || !uploadUrl) {
    const expired = code === "access_token_invalid" || init.status === 401;
    if (expired) await markConnectionProblem(ctx, "tiktok", "expired", "TikTok rejected the token. Connect again.");
    const hint = code === "spam_risk_too_many_pending_share" ? " Too many videos wait in your TikTok inbox: post or delete them in the app first." : "";
    throw new ConnectionError(`TikTok did not take the video: ${platformError(body, code ?? `HTTP ${init.status}`)}.${hint}`, expired ? 409 : 502, expired);
  }
  if (!/^https:\/\//.test(uploadUrl)) throw new ConnectionError("TikTok returned an invalid upload address.", 502);
  const upload = await ctx.fetch(uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4", "Content-Length": String(video.length), "Content-Range": `bytes 0-${video.length - 1}/${video.length}` },
    body: new Uint8Array(video),
  });
  if (upload.status !== 201 && upload.status !== 200) {
    throw new ConnectionError(`TikTok did not accept the upload: ${platformError(await readJson(upload), `HTTP ${upload.status}`)}`, 502);
  }
  return { id: publishId, url: null };
}

/** Facebook Reel on the connected Page: start, let Facebook fetch the file, then publish. */
export async function publishFacebookReel(ctx: ConnectionContext, input: { description: string; videoUrl: string }): Promise<PublishedVideo> {
  if (!/^https:\/\//.test(input.videoUrl)) throw new ConnectionError("The video has no public link.", 409);
  const { token, row } = await getAccessToken(ctx, "facebook");
  if (!row.account_id) throw new ConnectionError("The Facebook connection has no Page. Connect Facebook again.", 409);
  const reels = graphUrl(ctx, `${encodeURIComponent(row.account_id)}/video_reels`);
  const form = (fields: Record<string, string>) => ({
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...fields, access_token: token }).toString(),
  });
  const start = await ctx.fetch(reels, form({ upload_phase: "start" }));
  const started = await readJson(start);
  const videoId = typeof started?.video_id === "string" ? started.video_id : null;
  const uploadUrl = typeof started?.upload_url === "string" ? started.upload_url : null;
  if (!start.ok || !videoId || !uploadUrl) throw await graphFailure(ctx, "facebook", started, start.status, "Facebook did not start the Reel");
  if (!/^https:\/\/rupload\.facebook\.com\//.test(uploadUrl)) throw new ConnectionError("Facebook returned an unexpected upload address.", 502);
  const upload = await ctx.fetch(uploadUrl, { method: "POST", headers: { Authorization: `OAuth ${token}`, file_url: input.videoUrl } });
  const uploaded = await readJson(upload);
  if (!upload.ok || uploaded?.success === false) throw await graphFailure(ctx, "facebook", uploaded, upload.status, "Facebook did not take the video");
  const finish = await ctx.fetch(reels, form({ upload_phase: "finish", video_id: videoId, video_state: "PUBLISHED", description: input.description.slice(0, 2200) }));
  const finished = await readJson(finish);
  if (!finish.ok || finished?.success === false) throw await graphFailure(ctx, "facebook", finished, finish.status, "Facebook did not publish the Reel");
  return { id: videoId, url: `https://www.facebook.com/reel/${videoId}` };
}

/**
 * Instagram Reel: Instagram fetches the video, processes it, then it is published. When the
 * processing takes longer than this request, PublishPending carries the container id and the
 * hourly publish job finishes it.
 */
export async function publishInstagramReel(ctx: ConnectionContext, input: { caption: string; videoUrl: string; containerId?: string | null }): Promise<PublishedVideo> {
  const { token, row } = await getAccessToken(ctx, "instagram");
  if (!row.account_id) throw new ConnectionError("The Instagram connection has no account. Connect Instagram again.", 409);
  if (!Array.isArray(row.scopes) || !row.scopes.includes("instagram_content_publish")) throw new ConnectionError("The Instagram connection cannot publish (instagram_content_publish missing). Connect again.", 409);
  const post = (path: string, fields: Record<string, string>) => ctx.fetch(graphUrl(ctx, path), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ ...fields, access_token: token }).toString(),
  });
  let containerId = input.containerId && /^\d{1,40}$/.test(input.containerId) ? input.containerId : null;
  if (!containerId) {
    if (!/^https:\/\//.test(input.videoUrl)) throw new ConnectionError("The video has no public link.", 409);
    const create = await post(`${encodeURIComponent(row.account_id)}/media`, { media_type: "REELS", video_url: input.videoUrl, caption: input.caption.slice(0, 2200), share_to_feed: "true" });
    const created = await readJson(create);
    if (!create.ok || typeof created?.id !== "string") throw await graphFailure(ctx, "instagram", created, create.status, "Instagram did not take the video");
    containerId = created.id as string;
  }
  const delay = ctx.pollDelayMs ?? 5000;
  let status = "IN_PROGRESS";
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0 || input.containerId) await wait(delay);
    const check = await ctx.fetch(`${graphUrl(ctx, encodeURIComponent(containerId))}?${new URLSearchParams({ fields: "status_code,status", access_token: token })}`, { headers: { Accept: "application/json" } });
    const checked = await readJson(check);
    if (!check.ok) throw await graphFailure(ctx, "instagram", checked, check.status, "Instagram did not report on the video");
    status = String(checked?.status_code ?? "IN_PROGRESS");
    if (status === "FINISHED") break;
    if (status === "ERROR" || status === "EXPIRED") {
      throw new ConnectionError(`Instagram could not process the video (${status.toLowerCase()}${checked?.status ? `: ${String(checked.status).slice(0, 200)}` : ""}).`, 502);
    }
    if (status === "PUBLISHED") return { id: containerId, url: null };
  }
  if (status !== "FINISHED") throw new PublishPending("Instagram is still processing the video. The hourly publish job finishes it.", { igContainerId: containerId });
  const publish = await post(`${encodeURIComponent(row.account_id)}/media_publish`, { creation_id: containerId });
  const published = await readJson(publish);
  if (!publish.ok || typeof published?.id !== "string") throw await graphFailure(ctx, "instagram", published, publish.status, "Instagram did not publish the Reel");
  let url: string | null = null;
  try {
    const link = await ctx.fetch(`${graphUrl(ctx, encodeURIComponent(published.id))}?${new URLSearchParams({ fields: "permalink", access_token: token })}`, { headers: { Accept: "application/json" } });
    const linked = await readJson(link);
    url = link.ok && typeof linked?.permalink === "string" && /^https:\/\/(www\.)?instagram\.com\//.test(linked.permalink) ? linked.permalink : null;
  } catch {
    url = null;
  }
  return { id: published.id, url };
}

export interface InstagramCreator {
  username: string;
  name: string | null;
  biography: string | null;
  website: string | null;
  followers: number | null;
  mediaCount: number | null;
  /** Captions of the newest posts, and when the newest went up. */
  recentCaptions: string[];
  lastPostAt: string | null;
  /** Median likes of the newest posts; null when the creator hides likes. */
  medianLikes: number | null;
}

/**
 * Business Discovery: public profile numbers of another Instagram professional
 * account, looked up by its exact username through the connected account.
 * Personal accounts and age-gated accounts are not returned by Instagram.
 */
export async function lookupInstagramCreator(ctx: ConnectionContext, username: string): Promise<InstagramCreator | null> {
  if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new ConnectionError("That is not a valid Instagram username.", 400);
  const { token, row } = await getAccessToken(ctx, "instagram");
  if (!row.account_id) throw new ConnectionError("The Instagram connection has no account. Connect Instagram again.", 409);
  if (!Array.isArray(row.scopes) || !row.scopes.includes("instagram_manage_insights")) {
    throw new ConnectionError("The Instagram connection cannot look up other accounts (instagram_manage_insights missing). Connect Instagram again.", 409);
  }
  const fields = `business_discovery.username(${username}){username,name,biography,website,followers_count,media_count,media.limit(6){timestamp,caption,like_count}}`;
  const response = await ctx.fetch(`${graphUrl(ctx, encodeURIComponent(row.account_id))}?${new URLSearchParams({ fields, access_token: token })}`, { headers: { Accept: "application/json" } });
  const body = await readJson(response);
  if (!response.ok) {
    // 110 / subcode 2207013: the username is not a professional account (or does not exist).
    if (body?.error?.code === 110 || body?.error?.error_subcode === 2207013 || /cannot be found|not.*business/i.test(String(body?.error?.message ?? body?.error?.error_user_msg ?? ""))) return null;
    throw await graphFailure(ctx, "instagram", body, response.status, "Instagram did not return the account");
  }
  const found = body?.business_discovery;
  if (!found || typeof found.username !== "string") return null;
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null);
  const text = (value: unknown, max: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null);
  const website = text(found.website, 500);
  return {
    username: found.username.toLowerCase(),
    name: text(found.name, 200),
    biography: text(found.biography, 1000),
    website: website && /^https?:\/\//i.test(website) ? website : null,
    followers: count(found.followers_count),
    mediaCount: count(found.media_count),
    recentCaptions: (Array.isArray(found.media?.data) ? found.media.data : []).map((item: any) => text(item?.caption, 200)).filter((item: string | null): item is string => Boolean(item)).slice(0, 6),
    lastPostAt: (Array.isArray(found.media?.data) ? found.media.data : []).map((item: any) => (typeof item?.timestamp === "string" ? item.timestamp : "")).filter(Boolean).sort().pop() ?? null,
    medianLikes: median((Array.isArray(found.media?.data) ? found.media.data : []).map((item: any) => item?.like_count).filter((value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0)),
  };
}

export const INSTAGRAM_HASHTAG_APPROVAL = "Instagram's hashtag search needs Meta's approval of the \"Instagram Public Content Access\" feature for your Meta app (App Review). Until then the reels learn from the example videos you add.";

/**
 * Top reels of a hashtag, through Instagram's official hashtag search (needs the
 * Instagram Public Content Access feature; at most 30 different hashtags per 7 days).
 * Instagram returns captions, likes and comments, never view counts or the video.
 */
export async function searchInstagramHashtagReels(ctx: ConnectionContext, hashtag: string): Promise<InstagramReel[]> {
  const tag = hashtag.replace(/^#/, "").toLowerCase();
  if (!/^[a-z0-9_]{2,60}$/.test(tag)) throw new ConnectionError("That is not a valid hashtag.", 400);
  const { token, row } = await getAccessToken(ctx, "instagram");
  if (!row.account_id) throw new ConnectionError("The Instagram connection has no account. Connect Instagram again.", 409);
  const fail = async (response: Response, body: any, what: string) => {
    const code = body?.error?.code;
    if (code === 10 || code === 200 || code === 3 || /permission|public content|not.*access/i.test(String(body?.error?.message ?? ""))) return new ConnectionError(INSTAGRAM_HASHTAG_APPROVAL, 403);
    if (code === 4 || code === 32 || code === 613 || body?.error?.error_subcode === 2207009) return new ConnectionError("Instagram's limit of 30 different hashtags a week is reached. It searches again next week.", 429);
    return graphFailure(ctx, "instagram", body, response.status, what);
  };
  const found = await ctx.fetch(`${graphUrl(ctx, "ig_hashtag_search")}?${new URLSearchParams({ user_id: row.account_id, q: tag, access_token: token })}`, { headers: { Accept: "application/json" } });
  const foundBody = await readJson(found);
  if (!found.ok) throw await fail(found, foundBody, "Instagram did not find the hashtag");
  const hashtagId = foundBody?.data?.[0]?.id;
  if (typeof hashtagId !== "string" || !/^\d+$/.test(hashtagId)) return [];
  const fields = "id,caption,media_type,media_product_type,like_count,comments_count,permalink,timestamp";
  const media = await ctx.fetch(`${graphUrl(ctx, `${hashtagId}/top_media`)}?${new URLSearchParams({ user_id: row.account_id, fields, limit: "50", access_token: token })}`, { headers: { Accept: "application/json" } });
  const body = await readJson(media);
  if (!media.ok) throw await fail(media, body, "Instagram did not return the top reels");
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
  return (Array.isArray(body?.data) ? body.data : [])
    .filter((item: any) => typeof item?.id === "string" && typeof item?.permalink === "string")
    .map((item: any) => ({
      id: `ig:${item.id}`,
      url: item.permalink,
      caption: typeof item.caption === "string" ? item.caption.slice(0, 600) : "",
      likes: count(item.like_count),
      comments: count(item.comments_count),
      isVideo: item.media_type === "VIDEO" || item.media_product_type === "REELS",
      postedAt: typeof item.timestamp === "string" ? item.timestamp : null,
    }));
}

/**
 * The recent posts of another Instagram professional account (Business Discovery,
 * through the connected account): the reels with their captions and likes. Null
 * when the account is personal, age-gated or does not exist.
 */
/** Pages of 50 posts read further back when a linked reel is not among an account's latest posts. */
export const ACCOUNT_LOOKBACK_PAGES = 5;

export async function instagramAccountReels(ctx: ConnectionContext, username: string, lookFor: string[] = []): Promise<{ username: string; followers: number | null; reels: InstagramReel[] } | null> {
  if (!/^[a-z0-9._]{1,30}$/.test(username)) throw new ConnectionError("That is not a valid Instagram username.", 400);
  const { token, row } = await getAccessToken(ctx, "instagram");
  if (!row.account_id) throw new ConnectionError("The Instagram connection has no account. Connect Instagram again.", 409);
  if (!Array.isArray(row.scopes) || !row.scopes.includes("instagram_manage_insights")) {
    throw new ConnectionError("The Instagram connection cannot look up other accounts (instagram_manage_insights missing). Connect Instagram again.", 409);
  }
  const page = async (after: string | null) => {
    const media = after ? `media.after(${after}).limit(50)` : "media.limit(50)";
    const fields = `business_discovery.username(${username}){username,followers_count,${media}{id,caption,media_type,media_product_type,like_count,comments_count,permalink,timestamp}}`;
    const response = await ctx.fetch(`${graphUrl(ctx, encodeURIComponent(row.account_id))}?${new URLSearchParams({ fields, access_token: token })}`, { headers: { Accept: "application/json" } });
    return { response, body: await readJson(response) };
  };
  const { response, body } = await page(null);
  if (!response.ok) {
    if (body?.error?.code === 110 || body?.error?.error_subcode === 2207013 || /cannot be found|not.*business/i.test(String(body?.error?.message ?? body?.error?.error_user_msg ?? ""))) return null;
    throw await graphFailure(ctx, "instagram", body, response.status, "Instagram did not return the account");
  }
  const found = body?.business_discovery;
  if (!found || typeof found.username !== "string") return null;
  const items: any[] = Array.isArray(found.media?.data) ? [...found.media.data] : [];
  // A linked reel older than the latest 50 posts: read further back, a page at a time, until it is found.
  const code = (url: string) => /\/(?:reel|reels|p)\/([A-Za-z0-9_-]+)/.exec(url)?.[1] ?? "";
  const missing = () => lookFor.filter((wanted) => !items.some((item) => typeof item?.permalink === "string" && code(item.permalink) === wanted));
  let after: string | null = typeof found.media?.paging?.cursors?.after === "string" && found.media?.paging?.next ? found.media.paging.cursors.after : null;
  for (let pages = 0; pages < ACCOUNT_LOOKBACK_PAGES && after && missing().length; pages++) {
    const older = await page(after);
    if (!older.response.ok) break;
    const media = older.body?.business_discovery?.media;
    const data: any[] = Array.isArray(media?.data) ? media.data : [];
    const wanted = new Set(missing());
    // Only the linked reels are kept from older pages; the weekly picks stay on recent posts.
    items.push(...data.filter((item) => typeof item?.permalink === "string" && wanted.has(code(item.permalink))));
    after = typeof media?.paging?.cursors?.after === "string" && media?.paging?.next ? media.paging.cursors.after : null;
  }
  const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
  const reels = items
    .filter((item: any) => typeof item?.id === "string" && typeof item?.permalink === "string")
    .map((item: any) => ({
      id: `ig:${item.id}`,
      url: item.permalink,
      caption: typeof item.caption === "string" ? item.caption.slice(0, 600) : "",
      likes: count(item.like_count),
      comments: count(item.comments_count),
      isVideo: item.media_type === "VIDEO" || item.media_product_type === "REELS",
      postedAt: typeof item.timestamp === "string" ? item.timestamp : null,
    }));
  return { username: found.username.toLowerCase(), followers: typeof found.followers_count === "number" ? found.followers_count : null, reels };
}

/**
 * The account behind a public reel link, through Meta's official oEmbed
 * endpoint with the app's own token. Needs the "oEmbed Read" feature on the
 * Meta app; null when Meta does not say.
 */
export async function instagramReelOwner(ctx: ConnectionContext, reelUrl: string): Promise<string | null> {
  const client = ctx.oauthClients.instagram ?? ctx.oauthClients.facebook;
  if (!client) return null;
  const params = new URLSearchParams({ url: reelUrl, fields: "author_name", access_token: `${client.clientId}|${client.clientSecret}` });
  try {
    const response = await ctx.fetch(`${graphUrl(ctx, "instagram_oembed")}?${params}`, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    const body = await readJson(response);
    const name = typeof body?.author_name === "string" ? body.author_name.trim().replace(/^@/, "").toLowerCase() : "";
    return /^[a-z0-9._]{1,30}$/.test(name) ? name : null;
  } catch {
    return null;
  }
}

/** YouTube Short: a resumable upload of the vertical video. */
export async function publishYouTubeShort(ctx: ConnectionContext, input: { title: string; description: string; video: Uint8Array }): Promise<PublishedVideo> {
  if (!input.video.length) throw new ConnectionError("The video is empty.", 400);
  const { token, row } = await getAccessToken(ctx, "google");
  if (!Array.isArray(row.scopes) || !row.scopes.includes(GOOGLE_SCOPES.youtubeUpload)) {
    throw new ConnectionError("The Google connection cannot upload to YouTube (youtube.upload missing). Connect Google again and allow YouTube uploads.", 409);
  }
  // YouTube titles cannot contain < or >.
  const title = input.title.replace(/[<>]/g, "").trim().slice(0, 100) || "Subveris";
  const start = await ctx.fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(input.video.length),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify({
      snippet: { title, description: input.description.replace(/[<>]/g, "").slice(0, 5000), categoryId: "26" },
      status: { privacyStatus: "public", selfDeclaredMadeForKids: false },
    }),
  });
  const location = start.headers.get("location");
  if (!start.ok || !location) {
    const body = await readJson(start);
    if (start.status === 401) await markConnectionProblem(ctx, "google", "expired", "Google rejected the token. Connect again.");
    const quota = /quota/i.test(JSON.stringify(body ?? {})) ? " The daily YouTube upload quota is used up; it is tried again later." : "";
    throw new ConnectionError(`YouTube did not start the upload: ${platformError(body, `HTTP ${start.status}`)}.${quota}`, start.status === 401 ? 409 : 502, start.status === 401);
  }
  if (!/^https:\/\/www\.googleapis\.com\/upload\//.test(location)) throw new ConnectionError("YouTube returned an unexpected upload address.", 502);
  const upload = await ctx.fetch(location, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "video/mp4" }, body: new Uint8Array(input.video) });
  const body = await readJson(upload);
  if (!upload.ok || typeof body?.id !== "string") throw new ConnectionError(`YouTube did not take the video: ${platformError(body, `HTTP ${upload.status}`)}`, 502);
  const privacy = body?.status?.privacyStatus;
  return {
    id: body.id,
    url: `https://www.youtube.com/shorts/${body.id}`,
    // Videos uploaded through an API project Google has not audited stay private.
    note: privacy && privacy !== "public" ? `YouTube set the video to ${privacy}. Uploads from an API project Google has not audited stay private: make it public in YouTube Studio, or ask Google for an audit.` : null,
  };
}

// ---------------------------------------------------------------------------
// Bing Webmaster (API key)
// ---------------------------------------------------------------------------

export async function bingQueryReport(ctx: ConnectionContext, apiKey: string, siteUrl: string, days: number) {
  const url = `https://ssl.bing.com/webmaster/api.svc/json/GetQueryStats?siteUrl=${encodeURIComponent(siteUrl)}&apikey=${encodeURIComponent(apiKey)}`;
  const response = await ctx.fetch(url, { headers: { Accept: "application/json" } });
  const body = await readJson(response);
  if (!response.ok) throw new ConnectionError(`Bing: ${platformError(body, `HTTP ${response.status}`)}`, 502);
  const since = ctx.now().getTime() - days * 86_400_000;
  const totals = new Map<string, { query: string; clicks: number; impressions: number; positionSum: number; rows: number }>();
  for (const item of body.d ?? []) {
    const match = /\/Date\((\d+)/.exec(String(item.Date ?? ""));
    if (match && Number(match[1]) < since) continue;
    const query = String(item.Query ?? "");
    const entry = totals.get(query) ?? { query, clicks: 0, impressions: 0, positionSum: 0, rows: 0 };
    entry.clicks += Number(item.Clicks ?? 0);
    entry.impressions += Number(item.Impressions ?? 0);
    entry.positionSum += Number(item.AvgImpressionPosition ?? 0);
    entry.rows += 1;
    totals.set(query, entry);
  }
  const queries = Array.from(totals.values())
    .map((entry) => ({ query: entry.query, clicks: entry.clicks, impressions: entry.impressions, ctr: entry.impressions ? entry.clicks / entry.impressions : 0, position: entry.rows ? entry.positionSum / entry.rows : 0 }))
    .sort((a, b) => b.impressions - a.impressions);
  return {
    siteUrl,
    totals: queries.reduce((sum, item) => ({ clicks: sum.clicks + item.clicks, impressions: sum.impressions + item.impressions }), { clicks: 0, impressions: 0 }),
    queries: queries.slice(0, 50),
  };
}

// ---------------------------------------------------------------------------
// The team's own audience: followers of the connected accounts, and reactions
// and comments on the posts Subveris published. Read once a week; a number
// that cannot be read stays unknown (it is never guessed).
// ---------------------------------------------------------------------------

export interface PublishedPostRef {
  /** The marketing action id. */
  id: string;
  platform: string;
  resultUrl: string;
}

export interface OwnAudience {
  followers: Record<string, number>;
  engagement: Record<string, { reactions: number; comments: number; shares: number }>;
  problems: string[];
}

const wholeNumber = (value: unknown) => {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
};

/** The post id in a published post's link, for the platforms whose numbers can be read. */
export function publishedPostId(platform: string, url: string): string | null {
  if (platform === "facebook") return url.match(/^https:\/\/www\.facebook\.com\/(\d+_\d+|\d+)\/?$/)?.[1] ?? null;
  if (platform === "x") return url.match(/\/status\/(\d{5,25})/)?.[1] ?? null;
  return null;
}

export async function readOwnAudience(ctx: ConnectionContext, input: { connected: string[]; youtube: boolean; posts: PublishedPostRef[] }): Promise<OwnAudience> {
  const followers: Record<string, number> = {};
  const engagement: OwnAudience["engagement"] = {};
  const problems: string[] = [];
  const attempt = async (label: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (error: any) {
      problems.push(`${label}: ${String(error?.message || error).slice(0, 200)}`);
    }
  };

  if (input.connected.includes("facebook")) {
    await attempt("Facebook", async () => {
      const { token, row } = await getAccessToken(ctx, "facebook");
      if (!row.account_id) throw new ConnectionError("no Page is connected", 409);
      const response = await ctx.fetch(`${graphUrl(ctx, encodeURIComponent(row.account_id))}?${new URLSearchParams({ fields: "followers_count,fan_count", access_token: token })}`, { headers: { Accept: "application/json" } });
      const body = await readJson(response);
      if (!response.ok) throw new ConnectionError(platformError(body, `HTTP ${response.status}`));
      const value = wholeNumber(body?.followers_count) ?? wholeNumber(body?.fan_count);
      if (value !== null) followers.facebook = value;
      for (const post of input.posts.filter((item) => item.platform === "facebook").slice(0, 20)) {
        const postId = publishedPostId("facebook", post.resultUrl);
        if (!postId) continue;
        const fields = "reactions.summary(total_count).limit(0),comments.summary(total_count).limit(0),shares";
        const res = await ctx.fetch(`${graphUrl(ctx, encodeURIComponent(postId))}?${new URLSearchParams({ fields, access_token: token })}`, { headers: { Accept: "application/json" } });
        const data = await readJson(res);
        if (!res.ok) continue;
        const reactions = wholeNumber(data?.reactions?.summary?.total_count);
        const comments = wholeNumber(data?.comments?.summary?.total_count);
        if (reactions === null || comments === null) continue;
        engagement[post.id] = { reactions, comments, shares: wholeNumber(data?.shares?.count) ?? 0 };
      }
    });
  }

  if (input.connected.includes("instagram")) {
    await attempt("Instagram", async () => {
      const { token, row } = await getAccessToken(ctx, "instagram");
      if (!row.account_id) throw new ConnectionError("no account is connected", 409);
      const response = await ctx.fetch(`${graphUrl(ctx, encodeURIComponent(row.account_id))}?${new URLSearchParams({ fields: "followers_count", access_token: token })}`, { headers: { Accept: "application/json" } });
      const body = await readJson(response);
      if (!response.ok) throw new ConnectionError(platformError(body, `HTTP ${response.status}`));
      const value = wholeNumber(body?.followers_count);
      if (value !== null) followers.instagram = value;
    });
  }

  if (input.connected.includes("x")) {
    await attempt("X", async () => {
      const { token } = await getAccessToken(ctx, "x");
      const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
      const response = await ctx.fetch("https://api.x.com/2/users/me?user.fields=public_metrics", { headers });
      const body = await readJson(response);
      if (!response.ok) throw new ConnectionError(platformError(body, `HTTP ${response.status}`));
      const value = wholeNumber(body?.data?.public_metrics?.followers_count);
      if (value !== null) followers.x = value;
      const posts = input.posts.filter((item) => item.platform === "x").map((item) => ({ id: item.id, postId: publishedPostId("x", item.resultUrl) })).filter((item) => item.postId).slice(0, 20);
      if (!posts.length) return;
      const res = await ctx.fetch(`https://api.x.com/2/tweets?${new URLSearchParams({ ids: posts.map((item) => item.postId).join(","), "tweet.fields": "public_metrics" })}`, { headers });
      const data = await readJson(res);
      if (!res.ok) throw new ConnectionError(`post numbers: ${platformError(data, `HTTP ${res.status}`)}`);
      for (const tweet of Array.isArray(data?.data) ? data.data : []) {
        const post = posts.find((item) => item.postId === tweet?.id);
        const metrics = tweet?.public_metrics;
        if (!post || !metrics) continue;
        engagement[post.id] = {
          reactions: wholeNumber(metrics.like_count) ?? 0,
          comments: (wholeNumber(metrics.reply_count) ?? 0) + (wholeNumber(metrics.quote_count) ?? 0),
          shares: wholeNumber(metrics.retweet_count) ?? 0,
        };
      }
    });
  }

  if (input.youtube) {
    await attempt("YouTube", async () => {
      const { token } = await getAccessToken(ctx, "google");
      const body = await googleGet(ctx, "https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true", token);
      const stats = body?.items?.[0]?.statistics;
      if (!stats || stats.hiddenSubscriberCount === true) return;
      const value = wholeNumber(stats.subscriberCount);
      if (value !== null) followers.youtube = value;
    });
  }

  return { followers, engagement, problems };
}
