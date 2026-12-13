import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Exercises extension/content.js in jsdom: only real foreground interaction
// counts as active time, an untouched tab is idle, and a hidden tab is
// background time that never counts as use.
const sent: any[] = [];
let visibility: 'visible' | 'hidden' = 'visible';
let focused = true;

beforeAll(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-10T10:00:00'));
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => focused });
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: new URL('https://www.netflix.com/browse'),
  });
  const storage: Record<string, unknown> = {};
  const browserStub = {
    runtime: {
      id: 'test-extension',
      lastError: undefined,
      getURL: () => null,
      onMessage: { addListener() {} },
      sendMessage(message: any, callback?: (response: any) => void) {
        sent.push(message);
        if (message.type === 'SHOULD_TRACK_USAGE') {
          callback?.({ track: true, subscriptionId: 'sub-netflix', serviceName: 'Netflix', domain: 'netflix.com' });
          return;
        }
        callback?.({ queued: true });
      },
    },
    storage: {
      local: {
        get(keys: string[], callback: (value: Record<string, unknown>) => void) {
          callback(Object.fromEntries(keys.map((key) => [key, storage[key]])));
        },
        set(values: Record<string, unknown>, callback?: () => void) {
          Object.assign(storage, values);
          callback?.();
        },
      },
    },
  };
  (globalThis as any).browser = browserStub;
  (globalThis as any).chrome = browserStub;
  await import('../extension/content.js');
});

afterAll(() => {
  vi.useRealTimers();
});

const heartbeats = () => sent.filter((message) => message.type === 'USAGE_HEARTBEAT').map((message) => message.event);

function interactFor(seconds: number) {
  for (let elapsed = 0; elapsed < seconds; elapsed += 5) {
    window.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(5000);
  }
}

describe('content script activity tracker', () => {
  it('asks the background which subscription this page belongs to', () => {
    expect(sent.find((message) => message.type === 'SHOULD_TRACK_USAGE')).toMatchObject({ hostname: 'www.netflix.com' });
  });

  it('reports active time once a minute with a unique event id and the local date', () => {
    interactFor(60);
    const [first] = heartbeats();
    expect(first).toBeDefined();
    expect(first.activeSeconds).toBeGreaterThanOrEqual(55);
    expect(first.idleSeconds).toBe(0);
    expect(first.backgroundSeconds).toBe(0);
    expect(first.usageDate).toBe('2026-12-10');
    expect(first.subscriptionId).toBe('sub-netflix');
    // The background decides the session; the page flags its first active report.
    expect(first.sessionCandidate).toBe(true);
    expect(first.eventId).toMatch(/^[A-Za-z0-9:_-]{8,128}$/);
  });

  it('counts an untouched visible tab as idle after 60 seconds', () => {
    sent.length = 0;
    vi.advanceTimersByTime(3 * 60 * 1000);
    const events = heartbeats();
    const active = events.reduce((sum, event) => sum + event.activeSeconds, 0);
    const idle = events.reduce((sum, event) => sum + event.idleSeconds, 0);
    expect(active).toBeLessThanOrEqual(60);
    expect(idle).toBeGreaterThanOrEqual(115);
    // Every report with active time goes to the background, which decides when a visit counts as a use.
    expect(events.every((event) => event.sessionCandidate === event.activeSeconds > 0)).toBe(true);
  });

  it('never counts a hidden, silent tab as use', () => {
    sent.length = 0;
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    sent.length = 0;
    vi.advanceTimersByTime(5 * 60 * 1000);
    window.dispatchEvent(new Event('pagehide'));
    const events = heartbeats();
    expect(events.reduce((sum, event) => sum + event.activeSeconds + event.idleSeconds, 0)).toBe(0);
    // Time in a hidden, silent tab is not use, so it is not reported at all.
    expect(events.reduce((sum, event) => sum + event.backgroundSeconds, 0)).toBe(0);
  });

  it('keeps the last active seconds before switching away from the tab', () => {
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(60 * 1000);
    sent.length = 0;
    // A tick has just run; 4 s of reading with the mouse, then the user switches tabs.
    vi.advanceTimersByTime(1000);
    window.dispatchEvent(new Event('pointermove'));
    vi.advanceTimersByTime(3000);
    const before = Date.now();
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    const final = heartbeats().pop();
    expect(final).toBeDefined();
    // Those last seconds were spent on the page: they count as active, not as background.
    expect(final.activeSeconds).toBeGreaterThanOrEqual(4);
    expect(final.backgroundSeconds).toBe(0);
    expect(Date.now()).toBe(before);
  });

  it('does not count the time away as use when coming back to the tab', () => {
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(20 * 60 * 1000);
    sent.length = 0;
    // 4 s after the last tick the user comes back and then reads without touching anything.
    vi.advanceTimersByTime(4000);
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(2 * 60 * 1000);
    window.dispatchEvent(new Event('pagehide'));
    const active = heartbeats().reduce((sum, event) => sum + event.activeSeconds, 0);
    // Coming back counts as a minute of attention at most, never the 4 s spent away.
    expect(active).toBeGreaterThanOrEqual(55);
    expect(active).toBeLessThanOrEqual(65);
    visibility = 'visible';
  });

  it('counts audible media in a background tab as active use (music, podcasts)', () => {
    sent.length = 0;
    const audio = document.createElement('audio');
    Object.defineProperty(audio, 'paused', { configurable: true, get: () => false });
    Object.defineProperty(audio, 'readyState', { configurable: true, get: () => 4 });
    document.body.appendChild(audio);
    vi.advanceTimersByTime(65 * 1000);
    const events = heartbeats();
    expect(events.reduce((sum, event) => sum + event.activeSeconds, 0)).toBeGreaterThanOrEqual(55);
    audio.remove();
  });
});
