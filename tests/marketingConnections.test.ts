import { describe, expect, it } from "vitest";
import { handleMarketingRequest, INTEGRATIONS, integrationStatus, modeAllowed, type MarketingContext } from "../supabase/functions/api/marketing";
import { decryptToken, encryptToken } from "../supabase/functions/api/marketing-crypto";
import { findSeoOpportunities, GOOGLE_SCOPES, sha256Hex } from "../supabase/functions/api/marketing-connections";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER_ADMIN = "aaaaaaaa-0000-4000-8000-000000000009";
const TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");
const NOW = new Date("2026-12-16T10:00:00Z");
const ALL_GOOGLE_SCOPES = `openid https://www.googleapis.com/auth/userinfo.email ${GOOGLE_SCOPES.searchConsole} ${GOOGLE_SCOPES.analytics} ${GOOGLE_SCOPES.youtube} ${GOOGLE_SCOPES.youtubeUpload}`;

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });

const b64url = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const idToken = (claims: object) => `${b64url({ alg: "RS256" })}.${b64url(claims)}.sig`;

type Call = { url: string; init?: RequestInit };
type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function fakeFetch(routes: [RegExp, Handler][]) {
  const calls: Call[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const route = routes.find(([pattern]) => pattern.test(url));
    if (!route) return new Response(JSON.stringify({ error: { message: `no route for ${url}` } }), { status: 404 });
    return route[1](url, init);
  };
  return { fetch, calls };
}

