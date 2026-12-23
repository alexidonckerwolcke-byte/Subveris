import { describe, expect, it } from "vitest";
import { handleMarketingRequest, type MarketingContext } from "../supabase/functions/api/marketing";
import { type AutopilotState, parseAutopilotUpdate, planAutopilot, readAutopilotConfig } from "../supabase/functions/api/marketing-autopilot";
import { decryptToken, encryptToken } from "../supabase/functions/api/marketing-crypto";
import { sha256Hex, xPostLength } from "../supabase/functions/api/marketing-connections";
import { cleanChannels, tiktokSlides } from "../supabase/functions/api/marketing-social";
import { makeMarketingFakeDb } from "./helpers/marketingFakeDb";
import { teamAi } from "./helpers/marketingTeamAi";

const ADMIN = "aaaaaaaa-0000-4000-8000-000000000001";
const TOKEN_KEY = Buffer.alloc(32, 3).toString("base64");
const DAY = 86_400_000;
// A Wednesday: a posting day with 3 posts a week (Mon, Wed, Fri).
const NOW = new Date("2026-12-16T07:41:00Z");

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { ...init, headers: { "Content-Type": "application/json" } });
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Call = { url: string; method: string; headers: Record<string, string>; body: string };
type Handler = (call: Call) => Response | Promise<Response>;

