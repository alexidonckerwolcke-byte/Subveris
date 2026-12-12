import { COOKIE_CONSENT_CHANGED_EVENT, hasCookieConsent, type CookieConsent } from "@/lib/cookie-consent";

/**
 * PostHog product analytics (EU cloud), gated by the cookie banner's
 * "Analytics" choice. The SDK loads opted out and without storage, as PostHog
 * recommends for consent banners: nothing is captured and nothing is stored in
 * the browser until the visitor allows Analytics. Withdrawing consent clears
 * PostHog's identity and storage and opts out again.
 *
 * The SDK (slim bundle with only the analytics extensions) is loaded after the
 * first render, so it never delays the page.
 */

type PostHog = typeof import("posthog-js/dist/module.slim").default;

let client: PostHog | null = null;
let started = false;
let currentUserId: string | null = null;

function config() {
  const token = import.meta.env.VITE_PUBLIC_POSTHOG_PROJECT_TOKEN as string | undefined;
  const host = import.meta.env.VITE_PUBLIC_POSTHOG_HOST as string | undefined;
  return token && host ? { token, host } : null;
}

function applyConsent(posthog: PostHog, granted: boolean) {
  if (granted) {
    if (!posthog.has_opted_in_capturing()) posthog.opt_in_capturing();
    if (currentUserId && posthog.get_distinct_id() !== currentUserId) posthog.identify(currentUserId);
  } else if (!posthog.has_opted_out_capturing()) {
    // reset() clears PostHog's identity and browser storage; it also clears the
    // stored consent, so opt out after it, never before.
    posthog.reset();
    posthog.opt_out_capturing();
  }
}

/** Starts PostHog. Resolves once the SDK is loaded; does nothing without a token. */
export async function initAnalytics(): Promise<void> {
  const settings = config();
  if (started || !settings || typeof window === "undefined") return;
  started = true;

  const { posthog, AnalyticsExtensions } = await import("@/lib/posthog-slim");

  posthog.init(settings.token, {
    api_host: settings.host,
    defaults: "2026-08-30",
    __extensionClasses: { ...AnalyticsExtensions },
    person_profiles: "identified_only",
    opt_out_capturing_by_default: true,
    opt_out_persistence_by_default: true,
    // Subscription names and prices appear in button and card text. Keep them
    // out of autocaptured clicks, and keep session replay off.
    mask_all_text: true,
    disable_session_recording: true,
    // Subveris uses no feature flags or surveys: skip the /flags call, so the
    // SDK sends nothing about the visitor before consent.
    advanced_disable_flags: true,
  });
  client = posthog;

  applyConsent(posthog, hasCookieConsent("analytics"));
  window.addEventListener(COOKIE_CONSENT_CHANGED_EVENT, (event) => {
    const detail = (event as CustomEvent<CookieConsent>).detail;
    applyConsent(posthog, detail?.analytics === true);
  });
}

/** Links events to the signed-in account by its id (never the email). */
export function identifyAnalyticsUser(userId: string): void {
  currentUserId = userId;
  if (!client || !client.has_opted_in_capturing()) return;
  if (client.get_distinct_id() !== userId) client.identify(userId);
}

/** On sign-out: start a new anonymous identity, keeping the consent choice. */
export function resetAnalyticsUser(): void {
  if (currentUserId === null) return;
  currentUserId = null;
  if (!client) return;
  const wasOptedIn = client.has_opted_in_capturing();
  client.reset();
  if (wasOptedIn && hasCookieConsent("analytics")) client.opt_in_capturing();
  else client.opt_out_capturing();
}