const jsonResponse = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function setup(options: { routes?: [RegExp, Handler][]; ctx?: Partial<MarketingContext>; userId?: string | null } = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const { fetch, calls } = fakeFetch(options.routes ?? []);
  const ctx: MarketingContext = {
    db,
    userId: options.userId === undefined ? ADMIN : options.userId,
    adminUserIds: [ADMIN, OTHER_ADMIN],
    json,
    llm: { name: "test", generate: async () => "Post text from the model" },
    configuredSecrets: ["GEMINI_API_KEY", "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "MARKETING_TOKEN_KEY"],
    now: () => NOW,
    sleep: async () => {},
    fetch,
    tokenKey: TOKEN_KEY,
    oauthClients: { google: { clientId: "g-client", clientSecret: "g-secret" }, linkedin: { clientId: "li-client", clientSecret: "li-secret" } },
    appOrigin: "https://subveris.com",
    ...options.ctx,
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    return { status: res!.status, body: await res!.json() };
  };
  return { ctx, tables, call, calls };
}

async function connectedRow(provider: "google" | "linkedin", overrides: Record<string, unknown> = {}) {
  return {
    provider,
    status: "connected",
    account_label: provider === "google" ? "me@subveris.example" : "Alexi",
    account_id: provider === "linkedin" ? "urn:li:person:abc123" : "g-sub",
    scopes: provider === "google" ? ALL_GOOGLE_SCOPES.split(" ") : ["openid", "profile", "w_member_social"],
    access_token_encrypted: await encryptToken(`${provider}-access`, TOKEN_KEY),
    refresh_token_encrypted: await encryptToken(`${provider}-refresh`, TOKEN_KEY),
    token_expires_at: new Date(NOW.getTime() + 3600_000).toISOString(),
    metadata: {},
    ...overrides,
  };
}

// ---------------------------------------------------------------------------

describe("OAuth connect flow", () => {
  it("refuses to start without the token key or client secrets", async () => {
    const noKey = await setup({ ctx: { tokenKey: null } }).call("POST", "/marketing/oauth/start", { provider: "google" });
    expect(noKey.status).toBe(503);
    expect(noKey.body.error).toMatch(/MARKETING_TOKEN_KEY/);
    const noClient = await setup({ ctx: { oauthClients: {} } }).call("POST", "/marketing/oauth/start", { provider: "linkedin" });
    expect(noClient.status).toBe(503);
    expect(noClient.body.error).toMatch(/LINKEDIN_CLIENT_ID/);
    expect((await setup().call("POST", "/marketing/oauth/start", { provider: "myspace" })).status).toBe(400);
  });

  it("builds a Google consent URL with PKCE and stores only a hash of the state", async () => {
    const { call, tables } = setup();
    const started = await call("POST", "/marketing/oauth/start", { provider: "google" });
    expect(started.status).toBe(200);
    const url = new URL(started.body.url);
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("g-client");
    expect(url.searchParams.get("redirect_uri")).toBe("https://subveris.com/marketing/oauth/callback");
    expect(url.searchParams.get("scope")).toContain(GOOGLE_SCOPES.searchConsole);
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const state = url.searchParams.get("state")!;
    expect(tables.marketing_oauth_states).toHaveLength(1);
    expect(tables.marketing_oauth_states[0].state_hash).toBe(await sha256Hex(state));
    expect(JSON.stringify(tables.marketing_oauth_states)).not.toContain(state);
  });

  it("completes Google: exchanges the code with the PKCE verifier and stores encrypted tokens", async () => {
    const { call, tables, calls } = setup({
      routes: [[/oauth2\.googleapis\.com\/token/, () => jsonResponse({ access_token: "ya29.access", refresh_token: "1//refresh", expires_in: 3599, scope: ALL_GOOGLE_SCOPES, id_token: idToken({ sub: "123", email: "founder@subveris.example" }) })]],
    });
    const state = new URL((await call("POST", "/marketing/oauth/start", { provider: "google" })).body.url).searchParams.get("state");
    const done = await call("POST", "/marketing/oauth/complete", { state, code: "4/abc" });
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ connected: true, provider: "google", accountLabel: "founder@subveris.example" });

    const tokenCall = calls.find((item) => item.url.includes("oauth2.googleapis.com/token"))!;
    const sent = new URLSearchParams(String(tokenCall.init!.body));
    expect(sent.get("code")).toBe("4/abc");
    expect(sent.get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(sent.get("redirect_uri")).toBe("https://subveris.com/marketing/oauth/callback");

    const row = tables.marketing_integrations.find((item) => item.provider === "google")!;
    expect(row.status).toBe("connected");
    expect(row.access_token_encrypted).not.toContain("ya29");
    expect(await decryptToken(row.access_token_encrypted, TOKEN_KEY)).toBe("ya29.access");
    expect(await decryptToken(row.refresh_token_encrypted, TOKEN_KEY)).toBe("1//refresh");
    expect(row.token_expires_at).toBe(new Date(NOW.getTime() + 3599_000).toISOString());
    expect(tables.marketing_oauth_states).toHaveLength(0);

    // Single use: the same state cannot be replayed.
    expect((await call("POST", "/marketing/oauth/complete", { state, code: "4/abc" })).status).toBe(400);

    const integrations = (await call("GET", "/marketing/integrations")).body.integrations;
    expect(integrations.filter((item: any) => item.connection === "google").map((item: any) => item.status)).toEqual(["connected", "connected", "connected", "connected"]);
    expect(JSON.stringify(integrations)).not.toContain("encrypted");
  });

  it("rejects another admin's state, an expired state and a cancelled sign-in", async () => {
    const { call, tables } = setup();
    const state = new URL((await call("POST", "/marketing/oauth/start", { provider: "google" })).body.url).searchParams.get("state");
    const other = await call("POST", "/marketing/oauth/complete", { state, code: "x" }, { userId: OTHER_ADMIN });
    expect(other.status).toBe(403);

    const state2 = new URL((await call("POST", "/marketing/oauth/start", { provider: "google" })).body.url).searchParams.get("state");
    tables.marketing_oauth_states[0].expires_at = new Date(NOW.getTime() - 1000).toISOString();
    expect((await call("POST", "/marketing/oauth/complete", { state: state2, code: "x" })).body.error).toMatch(/10 minutes/);

    const cancelled = await call("POST", "/marketing/oauth/complete", { error: "access_denied" });
    expect(cancelled.body.error).toMatch(/cancelled/);
  });

  it("completes LinkedIn and saves the member URN from userinfo", async () => {
    const { call, tables, calls } = setup({
      routes: [
        [/linkedin\.com\/oauth\/v2\/accessToken/, () => jsonResponse({ access_token: "li-token", expires_in: 5184000, scope: "openid,profile,w_member_social" })],
        [/api\.linkedin\.com\/v2\/userinfo/, () => jsonResponse({ sub: "abc123", name: "Alexi D" })],
      ],
    });
    const started = new URL((await call("POST", "/marketing/oauth/start", { provider: "linkedin" })).body.url);
    expect(started.searchParams.get("code_challenge")).toBeNull();
    expect(started.searchParams.get("scope")).toBe("openid profile w_member_social");
    const done = await call("POST", "/marketing/oauth/complete", { state: started.searchParams.get("state"), code: "li-code" });
    expect(done.body).toMatchObject({ provider: "linkedin", accountLabel: "Alexi D" });
    const row = tables.marketing_integrations.find((item) => item.provider === "linkedin")!;
    expect(row).toMatchObject({ account_id: "urn:li:person:abc123", scopes: ["openid", "profile", "w_member_social"], refresh_token_encrypted: null });
    const sent = new URLSearchParams(String(calls[0].init!.body));
    expect(sent.get("client_secret")).toBe("li-secret");
  });

  it("disconnects: revokes at the platform, deletes tokens and turns automatic mode off", async () => {
    const { call, tables, calls } = setup({ routes: [[/linkedin\.com\/oauth\/v2\/revoke/, () => new Response("", { status: 200 })]] });
    tables.marketing_integrations.push(await connectedRow("linkedin"));
    expect((await call("POST", "/marketing/settings", { agent: "content", mode: "automatic" })).status).toBe(200);
    const result = await call("POST", "/marketing/integrations/disconnect", { provider: "linkedin" });
    expect(result.body).toEqual({ disconnected: true, revoked: true });
    expect(tables.marketing_integrations).toHaveLength(0);
    expect(new URLSearchParams(String(calls[0].init!.body)).get("token")).toBe("linkedin-refresh");
    expect(tables.marketing_settings.find((row) => row.agent === "content")!.mode).toBe("approval");
  });
});

