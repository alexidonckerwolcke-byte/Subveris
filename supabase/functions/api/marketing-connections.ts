// Marketing platform, Phase 2: OAuth connections and the platform API calls.
// Only official APIs: Google (Search Console, GA4, YouTube Data), LinkedIn
// (Share on LinkedIn) and Bing Webmaster. Tokens are stored encrypted
// (AES-GCM, MARKETING_TOKEN_KEY) and never leave the server.
// Kept free of Deno-only APIs so it can be unit tested with vitest.

import { decryptToken, encryptToken } from "./marketing-crypto.ts";

export type OAuthProvider = "google" | "linkedin";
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
}

export const GOOGLE_SCOPES = {
  searchConsole: "https://www.googleapis.com/auth/webmasters.readonly",
  analytics: "https://www.googleapis.com/auth/analytics.readonly",
  youtube: "https://www.googleapis.com/auth/youtube.readonly",
} as const;

export const OAUTH_PROVIDERS: Record<OAuthProvider, {
  authorizeUrl: string;
  tokenUrl: string;
  revokeUrl: string;
  scopes: string[];
  pkce: boolean;
  extraParams: Record<string, string>;
}> = {
  google: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    revokeUrl: "https://oauth2.googleapis.com/revoke",
    scopes: ["openid", "email", GOOGLE_SCOPES.searchConsole, GOOGLE_SCOPES.analytics, GOOGLE_SCOPES.youtube],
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
};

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
    return provider === "google"
      ? "Set GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET first."
      : "Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET first.";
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
    client_id: ctx.oauthClients[provider]!.clientId,
    redirect_uri: oauthRedirectUri(ctx.appOrigin),
    scope: config.scopes.join(" "),
    state,
    ...config.extraParams,
  });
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
  const message = body?.error_description || body?.error?.message || body?.message || (typeof body?.error === "string" ? body.error : null);
  return String(message || fallback).slice(0, 300);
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
  const provider = row.provider as OAuthProvider;
  const client = ctx.oauthClients[provider];
  if (!client) throw new ConnectionError("This platform is not configured on the server.", 503);

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    redirect_uri: oauthRedirectUri(ctx.appOrigin),
    client_id: client.clientId,
    client_secret: client.clientSecret,
  });
  if (row.code_verifier) body.set("code_verifier", row.code_verifier);
  const response = await ctx.fetch(OAUTH_PROVIDERS[provider].tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
  });
  const tokens = await readJson(response);
  if (!response.ok || typeof tokens.access_token !== "string") {
    throw new ConnectionError(`${provider === "google" ? "Google" : "LinkedIn"} refused the sign-in: ${platformError(tokens, `HTTP ${response.status}`)}`, 502);
  }

  const scopes = typeof tokens.scope === "string" ? tokens.scope.split(/[\s,]+/).filter(Boolean) : OAUTH_PROVIDERS[provider].scopes;
  let accountLabel: string | null = null;
  let accountId: string | null = null;
  const idToken = decodeJwtPayload(tokens.id_token);
  if (provider === "google") {
    accountLabel = typeof idToken?.email === "string" ? idToken.email : null;
    accountId = typeof idToken?.sub === "string" ? idToken.sub : null;
  } else {
    const info = await ctx.fetch("https://api.linkedin.com/v2/userinfo", { headers: { Authorization: `Bearer ${tokens.access_token}` } });
    const profile = await readJson(info);
    if (!info.ok || typeof profile.sub !== "string") throw new ConnectionError(`LinkedIn did not return your profile: ${platformError(profile, `HTTP ${info.status}`)}`, 502);
    accountId = `urn:li:person:${profile.sub}`;
    accountLabel = typeof profile.name === "string" ? profile.name : null;
  }

  const now = ctx.now();
  const expiresIn = Number(tokens.expires_in);
  const { data: existing } = await ctx.db.from("marketing_integrations").select("refresh_token_encrypted").eq("provider", provider).maybeSingle();
  const { error } = await ctx.db.from("marketing_integrations").upsert({
    provider,
    status: "connected",
    account_label: accountLabel,
    account_id: accountId,
    scopes,
    access_token_encrypted: await encryptToken(tokens.access_token, ctx.tokenKey),
    // Google sends a refresh token only on the first consent; keep the old one otherwise.
    refresh_token_encrypted: typeof tokens.refresh_token === "string" ? await encryptToken(tokens.refresh_token, ctx.tokenKey) : existing?.refresh_token_encrypted ?? null,
    token_expires_at: Number.isFinite(expiresIn) && expiresIn > 0 ? new Date(now.getTime() + expiresIn * 1000).toISOString() : null,
    last_error: null,
    connected_by: ctx.userId,
    connected_at: now.toISOString(),
    updated_at: now.toISOString(),
  }, { onConflict: "provider" });
  if (error) throw error;
  return { provider, accountLabel, scopes };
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
    throw new ConnectionError(`${provider === "google" ? "Google" : "LinkedIn"} is not connected.`, 409, row?.status === "expired");
  }
  const expiresAt = row.token_expires_at ? new Date(row.token_expires_at).getTime() : Infinity;
  if (expiresAt - ctx.now().getTime() > 60_000) {
    return { token: await decryptToken(row.access_token_encrypted, ctx.tokenKey), row };
  }
  if (!row.refresh_token_encrypted) {
    await markConnectionProblem(ctx, provider, "expired", "The access token expired. Connect again.");
    throw new ConnectionError(`The ${provider === "google" ? "Google" : "LinkedIn"} connection expired. Connect again.`, 409, true);
  }
  const client = ctx.oauthClients[provider];
  if (!client) throw new ConnectionError("This platform is not configured on the server.", 503);
  const response = await ctx.fetch(OAUTH_PROVIDERS[provider].tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: await decryptToken(row.refresh_token_encrypted, ctx.tokenKey),
      client_id: client.clientId,
      client_secret: client.clientSecret,
    }).toString(),
  });
  const tokens = await readJson(response);
  if (!response.ok || typeof tokens.access_token !== "string") {
    const revoked = tokens?.error === "invalid_grant";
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
  await ctx.db.from("marketing_integrations").update(update).eq("provider", provider);
  return { token: tokens.access_token, row: { ...row, ...update } };
}

