import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';

// Chrome runs background.js as a classic service worker script: every
// top-level function is also a property of globalThis. Importing the file as
// an ES module (as the other tests do) hides mistakes that only show up there,
// such as replacing a function with a wrapper that calls itself.

function loadAsClassicScript(fetchImpl: (url: string, init?: any) => Promise<any>) {
  const store: Record<string, any> = {};
  const listeners: any[] = [];
  const browser = {
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener(fn: any) { listeners.push(fn); } },
      getManifest: () => ({ version: 'test' }),
      lastError: undefined,
    },
    alarms: { create() {}, clear() {}, onAlarm: { addListener() {} } },
    tabs: { query() {}, onActivated: { addListener() {} }, onUpdated: { addListener() {} }, sendMessage() {} },
    cookies: { getAll() { return []; } },
    downloads: { onChanged: { addListener() {} }, search() { return []; } },
    identity: { launchWebAuthFlow() {} },
    storage: {
      local: {
        get(keys: any, callback: any) {
          const list = Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(store);
          const out: Record<string, any> = {};
          for (const key of list) if (key in store) out[key] = store[key];
          callback(out);
        },
        set(obj: any, callback: any) { Object.assign(store, obj); if (callback) callback(); },
        remove(keys: any, callback: any) { for (const key of [].concat(keys)) delete store[key]; if (callback) callback(); },
      },
    },
  };
  const context: Record<string, any> = {
    chrome: browser,
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    fetch: fetchImpl,
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => undefined,
    URL,
    URLSearchParams,
    TextDecoder,
    atob,
    btoa,
    crypto: globalThis.crypto,
    Intl,
  };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(readFileSync(path.resolve(process.cwd(), 'extension/background.js'), 'utf8'), context, {
    filename: 'background.js',
  });
  return { context, store, listeners };
}

