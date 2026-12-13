import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// The extension keeps a local copy of the user's subscriptions. A subscription
// added in the app moments ago is not in that copy yet, so opening its site
// must fetch the list again instead of silently skipping usage tracking.

const store: Record<string, any> = {};
const fetchCalls: string[] = [];
let serverSubscriptions: any[] = [];
let usageSyncAnswer: { status: number; body: any } = { status: 200, body: { success: true } };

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
    if (String(url).includes('/api/extension/usage-sync')) {
      const { status, body } = usageSyncAnswer;
      const response = { ok: status >= 200 && status < 300, status, json: async () => body } as any;
      response.clone = () => response;
      return response;
    }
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

describe('sending measured usage to Subveris', () => {
  const event = {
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
  };

  async function flushWith(status: number, body: any) {
    usageSyncAnswer = { status, body };
    Object.assign(store, { authToken: 'sxs1.payload.sig', subscription_status: 'premium', usageQueue: [{ ...event }] });
    await (globalThis as any).flushUsageQueue();
    return store.usageQueue as any[];
  }

  it('removes the event from the queue and logs it once the server saved it', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const queue = await flushWith(200, { success: true, dailyUsageRecorded: true, dayActiveSeconds: 300 });
    expect(queue).toEqual([]);
    expect(info.mock.calls.flat().join(' ')).toContain('Usage saved: Netflix (2026-12-13), 2 min active. Today so far: 5 min active (counts as an active day).');
  });

  it('keeps the time, without using up retries, when the server has no usage endpoint yet', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const queue = await flushWith(404, { error: 'Not found' });
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ eventId: 'evt-12345678', attempts: 0 });
    expect(warn.mock.calls.flat().join(' ')).toContain('deploy the api function');
  });

  it('warns when the server could not store the daily total (migration missing)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const queue = await flushWith(200, { success: true, dailyUsageRecorded: false });
    expect(queue).toEqual([]);
    expect(warn.mock.calls.flat().join(' ')).toContain('supabase db push');
  });

  it('drops the event with a reason when no subscription matches', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const queue = await flushWith(404, { error: 'No subscription matched domain netflix.com', domain: 'netflix.com' });
    expect(queue).toEqual([]);
    expect(info.mock.calls.flat().join(' ')).toContain('Usage not saved: No subscription matched domain netflix.com');
  });

  it('counts a retry on a server error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const queue = await flushWith(500, { error: 'Failed to process extension sync' });
    expect(queue).toHaveLength(1);
    expect(queue[0].attempts).toBe(1);
  });
});

describe('usage log lines', () => {
  it('shows short pieces in seconds, with idle time and the day total', () => {
    const describe_ = (globalThis as any).describeUsageSyncOutcome;
    const piece = { serviceName: 'Netflix', usageDate: '2026-12-13', activeSeconds: 18, idleSeconds: 40, backgroundSeconds: 0 };
    expect(describe_(200, { success: true, dailyUsageRecorded: true, dayActiveSeconds: 42 }, piece).message)
      .toBe('Usage saved: Netflix (2026-12-13), 18 s active, 40 s idle. Today so far: 42 s active (an active day starts at 1 min).');
    expect(describe_(200, { success: true, dailyUsageRecorded: true, dayActiveSeconds: 75 }, piece).message)
      .toContain('Today so far: 1 min 15 s active (counts as an active day).');
  });

  it('says when an older server does not report the day total', () => {
    const message = (globalThis as any).describeUsageSyncOutcome(200, { success: true }, { serviceName: 'Netflix', usageDate: '2026-12-13', activeSeconds: 0, idleSeconds: 30 }).message;
    expect(message).toBe("Usage saved: Netflix (2026-12-13), 0 s active, 30 s idle. The server did not return today's total: deploy the latest api function to see it.");
  });
});