export async function disconnect(ctx: ConnectionContext, provider: OAuthProvider): Promise<{ revoked: boolean }> {
  const { data: row } = await ctx.db.from("marketing_integrations").select("*").eq("provider", provider).maybeSingle();
  let revoked = false;
  if (row?.access_token_encrypted && ctx.tokenKey) {
    try {
      const token = row.refresh_token_encrypted
        ? await decryptToken(row.refresh_token_encrypted, ctx.tokenKey)
        : await decryptToken(row.access_token_encrypted, ctx.tokenKey);
      const client = ctx.oauthClients[provider];
      const body = new URLSearchParams({ token });
      if (provider === "linkedin" && client) {
        body.set("client_id", client.clientId);
        body.set("client_secret", client.clientSecret);
      }
      const response = await ctx.fetch(OAUTH_PROVIDERS[provider].revokeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      revoked = response.ok;
    } catch (error) {
      console.warn("[Marketing] Token revoke failed:", error);
    }
  }
  const { error } = await ctx.db.from("marketing_integrations").delete().eq("provider", provider);
  if (error) throw error;
  return { revoked };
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
}

export async function searchYouTubeChannels(ctx: ConnectionContext, query: string, regionCode: string | null): Promise<YouTubeChannelCandidate[]> {
  const { token, row } = await getAccessToken(ctx, "google");
  requireScope(row, GOOGLE_SCOPES.youtube, "YouTube");
  const params = new URLSearchParams({ part: "snippet", type: "channel", q: query, maxResults: "15" });
  if (regionCode) params.set("regionCode", regionCode);
  const search = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/search?${params}`, token);
  const ids: string[] = (search.items ?? []).map((item: any) => item.id?.channelId ?? item.snippet?.channelId).filter(Boolean);
  if (!ids.length) return [];
  const details = await googleGet(ctx, `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&id=${ids.map(encodeURIComponent).join(",")}`, token);
  return (details.items ?? []).map((item: any) => ({
    channelId: item.id,
    name: String(item.snippet?.title ?? item.id),
    handle: item.snippet?.customUrl ?? null,
    url: `https://www.youtube.com/channel/${item.id}`,
    subscribers: item.statistics?.hiddenSubscriberCount ? null : Number(item.statistics?.subscriberCount ?? 0),
    videos: item.statistics?.videoCount !== undefined ? Number(item.statistics.videoCount) : null,
    country: typeof item.snippet?.country === "string" ? item.snippet.country.toUpperCase() : null,
    description: String(item.snippet?.description ?? "").slice(0, 300),
  }));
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