describe('background.js as a classic service worker script', () => {
  it('loads without throwing', () => {
    expect(() => loadAsClassicScript(async () => ({ ok: true, status: 200, json: async () => [] }))).not.toThrow();
  });

  it('does not replace any top-level function with something that calls itself', async () => {
    const posted: string[] = [];
    const { context, store } = loadAsClassicScript(async (url: string) => {
      posted.push(url);
      const response: any = { ok: true, status: 200, json: async () => ({ success: true, dailyUsageRecorded: true, dayActiveSeconds: 120 }) };
      response.clone = () => response;
      return response;
    });
    Object.assign(store, {
      authToken: 'sxs1.payload.sig',
      subscription_status: 'premium',
      usageQueue: [{
        eventId: 'evt-12345678',
        subscriptionId: 'sub-netflix',
        serviceName: 'Netflix',
        domain: 'netflix.com',
        usageDate: '2026-12-13',
        activeSeconds: 120,
        idleSeconds: 0,
        backgroundSeconds: 0,
        newSession: true,
        createdAt: Date.now(),
        attempts: 0,
      }],
    });

    await context.flushUsageQueue();

    expect(posted.some((url) => url.includes('/api/extension/usage-sync'))).toBe(true);
    expect(store.usageQueue).toEqual([]);
  });

  it('keeps every exported helper callable', () => {
    const { context } = loadAsClassicScript(async () => ({ ok: true, status: 200, json: async () => [] }));
    expect(context.describeUsageSyncOutcome(200, { success: true, dailyUsageRecorded: true }, { activeSeconds: 60 }).action).toBe('done');
    expect(context.matchSubscriptionForHost('www.netflix.com', [{ subscriptionId: 'a', serviceName: 'Netflix', domain: 'netflix.com' }])?.subscriptionId).toBe('a');
    expect(context.registrableDomain('news.bbc.co.uk')).toBe('bbc.co.uk');
  });

  it('counts a visit as one use once it reaches a minute of active use', async () => {
    const { context } = loadAsClassicScript(async () => ({ ok: true, status: 200, json: async () => [] }));
    const report = async (activeSeconds: number) => (await context.markUsageSession({ subscriptionId: 'sub-netflix', activeSeconds, sessionCandidate: activeSeconds > 0 })).newSession;

    expect(await report(20)).toBe(false); // 20 s: a quick look is not a use yet
    expect(await report(30)).toBe(false); // 50 s
    expect(await report(15)).toBe(true); // 65 s: this visit now counts as a use
    expect(await report(60)).toBe(false); // same visit, already counted
    expect(await report(0)).toBe(false); // idle time never counts
  });

  it('counts coming back to a tab left open after 30 minutes as a new use', async () => {
    const { context, store } = loadAsClassicScript(async () => ({ ok: true, status: 200, json: async () => [] }));
    const report = async (activeSeconds: number) => (await context.markUsageSession({ subscriptionId: 'sub-netflix', activeSeconds, sessionCandidate: true })).newSession;

    expect(await report(70)).toBe(true);
    // The tab stays open in the background; 31 minutes later the user is active again.
    store['subveris-usage-visit:sub-netflix'].lastActiveAt = Date.now() - 31 * 60 * 1000;
    expect(await report(40)).toBe(false);
    expect(await report(25)).toBe(true);
    // Another subscription keeps its own visits.
    expect((await context.markUsageSession({ subscriptionId: 'sub-spotify', activeSeconds: 90, sessionCandidate: true })).newSession).toBe(true);
    // An older content script decides itself.
    expect((await context.markUsageSession({ subscriptionId: 'sub-netflix', activeSeconds: 5, newSession: true })).newSession).toBe(true);
  });

  it("reports each visit's own active time, starting again after 30 minutes away", async () => {
    const { context, store } = loadAsClassicScript(async () => ({ ok: true, status: 200, json: async () => [] }));
    const report = (activeSeconds: number) => context.markUsageSession({ subscriptionId: 'sub-netflix', activeSeconds, sessionCandidate: activeSeconds > 0 });

    expect(await report(120)).toMatchObject({ visitActiveSeconds: 120, visitCounted: true });
    expect(await report(0)).toMatchObject({ newSession: false, visitActiveSeconds: 120 });
    store['subveris-usage-visit:sub-netflix'].lastActiveAt = Date.now() - 45 * 60 * 1000;
    // Back at the open tab: the new visit starts from zero, not from the earlier 2 minutes.
    expect(await report(30)).toMatchObject({ newSession: false, visitActiveSeconds: 30, visitCounted: false });
    expect(await report(40)).toMatchObject({ newSession: true, visitActiveSeconds: 70, visitCounted: true });
  });

  it('keeps a valid extension session when the page sends the same login again', async () => {
    const calls: string[] = [];
    const { store, listeners } = loadAsClassicScript(async (url: string) => {
      calls.push(url);
      const body = url.includes('premium-status') ? { planType: 'premium', status: 'active' } : url.includes('extension-session') ? { sessionToken: 'sxs1.new.sig', expiresAt: new Date(Date.now() + 7 * 86400000).toISOString() } : [];
      return { ok: true, status: 200, json: async () => body };
    });
    const b64 = (value: any) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const websiteToken = `${b64({ alg: 'HS256' })}.${b64({ sub: 'user-1', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
    const send = (userId: string) => new Promise<any>((resolve) => {
      for (const listener of listeners) {
        listener({ type: 'SUBVERIS_AUTH_TOKEN', token: websiteToken, userId, apiUrl: 'https://api.example' }, { url: 'https://subveris.com/subscriptions' }, resolve);
      }
    });
    Object.assign(store, {
      supabaseUserUUID: 'user-1',
      authToken: 'sxs1.payload.sig',
      extensionSessionExpiresAt: new Date(Date.now() + 6 * 86400000).toISOString(),
      subscription_status: 'premium',
    });

    const reused = await send('user-1');
    expect(reused).toMatchObject({ success: true, reused: true, sessionToken: 'sxs1.payload.sig' });
    expect(calls.filter((url) => url.includes('extension-session'))).toEqual([]);
    expect(store.supabaseAuthToken).toBe(websiteToken);

    // A session about to expire is renewed with an exchange.
    store.extensionSessionExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const renewed = await send('user-1');
    expect(renewed.reused).toBeUndefined();
    expect(calls.filter((url) => url.includes('extension-session'))).toHaveLength(1);
    expect(store.authToken).toBe('sxs1.new.sig');
  });

  it('still checks Gmail for subscriptions when it keeps the session, at most once an hour', async () => {
    const calls: string[] = [];
    const { store, listeners } = loadAsClassicScript(async (url: string) => {
      calls.push(url);
      const body = url.includes('premium-status') ? { planType: 'premium', status: 'active' } : url.includes('gmail') ? { messages: [] } : [];
      return { ok: true, status: 200, json: async () => body };
    });
    const b64 = (value: any) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const websiteToken = `${b64({ alg: 'HS256' })}.${b64({ sub: 'user-1', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
    const send = () => new Promise<any>((resolve) => {
      for (const listener of listeners) {
        listener({ type: 'SUBVERIS_AUTH_TOKEN', token: websiteToken, userId: 'user-1', apiUrl: 'https://api.example' }, { url: 'https://subveris.com/subscriptions' }, resolve);
      }
    });
    Object.assign(store, {
      supabaseUserUUID: 'user-1',
      authToken: 'sxs1.payload.sig',
      extensionSessionExpiresAt: new Date(Date.now() + 6 * 86400000).toISOString(),
      subscription_status: 'premium',
      cookieScanCompleted: true,
      gmailAuthToken: 'gmail-token',
      gmailUserUUID: 'user-1',
      gmailTokenExpiry: Date.now() + 3600_000,
    });
    const gmailCalls = () => calls.filter((url) => url.includes('gmail.googleapis.com') || url.includes('googleapis.com/gmail'));

    expect(await send()).toMatchObject({ reused: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(gmailCalls().length).toBeGreaterThan(0);

    // Scanned within the last hour: the next page load does not scan again.
    calls.length = 0;
    store.lastGmailScan = Date.now();
    expect(await send()).toMatchObject({ reused: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(gmailCalls()).toEqual([]);
  });
});

describe('the subscription list survives a refused sign-in', () => {
  const later = () => new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
  const netflix = {
    Netflix: { serviceName: 'Netflix', subscriptionId: 'sub-netflix', domain: 'netflix.com', source: 'api-subscriptions', status: 'active' },
  };
  const reply = (status: number, body: any, headers: Record<string, string> = {}) => {
    const response: any = {
      ok: status >= 200 && status < 300,
      status,
      statusText: String(status),
      headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
      json: async () => body,
    };
    response.clone = () => response;
    return response;
  };
  const listCalls = (calls: { url: string; auth: string }[]) => calls.filter((call) => call.url.endsWith('/api/subscriptions'));

  function setup(answer: (url: string, auth: string) => any) {
    const calls: { url: string; auth: string }[] = [];
    const loaded = loadAsClassicScript(async (url: string, init?: any) => {
      const auth = init?.headers?.Authorization || '';
      calls.push({ url, auth });
      if (url.endsWith('/api/user/premium-status')) return reply(200, { planType: 'premium', status: 'active' });
      return answer(url, auth);
    });
    Object.assign(loaded.store, {
      authToken: 'sxs1.session.sig',
      extensionSessionExpiresAt: later(),
      subscription_status: 'premium',
      detectedSubscriptions: { ...netflix },
    });
    return { ...loaded, calls };
  }

  it('keeps the list when the server refuses every token', async () => {
    const { context, store, calls } = setup((url) => (url.endsWith('/api/subscriptions') ? reply(401, { error: 'Login required' }) : reply(200, {})));
    const ok = await new Promise((resolve) => context.loadKnownSubscriptions(resolve));
    expect(ok).toBe(false);
    expect(store.detectedSubscriptions).toEqual(netflix);
    expect(listCalls(calls)[0].auth).toBe('Bearer sxs1.session.sig');
  });

  it('tries the other token after a 401 and uses its answer', async () => {
    const { context, store, calls } = setup((url, auth) => {
      if (!url.endsWith('/api/subscriptions')) return reply(200, {});
      if (auth === 'Bearer sxs1.session.sig') return reply(401, { error: 'Login required' });
      return reply(200, [{ id: 'sub-netflix', name: 'Netflix', website_domain: 'netflix.com', status: 'active' }, { id: 'sub-max', name: 'Max', website_domain: 'max.com', status: 'active' }], { 'x-total-count': '2' });
    });
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
    store.supabaseAuthToken = `${header}.${payload}.sig`;
    const ok = await new Promise((resolve) => context.loadKnownSubscriptions(resolve));
    expect(ok).toBe(true);
    expect(listCalls(calls).map((call) => call.auth)).toEqual(['Bearer sxs1.session.sig', `Bearer ${store.supabaseAuthToken}`]);
    expect(Object.keys(store.detectedSubscriptions).sort()).toEqual(['Max', 'Netflix']);
  });

  it('ignores an empty list from an older server that does not confirm the sign-in', async () => {
    const { context, store } = setup((url) => (url.endsWith('/api/subscriptions') ? reply(200, []) : reply(200, {})));
    const ok = await new Promise((resolve) => context.loadKnownSubscriptions(resolve));
    expect(ok).toBe(false);
    expect(store.detectedSubscriptions).toEqual(netflix);
  });

  it('still empties the list when the signed-in user really has no subscriptions left', async () => {
    const { context, store } = setup((url) => (url.endsWith('/api/subscriptions') ? reply(200, [], { 'x-total-count': '0' }) : reply(200, {})));
    const ok = await new Promise((resolve) => context.loadKnownSubscriptions(resolve));
    expect(ok).toBe(true);
    expect(store.detectedSubscriptions).toEqual({});
  });

  it('reloads the list when a usage report arrives for a page the list does not know yet', async () => {
    const { context, store, listeners, calls } = setup((url) => {
      if (url.endsWith('/api/subscriptions')) {
        return reply(200, [{ id: 'sub-netflix', name: 'Netflix', website_domain: 'netflix.com', status: 'active' }], { 'x-total-count': '1' });
      }
      return reply(200, { success: true, dailyUsageRecorded: true, dayActiveSeconds: 30 });
    });
    store.detectedSubscriptions = {};
    const response: any = await new Promise((resolve) => {
      for (const listener of listeners) {
        listener(
          { type: 'USAGE_HEARTBEAT', event: { eventId: 'evt-abcdef12', subscriptionId: 'sub-netflix', domain: 'netflix.com', usageDate: '2026-12-13', activeSeconds: 30, idleSeconds: 0, backgroundSeconds: 0, sessionCandidate: true } },
          { tab: { url: 'https://www.netflix.com/browse' } },
          resolve,
        );
      }
    });
    expect(response).toEqual({ queued: true });
    expect(listCalls(calls).length).toBeGreaterThan(0);
  });

  it('keeps the paid plan when the plan check does not accept the sign-in', async () => {
    const calls: string[] = [];
    const { context, store } = loadAsClassicScript(async (url: string, init?: any) => {
      calls.push(init?.headers?.Authorization || '');
      return reply(200, { authenticated: false, isPremium: false, planType: 'free', status: 'free' });
    });
    Object.assign(store, { authToken: 'sxs1.session.sig', extensionSessionExpiresAt: later(), subscription_status: 'premium' });
    const status = await new Promise((resolve) => context.refreshSubscriptionStatus(resolve));
    expect(status).toBe('premium');
    expect(store.subscription_status).toBe('premium');
  });

  it('sends queued usage with the website token when the server refuses the extension session', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
    const websiteToken = `${header}.${payload}.sig`;
    const { context, store, calls } = setup((url, auth) => {
      if (!url.includes('/api/extension/usage-sync')) return reply(200, {});
      if (auth === 'Bearer sxs1.session.sig') return reply(401, { error: 'Unauthorized' });
      return reply(200, { success: true, dailyUsageRecorded: true, dayActiveSeconds: 90, countedUse: true, monthlyUsageCount: 3 });
    });
    Object.assign(store, {
      supabaseAuthToken: websiteToken,
      usageQueue: [{
        eventId: 'evt-87654321', subscriptionId: 'sub-netflix', serviceName: 'Netflix', domain: 'netflix.com',
        usageDate: '2026-12-13', activeSeconds: 90, idleSeconds: 0, backgroundSeconds: 0,
        newSession: true, createdAt: Date.now(), attempts: 0,
      }],
    });
    await context.flushUsageQueue();
    const sync = calls.filter((call) => call.url.includes('/api/extension/usage-sync')).map((call) => call.auth);
    expect(sync).toEqual(['Bearer sxs1.session.sig', `Bearer ${websiteToken}`]);
    expect(store.usageQueue).toEqual([]);
  });
});

describe('a visit counts as a use only once the server confirms it', () => {
  const ok = async () => ({ ok: true, status: 200, json: async () => [] });
  const report = (context: any, eventId: string, activeSeconds: number) => context.markUsageSession({
    eventId, subscriptionId: 'sub-netflix', activeSeconds, sessionCandidate: activeSeconds > 0,
  });

  it('sends the use again when the server answers that it did not count it', async () => {
    const { context } = loadAsClassicScript(ok);
    const first = await report(context, 'evt-first-001', 70);
    expect(first.newSession).toBe(true);
    await context.settleVisitCount({ eventId: 'evt-first-001', subscriptionId: 'sub-netflix', newSession: true }, { countedUse: false });
    const second = await report(context, 'evt-second-02', 10);
    expect(second.newSession).toBe(true);
  });

  it('does not count a confirmed visit twice', async () => {
    const { context } = loadAsClassicScript(ok);
    await report(context, 'evt-first-001', 70);
    await context.settleVisitCount({ eventId: 'evt-first-001', subscriptionId: 'sub-netflix', newSession: true }, { countedUse: true });
    expect((await report(context, 'evt-second-02', 30)).newSession).toBe(false);
  });

  it('does not count again while the first report is still on its way', async () => {
    const { context } = loadAsClassicScript(ok);
    await report(context, 'evt-first-001', 70);
    expect((await report(context, 'evt-second-02', 30)).newSession).toBe(false);
  });

  it('checks a visit counted by an older version once more', async () => {
    const { context, store } = loadAsClassicScript(ok);
    store['subveris-usage-visit:sub-netflix'] = { startedAt: Date.now() - 600_000, activeSeconds: 700, counted: true, lastActiveAt: Date.now() - 5_000 };
    expect((await report(context, 'evt-after-upd', 20)).newSession).toBe(true);
  });

  it('logs a use the server did not count as not counted', () => {
    const { context } = loadAsClassicScript(ok);
    const outcome = context.describeUsageSyncOutcome(200, { success: true, dailyUsageRecorded: true, countedUse: false, monthlyUsageCount: 0 }, { serviceName: 'Netflix', usageDate: '2026-12-14', activeSeconds: 60, visitActiveSeconds: 60, newSession: true });
    expect(outcome.message).toContain('did not count the use');
  });
});