function setup(routes: [RegExp, Handler][] = [], ctxOverrides: Partial<MarketingContext> = {}) {
  const { db, tables } = makeMarketingFakeDb();
  const calls: Call[] = [];
  const prompts: string[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const call = { url, method: init?.method ?? "GET", headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? String(init.body) : "" };
    calls.push(call);
    const route = routes.find(([pattern]) => pattern.test(url));
    return route ? route[1](call) : jsonResponse({ error: { message: `no route for ${url}` } }, 404);
  };
  const ctx: MarketingContext = {
    db,
    userId: ADMIN,
    adminUserIds: [ADMIN],
    json,
    llm: { name: "test", generate: teamAi(() => "Do you know what your subscriptions cost? Check at subveris.com", { prompts }) },
    configuredSecrets: ["MARKETING_TOKEN_KEY", "FACEBOOK_APP_ID", "FACEBOOK_APP_SECRET", "X_CLIENT_ID", "X_CLIENT_SECRET", "TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
    now: () => NOW,
    sleep: async () => {},
    fetch,
    tokenKey: TOKEN_KEY,
    oauthClients: {
      facebook: { clientId: "fb-app", clientSecret: "fb-secret" },
      x: { clientId: "x-client", clientSecret: "x-secret" },
      tiktok: { clientId: "tt-key", clientSecret: "tt-secret" },
    },
    appOrigin: "https://subveris.com",
    ...ctxOverrides,
  };
  const call = async (method: string, path: string, body?: unknown, extra: Partial<MarketingContext> = {}) => {
    const url = new URL(`https://subveris.test${path}`);
    const req = new Request(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const res = await handleMarketingRequest(req, url.pathname, url, { ...ctx, ...extra });
    const text = await res!.text();
    return { status: res!.status, body: text ? JSON.parse(text) : null };
  };
  return { ctx, tables, call, calls, prompts };
}

async function row(provider: "facebook" | "x" | "tiktok", overrides: Record<string, unknown> = {}) {
  const base = {
    facebook: { account_id: "111", account_label: "Subveris", scopes: ["pages_show_list", "pages_read_engagement", "pages_manage_posts"], metadata: { pageId: "111", pages: [{ id: "111", name: "Subveris" }, { id: "222", name: "Other Page" }] }, token_expires_at: null },
    x: { account_id: "42", account_label: "@subveris", scopes: ["tweet.read", "tweet.write", "users.read", "offline.access"], metadata: { username: "subveris" }, token_expires_at: new Date(NOW.getTime() + 3600_000).toISOString() },
    tiktok: { account_id: "open-1", account_label: "Subveris", scopes: ["user.info.basic", "video.upload"], metadata: {}, token_expires_at: new Date(NOW.getTime() + 3600_000).toISOString() },
  }[provider];
  return {
    provider,
    status: "connected",
    access_token_encrypted: await encryptToken(`${provider}-access`, TOKEN_KEY),
    refresh_token_encrypted: await encryptToken(`${provider}-refresh`, TOKEN_KEY),
    ...base,
    ...overrides,
  };
}

const form = (call: Call) => new URLSearchParams(call.body);

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

describe("social helpers", () => {
  it("keeps channels known, ordered and unique; LinkedIn only when never set", () => {
    expect(cleanChannels(undefined)).toEqual(["linkedin"]);
    expect(cleanChannels(["tiktok", "x", "x", "instagram", "facebook"])).toEqual(["facebook", "x", "tiktok"]);
    expect(cleanChannels([])).toEqual([]);
  });

  it("counts X length like X: links are 23, emoji double", () => {
    expect(xPostLength("hello")).toBe(5);
    expect(xPostLength("see https://subveris.com/a-very-long-path-that-is-long?utm_source=x")).toBe(4 + 23);
    expect(xPostLength("ok 👍")).toBe(5);
    expect(xPostLength("é".repeat(280))).toBe(280);
  });

  it("picks four TikTok slides: cover, two topic slides, close, from the site", () => {
    const slides = tiktokSlides("Cancelling a subscription without the stress", "nl", "https://subveris.com/");
    expect(slides).toHaveLength(4);
    expect(slides[0]).toBe("https://subveris.com/marketing/tiktok/nl-1.jpg");
    expect(slides[3]).toBe("https://subveris.com/marketing/tiktok/nl-6.jpg");
    expect(slides).toContain("https://subveris.com/marketing/tiktok/nl-5.jpg");
    expect(new Set(slides).size).toBe(4);
    expect(tiktokSlides("Anything", "de", "https://subveris.com")[0]).toBe("https://subveris.com/marketing/tiktok/en-1.jpg");
    // Same topic, same slides.
    expect(tiktokSlides("Some topic", "en", "https://subveris.com")).toEqual(tiktokSlides("Some topic", "en", "https://subveris.com"));
  });
});

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

function state(overrides: Partial<AutopilotState> = {}): AutopilotState {
  return {
    now: NOW,
    config: readAutopilotConfig({ enabled: true, channels: ["linkedin", "facebook", "x", "tiktok"] }),
    modes: { content: "approval", social: "automatic", seo: "approval", leads: "approval", influencer: "approval", email: "manual" },
    llm: true,
    connectedChannels: ["facebook", "x", "tiktok"],
    searchConsole: true,
    youtube: true,
    influencerQueries: 0,
    newsletterSetupMissing: [],
    subscribers: 0,
    postsToday: {},
    recentTopics: [],
    waitingPosts: {},
    searchQueries: [],
    lastNewsletterSentAt: null,
    newsletterEverSent: false,
    openNewsletter: null,
    lastSeoRunAt: new Date(NOW.getTime() - DAY).toISOString(),
    lastInfluencerRunAt: new Date(NOW.getTime() - DAY).toISOString(),
    creatorsWaiting: 5,
    followUps: [],
    newLeads: [],
    pendingSeoTasks: 0,
    advice: [],
    research: false,
    lastVisibilityAt: null,
    speech: true,
    recentReels: [],
    unrenderedReels: 0,
    connectedReelChannels: [],
    ...overrides,
  };
}

describe("Autopilot plan with several channels", () => {
  it("plans one post per chosen channel, all on the same topic", () => {
    const plan = planAutopilot(state());
    const posts = plan.tasks.filter((task) => task.kind.endsWith("_post"));
    expect(posts.map((task) => task.kind)).toEqual(["linkedin_post", "facebook_post", "x_post", "tiktok_post"]);
    expect(new Set(posts.map((task) => task.topic)).size).toBe(1);
    expect(posts.find((task) => task.kind === "linkedin_post")).toMatchObject({ publish: false, reason: expect.stringContaining("LinkedIn is not connected") });
    expect(posts.find((task) => task.kind === "facebook_post")).toMatchObject({ publish: true, channel: "facebook" });
    expect(posts.find((task) => task.kind === "tiktok_post")!.reason).toContain("TikTok inbox");
  });

  it("only plans the channels that are turned on, and counts per channel", () => {
    expect(planAutopilot(state({ config: readAutopilotConfig({ enabled: true, channels: ["x"] }) })).tasks.map((task) => task.kind)).toEqual(["x_post"]);
    const plan = planAutopilot(state({ postsToday: { facebook: 1 }, waitingPosts: { x: 7 } }));
    const kinds = plan.tasks.map((task) => task.kind);
    expect(kinds).not.toContain("facebook_post");
    expect(kinds).not.toContain("x_post");
    expect(kinds).toContain("tiktok_post");
    expect(plan.skipped.find((item) => item.kind === "facebook_post")!.reason).toContain("Facebook post is already done");
    expect(plan.skipped.find((item) => item.kind === "x_post")).toMatchObject({ blocker: true, reason: expect.stringContaining("7 earlier X posts") });
  });

  it("validates the channel setting", () => {
    const current = readAutopilotConfig({});
    expect(current.channels).toEqual(["linkedin"]);
    expect(parseAutopilotUpdate({ channels: ["myspace"] }, current)).toMatchObject({ ok: false });
    expect(parseAutopilotUpdate({ channels: "x" }, current)).toMatchObject({ ok: false });
    expect(parseAutopilotUpdate({ channels: ["tiktok", "facebook"] }, current)).toMatchObject({ ok: true, value: { channels: ["facebook", "tiktok"] } });
  });
});

// ---------------------------------------------------------------------------
// Connecting
// ---------------------------------------------------------------------------

describe("connecting Facebook, X and TikTok", () => {
  it("builds each platform's consent URL", async () => {
    const { call, tables } = setup();
    const x = new URL((await call("POST", "/marketing/oauth/start", { provider: "x" })).body.url);
    expect(x.origin + x.pathname).toBe("https://x.com/i/oauth2/authorize");
    expect(x.searchParams.get("scope")).toBe("tweet.read tweet.write users.read offline.access");
    expect(x.searchParams.get("code_challenge_method")).toBe("S256");
    expect(x.searchParams.get("redirect_uri")).toBe("https://subveris.com/marketing/oauth/callback");

    const tiktok = new URL((await call("POST", "/marketing/oauth/start", { provider: "tiktok" })).body.url);
    expect(tiktok.origin + tiktok.pathname).toBe("https://www.tiktok.com/v2/auth/authorize/");
    expect(tiktok.searchParams.get("client_key")).toBe("tt-key");
    expect(tiktok.searchParams.get("client_id")).toBeNull();
    expect(tiktok.searchParams.get("scope")).toBe("user.info.basic,video.upload");

    const facebook = new URL((await call("POST", "/marketing/oauth/start", { provider: "facebook" })).body.url);
    expect(facebook.origin + facebook.pathname).toBe("https://www.facebook.com/v26.0/dialog/oauth");
    expect(facebook.searchParams.get("scope")).toBe("pages_show_list,pages_read_engagement,pages_manage_posts,business_management");

    const business = new URL((await call("POST", "/marketing/oauth/start", { provider: "facebook" }, { facebook: { graphVersion: "v27.0", configId: "cfg-1" } })).body.url);
    expect(business.pathname).toBe("/v27.0/dialog/oauth");
    expect(business.searchParams.get("config_id")).toBe("cfg-1");
    expect(business.searchParams.get("scope")).toBeNull();

    expect(tables.marketing_oauth_states.map((item) => item.provider)).toEqual(["x", "tiktok", "facebook", "facebook"]);
    expect((await call("POST", "/marketing/oauth/start", { provider: "myspace" })).status).toBe(400);
  });

  it("says which secrets are missing", async () => {
    const { call } = setup([], { oauthClients: {} });
    expect((await call("POST", "/marketing/oauth/start", { provider: "tiktok" })).body.error).toContain("TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET");
    const list = (await call("GET", "/marketing/integrations")).body;
    expect(list.connections.x.setupMissing).toContain("X_CLIENT_ID");
    expect(list.connections.facebook.status).toBe("not_connected");
  });

  async function startAndComplete(provider: "facebook" | "x" | "tiktok", routes: [RegExp, Handler][]) {
    const env = setup(routes);
    const consent = new URL((await env.call("POST", "/marketing/oauth/start", { provider })).body.url);
    const result = await env.call("POST", "/marketing/oauth/complete", { state: consent.searchParams.get("state"), code: "the-code" });
    return { ...env, result, consent };
  }

  it("X: exchanges the code with Basic auth and the PKCE verifier, then reads the account", async () => {
    const { result, calls, tables } = await startAndComplete("x", [
      [/api\.x\.com\/2\/oauth2\/token/, () => jsonResponse({ access_token: "x-at", refresh_token: "x-rt", expires_in: 7200, scope: "tweet.read tweet.write users.read offline.access" })],
      [/api\.x\.com\/2\/users\/me/, () => jsonResponse({ data: { id: "42", name: "Subveris", username: "subveris" } })],
    ]);
    expect(result).toMatchObject({ status: 200, body: { connected: true, provider: "x", accountLabel: "@subveris" } });
    const token = calls.find((item) => /oauth2\/token/.test(item.url))!;
    expect(token.headers.Authorization).toBe(`Basic ${Buffer.from("x-client:x-secret").toString("base64")}`);
    expect(form(token).get("code_verifier")).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect(form(token).get("client_secret")).toBeNull();
    const stored = tables.marketing_integrations.find((item) => item.provider === "x")!;
    expect(await decryptToken(stored.refresh_token_encrypted, TOKEN_KEY)).toBe("x-rt");
    expect(stored.metadata).toEqual({ username: "subveris" });
  });

  it("TikTok: exchanges with client_key and stores the open_id", async () => {
    const { result, calls, tables } = await startAndComplete("tiktok", [
      [/open\.tiktokapis\.com\/v2\/oauth\/token/, () => jsonResponse({ access_token: "tt-at", refresh_token: "tt-rt", expires_in: 86400, open_id: "open-1", scope: "user.info.basic,video.upload" })],
      [/open\.tiktokapis\.com\/v2\/user\/info/, () => jsonResponse({ data: { user: { open_id: "open-1", display_name: "Subveris" } }, error: { code: "ok" } })],
    ]);
    expect(result.body).toMatchObject({ connected: true, provider: "tiktok", accountLabel: "Subveris", scopes: ["user.info.basic", "video.upload"] });
    const token = calls.find((item) => /oauth\/token/.test(item.url))!;
    expect(form(token).get("client_key")).toBe("tt-key");
    expect(form(token).get("client_secret")).toBe("tt-secret");
    expect(form(token).get("code_verifier")).toBeNull();
    expect(tables.marketing_integrations.find((item) => item.provider === "tiktok")).toMatchObject({ account_id: "open-1", status: "connected" });
  });

  it("Facebook: long-lived token, permission check, and the Page token stored", async () => {
    const { result, calls, tables } = await startAndComplete("facebook", [
      [/graph\.facebook\.com\/v26\.0\/oauth\/access_token\?.*fb_exchange_token/, () => jsonResponse({ access_token: "fb-long-user", expires_in: 5_000_000 })],
      [/graph\.facebook\.com\/v26\.0\/oauth\/access_token/, () => jsonResponse({ access_token: "fb-short-user" })],
      [/graph\.facebook\.com\/v26\.0\/me\/permissions/, () => jsonResponse({ data: [{ permission: "pages_show_list", status: "granted" }, { permission: "pages_manage_posts", status: "granted" }, { permission: "pages_read_engagement", status: "declined" }] })],
      [/graph\.facebook\.com\/v26\.0\/me\/accounts/, () => jsonResponse({ data: [
        { id: "999", name: "Read-only Page", access_token: "p-999", tasks: ["ANALYZE"] },
        { id: "111", name: "Subveris", access_token: "p-111", tasks: ["CREATE_CONTENT", "MANAGE"] },
      ] })],
    ]);
    expect(result.body).toMatchObject({ connected: true, provider: "facebook", accountLabel: "Subveris" });
    expect(calls[0].url).toContain("redirect_uri=https%3A%2F%2Fsubveris.com%2Fmarketing%2Foauth%2Fcallback");
    const stored = tables.marketing_integrations.find((item) => item.provider === "facebook")!;
    expect(await decryptToken(stored.access_token_encrypted, TOKEN_KEY)).toBe("p-111");
    expect(await decryptToken(stored.refresh_token_encrypted, TOKEN_KEY)).toBe("fb-long-user");
    expect(stored).toMatchObject({ account_id: "111", token_expires_at: null, scopes: ["pages_show_list", "pages_manage_posts"] });
    expect(stored.metadata.pages).toEqual([{ id: "111", name: "Subveris" }]);
  });

  it("Facebook: finds a Page owned by a business portfolio when /me/accounts is empty", async () => {
    const { result, calls, tables } = await startAndComplete("facebook", [
      [/fb_exchange_token/, () => jsonResponse({ access_token: "fb-long-user" })],
      [/oauth\/access_token/, () => jsonResponse({ access_token: "fb-short-user" })],
      [/me\/permissions/, () => jsonResponse({ data: ["pages_show_list", "pages_manage_posts", "business_management"].map((permission) => ({ permission, status: "granted" })) })],
      [/me\/accounts/, () => jsonResponse({ data: [] })],
      [/me\/businesses/, () => jsonResponse({ data: [{ id: "5001" }, { id: "not-a-number" }] })],
      [/5001\/owned_pages/, () => jsonResponse({ data: [{ id: "111", name: "Subveris", access_token: "p-111" }, { id: "777", name: "No token" }] })],
      [/5001\/client_pages/, () => jsonResponse({ data: [{ id: "111", name: "Subveris", access_token: "p-111" }] })],
    ]);
    expect(result.body).toMatchObject({ connected: true, provider: "facebook", accountLabel: "Subveris" });
    const owned = new URL(calls.find((item) => /owned_pages/.test(item.url))!.url);
    expect(owned.searchParams.get("fields")).toBe("id,name,access_token");
    expect(calls.some((item) => /not-a-number/.test(item.url))).toBe(false);
    const stored = tables.marketing_integrations.find((item) => item.provider === "facebook")!;
    expect(await decryptToken(stored.access_token_encrypted, TOKEN_KEY)).toBe("p-111");
    expect(stored.metadata.pages).toEqual([{ id: "111", name: "Subveris" }]);
  });

  it("Facebook: says how to pick the Page when none is found", async () => {
    const { result, calls, tables } = await startAndComplete("facebook", [
      [/fb_exchange_token/, () => jsonResponse({ access_token: "fb-long-user" })],
      [/oauth\/access_token/, () => jsonResponse({ access_token: "fb-short-user" })],
      [/me\/permissions/, () => jsonResponse({ data: [{ permission: "pages_manage_posts", status: "granted" }] })],
      [/me\/accounts/, () => jsonResponse({ data: [] })],
    ]);
    expect(result.status).toBe(400);
    expect(result.body.error).toContain("Edit access");
    expect(result.body.error).toContain("business_management");
    expect(calls.some((item) => /me\/businesses/.test(item.url))).toBe(false);
    expect(tables.marketing_integrations).toHaveLength(0);
  });

  it("Facebook: refuses when posting to Pages was not allowed", async () => {
    const { result, tables } = await startAndComplete("facebook", [
      [/fb_exchange_token/, () => jsonResponse({ access_token: "fb-long-user" })],
      [/oauth\/access_token/, () => jsonResponse({ access_token: "fb-short-user" })],
      [/me\/permissions/, () => jsonResponse({ data: [{ permission: "pages_show_list", status: "granted" }] })],
    ]);
    expect(result.status).toBe(400);
    expect(result.body.error).toContain("pages_manage_posts");
    expect(tables.marketing_integrations).toHaveLength(0);
  });

  it("switches the Facebook Page among the ones found", async () => {
    const { call, tables, calls } = setup([[/graph\.facebook\.com\/v26\.0\/222\?/, () => jsonResponse({ id: "222", name: "Other Page", access_token: "p-222" })]]);
    tables.marketing_integrations.push(await row("facebook"));
    expect((await call("POST", "/marketing/integrations/facebook/page", { pageId: "333" })).status).toBe(400);
    expect((await call("POST", "/marketing/integrations/facebook/page", { pageId: "abc" })).status).toBe(400);
    const switched = await call("POST", "/marketing/integrations/facebook/page", { pageId: "222" });
    expect(switched.body).toMatchObject({ selected: true, pageId: "222", pageName: "Other Page" });
    expect(new URL(calls[0].url).searchParams.get("access_token")).toBe("facebook-refresh");
    const stored = tables.marketing_integrations[0];
    expect(await decryptToken(stored.access_token_encrypted, TOKEN_KEY)).toBe("p-222");
    expect(stored).toMatchObject({ account_id: "222", account_label: "Other Page", metadata: expect.objectContaining({ pageId: "222" }) });
    const listed = (await call("GET", "/marketing/integrations")).body;
    expect(listed.facebookPages).toEqual({ selected: "222", pages: [{ id: "111", name: "Subveris" }, { id: "222", name: "Other Page" }] });
    expect(JSON.stringify(listed)).not.toContain("p-222");
  });

  it("refreshes an expiring X token with Basic auth and keeps the rotated refresh token", async () => {
    const { call, tables, calls } = setup([
      [/api\.x\.com\/2\/oauth2\/token/, () => jsonResponse({ access_token: "x-new", refresh_token: "x-rt-2", expires_in: 7200 })],
      [/api\.x\.com\/2\/tweets/, () => jsonResponse({ data: { id: "1800", text: "hi" } }, 201)],
    ]);
    tables.marketing_integrations.push(await row("x", { token_expires_at: new Date(NOW.getTime() + 10_000).toISOString() }));
    const action = (await call("POST", "/marketing/actions", { title: "Hi", body: "Short post", platform: "x" })).body.action;
    await call("POST", "/marketing/actions/update", { id: action.id, status: "approved" });
    const published = await call("POST", "/marketing/actions/publish", { id: action.id });
    expect(published.body.action).toMatchObject({ status: "executed", resultUrl: "https://x.com/subveris/status/1800" });
    const refresh = calls.find((item) => /oauth2\/token/.test(item.url))!;
    expect(refresh.headers.Authorization).toMatch(/^Basic /);
    expect(form(refresh).get("grant_type")).toBe("refresh_token");
    expect(form(refresh).get("refresh_token")).toBe("x-refresh");
    expect(calls.find((item) => /tweets/.test(item.url))!.headers.Authorization).toBe("Bearer x-new");
    expect(await decryptToken(tables.marketing_integrations[0].refresh_token_encrypted, TOKEN_KEY)).toBe("x-rt-2");
  });

  it("disconnects each platform at the platform too", async () => {
    const { call, tables, calls } = setup([
      [/graph\.facebook\.com\/v26\.0\/me\/permissions/, () => jsonResponse({ success: true })],
      [/api\.x\.com\/2\/oauth2\/revoke/, () => jsonResponse({ revoked: true })],
      [/open\.tiktokapis\.com\/v2\/oauth\/revoke/, () => jsonResponse({})],
    ]);
    tables.marketing_integrations.push(await row("facebook"), await row("x"), await row("tiktok"));
    for (const provider of ["facebook", "x", "tiktok"]) {
      expect((await call("POST", "/marketing/integrations/disconnect", { provider })).body).toEqual({ disconnected: true, revoked: true });
    }
    expect(calls[0]).toMatchObject({ method: "DELETE" });
    expect(new URL(calls[0].url).searchParams.get("access_token")).toBe("facebook-refresh");
    expect(form(calls[1]).get("token")).toBe("x-refresh");
    expect(calls[1].headers.Authorization).toMatch(/^Basic /);
    expect(form(calls[2]).get("token")).toBe("tiktok-access");
    expect(form(calls[2]).get("client_key")).toBe("tt-key");
    expect(tables.marketing_integrations).toHaveLength(0);
  });

  it("turns automatic mode off only when no publishing account is left", async () => {
    const { call, tables } = setup([[/revoke|permissions/, () => jsonResponse({})]]);
    tables.marketing_integrations.push(await row("facebook"), await row("x"));
    expect((await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" })).status).toBe(200);
    await call("POST", "/marketing/integrations/disconnect", { provider: "x" });
    expect(tables.marketing_settings.find((item) => item.agent === "social")).toMatchObject({ mode: "automatic" });
    await call("POST", "/marketing/integrations/disconnect", { provider: "facebook" });
    expect(tables.marketing_settings.find((item) => item.agent === "social")).toMatchObject({ mode: "approval" });
  });
});

// ---------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------

async function approvedAction(call: (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }>, platform: string, body: string) {
  const action = (await call("POST", "/marketing/actions", { title: "Topic", body, platform })).body.action;
  await call("POST", "/marketing/actions/update", { id: action.id, status: "approved" });
  return action.id as string;
}

describe("publishing to Facebook and X", () => {
  it("posts to the Page feed with the Page token and records the link", async () => {
    const { call, tables, calls } = setup([[/graph\.facebook\.com\/v26\.0\/111\/feed/, () => jsonResponse({ id: "111_555" })]]);
    tables.marketing_integrations.push(await row("facebook"));
    const id = await approvedAction(call, "facebook", "Hello Page. subveris.com");
    const published = await call("POST", "/marketing/actions/publish", { id });
    expect(published.body.action).toMatchObject({ status: "executed", resultUrl: "https://www.facebook.com/111_555" });
    const post = form(calls[0]);
    expect(calls[0].method).toBe("POST");
    expect(post.get("access_token")).toBe("facebook-access");
    expect(post.get("message")).toContain("utm_source=facebook");
  });

  it("expires the Facebook connection on error 190", async () => {
    const { call, tables } = setup([[/\/feed/, () => jsonResponse({ error: { message: "Session has expired", code: 190 } }, 400)]]);
    tables.marketing_integrations.push(await row("facebook"));
    const id = await approvedAction(call, "facebook", "Hello");
    const published = await call("POST", "/marketing/actions/publish", { id });
    expect(published.status).toBe(409);
    expect(published.body.error).toContain("Session has expired");
    expect(tables.marketing_integrations[0].status).toBe("expired");
    expect(tables.marketing_actions[0]).toMatchObject({ status: "failed" });
  });

  it("refuses X posts over 280 and explains a missing-credits answer", async () => {
    const { call, tables, calls } = setup([[/api\.x\.com\/2\/tweets/, () => jsonResponse({ title: "CreditsDepleted", detail: "Your account does not have any credits", status: 402 }, 402)]]);
    tables.marketing_integrations.push(await row("x"));
    const tooLong = await approvedAction(call, "x", "a".repeat(281));
    const refused = await call("POST", "/marketing/actions/publish", { id: tooLong });
    expect(refused.status).toBe(400);
    expect(refused.body.error).toContain("at most 280");
    expect(calls).toHaveLength(0);

    const id = await approvedAction(call, "x", "Short");
    const failed = await call("POST", "/marketing/actions/publish", { id });
    expect(failed.body.error).toContain("does not have any credits");
    expect(failed.body.error).toContain("API credits");
    expect(JSON.parse(calls[0].body)).toEqual({ text: "Short" });
  });
});

describe("TikTok", () => {
  it("never auto-publishes a hand-made TikTok video script", async () => {
    const { call, tables } = setup();
    tables.marketing_integrations.push(await row("tiktok"));
    const id = await approvedAction(call, "tiktok", "Hook. Line one. Line two.");
    expect(tables.marketing_actions[0].execution).toBe("by_hand");
    const published = await call("POST", "/marketing/actions/publish", { id });
    expect(published.status).toBe(409);
    expect(published.body.error).toContain("video script");
  });

  it("Autopilot writes the day's posts on every channel; TikTok goes to the inbox", async () => {
    const { call, tables, calls, prompts } = setup([
      [/graph\.facebook\.com\/v26\.0\/111\/feed/, () => jsonResponse({ id: "111_9" })],
      [/api\.x\.com\/2\/tweets/, () => jsonResponse({ data: { id: "77" } }, 201)],
      [/open\.tiktokapis\.com\/v2\/post\/publish\/content\/init/, () => jsonResponse({ data: { publish_id: "p_inbox.1" }, error: { code: "ok", message: "" } })],
    ]);
    tables.marketing_integrations.push(await row("facebook"), await row("x"), await row("tiktok"));
    expect((await call("POST", "/marketing/settings", { agent: "social", mode: "automatic" })).status).toBe(200);
    expect((await call("POST", "/marketing/autopilot/config", { enabled: true, postsPerWeek: 7, channels: ["facebook", "x", "tiktok"], language: "fr", topics: ["Cancelling a subscription without the stress"] })).status).toBe(200);

    const run = await call("POST", "/marketing/jobs/autopilot", {}, { isJob: true, userId: null });
    expect(run.status).toBe(200);
    expect(run.body.tasks).toEqual([
      { kind: "strategy", status: "done" },
      { kind: "facebook_post", status: "done" },
      { kind: "x_post", status: "done" },
      { kind: "tiktok_post", status: "waiting" },
    ]);
    expect(prompts.some((prompt) => prompt.includes("no links") && prompt.includes("Language: French"))).toBe(true);

    const tiktok = tables.marketing_actions.find((item) => item.platform === "tiktok")!;
    expect(tiktok).toMatchObject({ status: "executed", execution: "connected", metadata: expect.objectContaining({ tiktokPhoto: true, tiktokInbox: true, tiktokPublishId: "p_inbox.1" }) });
    const init = JSON.parse(calls.find((item) => /content\/init/.test(item.url))!.body);
    expect(init).toMatchObject({ post_mode: "MEDIA_UPLOAD", media_type: "PHOTO", source_info: { source: "PULL_FROM_URL", photo_cover_index: 0 } });
    expect(init.source_info.photo_images).toEqual(tiktok.metadata.images);
    expect(init.source_info.photo_images[0]).toBe("https://subveris.com/marketing/tiktok/fr-1.jpg");
    expect(init.post_info.title).toBe("Cancelling a subscription without the stress");

    const stored = tables.marketing_autopilot_runs[0].tasks.find((item: any) => item.kind === "tiktok_post");
    expect(stored.note).toContain("TikTok inbox");
    expect(tables.marketing_actions.find((item) => item.platform === "x")).toMatchObject({ status: "executed", result_url: "https://x.com/subveris/status/77" });
  });

  it("explains an unverified image domain", async () => {
    const { call, tables } = setup([[/content\/init/, () => jsonResponse({ data: {}, error: { code: "url_ownership_unverified", message: "Please verify the ownership of the URL" } }, 403)]]);
    tables.marketing_integrations.push(await row("tiktok"));
    tables.marketing_actions.push({ id: "aaaaaaaa-0000-4000-8000-0000000000ff", agent: "social", action_type: "post", platform: "tiktok", title: "Topic", body: "Caption", status: "approved", execution: "connected", ai_generated: true, metadata: { tiktokPhoto: true, topic: "Topic" }, created_at: NOW.toISOString(), updated_at: NOW.toISOString() });
    const published = await call("POST", "/marketing/actions/publish", { id: "aaaaaaaa-0000-4000-8000-0000000000ff" });
    expect(published.status).toBe(502);
    expect(published.body.error).toContain("Verify your site's domain");
    expect(tables.marketing_integrations[0].status).toBe("connected");
  });
});

describe("state hashes", () => {
  it("never stores the raw state", async () => {
    const { call, tables } = setup();
    const consent = new URL((await call("POST", "/marketing/oauth/start", { provider: "x" })).body.url);
    expect(tables.marketing_oauth_states[0].state_hash).toBe(await sha256Hex(consent.searchParams.get("state")!));
  });
});
