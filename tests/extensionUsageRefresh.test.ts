import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// The extension keeps a local copy of the user's subscriptions. A subscription
// added in the app moments ago is not in that copy yet, so opening its site
// must fetch the list again instead of silently skipping usage tracking.

const store: Record<string, any> = {};
const fetchCalls: string[] = [];
let serverSubscriptions: any[] = [];

beforeAll(async () => {
  globalThis.setInterval = (() => 0) as any;
  globalThis.clearInterval = (() => undefined) as any;
  globalThis.browser = {
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener() {} },
      lastError: undefined,
    },
    alarms: { create() {}, onAlarm: { addListener() {} } },
    tabs: { query() {}, onActivated: { addListener() {} }, onUpdated: { addListener() {} }, sendMessage() {} },
    cookies: { getAll() {} },
    downloads: { onChanged: { addListener() {} }, search() { return []; } },
    storage: {
      local: {
        get(keys: any, callback: any) {
          const list = Array.isArray(keys) ? keys : [keys];
          const out: Record<string, any> = {};
          for (const key of list) if (key in store) out[key] = store[key];
          callback(out);
        },
        set(obj: any, callback: any) { Object.assign(store, obj); if (callback) callback(); },
        remove(keys: any, callback: any) { for (const key of [].concat(keys)) delete store[key]; if (callback) callback(); },
      },
    },
  } as any;
  globalThis.chrome = globalThis.browser as any;
  vi.stubGlobal('browser', globalThis.browser);
  vi.stubGlobal('chrome', globalThis.browser);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    fetchCalls.push(String(url));
    if (String(url).includes('/api/subscriptions')) {
      return { ok: true, status: 200, json: async () => serverSubscriptions } as any;
    }
    return { ok: true, status: 200, json: async () => ({ isPremium: true, planType: 'premium', status: 'active' }) } as any;
  }));
  await import('../extension/background.js');
});

afterEach(() => {
  vi.restoreAllMocks();
});

function resolve(hostname: string): Promise<any> {
  return new Promise((done) => (globalThis as any).resolveUsageTarget(hostname, done, { refreshIfMissing: true }));
}

describe('usage tracking on a subscription added after the last refresh', () => {
  it('fetches the list again and starts tracking the new subscription', async () => {
    Object.assign(store, {
      authToken: 'sxs1.payload.sig',
      subscription_status: 'premium',
      detectedSubscriptions: {},
    });
    serverSubscriptions = [{ id: 'sub-netflix', name: 'Netflix', website_domain: 'netflix.com', status: 'active' }];

    const target = await resolve('www.netflix.com');

    expect(fetchCalls.some((url) => url.includes('/api/subscriptions'))).toBe(true);
    expect(target).toMatchObject({ track: true, subscriptionId: 'sub-netflix', serviceName: 'Netflix', domain: 'netflix.com' });
  });

  it('does not refetch on every page of an untracked site', async () => {
    const before = fetchCalls.filter((url) => url.includes('/api/subscriptions')).length;

    const target = await resolve('www.example-news.com');

    expect(target).toMatchObject({ track: false, reason: 'not-a-subscription' });
    expect(fetchCalls.filter((url) => url.includes('/api/subscriptions')).length).toBe(before);
  });

  it('refetches again once 30 seconds have passed', async () => {
    const before = fetchCalls.filter((url) => url.includes('/api/subscriptions')).length;
    const realNow = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(realNow + 31_000);
    serverSubscriptions = [
      ...serverSubscriptions,
      { id: 'sub-spotify', name: 'Spotify Premium', website_domain: 'spotify.com', status: 'active' },
    ];

    const target = await resolve('open.spotify.com');

    expect(fetchCalls.filter((url) => url.includes('/api/subscriptions')).length).toBe(before + 1);
    expect(target).toMatchObject({ track: true, subscriptionId: 'sub-spotify' });
  });

  it('does not refresh when the plan does not include usage tracking', async () => {
    store.subscription_status = 'free';
    const before = fetchCalls.length;

    const target = await resolve('www.netflix.com');

    expect(target).toMatchObject({ track: false, reason: 'plan' });
    expect(fetchCalls.length).toBe(before);
  });
});