describe("token refresh", () => {
  it("refreshes an expiring Google token and keeps the new one encrypted", async () => {
    const { call, tables, calls } = setup({
      routes: [
        [/oauth2\.googleapis\.com\/token/, () => jsonResponse({ access_token: "fresh-token", expires_in: 3600 })],
        [/webmasters\/v3\/sites$/, () => jsonResponse({ siteEntry: [{ siteUrl: "sc-domain:subveris.com", permissionLevel: "siteOwner" }] })],
        [/searchAnalytics\/query/, () => jsonResponse({ rows: [] })],
      ],
    });
    tables.marketing_integrations.push(await connectedRow("google", { token_expires_at: new Date(NOW.getTime() + 10_000).toISOString() }));
    const report = await call("GET", "/marketing/analytics/search-console");
    expect(report.status).toBe(200);
    expect(new URLSearchParams(String(calls[0].init!.body)).get("grant_type")).toBe("refresh_token");
    const searchCall = calls.find((item) => item.url.includes("searchAnalytics"))!;
    expect((searchCall.init!.headers as Record<string, string>).Authorization).toBe("Bearer fresh-token");
    expect(await decryptToken(tables.marketing_integrations[0].access_token_encrypted, TOKEN_KEY)).toBe("fresh-token");
  });

  it("marks the connection expired when Google answers invalid_grant", async () => {
    const { call, tables } = setup({ routes: [[/oauth2\.googleapis\.com\/token/, () => jsonResponse({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400)]] });
    tables.marketing_integrations.push(await connectedRow("google", { token_expires_at: new Date(NOW.getTime() - 1000).toISOString() }));
    const report = await call("GET", "/marketing/analytics/google-analytics");
    expect(report.status).toBe(409);
    expect(report.body.expired).toBe(true);
    expect(tables.marketing_integrations[0].status).toBe("expired");
    const status = (await call("GET", "/marketing/integrations")).body.integrations.find((item: any) => item.provider === "google_analytics");
    expect(status.status).toBe("expired");
  });
});

describe("analytics", () => {
  it("finds SEO opportunities by rule", () => {
    const rows = [
      { query: "cancel netflix belgium", clicks: 2, impressions: 400, ctr: 0.005, position: 8.2 },
      { query: "subveris", clicks: 50, impressions: 60, ctr: 0.83, position: 1 },
      { query: "subscription tracker", clicks: 1, impressions: 200, ctr: 0.005, position: 2.4 },
      { query: "rare query", clicks: 0, impressions: 5, ctr: 0, position: 9 },
      { query: "page three", clicks: 0, impressions: 90, ctr: 0, position: 34 },
    ];
    const found = findSeoOpportunities(rows);
    expect(found.map((item) => [item.query, item.kind])).toEqual([["cancel netflix belgium", "move_up"], ["subscription tracker", "improve_snippet"]]);
  });

  it("reads Search Console for the subveris.com property, 3 days behind", async () => {
    const bodies: any[] = [];
    const { call, tables, calls } = setup({
      routes: [
        [/webmasters\/v3\/sites$/, () => jsonResponse({ siteEntry: [{ siteUrl: "https://other.example/", permissionLevel: "siteOwner" }, { siteUrl: "sc-domain:subveris.com", permissionLevel: "siteFullUser" }] })],
        [/searchAnalytics\/query/, (_url, init) => {
          const body = JSON.parse(String(init!.body));
          bodies.push(body);
          if (body.dimensions.length === 0) return jsonResponse({ rows: [{ clicks: 12, impressions: 900, ctr: 0.013, position: 14.2 }] });
          if (body.dimensions[0] === "page") return jsonResponse({ rows: [{ keys: ["https://subveris.com/cancel-netflix"], clicks: 5, impressions: 300, ctr: 0.016, position: 9 }] });
          return jsonResponse({ rows: [{ keys: ["cancel netflix"], clicks: 3, impressions: 250, ctr: 0.012, position: 7.5 }] });
        }],
      ],
    });
    tables.marketing_integrations.push(await connectedRow("google"));
    const report = await call("GET", "/marketing/analytics/search-console?days=28");
    expect(report.status).toBe(200);
    expect(report.body).toMatchObject({ site: "sc-domain:subveris.com", startDate: "2026-11-16", endDate: "2026-12-13", totals: { clicks: 12, impressions: 900 } });
    expect(report.body.queries[0]).toMatchObject({ query: "cancel netflix", impressions: 250 });
    expect(report.body.pages[0].page).toBe("https://subveris.com/cancel-netflix");
    expect(report.body.opportunities).toHaveLength(1);
    expect(calls.some((item) => item.url.includes(encodeURIComponent("sc-domain:subveris.com")))).toBe(true);
    expect(bodies.every((body) => body.startDate === "2026-11-16")).toBe(true);
  });

  it("says which permission is missing instead of failing silently", async () => {
    const { call, tables } = setup();
    tables.marketing_integrations.push(await connectedRow("google", { scopes: ["openid", GOOGLE_SCOPES.searchConsole] }));
    const report = await call("GET", "/marketing/analytics/google-analytics");
    expect(report.status).toBe(409);
    expect(report.body.error).toMatch(/Google Analytics permission/);
    const integrations = (await call("GET", "/marketing/integrations")).body.integrations;
    expect(integrations.find((item: any) => item.provider === "google_analytics").status).toBe("missing_permission");
    expect(integrations.find((item: any) => item.provider === "google_search_console").status).toBe("connected");
  });

  it("reads GA4 by channel and source from the Subveris property", async () => {
    const { call, tables, calls } = setup({
      routes: [
        [/accountSummaries/, () => jsonResponse({ accountSummaries: [{ propertySummaries: [{ property: "properties/111", displayName: "Old blog" }, { property: "properties/222", displayName: "Subveris web" }] }] })],
        [/properties\/222:runReport/, (_url, init) => {
          const body = JSON.parse(String(init!.body));
          const rows = body.dimensions[0].name === "sessionDefaultChannelGroup"
            ? [{ dimensionValues: [{ value: "Organic Search" }], metricValues: [{ value: "120" }, { value: "100" }, { value: "6" }] }, { dimensionValues: [{ value: "Direct" }], metricValues: [{ value: "80" }, { value: "70" }, { value: "2" }] }]
            : [{ dimensionValues: [{ value: "google / organic" }], metricValues: [{ value: "120" }, { value: "100" }, { value: "6" }] }];
          return jsonResponse({ rows });
        }],
      ],
    });
    tables.marketing_integrations.push(await connectedRow("google"));
    const report = await call("GET", "/marketing/analytics/google-analytics?days=500");
    expect(report.status).toBe(200);
    expect(report.body).toMatchObject({ property: { id: "222", name: "Subveris web" }, days: 90, totals: { sessions: 200, users: 170, keyEvents: 8 } });
    expect(report.body.sources[0].name).toBe("google / organic");
    expect(calls.some((item) => item.url.includes("properties/111"))).toBe(false);
  });

  it("uses the GA4 property from the secret when set", async () => {
    const { call, tables, calls } = setup({ ctx: { ga4PropertyId: "properties/999" }, routes: [[/properties\/999:runReport/, () => jsonResponse({ rows: [] })]] });
    tables.marketing_integrations.push(await connectedRow("google"));
    expect((await call("GET", "/marketing/analytics/google-analytics")).status).toBe(200);
    expect(calls.some((item) => item.url.includes("accountSummaries"))).toBe(false);
  });

  it("sums Bing query stats for the period and needs an API key", async () => {
    const day = (offset: number) => `/Date(${NOW.getTime() - offset * 86_400_000})/`;
    const { call } = setup({
      ctx: { bing: { apiKey: "bing-key", siteUrl: "https://subveris.com/" } },
      routes: [[/ssl\.bing\.com\/webmaster/, () => jsonResponse({ d: [
        { Query: "cancel spotify", Clicks: 2, Impressions: 40, AvgImpressionPosition: 6, Date: day(3) },
        { Query: "cancel spotify", Clicks: 1, Impressions: 20, AvgImpressionPosition: 8, Date: day(10) },
        { Query: "old query", Clicks: 9, Impressions: 99, AvgImpressionPosition: 1, Date: day(60) },
      ] })]],
    });
    const report = await call("GET", "/marketing/analytics/bing?days=28");
    expect(report.body.queries).toEqual([{ query: "cancel spotify", clicks: 3, impressions: 60, ctr: 0.05, position: 7 }]);
    expect((await setup().call("GET", "/marketing/analytics/bing")).status).toBe(503);
  });
});

describe("YouTube creator search", () => {
  it("maps channels, hides hidden subscriber counts and flags existing leads", async () => {
    const { call, tables, calls } = setup({
      routes: [
        [/youtube\/v3\/search/, () => jsonResponse({ items: [
          { id: { videoId: "v1" }, snippet: { channelId: "UC1", title: "How I budget 1,000 euros", publishedAt: "2026-12-01T10:00:00Z" } },
          { id: { videoId: "v2" }, snippet: { channelId: "UC1", title: "Cancel these subscriptions", publishedAt: "2026-12-10T10:00:00Z" } },
          { id: { videoId: "v3" }, snippet: { channelId: "UC2", title: "Saving tips", publishedAt: "2026-11-20T10:00:00Z" } },
        ] })],
        [/youtube\/v3\/videos/, () => jsonResponse({ items: [
          { id: "v1", snippet: { channelId: "UC1", defaultAudioLanguage: "nl", description: "Zakelijk: geld@gids.example" }, statistics: { viewCount: "4000" } },
          { id: "v2", snippet: { channelId: "UC1", defaultAudioLanguage: "nl" }, statistics: { viewCount: "9000" } },
          { id: "v3", snippet: { channelId: "UC2" }, statistics: { viewCount: "120" } },
        ] })],
        [/youtube\/v3\/channels/, () => jsonResponse({ items: [
          { id: "UC1", snippet: { title: "Geld Gids", customUrl: "@geldgids", country: "be", description: "Budgeting tips" }, statistics: { subscriberCount: "12000", videoCount: "80", hiddenSubscriberCount: false } },
          { id: "UC2", snippet: { title: "Secret Saver" }, statistics: { hiddenSubscriberCount: true, videoCount: "3" } },
        ] })],
      ],
    });
    tables.marketing_integrations.push(await connectedRow("google"));
    await call("POST", "/marketing/leads", { name: "Geld Gids", kind: "creator", website: "https://www.youtube.com/channel/UC1" });
    const result = await call("POST", "/marketing/youtube/search", { query: "budgeting", region: "be" });
    expect(result.status).toBe(200);
    expect(result.body.channels[0]).toMatchObject({ name: "Geld Gids", handle: "@geldgids", subscribers: 12000, country: "BE", alreadyLead: true });
    expect(result.body.channels[0].score).toBeGreaterThan(0);
    expect(result.body.channels[1]).toMatchObject({ subscribers: null, alreadyLead: false });
    expect(calls[0].url).toContain("regionCode=BE");
    // Recent videos, not channel names: what creators make now.
    expect(calls[0].url).toContain("type=video");
    expect(result.body.channels[0]).toMatchObject({ recentTitles: ["How I budget 1,000 euros", "Cancel these subscriptions"], lastVideoAt: "2026-12-10T10:00:00Z", medianViews: 6500, languages: ["nl"], email: "geld@gids.example" });
    expect(result.body.channels[1]).toMatchObject({ medianViews: 120, languages: [] });
    // One call for the views of all videos found.
    expect(calls.filter((item) => item.url.includes("/videos?")).length).toBe(1);
    expect((await call("POST", "/marketing/youtube/search", { query: " " })).status).toBe(400);
  });
});

describe("LinkedIn publishing", () => {
  function linkedInRoutes(status = 201): [RegExp, Handler][] {
    return [[/api\.linkedin\.com\/v2\/ugcPosts/, () => (status === 201
      ? new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:7000" } })
      : jsonResponse({ message: "Not enough permissions" }, status))]];
  }

  async function approvedPost(call: any, platform = "linkedin") {
    const created = await call("POST", "/marketing/actions", { title: "Launch post", body: "We built Subveris.", platform });
    await call("POST", "/marketing/actions/update", { id: created.body.action.id, status: "approved" });
    return created.body.action.id as string;
  }

  it("publishes an approved post as the connected member and records the link", async () => {
    const { call, tables, calls } = setup({ routes: linkedInRoutes() });
    tables.marketing_integrations.push(await connectedRow("linkedin"));
    const id = await approvedPost(call);
    const published = await call("POST", "/marketing/actions/publish", { id });
    expect(published.status).toBe(200);
    expect(published.body.action).toMatchObject({ status: "executed", execution: "connected", resultUrl: "https://www.linkedin.com/feed/update/urn:li:share:7000/" });
    const sent = JSON.parse(String(calls[0].init!.body));
    expect(sent.author).toBe("urn:li:person:abc123");
    expect(sent.specificContent["com.linkedin.ugc.ShareContent"].shareCommentary.text).toBe("We built Subveris.");
    expect((calls[0].init!.headers as Record<string, string>).Authorization).toBe("Bearer linkedin-access");
    expect(tables.marketing_audit_log.some((entry) => entry.action === "action.published")).toBe(true);
    // Not twice.
    expect((await call("POST", "/marketing/actions/publish", { id })).status).toBe(409);
  });

  it("refuses unapproved items, platforms it cannot post to, and a missing connection", async () => {
    const { call, tables } = setup({ routes: linkedInRoutes() });
    const pending = await call("POST", "/marketing/actions", { title: "Draft", body: "x", platform: "linkedin" });
    expect((await call("POST", "/marketing/actions/publish", { id: pending.body.action.id })).status).toBe(409);
    const reddit = await approvedPost(call, "reddit");
    expect((await call("POST", "/marketing/actions/publish", { id: reddit })).body.error).toMatch(/Post it by hand/);
    const notConnected = await call("POST", "/marketing/actions/publish", { id: await approvedPost(call) });
    expect(notConnected.status).toBe(409);
    expect(notConnected.body.action.status).toBe("failed");
    expect(notConnected.body.error).toMatch(/not connected/);
    void tables;
  });

  it("marks the item failed with LinkedIn's reason, and expires the connection on 401", async () => {
    const forbidden = setup({ routes: linkedInRoutes(403) });
    forbidden.tables.marketing_integrations.push(await connectedRow("linkedin"));
    const failed = await forbidden.call("POST", "/marketing/actions/publish", { id: await approvedPost(forbidden.call) });
    expect(failed.status).toBe(502);
    expect(failed.body.action).toMatchObject({ status: "failed", error: "LinkedIn did not publish: Not enough permissions" });

    const unauthorized = setup({ routes: linkedInRoutes(401) });
    unauthorized.tables.marketing_integrations.push(await connectedRow("linkedin"));
    await unauthorized.call("POST", "/marketing/actions/publish", { id: await approvedPost(unauthorized.call) });
    expect(unauthorized.tables.marketing_integrations[0].status).toBe("expired");
  });

  it("stops at the agent's daily limit", async () => {
    const { call, tables } = setup({ routes: linkedInRoutes() });
    tables.marketing_integrations.push(await connectedRow("linkedin"));
    await call("POST", "/marketing/settings", { agent: "content", dailyLimit: 1 });
    expect((await call("POST", "/marketing/actions/publish", { id: await approvedPost(call) })).status).toBe(200);
    const second = await call("POST", "/marketing/actions/publish", { id: await approvedPost(call) });
    expect(second.status).toBe(429);
    expect(second.body.action.status).toBe("approved");
  });

  it("rejects posts over 3000 characters without calling LinkedIn", async () => {
    const { call, tables, calls } = setup({ routes: linkedInRoutes() });
    tables.marketing_integrations.push(await connectedRow("linkedin"));
    const created = await call("POST", "/marketing/actions", { title: "Long", body: "a".repeat(3001), platform: "linkedin" });
    await call("POST", "/marketing/actions/update", { id: created.body.action.id, status: "approved" });
    const result = await call("POST", "/marketing/actions/publish", { id: created.body.action.id });
    expect(result.body.error).toMatch(/3000/);
    expect(calls).toHaveLength(0);
  });
});

describe("automatic mode and scheduling", () => {
  it("allows automatic only for publishing agents with a connected account", async () => {
    expect(modeAllowed("content", "automatic", []).ok).toBe(false);
    expect(modeAllowed("content", "automatic", ["linkedin"]).ok).toBe(true);
    expect(modeAllowed("seo", "automatic", ["linkedin"]).ok).toBe(false);
    const { call, tables } = setup();
    expect((await call("POST", "/marketing/settings", { agent: "content", mode: "automatic" })).status).toBe(409);
    tables.marketing_integrations.push(await connectedRow("linkedin"));
    expect((await call("POST", "/marketing/settings", { agent: "content", mode: "automatic" })).status).toBe(200);
    expect((await call("POST", "/marketing/settings", { agent: "email", mode: "automatic" })).status).toBe(409);
  });

  it("in automatic mode an AI LinkedIn post is approved and published at once; other platforms still wait", async () => {
    const { call, tables, calls } = setup({ routes: [[/ugcPosts/, () => new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:1" } })]] });
    tables.marketing_integrations.push(await connectedRow("linkedin"));
    await call("POST", "/marketing/settings", { agent: "content", mode: "automatic" });
    const linkedin = await call("POST", "/marketing/content/generate", { platform: "linkedin", topic: "Free trials" });
    expect(linkedin.body).toMatchObject({ automatic: true, published: true, action: { status: "executed" } });
    const instagram = await call("POST", "/marketing/content/generate", { platform: "instagram", topic: "Free trials" });
    expect(instagram.body.action.status).toBe("pending");
    expect(calls.filter((item) => item.url.includes("ugcPosts"))).toHaveLength(1);
  });

  it("schedules approved LinkedIn posts and the job publishes only the due ones", async () => {
    const { call, tables, calls } = setup({ routes: [[/ugcPosts/, () => new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:2" } })]] });
    tables.marketing_integrations.push(await connectedRow("linkedin"));
    const make = async () => (await call("POST", "/marketing/actions", { title: "t", body: "b", platform: "linkedin" })).body.action.id as string;
    const due = await make();
    const later = await make();
    const pending = await make();
    expect((await call("POST", "/marketing/actions/update", { id: pending, publishAt: "2026-12-16T09:00:00Z" })).status).toBe(409);
    await call("POST", "/marketing/actions/update", { id: due, status: "approved", publishAt: "2026-12-16T09:00:00Z" });
    await call("POST", "/marketing/actions/update", { id: later, status: "approved", publishAt: "2026-12-20T09:00:00Z" });
    expect((await call("POST", "/marketing/actions/update", { id: later, publishAt: "2027-06-01T00:00:00Z" })).status).toBe(400);

    expect((await call("POST", "/marketing/jobs/publish-due", {}, { userId: null, isJob: false })).status).toBe(403);
    const job = await call("POST", "/marketing/jobs/publish-due", {}, { userId: null, isJob: true });
    expect(job.body).toMatchObject({ checked: 1, published: 1 });
    expect(tables.marketing_actions.find((row) => row.id === due)).toMatchObject({ status: "executed", publish_at: null });
    expect(tables.marketing_actions.find((row) => row.id === later).status).toBe("approved");
    expect(calls.filter((item) => item.url.includes("ugcPosts"))).toHaveLength(1);

    // Rejecting clears the schedule.
    const rejected = await call("POST", "/marketing/actions/update", { id: later, status: "rejected" });
    expect(rejected.body.action.publishAt).toBeNull();
  });
});

describe("publish job resilience", () => {
  it("one post that throws does not stop the others", async () => {
    let first = true;
    const { call, tables } = setup({ routes: [[/ugcPosts/, () => {
      if (first) { first = false; throw new TypeError("connection reset"); }
      return new Response("", { status: 201, headers: { "x-restli-id": "urn:li:share:3" } });
    }]] });
    tables.marketing_integrations.push(await connectedRow("linkedin"));
    const make = async () => (await call("POST", "/marketing/actions", { title: "t", body: "b", platform: "linkedin" })).body.action.id as string;
    const a = await make();
    const b = await make();
    await call("POST", "/marketing/actions/update", { id: a, status: "approved", publishAt: "2026-12-16T08:00:00Z" });
    await call("POST", "/marketing/actions/update", { id: b, status: "approved", publishAt: "2026-12-16T09:00:00Z" });
    const job = await call("POST", "/marketing/jobs/publish-due", {}, { userId: null, isJob: true });
    expect(job.status).toBe(200);
    expect(tables.marketing_actions.find((row) => row.id === a)).toMatchObject({ status: "failed", error: expect.stringContaining("connection reset") });
    expect(tables.marketing_actions.find((row) => row.id === b).status).toBe("executed");
  });
});

describe("integration catalog", () => {
  it("only marks built integrations connectable and never connected without a token row", () => {
    const linkedin = INTEGRATIONS.find((spec) => spec.provider === "linkedin")!;
    expect(integrationStatus(linkedin, null, []).status).toBe("not_configured");
    expect(integrationStatus(linkedin, null, ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET", "MARKETING_TOKEN_KEY"]).status).toBe("ready_to_connect");
    expect(integrationStatus(linkedin, { status: "connected", scopes: ["openid"] }, []).status).toBe("missing_permission");
    const instagram = INTEGRATIONS.find((spec) => spec.provider === "instagram")!;
    expect(integrationStatus(instagram, { status: "connected", scopes: ["instagram_basic"] }, []).status).toBe("missing_permission");
    expect(integrationStatus(instagram, { status: "connected", scopes: ["instagram_content_publish"] }, []).status).toBe("connected");
    const make = INTEGRATIONS.find((spec) => spec.provider === "make")!;
    expect(integrationStatus(make, { status: "connected" }, ["MAKE_WEBHOOK_URL"]).status).toBe("later_phase");
  });
});
