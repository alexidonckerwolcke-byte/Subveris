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
  const browser = {
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener() {} },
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
  return { context, store };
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

  it('decides new sessions in the background: first active report after 30 minutes only', async () => {
    const { context, store } = loadAsClassicScript(async () => ({ ok: true, status: 200, json: async () => [] }));
    const base = { subscriptionId: 'sub-netflix', activeSeconds: 20 };

    expect(await context.markUsageSession({ ...base, sessionCandidate: true })).toBe(true);
    expect(await context.markUsageSession({ ...base, sessionCandidate: false })).toBe(false);
    // Another tab of the same service right after: not a new session.
    expect(await context.markUsageSession({ ...base, sessionCandidate: true })).toBe(false);

    store['subveris-usage-last-active:sub-netflix'] = Date.now() - 31 * 60 * 1000;
    expect(await context.markUsageSession({ ...base, sessionCandidate: true })).toBe(true);

    // No active time is never a session; an older content script decides itself.
    expect(await context.markUsageSession({ ...base, activeSeconds: 0, sessionCandidate: true })).toBe(false);
    expect(await context.markUsageSession({ ...base, newSession: true })).toBe(true);
  });
});
