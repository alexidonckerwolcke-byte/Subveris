import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// A website (Supabase) access token that expires `secondsFromNow` from now.
function jwt(secondsFromNow: number) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ sub: 'user-1', exp: Math.floor(Date.now() / 1000) + secondsFromNow })}.sig`;
}

let store: Record<string, any> = {};
const messageListeners: any[] = [];
const fetchCalls: { url: string; auth: string | null }[] = [];
let fetchResponder: (url: string, auth: string | null) => { status: number; body: any } = () => ({ status: 200, body: {} });

beforeAll(async () => {
  globalThis.setInterval = (() => 0) as any;
  const browser = {
    runtime: {
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      onMessage: { addListener(listener: any) { messageListeners.push(listener); } },
      lastError: undefined,
    },
    alarms: { create() {}, onAlarm: { addListener() {} } },
    tabs: { query(_q: any, cb: any) { cb?.([]); }, onActivated: { addListener() {} }, onUpdated: { addListener() {} }, sendMessage() {} },
    cookies: { getAll() { return []; } },
    downloads: { onChanged: { addListener() {} }, search() { return []; } },
    storage: {
      local: {
        get(keys: any, callback: any) {
          const list = Array.isArray(keys) ? keys : [keys];
          callback(Object.fromEntries(list.filter((key: string) => key in store).map((key: string) => [key, store[key]])));
        },
        set(values: any, callback: any) { Object.assign(store, values); callback?.(); },
        remove(keys: any, callback: any) { for (const key of [].concat(keys)) delete store[key]; callback?.(); },
      },
    },
    identity: { launchWebAuthFlow() {} },
  };
  vi.stubGlobal('browser', browser);
  vi.stubGlobal('chrome', browser);
  vi.stubGlobal('fetch', async (url: string, init: any = {}) => {
    const auth = init.headers?.Authorization ?? init.headers?.authorization ?? null;
    fetchCalls.push({ url, auth });
    const { status, body } = fetchResponder(url, auth);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  });
  await import('../extension/background.js');
});

beforeEach(() => {
  store = {};
  fetchCalls.length = 0;
  fetchResponder = (url) => url.endsWith('/api/user/premium-status')
    ? { status: 200, body: { planType: 'premium', status: 'active' } }
    : { status: 200, body: {} };
});

const sendToBackground = (message: any) => new Promise<any>((resolve) => {
  const listener = messageListeners.find((candidate) => candidate.length >= 2) ?? messageListeners[0];
  for (const candidate of messageListeners) {
    const handled = candidate(message, {}, resolve);
    if (handled === true || handled === false) return;
  }
  void listener;
});

describe('extension login tokens', () => {
  it('treats expired website tokens as unusable', () => {
    const g = globalThis as any;
    expect(g.isUsableWebsiteToken(jwt(3600))).toBe(true);
    expect(g.isUsableWebsiteToken(jwt(-10))).toBe(false);
    expect(g.isUsableWebsiteToken(jwt(30))).toBe(false);
    expect(g.isUsableWebsiteToken('sxs1.payload.sig')).toBe(true);
    expect(g.isUsableWebsiteToken(null)).toBe(false);
  });

  it('uses the extension session for API calls once the website token has expired', () => {
    const g = globalThis as any;
    const fresh = jwt(3600);
    expect(g.pickApiToken({ supabaseAuthToken: fresh, authToken: 'sxs1.a.b' })).toBe(fresh);
    expect(g.pickApiToken({ supabaseAuthToken: jwt(-60), authToken: 'sxs1.a.b' })).toBe('sxs1.a.b');
    expect(g.pickApiToken({ supabaseAuthToken: jwt(-60) })).toBeNull();
  });

  it('prefers the signed extension session while it is valid, even over a fresh website token', () => {
    const g = globalThis as any;
    const fresh = jwt(3600);
    const later = new Date(Date.now() + 3 * 24 * 3600 * 1000).toISOString();
    const past = new Date(Date.now() - 1000).toISOString();
    expect(g.pickApiToken({ supabaseAuthToken: fresh, authToken: 'sxs1.a.b', extensionSessionExpiresAt: later })).toBe('sxs1.a.b');
    expect(g.pickApiToken({ supabaseAuthToken: fresh, authToken: 'sxs1.a.b', extensionSessionExpiresAt: past })).toBe(fresh);
  });

  it('does not send an expired website token to the server', async () => {
    const response = await sendToBackground({ type: 'SUBVERIS_AUTH_TOKEN', token: jwt(-120), userId: 'user-1', apiUrl: null });
    expect(response).toMatchObject({ success: false, stale: true });
    expect(fetchCalls.filter((call) => call.url.endsWith('/api/security/extension-session'))).toHaveLength(0);
  });

  it('exchanges a valid website token and stores the extension session', async () => {
    const token = jwt(3600);
    fetchResponder = (url) => url.endsWith('/api/security/extension-session')
      ? { status: 200, body: { sessionToken: 'sxs1.new.sig', expiresAt: '2026-12-20T00:00:00.000Z' } }
      : url.endsWith('/api/user/premium-status')
        ? { status: 200, body: { planType: 'premium', status: 'active' } }
        : { status: 200, body: {} };
    const response = await sendToBackground({ type: 'SUBVERIS_AUTH_TOKEN', token, userId: 'user-1', apiUrl: null });
    expect(response).toMatchObject({ success: true, stored: true });
    expect(store.authToken).toBe('sxs1.new.sig');
    expect(store.extensionSessionExpiresAt).toBe('2026-12-20T00:00:00.000Z');
    expect(fetchCalls.find((call) => call.url.endsWith('/api/security/extension-session'))?.auth).toBe(`Bearer ${token}`);
  });

  it('renews with the extension session when the website token has expired', async () => {
    store = { supabaseAuthToken: jwt(-600), authToken: 'sxs1.old.sig', supabaseUserUUID: 'user-1' };
    fetchResponder = (url, auth) => url.endsWith('/api/security/extension-session')
      ? (auth === 'Bearer sxs1.old.sig'
        ? { status: 200, body: { sessionToken: 'sxs1.renewed.sig', expiresAt: '2026-12-20T00:00:00.000Z' } }
        : { status: 401, body: { error: 'Unauthorized' } })
      : { status: 200, body: { planType: 'premium', status: 'active' } };

    const refreshed = await new Promise((resolve) => (globalThis as any).refreshOpaqueSessionFromStoredRawToken(resolve));
    expect(refreshed).toBe(true);
    expect(store.authToken).toBe('sxs1.renewed.sig');
    expect(store.supabaseAuthToken).toBeUndefined();
    const exchanges = fetchCalls.filter((call) => call.url.endsWith('/api/security/extension-session'));
    expect(exchanges.map((call) => call.auth)).toEqual(['Bearer sxs1.old.sig']);
  });

  it('reports failure without logging out when nothing can renew the session', async () => {
    store = { supabaseAuthToken: jwt(-600), authToken: 'sxs1.expired.sig', supabaseUserUUID: 'user-1' };
    fetchResponder = () => ({ status: 401, body: { error: 'Unauthorized' } });
    const refreshed = await new Promise((resolve) => (globalThis as any).refreshOpaqueSessionFromStoredRawToken(resolve));
    expect(refreshed).toBe(false);
    expect(store.supabaseUserUUID).toBe('user-1');
  });
});
