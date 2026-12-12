import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
const state = { optedIn: false, optedOut: true, distinctId: "anon-1" };

vi.mock("../client/src/lib/posthog-slim", () => ({
  AnalyticsExtensions: { autocapture: "AUTO" },
  posthog: {
    init: vi.fn((_token: string, options: Record<string, unknown>) => calls.push(`init:${options.api_host}`)),
    has_opted_in_capturing: () => state.optedIn,
    has_opted_out_capturing: () => state.optedOut,
    opt_in_capturing: () => { calls.push("opt_in"); state.optedIn = true; state.optedOut = false; },
    opt_out_capturing: () => { calls.push("opt_out"); state.optedIn = false; state.optedOut = true; },
    reset: () => { calls.push("reset"); state.optedIn = false; state.optedOut = true; state.distinctId = "anon-2"; },
    identify: (id: string) => { calls.push(`identify:${id}`); state.distinctId = id; },
    get_distinct_id: () => state.distinctId,
  },
}));

function setConsent(analytics: boolean | null) {
  if (analytics === null) {
    localStorage.removeItem("subveris.cookie-consent");
    return;
  }
  localStorage.setItem("subveris.cookie-consent", JSON.stringify({
    necessary: true, analytics, marketing: false, updatedAt: new Date(Date.now() - 1000).toISOString(),
  }));
}

async function load() {
  vi.resetModules();
  return import("../client/src/lib/analytics");
}

describe("PostHog consent gating", () => {
  beforeEach(() => {
    calls.length = 0;
    Object.assign(state, { optedIn: false, optedOut: true, distinctId: "anon-1" });
    vi.stubEnv("VITE_PUBLIC_POSTHOG_PROJECT_TOKEN", "phc_test");
    vi.stubEnv("VITE_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com");
    setConsent(null);
  });

  it("does nothing without a token", async () => {
    vi.stubEnv("VITE_PUBLIC_POSTHOG_PROJECT_TOKEN", "");
    const analytics = await load();
    await analytics.initAnalytics();
    expect(calls).toEqual([]);
  });

  it("loads opted out with no storage and waits for consent", async () => {
    const { posthog } = await import("../client/src/lib/posthog-slim");
    const analytics = await load();
    await analytics.initAnalytics();
    expect(calls).toEqual(["init:https://eu.i.posthog.com"]);
    const options = vi.mocked(posthog.init).mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(options).toMatchObject({
      opt_out_capturing_by_default: true,
      opt_out_persistence_by_default: true,
      mask_all_text: true,
      disable_session_recording: true,
      advanced_disable_flags: true,
      __extensionClasses: { autocapture: "AUTO" },
    });

    analytics.identifyAnalyticsUser("user-1");
    expect(calls).not.toContain("identify:user-1");

    const { saveCookieConsent } = await import("../client/src/lib/cookie-consent");
    saveCookieConsent({ analytics: true, marketing: false });
    expect(calls.slice(1)).toEqual(["opt_in", "identify:user-1"]);
  });

  it("opts in at start when Analytics was already allowed", async () => {
    setConsent(true);
    const analytics = await load();
    await analytics.initAnalytics();
    expect(calls).toEqual(["init:https://eu.i.posthog.com", "opt_in"]);
  });

  it("clears identity and storage when consent is withdrawn", async () => {
    setConsent(true);
    const analytics = await load();
    await analytics.initAnalytics();
    calls.length = 0;
    const { saveCookieConsent } = await import("../client/src/lib/cookie-consent");
    saveCookieConsent({ analytics: false, marketing: false });
    expect(calls).toEqual(["reset", "opt_out"]);
  });

  it("starts a new anonymous identity on sign-out and keeps the consent", async () => {
    setConsent(true);
    const analytics = await load();
    await analytics.initAnalytics();
    analytics.identifyAnalyticsUser("user-1");
    calls.length = 0;
    analytics.resetAnalyticsUser();
    expect(calls).toEqual(["reset", "opt_in"]);
    analytics.resetAnalyticsUser();
    expect(calls).toEqual(["reset", "opt_in"]);
  });

  it("stays opted out on sign-out without consent", async () => {
    setConsent(false);
    const analytics = await load();
    await analytics.initAnalytics();
    analytics.identifyAnalyticsUser("user-1");
    calls.length = 0;
    analytics.resetAnalyticsUser();
    expect(calls).toEqual(["reset", "opt_out"]);
  });
});
