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
});
